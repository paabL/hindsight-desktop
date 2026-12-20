import { chromium, expect } from '@playwright/test';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';

// Only synthetic fixtures. Keep destructive controls out of the normal demo.
const server = await createServer({
  server: { host: '127.0.0.1', port: 1439, strictPort: true },
  plugins: [
    {
      name: 'fixture-133',
      enforce: 'pre',
      transform(source, id) {
        if (!id.endsWith('/src/demo.ts')) return;
        return source
          .replace('facts: matching,', "facts: matching, bulkBank: 'horizon',")
          .replace('items: documents, total:', "bulkBank: 'horizon', items: documents, total:")
          .replace('chunkSize: 3000,', "chunkSize: 3000, chunking: 'fixed',")
          .replace('searchPool: { facts: 2462', 'serverIs133: true, searchPool: { facts: 2462');
      },
    },
  ],
});
let browser;
try {
  await server.listen();
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser = await chromium.launch({
    executablePath:
      process.env.HINDSIGHT_BROWSER_EXECUTABLE || (existsSync(chrome) ? chrome : undefined),
  });
  const page = await browser.newPage({ viewport: { width: 1000, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('hindsight-desktop-language', 'fr'));
  const visit = async (section) => {
    await page.goto('http://127.0.0.1:1439/?demo=1#' + section);
    await page.reload();
  };
  page.setDefaultTimeout(12000);
  await visit('memory');
  await page.locator('summary', { hasText: 'Options avancées' }).first().click();
  const mode = page.getByRole('combobox', { name: /Découpage des conversations/ });
  await expect(mode).toHaveValue('fixed');
  await mode.selectOption('scan');
  await expect(page.getByRole('button', { name: 'Enregistrer (1)' })).toBeEnabled();
  await expect(page.getByText('Enregistrez le découpage avant l’essai.')).toBeVisible();
  for (const [section, container, action] of [
    ['facts', '.fact-rows', 'Invalider'],
    ['sources', '.bank-documents', 'Prévisualiser la suppression'],
  ]) {
    await visit(section);
    await page.getByRole('button', { name: 'Sélectionner', exact: true }).click();
    const boxes = page.locator(container).getByRole('checkbox');
    await boxes.first().check();
    await expect(page.getByRole('button', { name: action + ' (1)' })).toBeEnabled();
    if (section === 'facts') await page.getByRole('textbox', { name: 'Motif' }).fill('doublon');
    await page.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(boxes).toHaveCount(0);
  }
  expect(errors).toEqual([]);
  console.log('1.3.3 controls OK');
} finally {
  await browser?.close();
  await server.close();
}
