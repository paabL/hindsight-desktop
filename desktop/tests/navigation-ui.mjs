import { chromium, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const base = 'http://127.0.0.1:1428';
const server = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '1428', '--strictPort'],
  { cwd: root, stdio: 'ignore' },
);
let browser;
const errors = [];

// Expected destinations are a product contract, independent of navigation metadata.
const routes = [
  { id: 'dashboard', group: 'Overview' },
  { id: 'facts', group: 'Memory', list: 'Memory views', tab: 'Facts' },
  // Mémoire › Documents a rejoint la page Documents : l’ancien lien y mène.
  { id: 'documents', route: 'sources', group: 'Documents' },
  { id: 'consolidation', group: 'Memory', list: 'Memory views', tab: 'Consolidation' },
  { id: 'timeline', group: 'Memory', list: 'Memory views', tab: 'Timeline' },
  { id: 'graph', group: 'Memory', list: 'Memory views', tab: 'Graph' },
  { id: 'models', group: 'Knowledge' },
  { id: 'search', group: 'Search' },
  { id: 'model-settings', group: 'Models' },
  { id: 'sources', group: 'Documents' },
  { id: 'operations', group: 'Activity', list: 'Activity views', tab: 'Processing' },
  { id: 'impact', group: 'Activity', list: 'Activity views', tab: 'Impact' },
  { id: 'consumption', group: 'Activity', list: 'Activity views', tab: 'Usage' },
  { id: 'audit', group: 'Activity', list: 'Activity views', tab: 'Logs' },
  { id: 'settings', group: 'Settings', list: 'Settings views', tab: 'Application' },
  { id: 'admin', group: 'Settings', list: 'Settings views', tab: 'Memory bank' },
  { id: 'memory', group: 'Settings', list: 'Settings views', tab: 'Memory behavior' },
  { id: 'server', group: 'Settings', list: 'Settings views', tab: 'Server' },
];

async function hasRoute(page, id) {
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(`#${id}`);
  await expect(page.locator('.page-header h1')).toBeVisible();
  await expect(page.getByText('This view could not be displayed', { exact: true })).toHaveCount(0);
}

// Vues de la banque dans la navigation principale ; Modèles et Réglages, communs au serveur, en bas.
async function selectedGroup(page, label) {
  const button = page.locator('.sidebar .nav-item').filter({
    hasText: new RegExp(`^${label}`),
  });
  await expect(button).toHaveCount(1);
  await expect(button).toHaveClass(/active/);
}

try {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(base)).ok) break;
    } catch {}
    if (server.exitCode != null || attempt === 99)
      throw new Error('Navigation test server did not start.');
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${base}/?demo=1`);
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  // Les vues de la banque choisie, puis, sous un trait, ce qui vaut pour tout le serveur.
  await expect(nav.getByRole('button')).toHaveCount(6);
  await expect(nav).toContainText('Overview');
  await expect(nav).toContainText('Memory');
  await expect(nav).toContainText('Knowledge');
  await expect(nav).toContainText('Search');
  await expect(nav).toContainText('Documents');
  await expect(nav).not.toContainText('Sources');
  await expect(nav).toContainText('Activity');
  await expect(nav).not.toContainText('Models');
  const general = page.getByRole('navigation', { name: 'Server and app settings' });
  await expect(general.getByRole('button')).toHaveCount(1);
  await expect(general).toContainText('Models');
  await expect(general.getByRole('button', { name: /^Models/ })).toContainText('⌘7');
  await expect(page.getByRole('button', { name: 'Advanced', exact: true })).toHaveCount(0);
  await selectedGroup(page, 'Overview');

  // Every existing deep link keeps its destination and reveals the owning group.
  for (const route of routes) {
    await page.goto(`${base}/?demo=1#${route.id}`);
    await hasRoute(page, route.route || route.id);
    await selectedGroup(page, route.group);
    if (route.list) {
      const tabs = page.getByRole('tablist', { name: route.list, exact: true });
      await expect(tabs).toBeVisible();
      await expect(tabs.getByRole('tab', { name: route.tab, exact: true })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    }
  }

  // Group clicks and numbered shortcuts both restore the group's last tab.
  await page.goto(`${base}/?demo=1#graph`);
  await hasRoute(page, 'graph');
  await nav.getByRole('button', { name: /^Search/ }).click();
  await hasRoute(page, 'search');
  await nav.getByRole('button', { name: /^Memory/ }).click();
  await hasRoute(page, 'graph');
  await page.keyboard.press('Meta+4');
  await hasRoute(page, 'search');
  await page.keyboard.press('Meta+2');
  await hasRoute(page, 'graph');
  // Documents n'a qu'une vue : les dossiers de la banque et ses documents. L'ancien lien « Dossiers suivis » y mène.
  await nav.getByRole('button', { name: /^Documents/ }).click();
  await hasRoute(page, 'sources');
  await expect(page.getByRole('tablist', { name: 'Source views' })).toHaveCount(0);
  await page.goto(`${base}/?demo=1#coverage`);
  await hasRoute(page, 'sources');
  await selectedGroup(page, 'Documents');
  await page.goto(`${base}/?demo=1#graph`);
  await hasRoute(page, 'graph');
  // Activity's last tab is Logs: the deep links above opened it after Processing and Usage.
  await page.goto(`${base}/?demo=1#audit`);
  await page.goto(`${base}/?demo=1#graph`);
  for (const [index, id] of [
    'dashboard',
    'graph',
    'models',
    'search',
    'sources',
    'audit',
    'model-settings',
  ].entries()) {
    await page.keyboard.press(`Meta+${index + 1}`);
    await hasRoute(page, id);
  }
  await page.keyboard.press('Meta+9');
  await hasRoute(page, 'model-settings');

  // Memory shows stored facts: one search over the whole bank, the type applies at once,
  // and each fact leads back to its source text.
  await page.keyboard.press('Meta+2');
  await page
    .getByRole('tablist', { name: 'Memory views' })
    .getByRole('tab', { name: 'Facts', exact: true })
    .click();
  await hasRoute(page, 'facts');
  await expect(page.locator('.fact-row')).toHaveCount(12);
  await page.getByRole('combobox', { name: 'Fact type', exact: true }).selectOption('observation');
  await expect(page.locator('.fact-row')).toHaveCount(4);
  const factSearch = page.getByRole('searchbox', { name: 'Search facts', exact: true });
  // L'exemple ouvert en anglais l'est en entier, contenu fictif compris.
  await factSearch.fill('A decision');
  await factSearch.press('Enter');
  await expect(page.locator('.fact-row')).toHaveCount(1);
  await page.getByRole('button', { name: 'View source document', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('.modal .markdown')).toContainText('This is a fictional document');
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  // Hash history must change the rendered view, selected tab and active group together.
  // A reload forgets the last tabs opened above, so the Activity group opens on Processing.
  await page.goto(`${base}/?demo=1#graph`);
  await page.reload();
  await nav.getByRole('button', { name: /^Activity/ }).click();
  await hasRoute(page, 'operations');
  await page
    .getByRole('tablist', { name: 'Activity views' })
    .getByRole('tab', { name: 'Logs', exact: true })
    .click();
  await hasRoute(page, 'audit');
  await page.goBack();
  await hasRoute(page, 'operations');
  await page.goBack();
  await hasRoute(page, 'graph');
  await selectedGroup(page, 'Memory');
  await page.goForward();
  await hasRoute(page, 'operations');
  await selectedGroup(page, 'Activity');

  await page.keyboard.press('Meta+k');
  await expect(page.locator('.command-list button')).toHaveCount(
    routes.filter((route) => !route.route).length,
  );
  await page.keyboard.press('Escape');
  await page.goto(`${base}/?demo=1#memory`);
  await page.reload();
  await hasRoute(page, 'memory');
  await selectedGroup(page, 'Settings');
  await page.keyboard.press('Meta+,');
  await page.getByRole('combobox', { name: 'Interface language' }).selectOption('fr');
  await expect(page.getByRole('navigation', { name: 'Navigation principale' })).toContainText(
    'Connaissances',
  );
  await page.keyboard.press('Meta+2');
  await hasRoute(page, 'facts');
  await selectedGroup(page, 'Mémoire');
  const memory = page.getByRole('tablist', { name: 'Vues de la mémoire', exact: true });
  await expect(memory.getByRole('tab', { name: 'Faits', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await memory.getByRole('tab', { name: 'Chronologie', exact: true }).click();
  await hasRoute(page, 'timeline');
  await page.keyboard.press('Meta+6');
  await expect(page.getByRole('tablist', { name: 'Vues de l’activité' })).toBeVisible();
  await page.keyboard.press('Meta+,');
  await expect(page.getByRole('tablist', { name: 'Vues des réglages' })).toBeVisible();
  await page.keyboard.press('Meta+k');
  await page.getByRole('textbox', { name: 'Rechercher une vue', exact: true }).fill('reglages');
  await expect(page.locator('.command-list button')).toHaveCount(4);
  await page.keyboard.press('Escape');

  // The minimum supported size keeps all groups available without page overflow.
  for (const width of [1440, 1200, 980]) {
    await page.setViewportSize({ width, height: 680 });
    await expect(
      page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button'),
    ).toHaveCount(6);
    await expect(
      page.getByRole('navigation', { name: 'Réglages du serveur et de l’application' }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
  }
  // A separate native fixture distinguishes loaded data from the bank's total,
  // and verifies that typing alone never queries the server: only submitting does.
  const factsPage = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  factsPage.on('pageerror', (error) => errors.push(error.message));
  await factsPage.addInitScript(() => {
    localStorage.setItem('hindsight-desktop-language', 'en');
    const facts = [
      {
        id: 'fictional-fact-1',
        text: 'A stable architecture decision.',
        type: 'world',
        documentID: 'fictional-document',
      },
      { id: 'fictional-fact-2', text: 'The team prefers concise notes.', type: 'observation' },
    ];
    const fixture = { queries: [] };
    window.__navigationFixture = fixture;
    window.__TAURI_INTERNALS__ = {
      invoke: async (_command, args) => {
        const request = args?.request;
        let query = '';
        let type = 'all';
        if (request?.command === 'section' && typeof request.args.query === 'string') {
          query = request.args.query;
          type = request.args.type;
          fixture.queries.push({ query, type });
        }
        return {
          app: {
            connected: true,
            bank: 'fictional-bank',
            banks: [{ bank_id: 'fictional-bank', name: 'Fictional bank', fact_count: 45 }],
            serverURL: 'http://127.0.0.1:8888',
            pause: { all: false, banks: [] },
          },
          section: 'facts',
          data: {
            facts: facts.filter(
              (fact) =>
                (!query || fact.text.includes(query)) && (type === 'all' || fact.type === type),
            ),
            total: 45,
            truncated: true,
            query,
            type,
          },
          confirmations: [],
          messages: [],
        };
      },
    };
  });
  await factsPage.goto(`${base}/#facts`);
  await expect(factsPage.locator('.fact-row')).toHaveCount(2);
  // La limite de chargement se lit dans la ligne de décompte, pas dans un bandeau d'avertissement.
  await expect(factsPage.getByRole('status')).toHaveText(
    '45 facts in the bank. The list stops at the first 2: refine the search to reach the others.',
  );
  await expect(factsPage.locator('.notice')).toHaveCount(0);
  const factSearch2 = factsPage.getByRole('searchbox', { name: 'Search facts', exact: true });
  await factSearch2.fill('prefers');
  await expect(factsPage.locator('.fact-row')).toHaveCount(2);
  expect(await factsPage.evaluate(() => window.__navigationFixture.queries)).toEqual([]);
  await factSearch2.press('Enter');
  await expect
    .poll(() => factsPage.evaluate(() => window.__navigationFixture.queries))
    .toEqual([{ query: 'prefers', type: 'all' }]);
  await expect(factsPage.locator('.fact-row')).toHaveCount(1);
  await expect(factsPage.locator('.fact-row')).toContainText('concise notes');
  await expect(factsPage.getByRole('status')).toContainText('for “prefers”');
  // The type queries the bank immediately, keeping the words already typed.
  await factsPage
    .getByRole('combobox', { name: 'Fact type', exact: true })
    .selectOption('observation');
  await expect
    .poll(() => factsPage.evaluate(() => window.__navigationFixture.queries))
    .toEqual([
      { query: 'prefers', type: 'all' },
      { query: 'prefers', type: 'observation' },
    ]);
  await expect(factsPage.getByRole('status')).toContainText('· Observations');
  await factsPage.getByRole('button', { name: 'Clear search', exact: true }).click();
  await expect(factSearch2).toHaveValue('');
  await expect(factsPage.getByRole('combobox', { name: 'Fact type', exact: true })).toHaveValue(
    'all',
  );
  await expect(factsPage.locator('.fact-row')).toHaveCount(2);
  expect(await factsPage.evaluate(() => window.__navigationFixture.queries)).toEqual([
    { query: 'prefers', type: 'all' },
    { query: 'prefers', type: 'observation' },
    { query: '', type: 'all' },
  ]);
  const impact = await browser.newPage({ viewport: { width: 1024, height: 740 } });
  impact.on('pageerror', (error) => errors.push(error.message));
  await impact.goto(base + '/?demo=1#impact');
  await expect(impact.locator('.impact-case')).toHaveCount(2);
  await impact.locator('summary', { hasText: 'Export CSV' }).click();
  await impact
    .getByRole('button', { name: /Read memory/ })
    .first()
    .click();
  await expect(impact.locator('.impact-trail').first()).toContainText('Export readings as CSV.');
  await expect(impact.locator('details[open]')).toContainText('Unprompted · check');
  await impact
    .locator('details[open]')
    .getByRole('combobox', { name: 'Connection', exact: true })
    .selectOption('assisted');
  await expect(impact.locator('details[open]')).toContainText('My rating');
  await impact.getByRole('button', { name: 'After a hint · 1' }).click();
  await expect(impact.locator('.impact-case')).toHaveCount(1);
  await impact.locator('details[open] select').first().selectOption('helpful');
  await impact.locator('details[open] select').last().selectOption('gain');
  await expect(impact.getByLabel('My review summary')).toContainText('Helpful · 1');
  await impact.getByLabel('Filter cases').selectOption('helpful');
  await expect(impact.locator('.impact-case')).toHaveCount(1);
  await impact.locator('.impact .tabs button').last().click();
  await expect(impact.locator('.impact-metrics strong').first()).toHaveText('1');
  await impact.locator('.impact .tabs button').nth(1).click();
  await expect(impact.locator('.impact-table tbody tr')).toHaveCount(2);
  await impact.getByLabel('Agent', { exact: true }).selectOption('claude-code');
  await expect(impact.locator('.impact-table tbody tr')).toHaveCount(1);
  await impact.close();
  await factsPage.close();
  expect(errors).toEqual([]);
  console.log(
    'Navigation verified: seven groups, deep links (Documents and the former Memory › Documents lead to one page) and the former Tracked folders link, contextual tabs, history, remembered tabs, shortcuts and both languages.',
  );
} finally {
  await browser?.close();
  server.kill();
}
