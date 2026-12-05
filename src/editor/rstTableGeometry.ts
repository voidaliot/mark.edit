// The borders describe display columns, independently of the inline RST in a cell.
import { columnWidth } from '@react-rst/parser';

export const gridBorder = /^\+(?:-+\+)+$/;
export const simpleBorder = /^=+(?: +=+)+$/;
type Cell = { source: string; rowSpan: number; colSpan: number };
export type TableLayout = { rows: Cell[][]; headRows: number };

function columns(line: string): string[] {
  const result: string[] = [];
  for (const char of line) {
    if (/\p{Mark}/u.test(char) && result.length) {
      // Attach combining marks to the previous glyph without adding a column.
      const last = result.at(-1) === '' ? result.length - 2 : result.length - 1;
      result[last] += char;
    } else {
      result.push(char);
      if (columnWidth(char) === 2) result.push('');
    }
  }
  return result;
}

function dedent(lines: string[]) {
  const content = lines.filter(line => line.trim());
  const indent = content.reduce((min, line) => Math.min(min, line.search(/\S/)), Infinity);
  return lines.map(line => line.slice(indent).trimEnd()).join('\n').replace(/^\n+|\n+$/g, '');
}

export function readGrid(lines: string[]): TableLayout | undefined {
  const grid = lines.map(columns);
  const bottom = grid.length - 1;
  const right = grid[0].length - 1;
  if (bottom < 2 || !gridBorder.test(lines[bottom]) || grid.some(row => row.length !== right + 1)) return;
  const header = lines.findIndex(line => /^\+(?:=+\+)+$/.test(line));
  // Trace the walls of each rectangular cell. Junctions can occur midway along a
  // wall when its neighbour spans rows or columns.
  function horizontal(y: number, x: number, end: number) {
    return grid[y][x] === '+' && grid[y][end] === '+' &&
      grid[y].slice(x + 1, end).every(ch => ch === (y === header ? '=' : '-') || ch === '+');
  }
  function corner(top: number, left: number) {
    for (let x = left + 1; x <= right; x++) {
      const ch = grid[top][x];
      if (ch === '-' || ch === '=') continue;
      if (ch !== '+') break;
      for (let y = top + 1; y <= bottom; y++) {
        if (grid[y][x] === '+' && horizontal(y, left, x) &&
          grid.slice(top + 1, y).every(row => row[left] === '|' || row[left] === '+')) return { x, y };
        if (grid[y][x] !== '|' && grid[y][x] !== '+') break;
      }
    }
  }
  const pending = [[0, 0]];
  const seen = new Set<string>();
  const cells: { top: number; left: number; end: number; base: number; source: string }[] = [];
  let area = 0;
  for (let index = 0; index < pending.length; index++) {
    const [top, left] = pending[index];
    const key = top + ',' + left;
    if (top === bottom || left === right || seen.has(key)) continue;
    seen.add(key);
    const next = corner(top, left);
    // A neighbouring cell may continue past this junction.
    if (!next) continue;
    const source = dedent(grid.slice(top + 1, next.y).map(row => row.slice(left + 1, next.x).join('')));
    cells.push({ top, left, end: next.x, base: next.y, source });
    area += (next.y - top) * (next.x - left);
    pending.push([top, next.x], [next.y, left]);
  }
  if (!cells.length || area !== bottom * right) return;
  const rowEdges = [...new Set([...cells.map(cell => cell.top), bottom])].sort((a, b) => a - b);
  const colEdges = [...new Set([...cells.map(cell => cell.left), right])].sort((a, b) => a - b);
  const rowAt = new Map(rowEdges.map((edge, i) => [edge, i]));
  const colAt = new Map(colEdges.map((edge, i) => [edge, i]));
  const rows: Cell[][] = rowEdges.slice(1).map(() => []);
  for (const cell of cells.sort((a, b) => a.top - b.top || a.left - b.left)) {
    const row = rowAt.get(cell.top)!;
    rows[row].push({ source: cell.source, rowSpan: rowAt.get(cell.base)! - row,
      colSpan: colAt.get(cell.end)! - colAt.get(cell.left)! });
  }
  return { rows, headRows: rowAt.get(header) ?? 0 };
}

export function readSimple(lines: string[]): TableLayout | undefined {
  const bands = [...lines[0].matchAll(/=+/g)].map(m => ({ start: m.index, end: m.index + m[0].length }));
  const rows: Cell[][] = [];
  let headRows = 0;
  let pending: string[][] = [];
  function finish(rule?: string) {
    if (!pending.length) return true;
    const spans = rule ? [...rule.matchAll(/[-=]+/g)].map(m => ({ start: m.index, end: m.index + m[0].length })) : bands;
    const cells: Cell[] = [];
    let col = 0;
    for (const span of spans) {
      if (bands[col]?.start !== span.start) return false;
      const last = bands.findIndex(b => b.end === span.end);
      if (last < col) return false;
      const end = last === bands.length - 1 ? undefined : span.end;
      const source = dedent(pending.map(line => line.slice(span.start, end).join('')));
      cells.push({ source, colSpan: last - col + 1, rowSpan: 1 });
      col = last + 1;
    }
    if (col !== bands.length) return false;
    rows.push(cells);
    pending = [];
    return true;
  }
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^=+[ =]*$/.test(line)) {
      if (!finish(line)) return;
      if (i < lines.length - 1) headRows = rows.length;
    } else if (/^-+[ -]*$/.test(line)) {
      if (!finish(line)) return;
    } else {
      const chars = columns(line);
      if (chars.slice(0, bands[0].end).join('').trim() && !finish()) return;
      if (line.trim() || pending.length) pending.push(chars);
    }
  }
  if (rows.length && !pending.length) return { rows, headRows };
}
