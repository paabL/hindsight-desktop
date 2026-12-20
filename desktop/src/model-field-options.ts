import type { Row } from './types';
import { translate as t } from './i18n-core.ts';

export type ModelOption = { id: string; title: string };
export const localDecisionURL = 'http://127.0.0.1:8766';
/** API d'inférence de Hindsight Cloud : l'adresse Hindsight AI (serveur 1.3.1 et suivants) et celle de Vectorize
 *  (jusqu'à la 1.3.0), comme `HindsightInference.isCloud` côté Swift. */
export const cloudInferenceURLs = [
  'https://inference.hindsight.ai',
  'https://inference.hindsight.vectorize.io',
];
export function decisionProviderValue(role: Row, draft: Row): string {
  const provider = fieldValue(role, 'HINDSIGHT_API_DECISION_MODEL_PROVIDER', draft);
  if (provider !== 'hindsight') return provider;
  const url = fieldValue(role, 'HINDSIGHT_API_DECISION_MODEL_BASE_URL', draft);
  if (url === localDecisionURL) return '__hindsight_local__';
  return url && !cloudInferenceURLs.includes(url.replace(/\/$/, ''))
    ? '__hindsight_custom__'
    : provider;
}
export function isBooleanField(field: Row): boolean {
  return /_(ENABLED|PRUNE|DEDUP|FALLBACK)$|_USE_DECISION_MODEL$/.test(field.name);
}
const genericRoles = ['default', 'retain', 'consolidation', 'reflect', 'mental_model', 'vlm'];
const serviceProviders: Record<string, string[]> = {
  decision: ['none', 'hindsight', 'typesafe', 'cloudflare', 'openai'],
  reranker: ['local', 'hindsight', 'cohere', 'tei', 'litellm', 'google'],
  embeddings: ['local', 'hindsight', 'google', 'openai', 'cohere', 'tei', 'litellm'],
};
function unique(items: ModelOption[]): ModelOption[] {
  const seen = new Set<string>();
  return items.filter((item) => item.id && !seen.has(item.id) && seen.add(item.id));
}
function fieldValue(role: Row, name: string, draft: Row): string {
  return draft[name] ?? role.fields.find((field: Row) => field.name === name)?.value ?? '';
}
function primaryProvider(role: Row): string | undefined {
  return role.fields.find((field: Row) => field.name.endsWith('_PROVIDER'))?.name;
}
function resolvedProvider(role: Row, name: string, draft: Row, data: Row): string {
  if (!primaryProvider(role)) return '';
  const value = fieldValue(role, name, draft);
  if (value) return value;
  if (name === primaryProvider(role)) {
    const fallback = data.roles?.find((candidate: Row) => candidate.id === role.fallback);
    if (fallback) return resolvedProvider(fallback, primaryProvider(fallback) || '', {}, data);
    if (Object.hasOwn(draft, name)) return '';
    return data.modelWorkflow?.identities?.[role.id]?.provider || '';
  }
  return resolvedProvider(role, primaryProvider(role) || '', draft, data);
}
export function serviceModelField(role: Row, draft: Row = {}): Row | undefined {
  if (!['reranker', 'embeddings'].includes(role.id)) return undefined;
  const prefix = `HINDSIGHT_API_${role.id.toUpperCase()}_`;
  const provider = fieldValue(role, prefix + 'PROVIDER', draft) || 'local';
  const owner =
    role.id === 'embeddings' && provider === 'google' ? 'GEMINI' : provider.toUpperCase();
  return role.fields.find((field: Row) => field.name === `${prefix}${owner}_MODEL`);
}
export function usesAntigravity(role: Row, draft: Row, data: Row): boolean {
  return resolvedProvider(role, primaryProvider(role) || '', draft, data) === 'antigravity';
}
export function visibleRoleFields(role: Row, draft: Row, data: Row = {}): Row[] {
  if (!['reranker', 'embeddings'].includes(role.id)) {
    const provider = resolvedProvider(role, primaryProvider(role) || '', draft, data);
    return role.fields.filter((field: Row) => {
      // agy receives the full model ID (including effort) and uses its own session.
      if (provider === 'antigravity' && /_(REASONING_EFFORT|API_KEY|BASE_URL)$/.test(field.name))
        return false;
      if (field.name.endsWith('_EXTRA_BODY')) return provider === 'openai-codex';
      if (field.name === 'HINDSIGHT_API_LLM_CODEX_HOME') return provider === 'openai-codex';
      if (field.name === 'HINDSIGHT_API_LLM_CHATGPT_HOME') return provider === 'chatgpt';
      return true;
    });
  }
  const prefix = `HINDSIGHT_API_${role.id === 'reranker' ? 'RERANKER' : 'EMBEDDINGS'}_`;
  const provider = (fieldValue(role, prefix + 'PROVIDER', draft) || 'local').toLowerCase();
  const fieldProvider = role.id === 'embeddings' && provider === 'google' ? 'gemini' : provider;
  return role.fields.filter((field: Row) => {
    if (!field.name.startsWith(prefix) || field.name === prefix + 'PROVIDER') return true;
    const owner = field.name.slice(prefix.length).split('_')[0].toLowerCase();
    return owner === fieldProvider;
  });
}
export function providerOptions(role: Row, field: Row, data: Row): ModelOption[] {
  const isGeneric = role.isModelRole ?? genericRoles.includes(role.id);
  let available = isGeneric
    ? data.providerChoices || []
    : (serviceProviders[role.id] || []).map((id) => ({ id, title: id }));
  if (role.id === 'decision' && data.serverIs133) available.push({ id: 'gemini', title: 'Gemini' });
  const legacyReflect =
    role.id === 'decision' &&
    !data.serverIs133 &&
    field.name === 'HINDSIGHT_API_REFLECT_DECISION_MODEL_PROVIDER';
  if (legacyReflect)
    available = available.filter((option: ModelOption) =>
      ['none', 'hindsight', 'typesafe'].includes(option.id),
    );
  const configured = (data.roles || [])
    .filter((r: Row) =>
      isGeneric ? (r.isModelRole ?? genericRoles.includes(r.id)) : r.id === role.id,
    )
    .flatMap((r: Row) =>
      r.fields
        .filter((f: Row) => f.name.endsWith('_PROVIDER') && f.value)
        .map((f: Row) => ({ id: f.value, title: f.value })),
    );
  const options = unique([
    ...available,
    ...configured,
    ...(field.value ? [{ id: field.value, title: field.value }] : []),
  ]).map((option) => ({ ...option }));
  if (role.id === 'vlm' && field.value !== 'antigravity')
    return options.filter((option) => option.id !== 'antigravity');
  for (const option of options) {
    if (option.id === 'hindsight')
      option.title = role.id === 'decision' ? 'Hindsight · local / Cloud' : 'Hindsight Cloud';
    if (option.id === 'local') option.title = 'Local · on this Mac';
  }
  return legacyReflect
    ? options.filter((option) => ['none', 'hindsight', 'typesafe', field.value].includes(option.id))
    : options;
}
export function modelOptions(role: Row, field: Row, draft: Row, data: Row): ModelOption[] {
  const providerName = field.name.replace(/MODEL$/, 'PROVIDER');
  const paired = role.fields.some((f: Row) => f.name === providerName);
  const provider = paired ? resolvedProvider(role, providerName, draft, data) : '';
  const before = paired ? resolvedProvider(role, providerName, {}, data) : '';
  const generic = role.isModelRole ?? genericRoles.includes(role.id);
  const candidates: ModelOption[] = generic
    ? data.modelsByProvider?.[provider] || (provider === before ? role.models || [] : [])
    : role.id === 'decision' && provider === 'hindsight'
      ? [{ id: 'hs-decide-1-flash', title: 'hs-decide-1-flash' }]
      : [];
  const current =
    field.value && (!paired || provider === before)
      ? [{ id: field.value, title: field.value }]
      : [];
  const selected = draft[field.name];
  return unique([
    ...candidates,
    ...current,
    ...(selected ? [{ id: selected, title: selected }] : []),
  ]);
}
export function isEffortField(field: Row): boolean {
  return /_REASONING_EFFORT$/.test(field.name);
}
export function supportsFast(role: Row, draft: Row, data: Row): boolean {
  const model = role.fields.find((field: Row) => field.name.endsWith('_MODEL'));
  const id =
    (model && fieldValue(role, model.name, draft)) ||
    data.modelWorkflow?.identities?.[role.fallback]?.model ||
    data.modelWorkflow?.identities?.[role.id]?.model;
  return (
    data.modelsByProvider?.['openai-codex']?.find((item: Row) => item.id === id)?.supportsFast !==
    false
  );
}
/**
 * Niveaux d’effort de raisonnement de chaque fournisseur : drapeau `--effort` du CLI Claude Code,
 * liste validée par le serveur pour GitHub Copilot, `reasoning_effort` d’OpenAI (selon le modèle).
 * Les autres fournisseurs reçoivent les trois niveaux communs ; « Autre valeur… » reste possible.
 */
const effortLevels: Record<string, string[]> = {
  'claude-code': ['low', 'medium', 'high', 'xhigh', 'max'],
  'github-copilot': ['low', 'medium', 'high', 'xhigh', 'max'],
  ...Object.fromEntries(
    ['openai', 'openai-responses', 'openai-codex', 'chatgpt'].map((provider) => [
      provider,
      ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'],
    ]),
  ),
};
export function effortLabel(level: string): string {
  switch (level) {
    case 'none':
      return t('Sans raisonnement', 'No reasoning');
    case 'minimal':
      return t('Minimal', 'Minimal');
    case 'low':
      return t('Faible', 'Low');
    case 'medium':
      return t('Moyen', 'Medium');
    case 'high':
      return t('Élevé', 'High');
    case 'xhigh':
      return t('Très élevé', 'Extra high');
    case 'max':
      return t('Maximal', 'Max');
    default:
      return level;
  }
}
/** Niveaux du fournisseur du rôle (brouillon compris), plus la valeur enregistrée ou saisie. */
export function effortOptions(role: Row, field: Row, draft: Row, data: Row): ModelOption[] {
  const providerName = field.name.replace(/REASONING_EFFORT$/, 'PROVIDER');
  const provider = role.fields.some((f: Row) => f.name === providerName)
    ? resolvedProvider(role, providerName, draft, data)
    : '';
  return unique(
    [...(effortLevels[provider] || ['low', 'medium', 'high']), field.value, draft[field.name]]
      .filter(Boolean)
      .map((id) => ({ id, title: effortLabel(id) })),
  );
}
/** Réglages à valeurs fixes du serveur, proposés dans un menu plutôt qu'en saisie libre. */
export function fixedChoices(field: Row): ModelOption[] | null {
  if (field.name === 'HINDSIGHT_API_QUERY_ANALYZER')
    return [
      {
        id: 'text2date',
        title: t('text2date · multilingue, sans appel', 'text2date · multilingual, no call'),
      },
      {
        id: 'dateparser',
        title: t('dateparser · lecture d’avant', 'dateparser · previous parser'),
      },
    ];
  return null;
}
/** Fournisseurs à compte : ils se connectent avec la session du client officiel de ce Mac. */
export const accountProviders = ['claude-code', 'openai-codex', 'chatgpt', 'antigravity'];
/**
 * Note à montrer quand le formulaire passe un usage sur un compte alors qu'il a sa propre clé ou URL : le
 * script les retire (Claude Code prendrait la clé pour un jeton de connexion), sauf un jeton claude setup-token.
 */
export function accountSwitchNote(role: Row, draft: Row, data: Row): string {
  const field = role.fields?.find((f: Row) => f.name.endsWith('_PROVIDER'));
  const chosen = field ? draft[field.name] : undefined;
  if (!role.isModelRole || !accountProviders.includes(chosen)) return '';
  const own = role.fields.some(
    (f: Row) => /_(API_KEY|BASE_URL)$/.test(f.name) && (f.configured || f.value),
  );
  if (!own) return '';
  const title = data.providerChoices?.find((p: Row) => p.id === chosen)?.title || chosen;
  return chosen === 'claude-code'
    ? t(
        `${title} se connecte avec la session de ce Mac : la clé d’API et l’URL propres à cet usage seront retirées, sauf un jeton « claude setup-token ».`,
        `${title} signs in with this Mac's session: this usage's own API key and URL will be removed, except a "claude setup-token" token.`,
      )
    : t(
        `${title} se connecte avec la session de ce Mac : la clé d’API et l’URL propres à cet usage seront retirées.`,
        `${title} signs in with this Mac's session: this usage's own API key and URL will be removed.`,
      );
}
export function chooseProvider(role: Row, field: Row, value: string, draft: Row, data: Row): Row {
  const next: Row = { ...draft, [field.name]: value };
  delete next[field.name.replace(/PROVIDER$/, 'EXTRA_BODY')];
  if (usesAntigravity(role, next, data)) {
    for (const suffix of ['API_KEY', 'BASE_URL', 'REASONING_EFFORT'])
      delete next[field.name.replace(/PROVIDER$/, suffix)];
  }
  const model = role.fields.find((f: Row) => f.name === field.name.replace(/PROVIDER$/, 'MODEL'));
  if (model) {
    delete next[model.name];
    next[model.name] = value ? modelOptions(role, model, next, data)[0]?.id || '' : '';
  }
  return next;
}
/** État du modèle de décision de ce Mac, nommé d’après sa phase réelle (pas « arrêté » pendant l’installation). */
export function localDecisionStateLabel(phase: unknown): string {
  switch (phase) {
    case 'running':
      return t('En marche', 'Running');
    case 'starting':
      return t('Démarrage…', 'Starting…');
    case 'installing':
      return t('Installation…', 'Installing…');
    case 'notInstalled':
      return t('Non installé', 'Not installed');
    case 'stopped':
      return t('Arrêté', 'Stopped');
    default:
      return t('État inconnu', 'Unknown state');
  }
}
/** Avis affiché quand le modèle de décision local est choisi mais ne répond pas encore. */
export function localDecisionNotice(phase: unknown): string {
  switch (phase) {
    case 'starting':
      return t('Le modèle de décision local démarre.', 'The local decision model is starting.');
    case 'installing':
      return t(
        'Le modèle de décision local est en cours d’installation.',
        'The local decision model is being installed.',
      );
    case 'notInstalled':
      return t(
        'Le modèle de décision local n’est pas installé.',
        'The local decision model is not installed.',
      );
    case 'stopped':
      return t('Le modèle de décision local est arrêté.', 'The local decision model is stopped.');
    default:
      return t(
        'L’état du modèle de décision local n’est pas encore connu.',
        'The local decision model state is not known yet.',
      );
  }
}
