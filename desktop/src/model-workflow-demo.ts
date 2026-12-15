import type { Row } from './types';

const P = 'HINDSIGHT_API_';
const definitions = [
  ['default', 'LLM par défaut', 'LLM_', 'openai-codex', 'gpt-6-luna'],
  ['retain', 'Extraction des faits', 'RETAIN_LLM_', 'openai-codex', 'gpt-6-luna'],
  ['consolidation', 'Consolidation', 'CONSOLIDATION_LLM_', 'openai-codex', 'gpt-6-luna'],
  ['reflect', 'Réponses', 'REFLECT_LLM_', 'claude-code', 'claude-sonnet-5-5'],
  ['mental_model', 'Connaissances', 'MENTAL_MODEL_REFRESH_LLM_', 'openai-codex', 'gpt-6-luna'],
  ['vlm', 'Vision', 'VLM_', 'gemini', 'gemini-3.5-flash'],
];
const flags = [
  'REFLECT_USE_DECISION_MODEL',
  'CONSOLIDATION_USE_DECISION_MODEL',
  'MENTAL_MODEL_REFRESH_USE_DECISION_MODEL',
  'MENTAL_MODEL_DELTA_USE_DECISION_MODEL',
];
const providerChoices = [
  { id: 'claude-code', title: 'Claude Code' },
  { id: 'openai-codex', title: 'ChatGPT / Codex' },
  { id: 'antigravity', title: 'Antigravity' },
  { id: 'gemini', title: 'Gemini' },
];
const modelsByProvider = Object.fromEntries(
  [
    [
      'claude-code',
      [
        ['claude-sonnet-5-5', 'Claude Sonnet 5.5'],
        ['claude-haiku-5-5', 'Claude Haiku 5.5'],
      ],
    ],
    [
      'openai-codex',
      [
        ['gpt-6-luna', 'GPT-6 Luna'],
        ['gpt-5.4-mini', 'GPT-5.4 Mini'],
      ],
    ],
    [
      'antigravity',
      [
        ['gemini-4-hydrogen-low', 'Gemini 4 Hydrogen (Low)'],
        ['gemini-4-hydrogen-medium', 'Gemini 4 Hydrogen (Medium)'],
        ['gemini-4-hydrogen-high', 'Gemini 4 Hydrogen (High)'],
        ['gemini-4-hydrogen-xhigh', 'Gemini 4 Hydrogen (XHigh)'],
      ],
    ],
    ['gemini', [['gemini-3.5-flash', 'Gemini 3.5 Flash']]],
  ].map(([provider, models]) => [
    provider,
    (models as string[][]).map(([id, title]) => ({ id, title })),
  ]),
);
export function modelWorkflowDemo() {
  const identities: Row = {},
    values: Row = {};
  const roles: Row[] = definitions.map(([id, title, prefix, provider, model]) => {
    identities[id] = { provider, model, dynamic: false };
    values[P + prefix + 'MODEL'] = model;
    return {
      id,
      title,
      isModelRole: true,
      fallback:
        id === 'mental_model'
          ? 'reflect'
          : ['retain', 'consolidation', 'reflect'].includes(id)
            ? 'default'
            : null,
      effective: `${provider} · ${model}`,
      fields: [
        { name: P + prefix + 'PROVIDER', label: 'Fournisseur', value: provider },
        { name: P + prefix + 'MODEL', label: 'Modèle', value: model },
        // Réglages ajoutés par le serveur 1.3.1, comme dans le catalogue.
        ...(id === 'retain'
          ? [
              {
                name: P + 'RETAIN_CHUNK_CONTEXT_TOKENS',
                label: 'Contexte des extraits voisins (jetons)',
                value: null,
              },
            ]
          : id === 'consolidation'
            ? [
                {
                  name: P + 'CONSOLIDATION_MAX_OUTAGE_RETRIES',
                  label: 'Reprises après une panne du fournisseur',
                  value: null,
                },
              ]
            : []),
        // Comme le catalogue : la vision n'a pas d'effort de raisonnement.
        ...(id === 'vlm'
          ? []
          : [
              {
                name: P + prefix + 'REASONING_EFFORT',
                label: 'Effort de raisonnement',
                value: id === 'consolidation' ? 'low' : '',
              },
            ]),
        { name: P + prefix + 'EXTRA_BODY', label: 'Vitesse', value: 'Standard' },
      ],
      models: modelsByProvider[provider],
    };
  });
  roles.push({
    id: 'decision',
    title: 'Modèle de décision',
    effective: 'hindsight · hs-decide-1-flash',
    fields: [
      { name: P + 'DECISION_MODEL_PROVIDER', label: 'Fournisseur', value: 'hindsight' },
      { name: P + 'DECISION_MODEL_MODEL', label: 'Modèle', value: 'hs-decide-1-flash' },
      {
        name: P + 'REFLECT_USE_DECISION_MODEL',
        label: 'Réponses : utiliser la décision',
        value: 'true',
      },
    ],
    models: [],
  });
  roles.push({
    id: 'reranker',
    title: 'Classement',
    effective: 'local · hindsight-ai/hs-rerank-1',
    fields: [
      { name: P + 'RERANKER_PROVIDER', label: 'Fournisseur', value: 'local' },
      { name: P + 'RERANKER_COHERE_MODEL', label: 'Modèle Cohere', value: 'rerank-v4.0-fast' },
      { name: P + 'RERANKER_COHERE_API_KEY', label: 'Clé Cohere', secret: true, configured: true },
      {
        name: P + 'RERANKER_LOCAL_MODEL',
        label: 'Modèle local',
        value: 'hindsight-ai/hs-rerank-1',
      },
      { name: P + 'RERANKER_HINDSIGHT_API_KEY', label: 'Clé Hindsight Inference', secret: true },
      { name: P + 'RERANKER_TEI_URL', label: 'URL TEI' },
      { name: P + 'RERANKER_LITELLM_MODEL', label: 'Modèle LiteLLM' },
      { name: P + 'RERANKER_LITELLM_API_KEY', label: 'Clé LiteLLM', secret: true },
      { name: P + 'RERANKER_LITELLM_API_BASE', label: 'URL LiteLLM' },
    ],
    models: [],
  });
  const decisionRole = roles.find((role) => role.id === 'decision')!;
  decisionRole.fields.push(
    { name: P + 'RECALL_DECISION_MODEL_PROVIDER', label: 'Recherche : fournisseur', value: '' },
    {
      name: P + 'RECALL_DECISION_MODEL_PRUNE',
      label: 'Recherche : écarter les faits inutiles',
      value: 'false',
    },
    {
      name: P + 'RECALL_DECISION_MODEL_DEDUP',
      label: 'Recherche : retirer les doublons',
      value: 'false',
    },
    {
      name: P + 'MENTAL_MODEL_DELTA_USE_DECISION_MODEL',
      label: 'Pages de connaissance : filtrage des nouveaux faits',
      value: 'true',
    },
    {
      name: P + 'MENTAL_MODEL_REFRESH_USE_DECISION_MODEL',
      label: 'Pages de connaissance : décision pendant la régénération',
      value: 'true',
    },
    { name: P + 'DECISION_MODEL_BASE_URL', label: 'URL de base', value: 'http://127.0.0.1:8766' },
    {
      name: P + 'DECISION_MODEL_MAX_REQUEST_TOKENS',
      label: 'Jetons max par requête',
      value: '7000',
    },
  );
  roles.push({
    id: 'query',
    title: 'Lecture des questions',
    effective: 'text2date',
    fields: [
      { name: P + 'QUERY_ANALYZER', label: 'Lecture des dates', value: null },
      { name: P + 'QUERY_ANALYZER_LANGUAGES', label: 'Langues de dateparser', value: null },
      {
        name: P + 'TEXT_SEARCH_EXTENSION_NATIVE_MAX_TERM_DOC_FREQ',
        label: 'Écarter les mots trop fréquents',
        value: null,
      },
    ],
    models: [],
  });
  roles.push({
    id: 'embeddings',
    title: 'Embeddings',
    effective: 'google · gemini-embedding-2',
    fields: [
      { name: P + 'EMBEDDINGS_PROVIDER', label: 'Fournisseur', value: 'google' },
      { name: P + 'EMBEDDINGS_GEMINI_MODEL', label: 'Modèle Gemini', value: 'gemini-embedding-2' },
      {
        name: P + 'EMBEDDINGS_GEMINI_API_KEY',
        label: 'Clé Gemini',
        secret: true,
        configured: true,
      },
      {
        name: P + 'EMBEDDINGS_GEMINI_OUTPUT_DIMENSIONALITY',
        label: 'Dimensions Gemini',
        value: '1536',
      },
      {
        name: P + 'EMBEDDINGS_OPENAI_MODEL',
        label: 'Modèle OpenAI',
        value: 'text-embedding-3-small',
      },
      { name: P + 'EMBEDDINGS_OPENAI_API_KEY', label: 'Clé OpenAI', secret: true },
      { name: P + 'EMBEDDINGS_HINDSIGHT_API_KEY', label: 'Clé Hindsight Inference', secret: true },
    ],
    models: [],
  });
  flags.forEach((name) => {
    values[P + name] = 'true';
  });
  const decisions = Object.fromEntries(
    ['reflect', 'consolidation', 'pages', 'pagesDelta', 'recall'].map((op) => [
      op,
      {
        provider: 'hindsight',
        model: 'hs-decide-1-flash',
        source: 'local',
        configured: op !== 'recall',
        enabled: op !== 'recall',
        uncertain: false,
        shared: true,
      },
    ]),
  );
  return {
    roles,
    providerChoices,
    modelsByProvider,
    modelWorkflow: {
      revision: 'example-0',
      values,
      dynamicNames: [],
      identities,
      decisions,
      embeddings: 'gemini-embedding-2 · 1536',
    },
  };
}

type DemoState = { saved: Row; pending?: Row; revision: number };
const states = new WeakMap<Row, DemoState>();
const LOCAL_DECISION = 'http://127.0.0.1:8766';
const LOCAL_RERANKER = 'hindsight-ai/hs-rerank-1';
function modelSnapshot(server: Row): Row {
  return structuredClone({
    roles: server.roles,
    modelWorkflow: server.modelWorkflow,
    decision: server.hindsightModels?.decision,
    reranker: server.hindsightModels?.reranker,
  });
}
function restoreSnapshot(server: Row, snapshot: Row) {
  const saved = structuredClone(snapshot);
  server.roles = saved.roles;
  server.modelWorkflow = saved.modelWorkflow;
  if (server.hindsightModels) {
    server.hindsightModels.decision = saved.decision;
    server.hindsightModels.reranker = saved.reranker;
  }
}
/** Valeur d'une variable du brouillon de démonstration (null : non définie). */
function valueOf(server: Row, name: string): string | null {
  for (const role of server.roles)
    for (const field of role.fields) if (field.name === name) return field.value || null;
  return server.modelWorkflow.values[name] ?? null;
}
function setVariable(server: Row, name: string, value: string | null) {
  const w = server.modelWorkflow;
  if (!value) delete w.values[name];
  else w.values[name] = value;
  for (const role of server.roles)
    for (const field of role.fields)
      if (field.name === name) {
        field.value = value || null;
        const identity = w.identities[role.id];
        if (identity && name.endsWith('_MODEL')) identity.model = value || 'gpt-6-luna';
        if (identity && name.endsWith('_PROVIDER')) identity.provider = value || 'openai-codex';
        if (identity) role.effective = `${identity.provider} · ${identity.model}`;
        else if (role.id === 'reranker' || role.id === 'decision') {
          const provider = valueOf(
            server,
            P + (role.id === 'reranker' ? 'RERANKER_PROVIDER' : 'DECISION_MODEL_PROVIDER'),
          );
          const model =
            role.id === 'decision'
              ? 'hs-decide-1-flash'
              : provider === 'local'
                ? valueOf(server, P + 'RERANKER_LOCAL_MODEL')
                : provider === 'cohere'
                  ? valueOf(server, P + 'RERANKER_COHERE_MODEL')
                  : provider === 'hindsight'
                    ? 'hs-rerank-1'
                    : '';
          role.effective = provider ? [provider, model].filter(Boolean).join(' · ') : 'none';
        } else if (role.id === 'query')
          role.effective = valueOf(server, P + 'QUERY_ANALYZER') || 'text2date';
      }
}
/** Comme le cœur Swift : où tournent la décision et le classement, déduit du brouillon. */
function sources(server: Row) {
  const provider = (valueOf(server, P + 'DECISION_MODEL_PROVIDER') || '').toLowerCase();
  const url = valueOf(server, P + 'DECISION_MODEL_BASE_URL') || '';
  server.hindsightModels.decision =
    !provider || provider === 'none'
      ? 'off'
      : provider !== 'hindsight'
        ? 'other'
        : url === LOCAL_DECISION
          ? 'local'
          : url
            ? 'other'
            : 'cloud';
  const reranker = (valueOf(server, P + 'RERANKER_PROVIDER') || '').toLowerCase();
  server.hindsightModels.reranker =
    reranker === 'hindsight'
      ? 'cloud'
      : reranker === 'local' && valueOf(server, P + 'RERANKER_LOCAL_MODEL') === LOCAL_RERANKER
        ? 'local'
        : 'other';
}
/** Ce que la barre d'enregistrement résume : les variables changées depuis l'enregistrement, dans l'ordre de la page. */
function markChanges(server: Row, saved: Row) {
  const before = new Map<string, string | null>(Object.entries(saved.modelWorkflow.values));
  for (const role of saved.roles)
    for (const field of role.fields) before.set(field.name, field.value || null);
  const changes: Row[] = [];
  const add = (name: string, role: string | null, label: string, after: string | null) => {
    const old = before.get(name) ?? null;
    if ((after || null) === old || changes.some((c) => c.name === name)) return false;
    changes.push({ name, role, label, before: old, after: after || null });
    return true;
  };
  for (const role of server.roles)
    for (const field of role.fields)
      field.changed =
        add(field.name, role.title, field.label, field.value) ||
        changes.some((c) => c.name === field.name);
  // Interrupteurs du schéma que la page ne montre pas dans un rôle : la variable elle-même.
  const names = new Set([
    ...Object.keys(saved.modelWorkflow.values),
    ...Object.keys(server.modelWorkflow.values),
  ]);
  for (const name of names) add(name, null, name, server.modelWorkflow.values[name] ?? null);
  server.changes = changes;
  server.hasChanges = changes.length > 0;
}
export function changeModelWorkflowDemo(server: Row, command: string, args: Row): boolean {
  if (
    ![
      'server.models.prepare',
      'server.decision',
      'server.reranker',
      'server.field',
      'server.provider',
      'server.speed',
      'server.revert',
      'server.save',
      'confirm',
    ].includes(command)
  )
    return false;
  if (command === 'confirm' && args.id !== 'example-model-save') return false;
  let state = states.get(server);
  if (!state) {
    state = { saved: modelSnapshot(server), revision: 0 };
    states.set(server, state);
  }
  if (command === 'server.revert') {
    restoreSnapshot(server, state.saved);
    state.pending = undefined;
    server.hasChanges = false;
    markChanges(server, state.saved);
    return true;
  }
  if (command === 'server.save') {
    state.pending = modelSnapshot(server);
    return true;
  }
  if (command === 'confirm') {
    if (!state.pending) throw new Error('Cette confirmation a expiré.');
    state.saved = state.pending;
    state.pending = undefined;
    restoreSnapshot(server, state.saved);
    server.hasChanges = false;
    markChanges(server, state.saved);
    server.needsRestart = true;
    return true;
  }
  const w = server.modelWorkflow;
  if (command === 'server.models.prepare') {
    if (args.revision !== w.revision) throw new Error('Brouillon de démonstration périmé.');
    for (const [name, value] of Object.entries(args.changes))
      setVariable(server, name, value as string);
  } else if (command === 'server.speed') {
    if (args.revision !== w.revision) throw new Error('Brouillon de démonstration périmé.');
    const role = server.roles.find((item: Row) => item.id === args.role);
    const field = role.fields.find((item: Row) => item.name.endsWith('_EXTRA_BODY'));
    setVariable(server, field.name, args.value);
  } else if (command === 'server.provider') {
    const role = server.roles.find((item: Row) => item.id === args.role);
    const field = role.fields.find((item: Row) => item.name.endsWith('_PROVIDER'));
    setVariable(server, field.name, args.provider);
  } else if (command === 'server.field') {
    setVariable(server, args.name, args.value);
  } else if (command === 'server.decision') {
    const off = args.source === 'off';
    setVariable(server, P + 'DECISION_MODEL_PROVIDER', off ? null : 'hindsight');
    setVariable(
      server,
      P + 'DECISION_MODEL_BASE_URL',
      args.source === 'local' ? LOCAL_DECISION : null,
    );
  } else {
    setVariable(server, P + 'RERANKER_PROVIDER', args.source === 'cloud' ? 'hindsight' : 'local');
    if (args.source === 'local') setVariable(server, P + 'RERANKER_LOCAL_MODEL', LOCAL_RERANKER);
  }
  sources(server);
  const global = server.hindsightModels.decision !== 'off';
  const enabled = (name: string) => w.values[P + name] !== 'false';
  const flagOf: Row = {
    pages: 'MENTAL_MODEL_REFRESH_USE_DECISION_MODEL',
    pagesDelta: 'MENTAL_MODEL_DELTA_USE_DECISION_MODEL',
  };
  for (const op of ['reflect', 'consolidation', 'pages', 'pagesDelta', 'recall']) {
    const d = w.decisions[op];
    d.source = server.hindsightModels.decision;
    d.configured =
      global && (op !== 'recall' || w.values[P + 'RECALL_DECISION_MODEL_PROVIDER'] === 'hindsight');
    d.enabled =
      d.configured &&
      (op === 'recall' || enabled(flagOf[op] || op.toUpperCase() + '_USE_DECISION_MODEL'));
  }
  w.revision = 'example-' + ++state.revision;
  server.hasChanges = true;
  markChanges(server, state.saved);
  return true;
}
