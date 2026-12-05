import { createElement, Fragment, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import type { ParseResult, RstNode } from '@react-rst/parser';
import { resolveMarkdownResourcePath } from './markdownRenderer';
import { collectPageTargets, pageEntry, pageRole } from './sphinxPage';
import './rstPreview.css';

interface PreviewProps {
  content: string;
  documentPath?: string;
  onOpenDocumentPath: (path: string) => void;
  onOpenWebLink: (url: string) => void;
}

const idPrefix = 'markitty-rst-';
const listTypes = { arabic: '1', loweralpha: 'a', upperalpha: 'A', lowerroman: 'i', upperroman: 'I' } as const;

type ContentProps = Omit<PreviewProps, 'content'> & { parsed: ParseResult };

// No resolvers, plugins or HTML writer. Only the elements below reach the DOM.
export function RstContent({ parsed: { ast, diagnostics }, documentPath, onOpenDocumentPath, onOpenWebLink }: ContentProps) {
  const targets = collectPageTargets(ast);
  function link(href: string, label: ReactNode) {
    if (href.startsWith('#')) {
      const id = href.slice(1);
      return <a href={'#' + (id.startsWith(idPrefix) ? id : idPrefix + id)}>{label}</a>;
    }
    if (/^https?:\/\//i.test(href)) {
      const open = (event: MouseEvent) => {
        event.preventDefault();
        onOpenWebLink(href);
      };
      return <a href={href} target="_blank" rel="noopener noreferrer" onClick={open}
        onAuxClick={(event) => { if (event.button === 1) open(event); }}>{label}</a>;
    }
    if (documentPath && !/^[\\/]{2}/.test(href) && /\.(rst|md|markdown|txt|text)(?:[#?].*)?$/i.test(href)) {
      const path = resolveMarkdownResourcePath(href, documentPath);
      if (path) return <button type="button" className="rst-document-link" onClick={() => onOpenDocumentPath(path)}>{label}</button>;
    }
    return <span title={href}>{label}</span>;
  }

  function nodes(items: readonly RstNode[], depth: number): ReactNode {
    return items.map((item, index) => <Fragment key={index}>{render(item, depth)}</Fragment>);
  }

  function render(node: RstNode, depth: number): ReactNode {
    const children = () => 'children' in node ? nodes(node.children, depth) : null;
    switch (node.type) {
      case 'root': case 'field': case 'definitionListItem': return children();
      case 'section': return <section id={node.id}>{nodes(node.children, node.depth)}</section>;
      case 'title': return createElement(`h${Math.min(6, depth)}`, {}, children());
      case 'paragraph': return <p>{children()}</p>;
      case 'text': return node.value;
      case 'strong': return <strong>{children()}</strong>;
      case 'emphasis': return <em>{children()}</em>;
      case 'code': case 'literal': case 'math': return <code>{node.value}</code>;
      case 'subscript': return <sub>{children()}</sub>;
      case 'superscript': return <sup>{children()}</sup>;
      case 'titleReference': return <cite>{children()}</cite>;
      case 'abbreviation': return <abbr title={node.title}>{children()}</abbr>;
      case 'bulletList': return <ul>{children()}</ul>;
      case 'enumeratedList': return <ol start={node.start} type={listTypes[node.enumtype]}>{children()}</ol>;
      case 'listItem': return <li>{children()}</li>;
      case 'literalBlock': case 'doctestBlock': case 'mathBlock':
        return <pre><code>{node.value}</code></pre>;
      case 'admonition': return <aside role="note" className="rst-admonition" data-kind={node.kind}>
        <strong className="rst-note-title">{node.title ? nodes(node.title, depth) : node.kind}</strong>{children()}
      </aside>;
      case 'raw': return <pre title="Raw markup displayed as text"><code>{node.value}</code></pre>;
      case 'rawInline': return <code title="Raw markup displayed as text">{node.value}</code>;
      case 'directive': {
        if (node.name === 'toctree') {
          const entries = node.value.split('\n').map((line) => line.trim()).filter(Boolean);
          const caption = typeof node.options.caption === 'string' ? node.options.caption : 'Contents';
          return <nav className="rst-toctree" aria-label={caption}>
            <strong>{caption}</strong>
            <ul>{entries.map((entry, index) => <li key={index}>{pageEntry(entry, link, documentPath)}</li>)}</ul>
          </nav>;
        }
        return <aside className="rst-message">Unsupported directive <code>{node.name}</code>
          {node.args.length > 0 && <p>{node.args.join(' ')}</p>}{node.value && <pre>{node.value}</pre>}
        </aside>;
      }
      case 'comment': {
        // Domain-qualified directives (e.g. py:function) arrive as comments in this parser.
        const domain = /^\.\.\s+([\w.-]+:[\w.-]+)::/.exec(node.value);
        return domain ? <aside className="rst-message">Unsupported directive <code>{domain[1]}</code>
          <pre>{node.value.slice(domain[0].length).trim()}</pre>
        </aside> : null;
      }
      case 'systemMessage': return <p className="rst-message">{node.message}</p>;
      case 'interpretedText': return pageRole(node, targets, link, documentPath);
      case 'problematic': return <span className="rst-message">{children()}</span>;
      case 'reference': return link(node.refid ? '#' + node.refid : node.refuri ?? '', children());
      case 'target': case 'inlineTarget': return <span id={node.id}>{children()}</span>;
      case 'footnoteReference': case 'citationReference': return <sup id={node.id}>{link('#' + (node.refid ?? ''), '[' + ('display' in node ? node.display ?? node.label : node.label) + ']')}</sup>;
      case 'footnote': case 'citation': return <aside id={node.id} className="rst-footnote"><b>[{'display' in node ? node.display ?? node.label : node.label}]</b>{children()}</aside>;
      case 'substitutionDefinition': return null;
      case 'substitutionReference': return '|' + node.name + '|';
      case 'image': case 'imageInline': return <span className="rst-image">Image · {link(node.uri, node.alt || node.uri)}</span>;
      case 'figure': return <figure>{children()}</figure>;
      case 'caption': return <figcaption>{children()}</figcaption>;
      case 'table': {
        const total = node.widths?.reduce((sum, width) => sum + width, 0);
        return <div className="rst-table"><table id={node.id}>
          {node.title?.length ? <caption>{nodes(node.title, depth)}</caption> : null}
          {total && <colgroup>{node.widths!.map((width, i) =>
            <col key={i} style={{ width: (100 * width / total) + '%' }} />)}</colgroup>}
          {node.children.map((group, i) => {
            const head = group.type === 'tableHead';
            const Group = head ? 'thead' : 'tbody';
            return <Group key={i}>{group.children.map((row, r) =>
              <tr key={r}>{row.children.map((cell, c) => {
                const Cell = head || cell.stub ? 'th' : 'td';
                return <Cell key={c} scope={head ? 'col' : cell.stub ? 'row' : undefined}
                  rowSpan={Number(cell.data?.rowSpan ?? 1)} colSpan={Number(cell.data?.colSpan ?? 1)}>
                  {nodes(cell.children, depth)}
                </Cell>;
              })}</tr>)}</Group>;
          })}
        </table></div>;
      }
      case 'definitionList': case 'fieldList': return <dl>{children()}</dl>;
      case 'fieldName': case 'term': case 'classifier': return <dt>{children()}</dt>;
      case 'fieldBody': case 'definition': return <dd>{children()}</dd>;
      case 'blockQuote': return <blockquote>{children()}</blockquote>;
      case 'attribution': return <cite>{children()}</cite>;
      case 'transition': return <hr />;
      case 'rubric': return <p><strong>{children()}</strong></p>;
      case 'topic': case 'sidebar': return <aside>{node.title && <strong>{nodes(node.title, depth)}</strong>}{node.type === 'sidebar' && node.subtitle && <p>{nodes(node.subtitle, depth)}</p>}{children()}</aside>;
      case 'legend': case 'container': case 'compound': case 'lineBlock': case 'line': return <div id={node.id}>{children()}</div>;
    }
  }

  const messages = new Set(diagnostics
    .filter((diagnostic) => diagnostic.code !== 'RST2001' && diagnostic.code !== 'RST4001')
    .map((diagnostic) => `Line ${diagnostic.position?.start.line ?? 1} · ${diagnostic.message}`));
  return <>
    {messages.size > 0 && <details className="rst-diagnostics" open>
      <summary>Preview diagnostics ({messages.size})</summary>
      <ul>{Array.from(messages, (message) => <li key={message}>{message}</li>)}</ul>
    </details>}
    {render(ast, 1)}
  </>;
}

export function RstPreview({ content, documentPath, onOpenWebLink, onOpenDocumentPath }: PreviewProps) {
  const [parsed, setParsed] = useState<ParseResult | string | null>(null);
  useEffect(() => {
    if (!content.trim()) return;
    let worker: Worker | undefined;
    let deadline: number | undefined;
    // A live edit supersedes the previous parse. Keep expensive nesting off the UI thread.
    const timer = window.setTimeout(() => {
      const fail = (message: string) => {
        worker?.terminate();
        window.clearTimeout(deadline);
        setParsed(message);
      };
      try {
        worker = new Worker(new URL('./rstParser.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (event: MessageEvent<ParseResult>) => {
          worker?.terminate();
          window.clearTimeout(deadline);
          setParsed(event.data);
        };
        worker.onerror = () => fail('The reStructuredText preview could not parse this document.');
        deadline = window.setTimeout(() => fail('Parsing timed out. The document is still available in Edit mode.'), 4000);
        worker.postMessage(content);
      } catch {
        fail('The reStructuredText preview could not start.');
      }
    }, 80);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(deadline);
      worker?.terminate();
    };
  }, [content]);

  const result = useMemo(() => {
    if (typeof parsed === 'string') return <p role="alert">{parsed}</p>;
    if (!parsed) return <p role="status">Preparing preview…</p>;
    return <RstContent parsed={parsed} documentPath={documentPath} onOpenDocumentPath={onOpenDocumentPath} onOpenWebLink={onOpenWebLink} />;
  }, [parsed, documentPath, onOpenDocumentPath, onOpenWebLink]);
  return <article className="preview-pane rst-preview" aria-label="Rendered reStructuredText preview">
    <div className="rst-page">{content.trim() ? result : <p>Start writing to see your reStructuredText here.</p>}</div>
  </article>;
}
