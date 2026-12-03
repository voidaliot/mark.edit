import { type ReactNode } from 'react';
import { normalizeName, type InterpretedText, type Root, type RstNode } from '@react-rst/parser';

type PageTarget = { id: string; title?: string };
type Link = (target: string, label: ReactNode) => ReactNode;

function visibleText(node: RstNode): string {
  if ('value' in node) return node.value;
  if ('children' in node) return node.children.map(visibleText).join('');
  return '';
}

// Sphinx labels immediately preceding a section use its heading as their caption.
export function collectPageTargets(root: Root) {
  const targets = new Map<string, PageTarget>();
  function visit(nodes: readonly RstNode[]) {
    let labels: RstNode[] = [];
    for (const node of nodes) {
      if (node.type === 'target' && !node.refuri && !node.refname && node.id) {
        for (const name of node.names ?? []) targets.set(normalizeName(name), { id: node.id });
        labels.push(node);
        continue;
      }
      if (node.type === 'section' && node.id) {
        const heading = node.children.find((child) => child.type === 'title');
        const title = heading && visibleText(heading);
        for (const labeled of [node, ...labels]) {
          for (const name of labeled.names ?? []) targets.set(normalizeName(name), { id: node.id, title });
        }
      }
      if (node.type !== 'comment') labels = [];
      if ('children' in node) visit(node.children);
    }
  }
  visit(root.children);
  return targets;
}

function splitCaption(value: string) {
  const match = /^(.+?)\s*<([^<>]+)>$/.exec(value.trim());
  return match ? { label: match[1].trim(), target: match[2].trim() } : { target: value.trim() };
}

function projectReference(label: ReactNode, target: string) {
  return <span className="rst-project-ref" title={'Requires Sphinx project context: ' + target}>
    {label}<small>project reference</small>
  </span>;
}

export function pageEntry(value: string, link: Link, documentPath?: string) {
  const { target, label } = splitCaption(value);
  if (/^https?:\/\//i.test(target)) return link(target, label ?? target);
  // A Sphinx docname may have a configured suffix or be relative to its project root.
  // Only an explicit relative RST file is an address the desktop app can resolve.
  if (documentPath && !/^[\\/]|^[\w+.-]+:/.test(target) && /\.rst$/i.test(target)) {
    return link(target, label ?? target);
  }
  return projectReference(label ?? target, target);
}

export function pageRole(node: InterpretedText, targets: Map<string, PageTarget>, link: Link, documentPath?: string) {
  const { role, value } = node;
  switch (role) {
    case 'kbd': return <kbd>{value}</kbd>;
    case 'guilabel': case 'command': case 'program': return <strong>{value}</strong>;
    case 'menuselection': return <span>{value.replace(/\s*-->\s*/g, ' › ')}</span>;
    case 'file': case 'samp': case 'literal': case 'code': case 'makevar': case 'envvar':
      return <code>{value}</code>;
    case 'dfn': return <dfn>{value}</dfn>;
    case 'doc': case 'std:doc': return pageEntry(value, link, documentPath);
    case 'ref': case 'std:ref': {
      const { label, target } = splitCaption(value);
      const known = targets.get(normalizeName(target));
      return known ? link('#' + known.id, label ?? (known.title || target)) : projectReference(label ?? target, target);
    }
  }
  const { label, target } = splitCaption(value);
  const qualified = target.replace(/^[!~]+/, '');
  const caption = label ?? (target.startsWith('~') ? qualified.split('.').at(-1) : qualified);
  return target.startsWith('!') ? <code>{caption}</code> : projectReference(caption, role + ': ' + qualified);
}
