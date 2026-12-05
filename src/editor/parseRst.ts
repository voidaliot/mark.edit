import { parse, preprocess, type DirectiveApi, type DirectiveSpec, type ParseOptions, type Table, type TableRow } from '@react-rst/parser';
import { parse as parseCsv } from 'csv-parse/browser/esm/sync';
import { gridBorder, readGrid, readSimple, simpleBorder, type TableLayout } from './rstTableGeometry';

function sections(rows: TableRow[], head: number): Table['children'] {
  const groups: Table['children'] = [];
  if (head) groups.push({ type: 'tableHead', children: rows.slice(0, head) });
  if (rows.length > head) groups.push({ type: 'tableBody', children: rows.slice(head) });
  return groups;
}

function tableNode(layout: TableLayout, api: DirectiveApi): Table {
  const rows: TableRow[] = layout.rows.map(row => ({ type: 'tableRow', children: row.map(cell => ({
    type: 'tableCell', data: { rowSpan: cell.rowSpan, colSpan: cell.colSpan }, children: api.blocks(cell.source),
  })) }));
  return { type: 'table', children: sections(rows, layout.headRows) };
}

function widths(value: unknown) {
  if (typeof value !== 'string') return;
  const nums = value.trim().split(/[ ,]+/).map(Number);
  if (nums.every(n => Number.isFinite(n) && n > 0)) return nums;
}

const captionedTable: DirectiveSpec = {
  optionalArguments: 1, finalArgumentWhitespace: true, options: { widths: 'string', name: 'string', class: 'classList', align: 'string', width: 'string' },
  transform(node, api) {
    const body = api.blocks(node.value);
    const table = body[0];
    if (body.some(child => child.type === 'systemMessage')) return body;
    if (body.length !== 1 || table?.type !== 'table') return [api.error('RST2006', 'Expected a grid or simple table'), { type: 'literalBlock', value: node.value }];
    return { ...table, title: api.inline(node.args[0] ?? ''), widths: widths(node.options.widths),
      names: node.options.name ? [String(node.options.name)] : undefined };
  },
};

const inlineCsv: DirectiveSpec = {
  optionalArguments: 1, finalArgumentWhitespace: true, content: 'raw',
  options: { header: 'string', 'header-rows': 'nonNegativeInt', 'stub-columns': 'nonNegativeInt', widths: 'string',
    header_rows: 'nonNegativeInt', stub_columns: 'nonNegativeInt', quote: 'string', escape: 'string',
    delimiter: 'string', delim: 'string', file: 'string', url: 'string', name: 'string', class: 'classList', align: 'string' },
  transform(node, api) {
    if ('file' in node.options || 'url' in node.options) return api.error('RST2020', 'External CSV sources are disabled. Use inline CSV data.');
    const delimiter = String(node.options.delimiter ?? node.options.delim ?? ',');
    if (delimiter.length !== 1) return api.error('RST2003', 'Expected one CSV delimiter character');
    const dialect = { delimiter, quote: String(node.options.quote ?? '"'), escape: String(node.options.escape ?? node.options.quote ?? '"'),
      ltrim: true, rtrim: true, relax_column_count: true, skip_empty_lines: true };
    let header: string[][];
    let records: string[][];
    try {
      // The header option is its own comma-separated record, even for a custom body delimiter.
      header = parseCsv(String(node.options.header ?? ''), { ...dialect, delimiter: ',' });
      records = [...header, ...parseCsv(node.value, dialect)];
    } catch {
      return [api.error('RST2009', 'Invalid inline CSV. Check the quotes and delimiter.'), { type: 'literalBlock', value: node.value }];
    }
    const rows: TableRow[] = records.map(fields => ({ type: 'tableRow', children: fields.map((field, col) => ({
      type: 'tableCell', stub: col < Number(node.options['stub-columns'] ?? node.options.stub_columns ?? 0), children: api.blocks(field.trim()),
    })) }));
    return { type: 'table', title: node.args[0] ? api.inline(node.args[0]) : undefined,
      names: node.options.name ? [String(node.options.name)] : undefined, widths: widths(node.options.widths),
      children: sections(rows, header.length + Number(node.options['header-rows'] ?? node.options.header_rows ?? 0)) };
  },
};

type Candidate = { start: number; end: number; indent: string; source: string[]; grid: boolean };

function findTables(lines: string[]) {
  const found: Candidate[] = [];
  for (let start = 0; start < lines.length; start++) {
    const opening = lines[start].trim();
    const grid = gridBorder.test(opening);
    if (!grid && !simpleBorder.test(opening)) continue;
    const indent = lines[start].slice(0, lines[start].indexOf(opening));
    let end = start + 1;
    if (grid) {
      while (end < lines.length && lines[end].startsWith(indent) && /^[|+]/.test(lines[end].slice(indent.length))) end++;
      if (end - start < 3) continue;
    } else {
      // A simple table has one closing rule and may have a header separator.
      let rules = 0;
      for (; end < lines.length; end++) {
        const line = lines[end];
        if (line.trim() && !line.startsWith(indent)) break;
        if (/^=+[ =]*$/.test(line.slice(indent.length).trimEnd())) {
          rules++;
          if (rules === 2 || !lines[end + 1]?.trim()) { end++; break; }
        }
        if (!line.trim() && !lines[end - 1].trim()) break;
      }
      if (!rules || !/^=+[ =]*$/.test(lines[end - 1].slice(indent.length).trimEnd())) continue;
    }
    const source = lines.slice(start, end).map(line => line.slice(indent.length).trimEnd());
    found.push({ start, end, indent, source, grid });
    start = end - 1;
  }
  return found;
}

export function parseRst(source: string) {
  const options: ParseOptions = { idPrefix: 'markitty-rst-', directives: { table: captionedTable, 'csv-table': inlineCsv } };
  const lines = preprocess(source).split('\n');
  const candidates = findTables(lines);
  if (!candidates.length) return parse(source, options);

  // The RST parser knows whether a block is markup, a code example, or opaque
  // directive content. Probe candidate blocks through its directive hook first.
  // Only rewrite blocks that invoked the hook, keeping literal source intact.
  let marker = 'markitty-table';
  const lower = source.toLowerCase();
  while (lower.includes(marker)) marker += 'x';
  const active = new Set<number>();
  const layoutByStart = new Map(candidates.map(candidate => [candidate.start, candidate]));
  function markedLines(allowed?: Set<number>) {
    const copy = [...lines];
    for (const candidate of candidates) {
      if (allowed && !allowed.has(candidate.start)) continue;
      copy.fill('', candidate.start, candidate.end);
      copy[candidate.start] = candidate.indent + '.. ' + marker + ':: ' + candidate.start;
    }
    return copy.join('\n');
  }
  parse(markedLines(), { ...options, resolve: false, directives: { ...options.directives,
    [marker]: { transform(node) { active.add(Number(node.args[0])); return { type: 'table', children: [] }; } },
  } });
  if (!active.size) return parse(source, options);
  return parse(markedLines(active), { ...options, directives: { ...options.directives,
    [marker]: { transform(node, api) {
      const candidate = layoutByStart.get(Number(node.args[0]))!;
      const layout = candidate.grid ? readGrid(candidate.source) : readSimple(candidate.source);
      if (layout) return tableNode(layout, api);
      const value = candidate.source.join('\n');
      return [{ type: 'systemMessage', severity: 'error', code: 'table-borders', value,
        message: 'Could not align the table borders. Original source follows.' }, { type: 'literalBlock', value }];
    } },
  } });
}
