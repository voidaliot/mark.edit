import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';

async function openFile(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }) {
  const pending = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open document', exact: true }).click();
  await (await pending).setFiles(file);
}

test('opens a real RST file in split and preview, then switches back to Markdown', async ({ page }, testInfo) => {
  await page.goto('/');
  await openFile(page, resolve('tests/fixtures/field-guide.rst'));
  const preview = page.getByRole('article', { name: 'Rendered reStructuredText preview' });
  await expect(preview.getByRole('heading', { level: 1 })).toHaveText('Field Guide');
  await expect(preview.getByRole('heading', { level: 2 })).toHaveText('Calibration');
  await expect(preview.getByRole('link', { name: 'Python manual' })).toHaveAttribute('href', 'https://docs.python.org/3/');
  const fragment = await preview.getByRole('link', { name: 'Calibration' }).getAttribute('href');
  await expect(preview.locator(fragment!)).toHaveCount(1);
  await expect(preview.locator('section > ul li')).toHaveCount(2);
  await expect(preview.locator('ol li')).toHaveCount(2);
  await expect(preview.locator('pre code')).toHaveText(['READY 045\nOK', 'print("ready")']);
  await expect(preview.getByRole('note')).toHaveCount(3);
  await expect(preview.getByText('Bench check')).toBeVisible();
  await expect(preview.getByRole('navigation', { name: 'Contents' })).toContainText('appendix');
  const source = page.getByRole('textbox', { name: 'reStructuredText source' });
  await expect(source).toBeVisible();
  await page.getByRole('button', { name: 'Preview mode' }).click();
  for (const theme of ['light', 'dark']) {
    await page.getByRole('combobox', { name: 'Color theme' }).selectOption(theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(preview.getByRole('heading', { level: 1 })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('rst-' + theme + '.png') });
  }
  await openFile(page, { name: 'notes.md', mimeType: 'text/markdown', buffer: Buffer.from('# Markdown still opens') });
  await expect(page.getByRole('article', { name: 'Rendered Markdown preview' })
    .getByRole('heading', { level: 1 })).toHaveText('Markdown still opens');
  await page.getByRole('tab', { name: /field-guide.rst/ }).click();
  await expect(preview.getByRole('heading', { level: 1 })).toBeVisible();
  await source.fill('# Keep this RST filename');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save document' }).click();
  expect((await pending).suggestedFilename()).toBe('field-guide.rst');
});

test('nested directives and image substitutions never fetch document resources', async ({ page }) => {
  const requests: string[] = [];
  await page.route('https://resources.example/**', (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.goto('/');
  const content = [
    '.. |photo| image:: https://resources.example/photo.png', '',
    '.. note::', '', '   Diagram |photo|', '',
    '   .. include:: https://resources.example/part.rst', '',
    '   .. raw:: html', '      :url: https://resources.example/body.html',
  ].join('\n');
  await openFile(page, { name: 'references.RST', mimeType: 'text/plain', buffer: Buffer.from(content) });
  const preview = page.getByRole('article', { name: 'Rendered reStructuredText preview' });
  await expect(preview.getByText('include', { exact: true })).toBeVisible();
  await expect(preview.getByRole('link')).toHaveAttribute('href', 'https://resources.example/photo.png');
  await expect(preview.getByText(/External file\/URL inclusion is not supported/).first()).toBeVisible();
  await expect(preview.locator('img,iframe,script,[src]')).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('opens a standalone Sphinx page with local labels and written project references', async ({ page }) => {
  await page.goto('/');
  await openFile(page, resolve('tests/fixtures/sphinx-page.rst'));
  const preview = page.getByRole('article', { name: 'Rendered reStructuredText preview' });
  await expect(preview.getByRole('heading', { name: 'Bench calibration' })).toBeVisible();
  await expect(preview.locator('kbd')).toHaveText('Ctrl+O');
  await expect(preview.getByText('File › Open')).toBeVisible();
  await expect(preview.getByText('Preview', { exact: true })).toBeVisible();
  await expect(preview.locator('pre code')).toHaveText('probe.calibrate()');
  await expect(preview.getByRole('note')).toContainText('Keep the probe level');
  for (const label of ['Bench calibration', 'the bench procedure']) {
    const fragment = await preview.getByRole('link', { name: label }).getAttribute('href');
    await expect(preview.locator(fragment!)).toHaveCount(1);
  }
  await expect(preview.locator('[title*="sensors.hardware.Probe"]')).toHaveText('Probeproject reference');
  const entries = preview.getByRole('navigation', { name: 'Related pages' });
  await expect(entries.getByRole('listitem')).toHaveCount(3);
  await expect(entries.getByRole('link')).toHaveCount(1);
  await expect(entries.getByRole('link', { name: 'Project website' })).toHaveAttribute('href', 'https://example.org/');
  await expect(entries.getByText(/service\/\*/)).toBeVisible();
  await expect(preview.getByText(/Returns the calibration reading/)).toBeVisible();
  await expect(preview.getByText(/Preview diagnostics/)).toHaveCount(0);
});
