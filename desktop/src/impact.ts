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
  cited?: string[];
  hint?: boolean;
  contextual?: boolean;
  origin?: string;
  precedent?: string;
  line?: number;
};
export type Review = { label?: string; comparison?: string; finding?: Outcome | 'unclear' };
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

// Only observations in one linked thread can form a sequence. Older logs do not
// distinguish an explicit request from an unprompted citation.
export const outcomes = ['spontaneous', 'assisted', 'missed'] as const;
export type Outcome = (typeof outcomes)[number];
type Finding = {
  kind: Outcome | 'unclear';
  evidence: 'trace' | 'review' | 'manual';
  first: Case;
  cue?: Case;
};
export function discoveries(cases: Case[], reviews: Record<string, Review>) {
  const findings = new Map<string, Finding>();
  const byKey = new Map(cases.map((c) => [c.key, c]));
  const chains = new Map<string, Case[]>();
  for (const c of cases) {
    const origin = c.recall?.origin || c.review?.origin;
    const first = origin ? byKey.get(JSON.stringify([c.agent, origin])) : c;
    const thread = c.recall?.thread || c.review?.thread;
    if (!first || (origin && (!thread || first.recall?.thread !== thread))) continue;
    const chain = chains.get(first.key) || [];
    chain.push(c);
    chains.set(first.key, chain);
  }
  for (const [key, chain] of chains) {
    const first = byKey.get(key)!;
    chain.sort(
      (a, b) =>
        Date.parse(a.recall?.ts || a.review?.ts || '') -
        Date.parse(b.recall?.ts || b.review?.ts || ''),
    );
    const cue = chain.find((c) => c.recall?.hint);
    const chosen = chain.find((c) => reviews[c.key]?.finding);
    const review = chain.find((c) => outcomes.some((k) => k === c.review?.outcome));
    if (chosen || review) {
      const c = (chosen || review)!;
      findings.set(c.key, {
        kind: chosen ? reviews[c.key].finding! : (c.review!.outcome as Outcome),
        evidence: chosen ? 'manual' : 'review',
        first,
        cue,
      });
      continue;
    }
    if (first.recall?.hint !== false || first.recall.contextual || chain[0] !== first) continue;
    const cited = chain
      .filter((c) => c.usage?.credited || c.usage?.cited?.length)
      .sort((a, b) => Date.parse(a.usage!.ts) - Date.parse(b.usage!.ts))[0];
    if (cited) {
      const helped = cue && Date.parse(cue.recall!.ts) <= Date.parse(cited.usage!.ts);
      findings.set(cited.key, {
        kind: helped ? 'assisted' : 'spontaneous',
        evidence: 'trace',
        first,
        cue: helped ? cue : undefined,
      });
    } else if (
      cue &&
      (first.recall.precedent ||
        first.usage?.calls?.length ||
        first.recall.sources?.length ||
        first.recall.local?.length)
    ) {
      findings.set(cue.key, { kind: 'missed', evidence: 'trace', first, cue });
    }
  }
  return findings;
}
