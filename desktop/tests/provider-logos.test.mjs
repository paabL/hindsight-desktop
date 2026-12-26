import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { accountLogo } from '../src/provider-logos.ts';

test('chaque compte de la section Comptes a un logo local, les autres fournisseurs non', () => {
  assert.equal(accountLogo('claude-code'), 'claude');
  assert.equal(accountLogo('openai-codex'), 'openai');
  assert.equal(accountLogo('antigravity'), 'antigravity');
  assert.equal(accountLogo('hindsight'), 'hindsight');
  for (const id of [
    'anthropic',
    'openai',
    'chatgpt',
    'gemini',
    'ollama',
    'lmstudio',
    'local',
    'custom-proxy',
    '',
  ])
    assert.equal(accountLogo(id), undefined, id);
});

test('les logos couvrent exactement les comptes du serveur (LLMAccount)', () => {
  const swift = readFileSync(
    new URL('../../Sources/HindsightCore/ServerConfig/LLMConnections.swift', import.meta.url),
    'utf8',
  );
  const block = /enum LLMAccount[^{]*\{([\s\S]*?)\n\}/.exec(swift);
  assert.ok(block, 'LLMAccount introuvable dans LLMConnections.swift');
  const ids = [...block[1].matchAll(/case\s+(\w+)(?:\s*=\s*"([^"]+)")?/g)].map(
    (match) => match[2] ?? match[1],
  );
  assert.deepEqual(ids.sort(), ['antigravity', 'claude-code', 'hindsight', 'openai-codex']);
  for (const id of ids) assert.ok(accountLogo(id), `Logo manquant pour le compte ${id}`);
});
