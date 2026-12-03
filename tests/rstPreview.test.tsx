import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { parse } from '@react-rst/parser';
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
    const { container } = render(<RstContent parsed={parse(content)} onOpenWebLink={vi.fn()} onOpenDocumentPath={vi.fn()} />);
    expect(screen.getByText('include')).toBeVisible();
    expect(screen.getByText('py:function')).toBeVisible();
    expect(screen.getByText('<script>untrusted()</script>')).toBeVisible();
    expect(screen.getByText(/Unknown directive option.*file/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Reference photo' })).toHaveAttribute('href', 'https://example.org/private.png');
    expect(screen.getByText('Unsafe').closest('a')).toBeNull();
    expect(container.querySelector('script, img, iframe, [src], [srcdoc]')).toBeNull();
  });
});
