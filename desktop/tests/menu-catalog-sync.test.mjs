import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BridgeClient } from './support/bridge-client.mjs';

test('menu.catalogSync collects the bank catalog and uploads new sources in one click', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'hs-menu-catalog-sync-'));
  await mkdir(path.join(folder, 'collection'));
  await writeFile(
    path.join(folder, 'memory-policy.json'),
    JSON.stringify({
      version: 1,
      bank_id: 'fixture',
      excluded_document_ids: {},
      deferred_document_ids: {},
    }),
  );
  await writeFile(
    path.join(folder, 'collection/catalog.json'),
    JSON.stringify({ version: 1, mode: 'collection_only', records: [] }),
  );
  // Real collector script: writes a new markdown source and registers it in catalog.json.
  await writeFile(
    path.join(folder, 'collect.py'),
    [
      'import json',
      'from pathlib import Path',
      'collection = Path("collection")',
      '(collection / "note.md").write_text("# Fresh note\\nCollected by menu button.\\n", encoding="utf-8")',
      'catalog = {',
      '    "version": 1,',
      '    "mode": "collection_only",',
      '    "records": [{',
      '        "id": "demo:repo:note",',
      '        "title": "Fresh note",',
      '        "kind": "documents",',
      '        "project": "demo",',
      '        "repository": "repo",',
      '        "files": {"document.md": "note.md"},',
      '        "source_updated_at": "2026-12-15T12:00:00Z",',
      '    }],',
      '}',
      '(collection / "catalog.json").write_text(json.dumps(catalog), encoding="utf-8")',
      'Path("collected-flag").write_text("ok", encoding="utf-8")',
    ].join('\n') + '\n',
  );

  const storedDocs = [];
  const uploads = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    let data = { bank_id: 'fixture', items: [], total: 0, limit: 1000, offset: 0, operations: [] };
    if (url.pathname === '/version') {
      data = {
        api_version: '1.3.2',
        features: Object.fromEntries(
          [
            'observations',
            'mcp',
            'worker',
            'bank_config_api',
            'bank_llm_health',
            'file_upload_api',
            'document_export_api',
            'document_import_api',
            'audit_log',
            'llm_trace',
            'store_document_text',
          ].map((k) => [k, false]),
        ),
      };
    } else if (url.pathname === '/v1/default/banks') {
      data = {
        banks: [
          {
            bank_id: 'fixture',
            name: 'Fixture',
            fact_count: 0,
            disposition: { skepticism: 3, literalism: 3, empathy: 3 },
          },
          {
            bank_id: 'other',
            name: 'Other',
            fact_count: 0,
            disposition: { skepticism: 3, literalism: 3, empathy: 3 },
          },
        ],
        total: 2,
        limit: 200,
        offset: 0,
      };
    } else if (req.method === 'GET' && url.pathname.endsWith('/documents')) {
      data = { items: storedDocs, total: storedDocs.length, limit: 1000, offset: 0 };
    } else if (req.method === 'POST' && url.pathname.endsWith('/memories')) {
      const parsed = JSON.parse(body);
      uploads.push(parsed);
      for (const item of parsed.items || []) {
        const hash = createHash('sha256').update(item.content, 'utf8').digest('hex');
        storedDocs.push({ id: item.document_id, content_hash: hash });
      }
      data = {
        success: true,
        bank_id: 'fixture',
        items_count: (parsed.items || []).length,
        async: true,
        operation_id: parsed.operation_id || 'op-1',
      };
    } else if (req.method === 'GET' && url.pathname.includes('/operations/')) {
      const id = url.pathname.split('/').pop();
      data = { operation_id: id, status: 'completed', operation_type: 'retain' };
    }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(data));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.HINDSIGHT_DESKTOP_TEST_MODE = '1';
  const bridge = new BridgeClient(
    fileURLToPath(new URL('../native/HindsightBridge', import.meta.url)),
  );
  try {
    await bridge.request('server.url', { url: `http://127.0.0.1:${server.address().port}` });
    let status = await bridge.request('menu.status', { live: true });
    assert.equal(status.catalog.available, false);

    await bridge.request('coverage.add', { paths: [folder] });
    status = await bridge.request('menu.status', { live: true });
    assert.equal(status.catalog.available, true);
    assert.equal(status.catalog.busy, false);

    // One-click collect + send from the menubar.
    status = await bridge.request('menu.catalogSync', { menu: true, background: true });
    assert.equal(status.catalog.available, true);
    for (let i = 0; i < 150 && status.catalog.busy; i++) {
      await new Promise((resolve) => setTimeout(resolve, 40));
      status = await bridge.request('menu.status', { live: true });
    }
    assert.equal(status.catalog.busy, false);
    assert.equal(status.catalog.phase, 'done', `Unexpected error: ${status.catalog.message}`);
    assert.equal(status.catalog.sent, 1);
    assert.equal(status.catalog.message, '1 source envoyée.');
    assert.equal(await readFile(path.join(folder, 'collected-flag'), 'utf8'), 'ok');
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0].items[0].document_id, 'source:demo:repo:note');

    // Second click when already stored: collects again, sends nothing.
    status = await bridge.request('menu.catalogSync', { menu: true, background: true });
    for (let i = 0; i < 150 && status.catalog.busy; i++) {
      await new Promise((resolve) => setTimeout(resolve, 40));
      status = await bridge.request('menu.status', { live: true });
    }
    assert.equal(status.catalog.phase, 'done', `Unexpected error: ${status.catalog.message}`);
    assert.equal(status.catalog.sent, 0);
    assert.equal(status.catalog.message, 'Toutes les sources activées sont à jour.');
    assert.equal(uploads.length, 1);

    // Bank without a catalog hides the button.
    await bridge.request('bank.select', { id: 'other' });
    status = await bridge.request('menu.status', { live: true });
    assert.equal(status.catalog.available, false);
  } finally {
    bridge.close();
    await new Promise((resolve) => server.close(resolve));
    await rm(folder, { recursive: true, force: true });
  }
});
