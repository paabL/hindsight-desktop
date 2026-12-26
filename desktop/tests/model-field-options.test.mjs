import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accountSwitchNote,
  modelOptions,
  providerOptions,
  chooseProvider,
  visibleRoleFields,
  serviceModelField,
  isBooleanField,
  isEffortField,
  effortOptions,
  effortLabel,
  decisionProviderValue,
  localDecisionURL,
} from '../src/model-field-options.ts';

const role = (id, provider, model, fallback) => ({
  id,
  fallback,
  isModelRole: true,
  fields: [
    { name: `${id}_PROVIDER`, value: provider },
    { name: `${id}_MODEL`, value: model },
  ],
});

test('Google embeddings use the Gemini fields, without filtering generic model roles', () => {
  const fields = [
    { name: 'HINDSIGHT_API_EMBEDDINGS_PROVIDER', value: 'google' },
    { name: 'HINDSIGHT_API_EMBEDDINGS_GEMINI_MODEL', value: 'gemini-embedding-2' },
    { name: 'HINDSIGHT_API_EMBEDDINGS_GEMINI_API_KEY' },
    { name: 'HINDSIGHT_API_EMBEDDINGS_OPENAI_MODEL' },
  ];
  assert.deepEqual(visibleRoleFields({ id: 'embeddings', fields }, {}), fields.slice(0, 3));
  const reflect = role('reflect', 'claude-code', 'my-claude');
  assert.deepEqual(visibleRoleFields(reflect, {}), reflect.fields);
});
const choice = (id) => ({ id, title: id });

test('decision menus distinguish local, Cloud and custom endpoints using the staged URL', () => {
  const decision = {
    fields: [
      { name: 'HINDSIGHT_API_DECISION_MODEL_PROVIDER', value: 'hindsight' },
      { name: 'HINDSIGHT_API_DECISION_MODEL_BASE_URL', value: localDecisionURL },
    ],
  };
  assert.equal(decisionProviderValue(decision, {}), '__hindsight_local__');
  assert.equal(
    decisionProviderValue(decision, { HINDSIGHT_API_DECISION_MODEL_BASE_URL: '' }),
    'hindsight',
  );
  // Hindsight AI address (server 1.3.1+), the Vectorize one kept by older scripts, and a trailing slash.
  for (const url of [
    'https://inference.hindsight.ai',
    'https://inference.hindsight.vectorize.io',
    'https://inference.hindsight.ai/',
  ]) {
    assert.equal(
      decisionProviderValue(decision, { HINDSIGHT_API_DECISION_MODEL_BASE_URL: url }),
      'hindsight',
      url,
    );
  }
  assert.equal(
    decisionProviderValue(decision, {
      HINDSIGHT_API_DECISION_MODEL_BASE_URL: 'https://decision.fixture.invalid',
    }),
    '__hindsight_custom__',
  );
  assert.equal(
    decisionProviderValue(decision, {
      HINDSIGHT_API_DECISION_MODEL_BASE_URL: 'https://inference.hindsight.ai.evil.test',
    }),
    '__hindsight_custom__',
  );
  assert.equal(
    decisionProviderValue(decision, { HINDSIGHT_API_DECISION_MODEL_PROVIDER: 'none' }),
    'none',
  );
  assert.equal(decision.fields[1].value, localDecisionURL, 'the source snapshot is immutable');
});

test('decision toggles are booleans even though their variable name ends in MODEL', () => {
  for (const name of [
    'HINDSIGHT_API_REFLECT_USE_DECISION_MODEL',
    'HINDSIGHT_API_RECALL_DECISION_MODEL_PRUNE',
    'HINDSIGHT_API_AUDIT_LOG_ENABLED',
  ])
    assert.ok(isBooleanField({ name }));
  assert.ok(!isBooleanField({ name: 'HINDSIGHT_API_DECISION_MODEL_MODEL' }));
  assert.ok(!isBooleanField({ name: 'HINDSIGHT_API_RERANKER_COHERE_MODEL' }));
});

test('service model fields use the selected provider, including Google reranking', () => {
  const fields = ['PROVIDER', 'GEMINI_MODEL', 'GOOGLE_MODEL'].map((suffix) => ({
    name: 'HINDSIGHT_API_RERANKER_' + suffix,
    value: suffix === 'PROVIDER' ? 'google' : 'saved',
  }));
  assert.equal(serviceModelField({ id: 'reranker', fields }).name, fields[2].name);
  assert.equal(
    serviceModelField({ id: 'reranker', fields }, { [fields[0].name]: 'hindsight' }),
    undefined,
  );
});

test('draft models remain selectable but never cross providers', () => {
  const reflect = role('reflect', 'claude-code', 'saved-claude');
  const data = { modelsByProvider: { 'openai-codex': [choice('gpt-model')] } };
  assert.ok(
    modelOptions(reflect, reflect.fields[1], { reflect_MODEL: 'typed-model' }, data).some(
      (m) => m.id === 'typed-model',
    ),
  );
  const draft = chooseProvider(
    reflect,
    reflect.fields[0],
    'openai-codex',
    { reflect_MODEL: 'typed-model' },
    data,
  );
  assert.equal(draft.reflect_MODEL, 'gpt-model');
  const emptyCatalog = chooseProvider(reflect, reflect.fields[0], 'custom-proxy', draft, data);
  assert.equal(emptyCatalog.reflect_MODEL, '');
});

test('service provider menus use server names and operation-specific support', () => {
  const embeddings = { id: 'embeddings', fields: [] };
  const options = providerOptions(embeddings, {}, {}).map((p) => p.id);
  assert.ok(options.includes('google'));
  assert.ok(!options.includes('gemini'));
  const decision = {
    id: 'decision',
    fields: [
      { name: 'HINDSIGHT_API_DECISION_MODEL_PROVIDER', value: 'openai' },
      { name: 'HINDSIGHT_API_REFLECT_DECISION_MODEL_PROVIDER', value: '' },
    ],
  };
  const data = { roles: [decision] };
  assert.deepEqual(
    providerOptions(decision, decision.fields[1], data).map((p) => p.id),
    ['none', 'hindsight', 'typesafe'],
  );
  decision.fields[1].value = 'openai';
  assert.ok(
    providerOptions(decision, decision.fields[1], data).some((p) => p.id === 'openai'),
    'preserve existing unsupported values for inspection',
  );
});

test('sign-in folders follow the selected LLM provider', () => {
  const llm = role('default', 'openai-codex', 'gpt-model');
  llm.fields.push(
    { name: 'HINDSIGHT_API_LLM_CODEX_HOME' },
    { name: 'HINDSIGHT_API_LLM_CHATGPT_HOME' },
  );
  const names = (provider) =>
    visibleRoleFields(llm, { default_PROVIDER: provider }).map((f) => f.name);
  assert.ok(names('openai-codex').includes('HINDSIGHT_API_LLM_CODEX_HOME'));
  assert.ok(!names('openai-codex').includes('HINDSIGHT_API_LLM_CHATGPT_HOME'));
  assert.ok(names('chatgpt').includes('HINDSIGHT_API_LLM_CHATGPT_HOME'));
  assert.ok(!names('anthropic').some((name) => name.endsWith('_HOME')));
});

test('service fields follow the draft provider and preserve inactive configuration', () => {
  for (const id of ['reranker', 'embeddings']) {
    const prefix = `HINDSIGHT_API_${id.toUpperCase()}_`;
    const fields = [
      'PROVIDER',
      'COHERE_MODEL',
      'COHERE_API_KEY',
      'LOCAL_MODEL',
      'HINDSIGHT_API_KEY',
    ].map((suffix) => ({
      name: prefix + suffix,
      value: suffix === 'PROVIDER' ? 'cohere' : 'saved',
    }));
    const service = { id, fields };
    const names = (draft) =>
      visibleRoleFields(service, draft).map((f) => f.name.slice(prefix.length));
    assert.deepEqual(names({}), ['PROVIDER', 'COHERE_MODEL', 'COHERE_API_KEY']);
    const draft = chooseProvider(service, fields[0], 'hindsight', {}, {});
    assert.deepEqual(names(draft), ['PROVIDER', 'HINDSIGHT_API_KEY']);
    assert.deepEqual(names({ [prefix + 'PROVIDER']: 'local' }), ['PROVIDER', 'LOCAL_MODEL']);
    assert.deepEqual(names({ [prefix + 'PROVIDER']: '' }), ['PROVIDER', 'LOCAL_MODEL']);
    assert.deepEqual(names({ [prefix + 'PROVIDER']: 'tei' }), ['PROVIDER']);
    assert.deepEqual(draft, { [prefix + 'PROVIDER']: 'hindsight' });
    assert.equal(fields[1].value, 'saved');
  }
});

test('provider selection replaces the former model and preserves configured custom choices', () => {
  const reflect = role('reflect', 'claude-code', 'my-claude');
  const custom = role('retain', 'custom-proxy', 'custom-model');
  const data = {
    roles: [reflect, custom],
    providerChoices: [{ id: 'openai-codex', title: 'ChatGPT / Codex' }],
    modelsByProvider: {
      'openai-codex': [choice('gpt-model')],
      'custom-proxy': [choice('custom-model')],
    },
  };
  assert.ok(providerOptions(reflect, reflect.fields[0], data).some((c) => c.id === 'custom-proxy'));
  const draft = chooseProvider(reflect, reflect.fields[0], 'openai-codex', {}, data);
  assert.equal(draft.reflect_MODEL, 'gpt-model');
  assert.deepEqual(
    modelOptions(reflect, reflect.fields[1], draft, data).map((c) => c.id),
    ['gpt-model'],
  );
  const customDraft = chooseProvider(reflect, reflect.fields[0], 'custom-proxy', draft, data);
  assert.equal(customDraft.reflect_MODEL, 'custom-model');
  assert.equal(
    reflect.fields[1].value,
    'my-claude',
    'local editing does not modify saved metadata',
  );
});

test('inherited provider resolves through pages, reflect and default without touching other fields', () => {
  const primary = role('default', 'openai-codex', 'gpt-model');
  const reflect = role('reflect', null, null, 'default');
  const pages = role('mental_model', null, null, 'reflect');
  const data = {
    roles: [primary, reflect, pages],
    modelsByProvider: { 'openai-codex': [choice('gpt-model')] },
  };
  assert.deepEqual(
    modelOptions(pages, pages.fields[1], {}, data).map((c) => c.id),
    ['gpt-model'],
  );
  const draft = chooseProvider(pages, pages.fields[0], '', { API_KEY: 'unchanged' }, data);
  assert.deepEqual(draft, {
    API_KEY: 'unchanged',
    mental_model_PROVIDER: '',
    mental_model_MODEL: '',
  });
});

test('reasoning effort offers the levels of the role provider, inherited or staged', () => {
  const withEffort = (r, value) => {
    r.fields.push({ name: `${r.id}_REASONING_EFFORT`, value });
    return r;
  };
  const primary = withEffort(role('default', 'claude-code', 'haiku'), '');
  const consolidation = withEffort(role('consolidation', null, null, 'default'), 'low');
  const data = { roles: [primary, consolidation] };
  const ids = (r, draft = {}) => effortOptions(r, r.fields[2], draft, data).map((o) => o.id);
  const claude = ['low', 'medium', 'high', 'xhigh', 'max'];
  assert.deepEqual(ids(primary), claude);
  // Sans fournisseur propre, la consolidation suit le LLM par défaut.
  assert.deepEqual(ids(consolidation), claude);
  // Le fournisseur choisi dans le brouillon change les niveaux tout de suite.
  assert.deepEqual(ids(consolidation, { consolidation_PROVIDER: 'openai' }), [
    'none',
    'minimal',
    'low',
    'medium',
    'high',
    'xhigh',
  ]);
  assert.deepEqual(ids(consolidation, { consolidation_PROVIDER: 'ollama' }), [
    'low',
    'medium',
    'high',
  ]);
  // Une valeur hors liste, enregistrée ou saisie, reste visible pour être vue ou retirée.
  consolidation.fields[2].value = 'max';
  assert.equal(ids(consolidation, { consolidation_PROVIDER: 'openai' }).at(-1), 'max');
  assert.ok(ids(primary, { default_REASONING_EFFORT: 'turbo' }).includes('turbo'));
  assert.ok(isEffortField(consolidation.fields[2]));
  assert.ok(!isEffortField(consolidation.fields[1]));
  assert.equal(effortLabel('turbo'), 'turbo');
  for (const level of claude) assert.notEqual(effortLabel(level), level);
});

test('clearing the global provider does not reuse its former identity or model catalog', () => {
  const primary = role('default', 'claude-code', 'saved-claude');
  primary.models = [choice('saved-claude')];
  const data = { modelWorkflow: { identities: { default: { provider: 'claude-code' } } } };
  const draft = chooseProvider(primary, primary.fields[0], '', {}, data);
  assert.equal(draft.default_MODEL, '');
  assert.deepEqual(modelOptions(primary, primary.fields[1], draft, data), []);
});

test('Antigravity uses session authentication and model variants only for text roles', () => {
  const fields = ['API_KEY', 'BASE_URL', 'REASONING_EFFORT', 'EXTRA_BODY'].map((suffix) => ({
    name: 'reflect_' + suffix,
    configured: true,
  }));
  const answer = role('reflect', 'openai-codex', 'test');
  answer.fields.push(...fields);
  const id = 'gemini-4-hydrogen-high';
  const data = {
    providerChoices: [choice('antigravity')],
    modelsByProvider: { antigravity: [choice(id)] },
  };
  const draft = chooseProvider(
    answer,
    answer.fields[0],
    'antigravity',
    { reflect_API_KEY: 'fixture', reflect_REASONING_EFFORT: 'low', reflect_EXTRA_BODY: 'Fast' },
    data,
  );
  assert.deepEqual(draft, { reflect_PROVIDER: 'antigravity', reflect_MODEL: id });
  assert.deepEqual(visibleRoleFields(answer, draft, data), answer.fields.slice(0, 2));
  assert.ok(accountSwitchNote(answer, draft, data).includes('antigravity'));
  const vision = role('vlm', 'gemini', 'vision');
  assert.ok(!providerOptions(vision, vision.fields[0], data).some((p) => p.id === 'antigravity'));
});

test('provider menus keep the server order, then configured values, without duplicates', () => {
  const reflect = role('reflect', 'ollama', 'gemma');
  const retain = role('retain', 'custom-proxy', 'my-model');
  const data = {
    roles: [reflect, retain],
    providerChoices: [
      { id: 'claude-code', title: 'Claude Code' },
      { id: 'openai-codex', title: 'ChatGPT / Codex (ce Mac)' },
      { id: 'antigravity', title: 'Antigravity' },
    ],
  };
  // L'ordre du catalogue serveur ouvre le menu ; les valeurs déjà configurées (y compris
  // celle du champ) suivent, dédupliquées : aucun identifiant n'est perdu ni réordonné.
  assert.deepEqual(
    providerOptions(reflect, reflect.fields[0], data).map((p) => p.id),
    ['claude-code', 'openai-codex', 'antigravity', 'ollama', 'custom-proxy'],
  );
});

test('Gemini and extended answer decisions depend on server 1.3.3', () => {
  const field = { name: 'HINDSIGHT_API_REFLECT_DECISION_MODEL_PROVIDER', value: '' };
  const ids = (serverIs133) =>
    providerOptions({ id: 'decision' }, field, { serverIs133 }).map((o) => o.id);
  assert.deepEqual(ids(false), ['none', 'hindsight', 'typesafe']);
  for (const provider of ['gemini', 'cloudflare', 'openai'])
    assert.ok(ids(true).includes(provider));
});
