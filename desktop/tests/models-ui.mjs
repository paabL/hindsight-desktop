import { chromium, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const server = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '1425', '--strictPort'],
  { cwd: root, stdio: 'ignore' },
);
// Une commande peut rester cliquable tout en passant sous son libellé.
// Mesurer l’alignement dans la carte, y compris les options avancées.
async function checkBankRows(page, role, count) {
  const panel = page.locator('.memory-settings');
  const controls = panel.getByRole(role);
  await expect(controls).toHaveCount(count);
  const misplaced = await controls.evaluateAll((inputs) =>
    inputs.flatMap((input) => {
      const row = input.closest('label');
      const card = row.closest('.memory-settings');
      const bounds = card.getBoundingClientRect();
      const style = getComputedStyle(card);
      const right =
        bounds.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
      const text = row.firstElementChild.getBoundingClientRect();
      const control = input.getBoundingClientRect();
      const end = row.lastElementChild.getBoundingClientRect();
      if (
        control.left > text.right &&
        Math.abs(text.top + text.height / 2 - control.top - control.height / 2) <= 1 &&
        Math.abs(end.right - right) <= 1 &&
        row.scrollWidth <= row.clientWidth + 1
      )
        return [];
      return [row.innerText];
    }),
  );
  expect(misplaced).toEqual([]);
}

let browser;
try {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch('http://127.0.0.1:1425')).ok) break;
    } catch {}
    if (server.exitCode != null || attempt === 99)
      throw new Error('Le serveur de test ne démarre pas.');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.HINDSIGHT_BROWSER_EXECUTABLE ||
      (existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
        ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
        : undefined),
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'fr-CA' });
  await page.addInitScript(() => localStorage.setItem('hindsight-desktop-language', 'fr'));
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:1425/?demo=1');
  const nav = page.getByRole('navigation', { name: 'Navigation principale' });
  await nav.getByRole('button', { name: /Recall/ }).click();
  await page.getByRole('button', { name: 'Filtres', exact: true }).click();
  const prune = page.getByRole('combobox', { name: 'Écarter les faits inutiles', exact: true });
  const dedup = page.getByRole('combobox', { name: 'Retirer les doublons', exact: true });
  await expect(prune).toHaveValue('');
  await prune.selectOption('false');
  await dedup.selectOption('true');
  await expect(prune).toHaveValue('false');
  await expect(dedup).toHaveValue('true');
  await page.getByRole('tab', { name: 'Texte exact', exact: true }).click();
  await expect(prune).toHaveCount(0);
  await page.getByRole('tab', { name: 'Recherche par le sens', exact: true }).click();
  await expect(prune).toHaveValue('false');
  await page.getByRole('button', { name: 'Consommation', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Équivalent API' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'hs-decide-1-flash', exact: true })).toBeVisible();
  await expect(
    page.getByText('Montants indicatifs aux tarifs Hindsight Inference', { exact: false }),
  ).toBeVisible();
  await nav.getByRole('button', { name: 'Configuration de la banque' }).click();
  const settings = page.getByRole('tablist', { name: 'Configuration de la banque' });
  await settings.getByRole('tab', { name: 'Configuration', exact: true }).click();
  await page.getByRole('tab', { name: 'Reflect', exact: true }).click();
  // Le modèle de décision de chaque fonction se règle dans Modèles, pour tout le serveur :
  // Reflect n'en porte plus d'exception par banque.
  const advanced = page.locator('summary', { hasText: 'Options avancées' });
  await expect(page.getByRole('switch')).toHaveCount(0);
  await expect(advanced).toHaveCount(0);
  const trial = page.getByRole('textbox', { name: 'Extrait pour l’essai à blanc' });
  await expect(trial).toHaveCount(0);
  await checkBankRows(page, 'slider', 3);
  await page.setViewportSize({ width: 980, height: 680 });
  await checkBankRows(page, 'slider', 3);
  await page.getByRole('tab', { name: 'Consolidation', exact: true }).click();
  await checkBankRows(page, 'switch', 2);
  const observations = page.getByRole('switch', { name: 'Créer des observations', exact: true });
  await observations.uncheck();
  await expect(
    page.getByRole('switch', { name: 'Consolider automatiquement', exact: true }),
  ).toBeDisabled();
  await checkBankRows(page, 'switch', 2);
  await observations.check();
  await page.getByRole('tab', { name: 'Retain', exact: true }).click();
  await expect(trial).toBeVisible();
  await advanced.click();
  await checkBankRows(page, 'switch', 2);
  // Le réglage fin reste sur la page, replié sous « Options avancées ».
  await page.getByRole('tab', { name: 'Recall', exact: true }).click();
  await expect(trial).toHaveCount(0);
  await checkBankRows(page, 'switch', 5);
  await advanced.click();
  await checkBankRows(page, 'switch', 7);
  const preference = page.getByRole('switch', { name: 'Préférer les observations', exact: true });
  await preference.focus();
  await page.keyboard.press('Space');
  await expect(page.locator('.search-pool [aria-current="true"]')).toContainText('223');
  await checkBankRows(page, 'switch', 7);
  await preference.uncheck();
  await expect(page.getByRole('switch', { name: /Écarter les faits inutiles/ })).not.toBeChecked();
  await page.getByRole('switch', { name: /Retirer les doublons/ }).check();
  await expect(page.getByRole('switch', { name: /Retirer les doublons/ })).toBeChecked();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await checkBankRows(page, 'switch', 7);
  // Une valeur modifiée est signalée sur la section repliée et comptée sur Enregistrer.
  await expect(advanced).toContainText('1 modifiée');
  await expect(page.getByRole('button', { name: 'Enregistrer (1)', exact: true })).toBeEnabled();
  await page
    .getByRole('navigation', { name: 'Réglages du serveur et de l’application' })
    .getByRole('button', { name: /^Modèles/ })
    .click();
  const workflow = page.getByRole('region', { name: 'Choix des modèles' });
  // Pages : régénération complète et mise à jour partielle se règlent chacune de leur côté,
  // et un mélange voulu n'est pas présenté comme une configuration « à vérifier ».
  await workflow.getByRole('tab', { name: 'Pages', exact: true }).click();
  const fullRegeneration = workflow.getByRole('switch', {
    name: 'Décision · Régénération complète',
  });
  const partialUpdate = workflow.getByRole('switch', { name: 'Décision · Mise à jour partielle' });
  await expect(fullRegeneration).toBeChecked();
  await fullRegeneration.click();
  await expect(fullRegeneration).not.toBeChecked();
  await expect(partialUpdate).toBeChecked();
  await expect(workflow.getByText('À vérifier', { exact: true })).toHaveCount(0);
  // Un seul menu : modèles au nom complet, groupés par fournisseur ; en choisir un change les deux.
  await workflow.getByRole('tab', { name: 'Reflect', exact: true }).click();
  const writing = workflow.getByRole('combobox', { name: 'Modèle · Rédaction', exact: true });
  await expect(writing.locator('optgroup[label="Claude Code"] option')).toContainText([
    'Claude Sonnet 5.5',
  ]);
  await writing.selectOption({ label: 'GPT-6 Luna' });
  await expect(workflow.locator('.mw-provider', { hasText: 'ChatGPT / Codex' })).toHaveCount(1);
  await expect(
    page.getByRole('heading', { name: 'Modèles spécialisés', exact: true }),
  ).toBeVisible();
  // Un seul endroit : la carte Modèles spécialisés porte le service de décision et les moteurs de ce Mac,
  // dans le détail de chaque ligne.
  await expect(page.locator('[data-model-tools]')).toHaveCount(1);
  await expect(page.getByText('Service sur ce Mac', { exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Détail · Décision', exact: true }).click();
  await expect(page.getByText('Service sur ce Mac', { exact: true })).toBeVisible();
  // Les dates des questions (serveur 1.3.1) : text2date par défaut, dateparser au choix.
  const dates = page.getByRole('combobox', { name: 'Lecture des dates', exact: true });
  await expect(dates).toHaveValue('');
  await dates.selectOption('dateparser');
  await expect(dates).toHaveValue('dateparser');
  await expect(page.locator('.save-bar')).toContainText('modifications préparées');
  // Section Comptes : chacun des quatre fournisseurs a son logo décoratif local, à côté du nom.
  await expect(page.locator('.account-rows > div')).toHaveCount(4);
  await expect(page.locator('.account-rows strong .account-logo[aria-hidden="true"]')).toHaveCount(
    4,
  );
  await mkdir(path.join(root, 'screenshots'), { recursive: true });
  for (const width of [1440, 1000]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      .toBe(true);
  }
  await page.screenshot({
    path: path.join(root, 'screenshots/hindsight120-models.png'),
    fullPage: true,
  });
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(
    'Interface Hindsight 1.2 vérifiée : recherche, banque, coûts et modèles, à deux largeurs.',
  );
} finally {
  await browser?.close();
  server.kill();
}
