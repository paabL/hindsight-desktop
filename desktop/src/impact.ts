export type EventRow = {
  id: string;
  kind: 'recall' | 'usage' | 'correction' | 'review';
  ts: string;
  harness: string;
  reason?: string;
  bankState?: string;
  localState?: string;
  page?: string;
  title?: string;
  detail?: string;
  evidence?: string;
  outcome?: string;
  thread?: string;
  ms?: number;
  bankMs?: number;
  localMs?: number;
  credited?: boolean;
  proposal?: boolean;
  sources?: string[];
  local?: string[];
  calls?: string[];
  matched?: string[];
};
export type Review = { label?: string; comparison?: string };
export type Case = {
  key: string;
  date: number;
  agent: string;
  recall?: EventRow;
  usage?: EventRow;
  correction?: EventRow;
  review?: EventRow;
};
export function groupEvents(events: EventRow[], since: number, agent = 'all') {
  const cases = new Map<string, Case>();
  for (const row of events) {
    const date = Date.parse(row.ts);
    if (!Number.isFinite(date) || (agent !== 'all' && agent !== row.harness)) continue;
    const key = JSON.stringify([row.harness, row.id]);
    const item: Case = cases.get(key) ?? { key, date, agent: row.harness };
    if (!item[row.kind] || date > Date.parse(item[row.kind]!.ts)) item[row.kind] = row;
    item.date = Math.max(item.date, date);
    cases.set(key, item);
  }
  return [...cases.values()].filter((c) => c.date >= since).sort((a, b) => b.date - a.date);
}
export function signal(c: Case) {
  if (c.correction) return c.correction.outcome === 'undone' ? 'undone' : 'corrected';
  if (c.review) return c.review.outcome || 'reviewed';
  if (c.usage?.proposal) return 'possible';
  if (c.usage?.credited) return 'cited';
  if (c.usage?.matched?.length) return 'matched';
  if (c.usage?.calls?.length) return 'consulted';
  if (c.recall?.sources?.length) return 'memory';
  if (c.recall?.local?.length) return 'local';
  return c.recall?.reason || 'unknown';
}
export function diagnostics(cases: Case[]) {
  const rows = cases.flatMap((c) => (c.recall ? [c.recall] : []));
  const count = (fn: (row: EventRow) => boolean) => rows.filter(fn).length;
  const times = rows
    .map((r) => r.ms)
    .filter((x): x is number => typeof x === 'number' && x >= 0)
    .sort((a, b) => a - b);
  return {
    total: rows.length,
    delivered: count((r) => r.reason === 'delivered'),
    quiet: count((r) => r.reason === 'quiet'),
    unavailable: count((r) => r.reason === 'unavailable'),
    bank: count((r) => !!r.sources?.length),
    localOnly: count((r) => !r.sources?.length && !!r.local?.length),
    failed: count((r) => !!r.bankState && r.bankState !== 'ok'),
    timeouts: count((r) => r.bankState === 'timeout'),
    measured: count((r) => !!r.bankState),
    median: times.length
      ? (times[Math.floor(times.length / 2)] + times[Math.floor((times.length - 1) / 2)]) / 2
      : null,
  };
}
