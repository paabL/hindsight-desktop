import type { Row } from './types';

/** Un jour du bilan d'une période (serveur 1.3.1) : ses faits par type. */
export type SummaryDay = {
  day: Date;
  world: number;
  experience: number;
  observation: number;
  total: number;
};

/** Les heures UTC du bilan regroupées en jours de ce Mac, de `start_date` (inclus) à `end_date` (exclu) : la fenêtre
 * demandée commence et finit à minuit, heure de ce Mac. Les jours sans fait comptent zéro, les heures hors de la
 * fenêtre sont ignorées. */
export function summaryDays(summary: Row): SummaryDay[] {
  const start = new Date(String(summary.start_date));
  const end = new Date(String(summary.end_date));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const days: SummaryDay[] = [];
  const byKey = new Map<string, SummaryDay>();
  for (
    let d = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    d < end && days.length < 400;
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
  ) {
    const day = { day: d, world: 0, experience: 0, observation: 0, total: 0 };
    days.push(day);
    byKey.set(key(d), day);
  }
  for (const hour of summary.hours || []) {
    const day = byKey.get(key(new Date(String(hour.time))));
    if (!day) continue;
    day.world += Number(hour.world) || 0;
    day.experience += Number(hour.experience) || 0;
    day.observation += Number(hour.observation) || 0;
    day.total = day.world + day.experience + day.observation;
  }
  return days;
}

/** Haut de l'axe : un nombre rond juste au-dessus du pic, pair pour que la mi-hauteur tombe sur un entier. */
export function axisMax(peak: number) {
  if (peak <= 2) return 2;
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(peak)) - 1);
  return Math.ceil(peak / (2 * unit)) * 2 * unit;
}

/** Noms des agents de code tels que leurs étiquettes `harness:<id>` les donnent ; un agent inconnu garde son id. */
const harnessNames: Record<string, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  'openai-codex': 'Codex',
  cursor: 'Cursor',
  'github-copilot': 'GitHub Copilot',
  gemini: 'Gemini CLI',
  'gemini-cli': 'Gemini CLI',
  opencode: 'OpenCode',
};
export const harnessName = (id: string) => harnessNames[id] || id;
