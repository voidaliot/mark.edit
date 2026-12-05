import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseRst } from '../src/editor/parseRst';
import { RstContent } from '../src/editor/RstPreview';

describe('RST preview', () => {
  it('keeps nested directives, raw markup, references and images inert', () => {
    const content = [
      '.. warning::', '', '   .. include:: /private/marker.rst', '',
      '   .. raw:: html', '', '      <script>untrusted()</script>', '',
      '   .. image:: https://example.org/private.png', '      :alt: Reference photo', '',
      '.. csv-table::', '   :file: /private/data.csv', '',
      '.. py:function:: hidden()', '',
      '`Unsafe <javascript:alert(1)>`_',
    ].join('\n');
    const { container } = render(<RstContent parsed={parseRst(content)} onOpenWebLink={vi.fn()} onOpenDocumentPath={vi.fn()} />);
    expect(screen.getByText('include')).toBeVisible();
    expect(screen.getByText('py:function')).toBeVisible();
    expect(screen.getByText('<script>untrusted()</script>')).toBeVisible();
    expect(screen.getAllByText(/External CSV sources are disabled/).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Reference photo' })).toHaveAttribute('href', 'https://example.org/private.png');
    expect(screen.getByText('Unsafe').closest('a')).toBeNull();
    expect(container.querySelector('script, img, iframe, [src], [srcdoc]')).toBeNull();
  });
});

function preview(text: string) {
  return render(<RstContent parsed={parseRst(text)} onOpenWebLink={vi.fn()} onOpenDocumentPath={vi.fn()} />);
}
function sample(name: string) {
  return readFileSync('examples/rst/' + name + '.rst', 'utf8');
}

describe('RST tables', () => {
  it('renders captioned grid tables with column and row spans and formatted cells', () => {
    const { container } = preview(sample('observatory-grid'));
    expect(screen.getByRole('table', { name: 'Evening checks' })).toBeVisible();
    expect(screen.getAllByRole('columnheader')).toHaveLength(3);
    expect(screen.getByRole('cell', { name: 'Photometer' })).toHaveAttribute('rowspan', '2');
    expect(screen.getByRole('cell', { name: 'Weather station offline' })).toHaveAttribute('colspan', '2');
    expect(container.querySelector('td strong')).toHaveTextContent('green');
  });
  it('reads fixed columns, multiline descriptions, and grouped headers in simple tables', () => {
    preview(sample('archive-simple'));
    expect(screen.getAllByRole('table')).toHaveLength(2);
    expect(screen.getByRole('columnheader', { name: 'Inputs' })).toHaveAttribute('colspan', '2');
    expect(screen.getByRole('cell', { name: /Survey maps from 1927\s+with a separate index/ })).toBeVisible();
    expect(screen.getByText('foldout').tagName).toBe('EM');
  });
  it('preserves list-table blocks, stub columns, inline CSV headers and quoted fields', () => {
    preview(sample('workshop-directives'));
    expect(screen.getAllByRole('table')).toHaveLength(2);
    expect(screen.getByRole('rowheader', { name: 'Drawing' })).toBeVisible();
    expect(screen.getByText('A ruler').closest('li')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Copies' })).toBeVisible();
    expect(screen.getByRole('cell', { name: 'Fold, then staple' })).toBeVisible();
    expect(screen.getByRole('cell', { name: 'Label the box "Archive"' })).toBeVisible();
  });
  it('distinguishes real nested tables from the same borders in literal examples', () => {
    const grid = '+---+---+\n| A | B |\n+---+---+';
    const nested = grid.split('\n').map(line => '   ' + line).join('\n');
    const { container } = preview('Example::\n\n' + nested + '\n\n.. code-block:: text\n\n' + nested + '\n\n.. note::\n\n' + nested);
    expect(screen.getAllByRole('table')).toHaveLength(1);
    expect(screen.getByRole('note').querySelector('table')).toBeTruthy();
    expect([...container.querySelectorAll('pre code')].map(code => code.textContent)).toEqual([grid, grid]);
  });
  it('shows malformed grid source and keeps the following paragraph', () => {
    const grid = '+---+---+\n| too wide | B |\n+---+---+';
    const { container } = preview(grid + '\n\nStill here.');
    expect(container.querySelector('pre')).toHaveTextContent('too wide');
    expect(screen.getByText('Still here.')).toBeVisible();
  });
});

it('resolves named links in table cells while keeping document resources inert', () => {
  const input = [
    '.. _catalogue: https://example.org/catalogue', '',
    '===============  ===================', 'Reference        Description',
    '===============  ===================', 'catalogue_       Archive index',
    '===============  ===================', '',
    '.. csv-table:: Measurements', '   :delimiter: ;', '   :header: "Label", "Description"', '',
    '   A;"A complete', '   multiline record"', '',
    '.. list-table:: Source data', '',
    '   * - .. csv-table::', '          :url: https://example.org/data.csv', '',
    '     - .. raw:: html', '', '          <b>unchanged text</b>',
  ].join('\n');
  const { container } = preview(input);
  expect(screen.getByRole('link', { name: 'catalogue' })).toHaveAttribute('href', 'https://example.org/catalogue');
  expect(screen.getByRole('cell', { name: /A complete\s+multiline record/ })).toBeVisible();
  expect(screen.getAllByText(/External CSV sources are disabled/).length).toBeGreaterThan(0);
  expect(container.querySelector('td b, [src], iframe')).toBeNull();
});
