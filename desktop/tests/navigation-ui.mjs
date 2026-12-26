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
  { id: 'dashboard', group: 'Home' },
  { id: 'facts', group: 'Memories', tab: 'Facts' },
  { id: 'consolidation', group: 'Memories', tab: 'Consolidation' },
  { id: 'timeline', group: 'Memories', tab: 'Timeline' },
  { id: 'graph', group: 'Memories', tab: 'Graph' },
  { id: 'models', group: 'Pages' },
  { id: 'search', group: 'Recall' },
  { id: 'reflect', group: 'Reflect' },
  { id: 'sources', group: 'Documents' },
  { id: 'entities', group: 'Entities' },
  { id: 'admin', group: 'Bank Configuration', tab: 'General' },
  { id: 'memory', group: 'Bank Configuration', tab: 'Configuration' },
  { id: 'operations', group: 'Bank Configuration', tab: 'Operations' },
  { id: 'audit', group: 'Bank Configuration', tab: 'Logs' },
  { id: 'impact', group: 'Bank Configuration', tab: 'Impact' },
  { id: 'model-settings', group: 'Models' },
  { id: 'consumption', group: 'Usage' },
  { id: 'settings', group: 'Settings', tab: 'Application' },
  { id: 'server', group: 'Settings', tab: 'Server' },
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
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  // Les vues de la banque choisie, puis, sous un trait, ce qui vaut pour tout le serveur.
  await expect(nav.getByRole('button').locator('span')).toHaveText([
    'Home',
    'Memories',
    'Pages',
    'Recall',
    'Reflect',
    'Documents',
    'Entities',
    'Bank Configuration',
  ]);
  const general = page.getByRole('navigation', { name: 'Server and app settings' });
  await expect(general.getByRole('button').locator('span')).toHaveText([
    'Models',
    'Usage',
    'Settings',
  ]);
  await expect(general.getByRole('button', { name: /^Models/ })).toContainText('⌘7');
  await expect(page.getByRole('button', { name: 'Advanced', exact: true })).toHaveCount(0);
  await selectedGroup(page, 'Home');

  // Every existing deep link keeps its destination and reveals the owning group.
  for (const route of routes) {
    await page.goto(`${base}/?demo=1#${route.id}`);
    await hasRoute(page, route.id);
    await selectedGroup(page, route.group);
    if (route.tab) {
      const tabs = page.getByRole('tablist', { name: route.group, exact: true });
      await expect(tabs).toBeVisible();
      await expect(tabs.getByRole('tab', { name: route.tab, exact: true })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    }
  }

  for (const [alias, destination] of Object.entries({
    documents: 'sources',
    home: 'dashboard',
    data: 'facts',
    memories: 'facts',
    pages: 'models',
    recall: 'search',
    profile: 'admin',
  })) {
    await page.goto(`${base}/?demo=1#${alias}`);
    await hasRoute(page, destination);
  }

  // The compact sidebar retains its accessible names and keyboard focus.
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  await page.locator('.workspace-switch').click();
  await expect(page.locator('.bank-menu button[aria-current]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.workspace-switch')).toBeFocused();
  await nav.getByRole('button', { name: 'Entities' }).click();
  await hasRoute(page, 'entities');
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  const names = page.getByRole('searchbox', { name: 'Filter loaded entities' });
  await names.fill('horizon');
  await expect(page.locator('button.entity-line')).toHaveCount(1);
  // Reselecting a view must not discard its content or its filters.
  await nav.getByRole('button', { name: 'Entities' }).click();
  await expect(names).toHaveValue('horizon');
  await page.locator('button.entity-line').click();
  await page.getByRole('button', { name: 'View source document' }).first().click();
  await expect(page.locator('.modal .markdown')).toBeVisible();
  await page.keyboard.press('Meta+1');
  await hasRoute(page, 'entities');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'View relations' }).click();
  await hasRoute(page, 'graph');
  await nav.getByRole('button', { name: 'Pages' }).click();
  const kind = page.getByRole('combobox', { name: 'Content type' });
  await kind.selectOption('models');
  await expect(page.locator('.model-card')).toHaveCount(2);
  await kind.selectOption('pages');
  await expect(page.locator('.model-card .model-kind')).toHaveText([
    'Knowledge page',
    'Knowledge page',
  ]);
  await page.getByRole('button', { name: 'New', exact: true }).click();
  const create = page.getByRole('dialog');
  await expect(create.getByRole('tab', { name: 'Page' })).toHaveAttribute('aria-selected', 'true');
  await create.getByRole('textbox', { name: 'Page name' }).fill('Planning');
  await create.getByRole('textbox', { name: 'The question to explore' }).fill('Which deadline?');
  await create.getByRole('button', { name: 'Continue' }).click();
  await expect(create).toContainText('Create page “Planning”?');
  await create.getByRole('button', { name: 'Cancel' }).click();
  await expect(create).toHaveCount(0);
  await kind.selectOption('all');
  await expect(page.locator('.model-card')).toHaveCount(4);

  await nav.getByRole('button', { name: 'Recall' }).click();
  await page.getByRole('textbox', { name: 'Your search' }).fill('Decisions');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.locator('.fact-card')).toHaveCount(12);
  await page.getByRole('tab', { name: 'Exact text' }).click();
  await expect(page.locator('.fact-card')).toHaveCount(0);
  await nav.getByRole('button', { name: 'Reflect' }).click();
  await expect(page.getByRole('textbox', { name: 'Your question' })).toHaveValue('');
  await expect(page.locator('.fact-card')).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Your question' }).fill('Which deadline?');
  await page.getByRole('button', { name: 'Get an answer' }).click();
  await expect(page.locator('.answer-card')).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Get the answer' }).click();
  await expect(page.locator('.answer-card')).toContainText('Which deadline?');
  await nav.getByRole('button', { name: 'Recall' }).click();
  await expect(page.getByRole('textbox', { name: 'Your search' })).toHaveValue('Decisions');
  await expect(page.locator('.fact-card')).toHaveCount(12);
  await page.getByRole('tab', { name: 'Exact text' }).click();
  await page.getByRole('textbox', { name: 'Your search' }).clear();
  await page.getByRole('button', { name: 'Filters' }).click();
  const submit = page.getByRole('button', { name: 'Search', exact: true });
  await expect(submit).toBeDisabled();
  await page.getByRole('combobox', { name: 'Fact type' }).selectOption('world');
  await expect(submit).toBeEnabled();
  const dates = page.locator('.filter-form input[type=date]');
  await dates.first().fill('2026-12-20');
  await dates.last().fill('2026-12-18');
  await expect(submit).toBeDisabled();
  await page.getByRole('button', { name: 'Reset filters' }).click();
  await page.getByRole('combobox', { name: 'Fact type' }).selectOption('world');
  await submit.click();
  await expect(page.locator('.fact-card')).toHaveCount(4);

  // Group clicks and the Memories shortcut restore the group's last tab.
  await page.goto(`${base}/?demo=1#graph`);
  await hasRoute(page, 'graph');
  await nav.getByRole('button', { name: /^Recall/ }).click();
  await hasRoute(page, 'search');
  await nav.getByRole('button', { name: /^Memories/ }).click();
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
  // ⌘6 always leads to Operations, even after opening Logs.
  await page.goto(`${base}/?demo=1#audit`);
  await page.goto(`${base}/?demo=1#graph`);
  for (const [index, id] of [
    'dashboard',
    'graph',
    'models',
    'search',
    'sources',
    'operations',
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
    .getByRole('tablist', { name: 'Memories' })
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
  // Test shortcut navigation after a reload.
  await page.goto(`${base}/?demo=1#graph`);
  await page.reload();
  await hasRoute(page, 'graph');
  await page.keyboard.press('Meta+6');
  await hasRoute(page, 'operations');
  await page
    .getByRole('tablist', { name: 'Bank Configuration' })
    .getByRole('tab', { name: 'Logs', exact: true })
    .click();
  await hasRoute(page, 'audit');
  await page.goBack();
  await hasRoute(page, 'operations');
  await page.goBack();
  await hasRoute(page, 'graph');
  await selectedGroup(page, 'Memories');
  await page.goForward();
  await hasRoute(page, 'operations');
  await selectedGroup(page, 'Bank Configuration');

  await page.keyboard.press('Meta+k');
  await expect(page.locator('.command-list button')).toHaveCount(routes.length);
  await page.keyboard.press('Escape');
  await page.goto(`${base}/?demo=1#memory`);
  await page.reload();
  await hasRoute(page, 'memory');
  await selectedGroup(page, 'Bank Configuration');
  await page.keyboard.press('Meta+,');
  await page.getByRole('combobox', { name: 'Interface language' }).selectOption('fr');
  await expect(page.getByRole('navigation', { name: 'Navigation principale' })).toContainText(
    'Pages',
  );
  await page.keyboard.press('Meta+2');
  await hasRoute(page, 'facts');
  await selectedGroup(page, 'Souvenirs');
  const memory = page.getByRole('tablist', { name: 'Souvenirs', exact: true });
  await expect(memory.getByRole('tab', { name: 'Faits', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await memory.getByRole('tab', { name: 'Chronologie', exact: true }).click();
  await hasRoute(page, 'timeline');
  await page.keyboard.press('Meta+6');
  await expect(page.getByRole('tablist', { name: 'Configuration de la banque' })).toBeVisible();
  await page.keyboard.press('Meta+,');
  await expect(page.getByRole('tablist', { name: 'Réglages' })).toBeVisible();
  await page.keyboard.press('Meta+k');
  await page.getByRole('textbox', { name: 'Rechercher une vue', exact: true }).fill('reglages');
  await expect(page.locator('.command-list button')).toHaveCount(2);
  await page.keyboard.press('Escape');

  // The minimum supported size keeps all groups available without page overflow.
  for (const width of [1440, 1200, 980]) {
    await page.setViewportSize({ width, height: 680 });
    await expect(
      page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button'),
    ).toHaveCount(8);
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
    'Navigation verified: 19 views, old and new deep links, contextual tabs, history, remembered tabs, shortcuts and both languages.',
  );
} finally {
  await browser?.close();
  server.kill();
}
