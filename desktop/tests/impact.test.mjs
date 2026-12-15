import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discoveries, groupEvents, diagnostics, signal } from '../src/impact.ts';
const recall = {
  ts: '2026-05-01T10:00:00Z',
  kind: 'recall',
  id: 'a',
  reason: 'delivered',
  harness: 'test',
  bankState: 'timeout',
  local: ['report.md'],
  ms: 3500,
};
test('local fallback does not hide a timeout or count as a bank result', () => {
  const list = groupEvents([recall, recall, { ...recall, harness: 'test2' }], 0, 'test');
  assert.equal(list.length, 1);
  assert.equal(signal(list[0]), 'local');
  const d = diagnostics(list);
  assert.equal(d.localOnly, 1);
  assert.equal(d.bank, 0);
  assert.equal(d.timeouts, 1);
  assert.equal(d.unavailable, 0);
  assert.equal(d.median, 3500);
});
test('one turn, latest evidence, no automatic claim of an action', () => {
  const u = { kind: 'usage', harness: 'test', id: 'a', ts: '2026-05-01T10:00:08Z', credited: true };
  const list = groupEvents([u, recall, { ...u, ts: recall.ts, credited: false }], 0);
  assert.equal(list.length, 1);
  assert.equal(signal(list[0]), 'cited');
  assert.equal(diagnostics(list).total, 1);
  assert.equal(groupEvents([u], Date.parse('2026-05-03')).length, 0);
  assert.equal(signal({ correction: { outcome: 'undone' } }), 'undone');
});

test('inferred proposals stay distinct from documented follow-up', () => {
  assert.equal(signal({ usage: { proposal: true, credited: true } }), 'possible');
  assert.equal(signal({ review: { outcome: 'proposal' } }), 'proposal');
  const usage = {
    kind: 'usage',
    harness: 'test',
    id: 'a',
    ts: recall.ts,
    calls: ['read_knowledge_page'],
  };
  assert.equal(groupEvents(Array(50).fill(usage), 0).length, 1);
});

const first = { ...recall, thread: 'story', hint: false };
const hint = {
  ...first,
  id: 'b',
  origin: 'a',
  hint: true,
  contextual: true,
  ts: '2026-05-01T10:02:00Z',
};
const follow = { ...hint, id: 'c', hint: false, ts: '2026-05-01T10:03:00Z' };
const evidence = {
  kind: 'usage',
  harness: 'test',
  id: 'a',
  credited: true,
  ts: '2026-05-01T10:01:00Z',
};
const detect = (rows, reviews = {}) =>
  [...discoveries(groupEvents(rows, 0), reviews).values()].map((x) => x.kind);
test('counts a linked question once and only attributes mentions made in the answer', () => {
  assert.deepEqual(detect([first, evidence, hint, follow]), ['spontaneous']);
  assert.deepEqual(detect([first, hint, follow]), ['missed']);
  assert.deepEqual(
    detect([first, hint, follow, { ...evidence, id: 'c', ts: '2026-05-01T10:04:00Z' }]),
    ['assisted'],
  );
  assert.deepEqual(detect([first, hint, { ...evidence, ts: '2026-05-01T10:04:00Z' }]), [
    'assisted',
  ]);
  assert.deepEqual(detect([first, { ...evidence, credited: false, matched: ['file.md'] }]), []);
  assert.deepEqual(detect([first, { ...evidence, credited: false, cited: ['file.md'] }]), [
    'spontaneous',
  ]);
});
test('older logs, orphaned hints and unrelated threads cannot establish a connection', () => {
  assert.deepEqual(detect([recall, evidence]), []);
  assert.deepEqual(detect([first, { ...hint, thread: 'elsewhere' }]), []);
  assert.deepEqual(detect([hint, { ...evidence, id: 'b' }]), []);
  assert.deepEqual(detect([{ ...first, hint: true }, evidence]), []);
  assert.deepEqual(detect([first, { ...hint, harness: 'other' }]), []);
});
test('documented reviews and personal corrections override the initial detection', () => {
  const key = JSON.stringify(['test', 'a']);
  const row = { ...evidence, kind: 'review', outcome: 'assisted' };
  assert.deepEqual(detect([first, evidence, row]), ['assisted']);
  assert.deepEqual(detect([first, evidence, row], { [key]: { finding: 'unclear' } }), ['unclear']);
  assert.deepEqual(detect([first, evidence], { [key]: { finding: 'missed' } }), ['missed']);
});
