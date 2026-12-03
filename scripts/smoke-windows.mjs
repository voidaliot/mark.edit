// Run on an isolated Windows runner against the release executable.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFile, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';

const executable = resolve(process.argv[2]);
const work = await mkdtemp(join(tmpdir(), 'markitty-smoke-'));
const markdown = join(work, 'manual.md');
const text = join(work, 'sample.txt');
const rst = join(work, 'field-guide.rst');
const sphinx = resolve('tests/fixtures/sphinx-page.rst');
await writeFile(markdown, '# Original manual');
await writeFile(text, 'A plain text document');
await copyFile('tests/fixtures/field-guide.rst', rst);

const child = spawn(executable, [text, markdown, sphinx, rst], {
  env: { ...process.env, WEBVIEW2_USER_DATA_FOLDER: join(work, 'profile'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222 --remote-debugging-address=127.0.0.1' },
});
try {
  // WebView2 exposes the running app's webview through Microsoft's CDP test interface.
  let browser;
  let lastError;
  for (let attempt = 0; attempt < 60 && !browser; attempt++) {
    assert.equal(child.exitCode, null, 'Release executable exited during startup');
    try { browser = await chromium.connectOverCDP('http://127.0.0.1:9222', { timeout: 1000 }); }
    catch (error) { lastError = error; await delay(500); }
  }
  if (!browser) throw new Error('WebView2 did not become ready', { cause: lastError });
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? await context.waitForEvent('page');
  const tab = (name) => page.getByRole('tab', { name, exact: true });
  await expect(tab('field-guide.rst')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Field Guide', exact: true })).toBeVisible();
  await expect(page.getByRole('note')).toHaveCount(3);
  await tab('sphinx-page.rst').click();
  await expect(page.getByRole('navigation', { name: 'Related pages' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'the bench procedure' })).toBeVisible();
  await tab('sample.txt').click();
  await expect(page.getByRole('textbox', { name: 'Markdown source' })).toHaveText('A plain text document');
  await tab('manual.md').click();
  const editor = page.getByRole('textbox', { name: 'Markdown source' });
  await editor.fill('# Saved manual');
  await page.getByRole('button', { name: 'Save document', exact: true }).click();
  await expect.poll(() => readFile(markdown, 'utf8')).toBe('# Saved manual');
  await page.getByRole('button', { name: 'Preview mode', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Saved manual', exact: true })).toBeVisible();
  await expect(editor).toBeHidden();
  await page.getByRole('button', { name: 'Split mode', exact: true }).click();
  await editor.fill('# Unsaved recovery check');
  await expect(tab('manual.md (unsaved)')).toBeVisible();
  await page.reload();
  await expect(editor).toHaveText('# Unsaved recovery check');
  await expect(page.getByRole('heading', { name: 'Unsaved recovery check' })).toBeVisible();
  assert.equal(await readFile(markdown, 'utf8'), '# Saved manual');
  console.log('Native Windows open, RST, plain text, Markdown edit/save, split/preview and draft recovery passed.');
} finally {
  child.kill();
}
