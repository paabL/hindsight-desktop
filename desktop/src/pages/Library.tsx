import { useBulkSelection } from '../components/BulkSelection';
import { getLocale, useI18n } from '../i18n';
import { translate as tr } from '../i18n-core';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CircleHelp,
  Clock3,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  Trash2,
  WandSparkles,
} from 'lucide-react';
import type { PageProps, Request, Row } from '../types';
import {
  Badge,
  Button,
  CardHeader,
  Empty,
  ErrorNotice,
  IconButton,
  Loading,
  Markdown,
  Modal,
  PageHeader,
  Tabs,
  date,
  number,
} from '../ui';
import { normalize, viewLabel } from '../navigation';
import { nativeSystemMessage } from '../native-messages';
import { OBSERVATION_SCOPES, isListedScope } from '../observation-scopes';
import { factTypeLabel, factTypePluralLabel } from '../fact-types';
import DocumentContent from './DocumentContent';
import KnowledgeBatch from '../components/KnowledgeBatch';

/** Événements de l’historique d’un document (`kind` du serveur), avec les mots de l’app. */
const documentEvents: Record<string, [string, string]> = {
  retain: ['Envoi', 'Upload'],
  append: ['Texte ajouté', 'Text appended'],
  reprocess: ['Retraitement', 'Reprocessing'],
  retag: ['Étiquettes modifiées', 'Tags changed'],
  fact_edited: ['Fait corrigé', 'Fact corrected'],
  fact_invalidated: ['Fait invalidé', 'Fact invalidated'],
  fact_restored: ['Fait rétabli', 'Fact restored'],
  fact_deleted: ['Fait supprimé', 'Fact deleted'],
  observations_cleared: ['Observations effacées', 'Observations cleared'],
  consolidation: ['Consolidation', 'Consolidation'],
};
function documentEventTitle(kind: unknown) {
  const label = documentEvents[String(kind)];
  return label ? tr(label[0], label[1]) : String(kind || tr('Événement', 'Event'));
}
/** « +12 faits · 3 observations créées » : ce que l’événement a changé, sans le JSON. */
function documentEventSummary(event: Row) {
  const parts: string[] = [];
  const n = (value: unknown) => Number(value) || 0;
  const plural = (count: number) => (count > 1 ? 's' : '');
  if (n(event.facts_added))
    parts.push(
      tr(
        `+${number(n(event.facts_added))} fait${plural(n(event.facts_added))}`,
        `+${number(n(event.facts_added))} fact${plural(n(event.facts_added))}`,
      ),
    );
  if (n(event.facts_removed))
    parts.push(
      tr(
        `−${number(n(event.facts_removed))} fait${plural(n(event.facts_removed))}`,
        `−${number(n(event.facts_removed))} fact${plural(n(event.facts_removed))}`,
      ),
    );
  for (const [key, fr, en] of [
    ['observations_created', 'créée', 'created'],
    ['observations_updated', 'mise à jour', 'updated'],
    ['observations_removed', 'retirée', 'removed'],
  ]) {
    const count = n(event[key]?.count);
    if (count)
      parts.push(
        tr(
          `${number(count)} observation${plural(count)} ${count > 1 && fr !== 'mise à jour' ? fr + 's' : count > 1 ? 'mises à jour' : fr}`,
          `${number(count)} observation${plural(count)} ${en}`,
        ),
      );
  }
  return parts.join(' · ');
}

/** Une seule ouverture en cours par vue. Un document indisponible laisse la liste à l’écran. */
export function useDocumentReader(run: Request, busy: boolean, notify: PageProps['notify']) {
  const [document, setDocument] = useState<Row>();
  const sequence = useRef(0);
  useEffect(
    () => () => {
      sequence.current++;
    },
    [],
  );
  async function openSource(id: string) {
    const current = ++sequence.current;
    const result = await run('document.open', { id });
    if (current !== sequence.current) return;
    if (result?.document && !result.error) setDocument(result);
    else
      notify(
        result?.error
          ? nativeSystemMessage(result.error)
          : tr(
              'Impossible d’ouvrir le document source.',
              'The source document could not be opened.',
            ),
      );
  }
  const reader = document && (
    <DocumentReader
      reader={document}
      run={run}
      busy={busy}
      onClose={() => setDocument(undefined)}
    />
  );
  return { reader, openSource };
}

export function DocumentReader({
  reader: opened,
  run,
  onClose,
  busy,
}: {
  reader: Row;
  run: Request;
  onClose: () => void;
  busy: boolean;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState('text');
  // Lecteur affiché : celui reçu à l'ouverture, puis relu après chaque action (étiquettes, portée,
  // retraitement) pour ne jamais garder des faits ou des étiquettes que le serveur n'a plus.
  const [reader, setCurrent] = useState<Row>(opened);
  useEffect(() => setCurrent(opened), [opened]);
  const document = reader.document || {};
  const savedTags = (document.tags || []).join(', ');
  const [tags, setTags] = useState<string>(savedTags);
  useEffect(() => setTags(savedTags), [savedTags]);
  const [find, setFind] = useState('');
  const [acting, setActing] = useState(false);
  const facts: Row[] = reader.facts || [];
  const factsTotal = Math.max(Number(reader.factsTotal) || 0, facts.length);
  // Une action du lecteur passe par une confirmation. Une suppression confirmée ferme le lecteur côté
  // moteur : la fenêtre se ferme avec lui ; toute autre issue (faite, refusée, annulée) relit le document.
  useEffect(() => {
    if (!acting || busy) return;
    let active = true;
    void run('document.status', { id: document.id, polling: true }).then(async (status) => {
      if (!active || typeof status?.open !== 'boolean') return;
      if (!status.open) return onClose();
      if (status.confirming) return;
      setActing(false);
      const fresh = await run('document.open', { id: document.id });
      if (active && fresh && !fresh.error && fresh.document?.id === document.id) setCurrent(fresh);
    });
    return () => {
      active = false;
    };
  }, [acting, busy]);
  function act(command: string, args: Row) {
    setActing(true);
    void run(command, { id: document.id, ...args });
  }
  return (
    <Modal
      title={document.document_metadata?.title || document.id || 'Document'}
      subtitle={t(
        'Document en mémoire · provenance conservée',
        'Stored document · source preserved',
      )}
      onClose={() => {
        void run('document.close');
        onClose();
      }}
      wide
    >
      <div className="reader-meta">
        <Badge tone="sage">{t('En mémoire', 'In memory')}</Badge>
        <span>{date(document.updated_at || document.created_at, true)}</span>
        <span>
          {number(facts.length)}
          {factsTotal > facts.length ? ` ${t('sur', 'of')} ${number(factsTotal)}` : ''}{' '}
          {t('faits affichés', 'facts shown')}
        </span>
      </div>
      <ErrorNotice message={reader.error && nativeSystemMessage(reader.error)} />
      {reader.note && <div className="notice">{nativeSystemMessage(reader.note)}</div>}
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: 'text', label: 'Document' },
          { id: 'facts', label: t('Faits', 'Facts'), count: factsTotal },
          { id: 'history', label: t('Historique', 'History') },
          { id: 'manage', label: t('Gérer', 'Manage') },
        ]}
      />
      {tab === 'text' && (
        <div className="reader-find input-with-icon">
          <Search size={15} />
          <input
            value={find}
            onChange={(e) => setFind(e.target.value)}
            placeholder={t('Rechercher dans le document…', 'Search this document…')}
            aria-label={t('Rechercher dans le document', 'Search this document')}
          />
        </div>
      )}
      {tab === 'text' &&
        (reader.text ? (
          <DocumentContent reader={reader} run={run} find={find} />
        ) : (
          !reader.error && (
            <Empty
              title={t('Texte non conservé', 'Text not stored')}
              description={t(
                'Cette banque ne contient que les faits extraits du document.',
                'This bank only contains facts extracted from the document.',
              )}
            />
          )
        ))}
      {tab === 'facts' && (
        <>
          <ErrorNotice message={reader.factsError && nativeSystemMessage(reader.factsError)} />
          {facts.length ? (
            <div className="fact-list">
              {facts.map((fact: Row) => (
                <article className="fact-card" key={fact.id}>
                  <Badge>{factTypeLabel(fact.fact_type)}</Badge>
                  <p>{fact.text}</p>
                </article>
              ))}
            </div>
          ) : (
            !reader.factsError &&
            !reader.error && (
              <Empty
                title={t('Aucun fait extrait', 'No extracted facts')}
                description={t(
                  'Aucun fait de la mémoire ne provient de ce document.',
                  'No fact in memory comes from this document.',
                )}
              />
            )
          )}
        </>
      )}
      {tab === 'history' &&
        (reader.history?.length ? (
          <div className="activity-list">
            {reader.history.map((event: Row, i: number) => (
              <div key={event.id || i}>
                <Clock3 size={16} />
                <div>
                  <strong>{documentEventTitle(event.kind)}</strong>
                  <p>
                    {date(event.created_at || event.timestamp, true)}
                    {documentEventSummary(event) && ` · ${documentEventSummary(event)}`}
                  </p>
                  <details>
                    <summary>{t('Détail', 'Details')}</summary>
                    <pre>{JSON.stringify(event, null, 2)}</pre>
                  </details>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty
            icon={Clock3}
            title={t('Aucun historique disponible', 'No history available')}
            description={t(
              'L’historique nécessite un serveur compatible et des événements enregistrés.',
              'History requires a compatible server and recorded events.',
            )}
          />
        ))}
      {tab === 'manage' && (
        <div className="form-stack">
          <label>
            {' '}
            {t('Étiquettes', 'Tags')}
            <input
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder={t('projet:horizon, architecture', 'project:horizon, architecture')}
            />
          </label>
          <Button
            icon={Tag}
            disabled={busy}
            onClick={() =>
              act('document.tags', {
                tags: tags
                  .split(',')
                  .map((t) => t.trim())
                  .filter(Boolean),
              })
            }
          >
            {' '}
            {t('Enregistrer les étiquettes', 'Save tags')}
          </Button>
          {/* La portée n'agit que si la banque crée des observations, et ne change qu'avec un serveur 1.1.0. */}
          {reader.scopeEditable !== false && reader.observations !== false && (
            <label>
              {t('Portée des observations', 'Observation scope')}
              <select
                value={isListedScope(reader.scopeMode) ? reader.scopeMode : ''}
                disabled={busy}
                onChange={(e) => {
                  if (e.target.value) act('document.scope', { scope: e.target.value });
                }}
              >
                {!isListedScope(reader.scopeMode) && (
                  <option value="" disabled>
                    {reader.scope ? nativeSystemMessage(reader.scope) : t('Inconnue', 'Unknown')}
                  </option>
                )}
                {OBSERVATION_SCOPES.map((scope) => (
                  <option key={scope.value} value={scope.value}>
                    {t(scope.fr, scope.en)}
                  </option>
                ))}
              </select>
              <small>
                {t(
                  'Décide quels faits peuvent se fondre dans les mêmes observations. Les faits ne sont pas réextraits.',
                  'Decides which facts can merge into the same observations. Facts are not extracted again.',
                )}
              </small>
            </label>
          )}
          <div className="action-row">
            {/* Le serveur réextrait le texte original stocké : sans lui, le retraitement est impossible. */}
            {reader.canReprocess !== false && (
              <Button
                icon={RotateCcw}
                disabled={busy}
                title={t(
                  'Relance l’extraction des faits de ce document (appels LLM).',
                  'Runs fact extraction again for this document (LLM calls).',
                )}
                onClick={() => act('document.reprocess', {})}
              >
                {' '}
                {t('Retraiter le document', 'Reprocess document')}
              </Button>
            )}
            <Button
              icon={Trash2}
              kind="danger"
              disabled={busy}
              onClick={() => act('document.delete', {})}
            >
              {' '}
              {t('Supprimer', 'Delete')}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// Le serveur 1.3 emploie is_page. L'ancien nom reste en lecture pour les banques précédentes.
const isPage = (model: Row): boolean => model.is_page ?? model.is_knowledge_page ?? false;

export function Models({ data, run, busy, notify }: PageProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [model, setModel] = useState<Row | null>(null);
  const [create, setCreate] = useState<'page' | 'model' | null>(null);
  const [name, setName] = useState('');
  const [question, setQuestion] = useState('');
  // Nom et question modifiés depuis la page ouverte ; la fenêtre se referme quand la page relue les porte.
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftQuery, setDraftQuery] = useState('');
  const [submitted, setSubmitted] = useState<{ name: string; query: string } | null>(null);
  const allModels: Row[] | undefined = Array.isArray(data.models) ? data.models : undefined;
  const [kind, setKind] = useState('all');
  const needle = normalize(query);
  const filtered = !!needle || kind !== 'all';
  const models = (allModels ?? []).filter(
    (item) =>
      (kind === 'all' || (kind === 'pages') === isPage(item)) &&
      (!needle ||
        normalize([item.name, item.source_query, ...(item.tags || [])].join(' ')).includes(needle)),
  );
  const modelError = data.modelError ? nativeSystemMessage(data.modelError) : null;
  // Après une suppression confirmée, la liste rechargée ne contient plus l’élément ouvert.
  useEffect(() => {
    if (model && allModels && !modelError && !allModels.some((m) => m.id === model.id))
      setModel(null);
  }, [allModels, model, modelError]);
  async function open(id: string) {
    const result = await run('model.open', { id });
    if (result?.error) throw new Error(nativeSystemMessage(result.error));
    setModel(result.model);
    setEditing(false);
  }
  // Après une modification, le moteur relit la page ouverte : son nom et sa question à jour priment.
  const shown: Row | null =
    model && data.openModel?.id === model.id ? { ...model, ...data.openModel } : model;
  const currentQuery = (shown?.source_query || '').trim();
  // Une question vidée n'est pas une nouvelle question : elle ne s'enregistre pas.
  const queryEmptied = !draftQuery.trim() && !!currentQuery;
  const requery = !queryEmptied && draftQuery.trim() !== currentQuery;
  const changed = !!shown && (draftName.trim() !== shown.name || requery);
  function startEdit() {
    if (!shown) return;
    setDraftName(shown.name);
    setDraftQuery(shown.source_query || '');
    setSubmitted(null);
    setEditing(true);
  }
  useEffect(() => {
    if (
      submitted &&
      shown &&
      shown.name === submitted.name &&
      (shown.source_query || '').trim() === submitted.query
    ) {
      setEditing(false);
      setSubmitted(null);
    }
  }, [shown, submitted]);
  // Régénération en attente ou en cours : l'état prime sur « À régénérer ».
  const refreshing = new Set<string>(Array.isArray(data.refreshing) ? data.refreshing : []);
  if (data.refreshBatch?.currentID) refreshing.add(data.refreshBatch.currentID);
  const canRefresh = !data.batchRunning && allModels?.some((item) => !refreshing.has(item.id));
  const submissionErrors = new Map(Object.entries<string>(data.refreshSubmissionErrors || {}));
  const failedSubmissions = allModels?.filter((item) => submissionErrors.has(item.id)) || [];
  const refreshFailed = (m: Row) =>
    !!m.last_refresh_failed_at &&
    (!m.last_refreshed_at ||
      Date.parse(m.last_refresh_failed_at) > Date.parse(m.last_refreshed_at));
  return (
    <>
      <PageHeader
        title={viewLabel('models')}
        description={t(
          'Les pages suivent un sujet. Les modèles mentaux répondent à une question enregistrée.',
          'Pages track a topic. Mental models answer a saved question.',
        )}
        actions={
          <>
            <Button
              icon={WandSparkles}
              disabled={busy || !canRefresh || !!modelError || !!data.refreshBlocked}
              title={
                data.refreshBlocked
                  ? nativeSystemMessage(data.refreshBlocked)
                  : t(
                      'Régénérer les connaissances une par une dans toute la banque, même si un filtre est actif.',
                      'Regenerate all items in this bank one at a time, including those hidden by the filter.',
                    )
              }
              onClick={() => void run('model.refreshAll')}
            >
              {t('Tout régénérer', 'Regenerate all')}
            </Button>
            <Button
              kind="primary"
              icon={Plus}
              disabled={busy}
              onClick={() => setCreate(data.pagesAPI && kind !== 'models' ? 'page' : 'model')}
            >
              {data.pagesAPI ? t('Nouveau', 'New') : t('Nouveau modèle mental', 'New mental model')}
            </Button>
          </>
        }
      />
      <KnowledgeBatch data={data} run={run} busy={busy} />
      <div className="list-toolbar knowledge-toolbar">
        <div className="standalone-search input-with-icon">
          <Search size={17} />
          <input
            aria-label={t('Filtrer les connaissances', 'Filter knowledge')}
            placeholder={t('Nom, question ou étiquette…', 'Name, question or tag…')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          value={kind}
          aria-label={t('Type de contenu', 'Content type')}
          onChange={(event) => setKind(event.target.value)}
        >
          <option value="all">{t('Tous les types', 'All types')}</option>
          <option value="pages">Pages</option>
          <option value="models">{t('Modèles mentaux', 'Mental models')}</option>
        </select>
        {allModels && (
          <span className="toolbar-count" role="status">
            {filtered && models.length !== allModels.length
              ? t(
                  `${number(models.length)} sur ${number(allModels.length)}`,
                  `${number(models.length)} of ${number(allModels.length)}`,
                )
              : t(
                  `${number(allModels.length)} élément${allModels.length > 1 ? 's' : ''}`,
                  `${number(allModels.length)} item${allModels.length === 1 ? '' : 's'}`,
                )}
          </span>
        )}
      </div>
      <ErrorNotice message={modelError} />
      {failedSubmissions.length > 0 && (
        <ErrorNotice
          message={t(
            `Envois à vérifier (${number(failedSubmissions.length)}). Ouvrez les fiches signalées pour vérifier et réessayer.`,
            `Unconfirmed submissions (${number(failedSubmissions.length)}). Open the marked items to check and retry.`,
          )}
        />
      )}
      {!allModels && !modelError ? (
        <Loading />
      ) : models.length ? (
        <div className="model-grid">
          {models.map((m) => (
            <button
              key={m.id}
              disabled={busy}
              className="model-card"
              onClick={() =>
                void open(m.id).catch((error: unknown) =>
                  notify(
                    error instanceof Error && error.message
                      ? error.message
                      : t('Impossible d’ouvrir cet élément.', 'This item could not be opened.'),
                  ),
                )
              }
            >
              <div className="model-card-top">
                <span className="model-kind">
                  {isPage(m)
                    ? t('Page de connaissance', 'Knowledge page')
                    : t('Modèle mental', 'Mental model')}
                </span>
                <Badge
                  tone={
                    refreshing.has(m.id)
                      ? 'blue'
                      : submissionErrors.has(m.id) || refreshFailed(m)
                        ? 'red'
                        : m.is_stale
                          ? 'amber'
                          : 'sage'
                  }
                >
                  {refreshing.has(m.id)
                    ? t('Régénération en cours', 'Regenerating')
                    : submissionErrors.has(m.id)
                      ? t('Envoi non confirmé', 'Submission unconfirmed')
                      : refreshFailed(m)
                        ? t('Échec de la génération', 'Generation failed')
                        : m.is_stale
                          ? t('À régénérer', 'Needs regenerating')
                          : m.last_refreshed_at
                            ? t('À jour', 'Up to date')
                            : t('Jamais générée', 'Never generated')}
                </Badge>
              </div>
              <h2>{m.name}</h2>
              <p>
                {m.source_query ||
                  t('Construite à partir des faits de la banque.', "Built from the bank's facts.")}
              </p>
              <div className="model-card-bottom">
                <span>
                  <Clock3 size={13} />
                  {/* Une connaissance jamais générée n'a pas de date de génération : on dit quand elle a été créée. */}
                  {m.last_refreshed_at
                    ? date(m.last_refreshed_at)
                    : `${t('Créée le', 'Created on')} ${date(m.created_at)}`}
                </span>
                <ArrowRight size={17} />
              </div>
            </button>
          ))}
        </div>
      ) : modelError ? null : (
        <Empty
          icon={BookOpen}
          title={
            filtered
              ? t('Aucun résultat', 'No results')
              : t('Aucune page ni modèle mental', 'No pages or mental models')
          }
          description={
            !filtered
              ? t(
                  'Créez un modèle mental pour suivre une question dans le temps.',
                  'Create a mental model to track a question over time.',
                )
              : undefined
          }
          action={
            filtered ? (
              <Button
                onClick={() => {
                  setQuery('');
                  setKind('all');
                }}
              >
                {t('Effacer les filtres', 'Clear filters')}
              </Button>
            ) : undefined
          }
        />
      )}
      {model && shown && (
        <Modal
          title={shown.name}
          subtitle={shown.source_query}
          wide
          onClose={() => {
            setModel(null);
            setEditing(false);
          }}
        >
          {submissionErrors.has(shown.id) && (
            <ErrorNotice message={nativeSystemMessage(submissionErrors.get(shown.id)!)} />
          )}
          <div className="reader-meta">
            <Badge>
              {isPage(shown)
                ? t('Page de connaissance', 'Knowledge page')
                : t('Modèle mental', 'Mental model')}
            </Badge>
            <span>
              {shown.last_refreshed_at
                ? `${t('Générée le', 'Generated on')} ${date(shown.last_refreshed_at, true)}`
                : t('Jamais générée', 'Never generated')}
            </span>
            {refreshFailed(shown) && (
              <Badge tone="red">
                {t('Échec de la dernière génération', 'Last generation failed')}
              </Badge>
            )}
            <div className="spacer" />
            {/* Pendant la modification, son formulaire porte la seule action principale. */}
            {!editing && (
              <>
                <Button
                  icon={WandSparkles}
                  disabled={busy || data.batchRunning || refreshing.has(shown.id)}
                  title={
                    refreshing.has(shown.id)
                      ? t(
                          'Une régénération est déjà en cours ou en file (Configuration de la banque › Opérations).',
                          'A regeneration is already running or queued (Bank Configuration › Operations).',
                        )
                      : t(
                          'Fait réécrire cette connaissance par le LLM à partir des faits actuels (appel LLM).',
                          'Has the LLM rewrite this knowledge item from the current facts (LLM call).',
                        )
                  }
                  onClick={() => void run('model.refresh', { id: shown.id })}
                >
                  {' '}
                  {refreshing.has(shown.id)
                    ? t('Régénération en cours', 'Regenerating')
                    : t('Régénérer', 'Regenerate')}
                </Button>
                <IconButton
                  icon={Pencil}
                  label={t('Modifier le nom et la question', 'Edit the name and question')}
                  disabled={busy}
                  onClick={startEdit}
                />
                <IconButton
                  icon={Trash2}
                  label={t('Supprimer cette connaissance', 'Delete this knowledge item')}
                  disabled={busy}
                  onClick={() => void run('model.delete', { id: shown.id })}
                />
              </>
            )}
          </div>
          {editing && (
            <form
              className="form-stack knowledge-edit"
              aria-label={t('Modifier le nom et la question', 'Edit the name and question')}
              onSubmit={(e) => {
                e.preventDefault();
                if (!changed || !draftName.trim() || queryEmptied) return;
                setSubmitted({ name: draftName.trim(), query: draftQuery.trim() });
                void run('model.update', { id: shown.id, name: draftName, query: draftQuery });
              }}
            >
              <label>
                {isPage(shown)
                  ? t('Nom de la page de connaissance', 'Knowledge page name')
                  : t('Nom du modèle mental', 'Mental model name')}
                <input required value={draftName} onChange={(e) => setDraftName(e.target.value)} />
              </label>
              <label>
                {t('La question à explorer', 'The question to explore')}
                <textarea
                  value={draftQuery}
                  onChange={(e) => setDraftQuery(e.target.value)}
                  rows={6}
                />
              </label>
              <p className="form-hint">
                {requery
                  ? t(
                      'Une nouvelle question régénère le contenu par le LLM. L’estimation sera présentée avant confirmation.',
                      'A new question has the LLM regenerate the content. An estimate will be shown before you confirm.',
                    )
                  : t(
                      'Changer le nom ne touche pas au contenu.',
                      'Changing the name leaves the content as it is.',
                    )}
              </p>
              <div className="modal-actions">
                <Button type="button" onClick={() => setEditing(false)}>
                  {t('Annuler', 'Cancel')}
                </Button>
                <Button
                  kind="primary"
                  icon={requery ? WandSparkles : Check}
                  disabled={busy || !changed || !draftName.trim() || queryEmptied}
                >
                  {requery
                    ? t('Enregistrer et régénérer', 'Save and regenerate')
                    : t('Enregistrer', 'Save')}
                </Button>
              </div>
            </form>
          )}
          {shown.content ? (
            <Markdown text={shown.content} />
          ) : (
            <Empty
              icon={Sparkles}
              title={t(
                'Ce contenu attend sa première génération',
                'This content has not been generated yet',
              )}
              description={t(
                'Utilisez « Régénérer » pour produire son contenu à partir de la mémoire.',
                'Use “Regenerate” to produce its content from memory.',
              )}
            />
          )}
        </Modal>
      )}
      {create && (
        <Modal
          title={
            create === 'page'
              ? t('Nouvelle page', 'New page')
              : t('Nouveau modèle mental', 'New mental model')
          }
          onClose={() => setCreate(null)}
        >
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (busy || !name.trim() || !question.trim()) return;
              void run(create === 'page' ? 'page.create' : 'model.create', {
                name: name.trim(),
                query: question.trim(),
              }).then((result) => {
                if (result?.confirmations?.length) setCreate(null);
              });
            }}
          >
            {data.pagesAPI && (
              <Tabs<'page' | 'model'>
                label={t('Type de contenu', 'Content type')}
                items={[
                  { id: 'page', label: 'Page' },
                  { id: 'model', label: t('Modèle mental', 'Mental model') },
                ]}
                value={create}
                onChange={setCreate}
              />
            )}
            <p className="form-hint">
              {create === 'page'
                ? t(
                    'La page est créée à la racine. Le serveur définit quand la mettre à jour.',
                    'The page is created at the root. The server sets its refresh schedule.',
                  )
                : t(
                    'Le modèle mental conserve une question et la réponse générée à partir de la banque.',
                    'A mental model saves a question and the answer generated from this bank.',
                  )}
            </p>
            <label>
              {create === 'page'
                ? t('Nom de la page', 'Page name')
                : t('Nom du modèle mental', 'Mental model name')}
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('Les décisions d’architecture', 'Architecture decisions')}
              />
            </label>
            <label>
              {' '}
              {t('La question à explorer', 'The question to explore')}
              <textarea
                required
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={t(
                  'Quelles décisions structurent le projet, et pourquoi ?',
                  'Which decisions shape the project, and why?',
                )}
                rows={4}
              />
            </label>
            <p className="form-hint">
              {' '}
              {t(
                'Vous confirmerez la génération avant tout appel au modèle.',
                'You’ll confirm generation before the model runs.',
              )}
            </p>
            <div className="modal-actions">
              <Button onClick={() => setCreate(null)} type="button">
                {' '}
                {t('Annuler', 'Cancel')}
              </Button>
              <Button
                kind="primary"
                icon={Sparkles}
                disabled={!name.trim() || !question.trim() || busy}
              >
                {' '}
                {t('Continuer', 'Continue')}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

/** Réponse en cours : la question, le temps écoulé et l’annulation, à la place de la réponse attendue. */
function AnswerPending({
  since,
  query,
  onCancel,
}: {
  since?: string | null;
  query?: string | null;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const started = since ? new Date(since).getTime() : NaN;
  const seconds = Number.isNaN(started) ? 0 : Math.max(0, Math.floor((now - started) / 1000));
  const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <section className="card answer-card answer-pending" aria-busy="true">
      <div className="answer-pending-head">
        <h2 role="status">{t('Rédaction de la réponse…', 'Writing the answer…')}</h2>
        <span className="answer-elapsed" aria-label={t('Temps écoulé', 'Elapsed time')}>
          {elapsed}
        </span>
        <Button kind="ghost" onClick={onCancel}>
          {t('Annuler', 'Cancel')}
        </Button>
      </div>
      {query && <p className="answer-question">{query}</p>}
      <div className="answer-skeleton" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <p className="answer-hint">
        {t(
          'Le serveur cherche les faits utiles, puis rédige. Comptez une à deux minutes, davantage pendant une consolidation. Vous pouvez changer de page : la réponse s’affichera ici.',
          'The server looks for the relevant facts, then writes. Expect one to two minutes, longer during a consolidation. You can switch pages: the answer will appear here.',
        )}
      </p>
    </section>
  );
}

// Le score de classement peut dépasser 1. Il ne représente pas une probabilité.
const formatScore = (score: number) =>
  score.toLocaleString(getLocale(), { maximumFractionDigits: 3 });
/** Détail d’un score de recherche, au survol : chaque étape présente, puis le score final. */
function scoreDetail(hit: Row, t: (fr: string, en: string) => string): string | undefined {
  const s = hit.scores;
  if (!s || typeof s.final !== 'number') return undefined;
  const f = formatScore;
  return [
    s.reranker != null && t(`Classement : ${f(s.reranker)}`, `Ranking: ${f(s.reranker)}`),
    s.semantic != null && t(`Sens : ${f(s.semantic)}`, `Meaning: ${f(s.semantic)}`),
    s.keyword != null && t(`Mots : ${f(s.keyword)}`, `Words: ${f(s.keyword)}`),
    t(
      `Score final : ${f(s.final)}, avec les bonus de date, de récence et de preuves`,
      `Final score: ${f(s.final)}, with date, recency and evidence boosts`,
    ),
  ]
    .filter(Boolean)
    .join('\n');
}

// Les dates du formulaire sont des jours locaux. Le serveur reçoit une borne de fin exclusive.
function localDay(value?: string, shift = 0) {
  if (!value) return '';
  const day = new Date(value);
  if (!Number.isFinite(day.getTime())) return '';
  day.setDate(day.getDate() + shift);
  return [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, '0'),
    String(day.getDate()).padStart(2, '0'),
  ].join('-');
}

type SearchProps = PageProps & { reflect: boolean };
export function SearchPage(props: SearchProps) {
  const { t } = useI18n();
  const { reflect, data } = props;
  return (
    <>
      <PageHeader
        title={viewLabel(reflect ? 'reflect' : 'search')}
        description={
          reflect
            ? t(
                'Posez une question à la banque. Reflect rédige une réponse et indique les souvenirs utilisés.',
                'Ask your bank a question. Reflect writes an answer and shows the memories it used.',
              )
            : t(
                'Retrouvez les souvenirs pertinents par le sens ou cherchez les mots exacts.',
                'Find relevant memories by meaning or look up the exact words.',
              )
        }
      />
      {data.hits || data.error || data.answering ? <SearchForm {...props} /> : <Loading />}
    </>
  );
}

function SearchForm({ data, run, busy, navigate, reflect, notify }: SearchProps) {
  const { t } = useI18n();
  const [mode, setMode] = useState(
    reflect ? 'reflect' : data.resultMode === 'text' ? 'text' : 'recall',
  );
  const [query, setQuery] = useState<string>(
    data.answering && reflect ? data.answeringQuery || '' : data.resultQuery || '',
  );
  const filter = data.filter;
  const [tags, setTags] = useState<string>(filter?.tags?.join(', ') || '');
  const [budget, setBudget] = useState<string>(data.budget || 'mid');
  const [prune, setPrune] = useState(String(data.prune ?? ''));
  const [dedup, setDedup] = useState(String(data.dedup ?? ''));
  const [filters, setFilters] = useState(false);
  const [type, setType] = useState<string>(filter?.type || '');
  const [entity, setEntity] = useState<string>(filter?.entity || '');
  const [task, setTask] = useState<string>(filter?.task || '');
  const [start, setStart] = useState(localDay(filter?.start));
  const [end, setEnd] = useState(localDay(filter?.end, -1));
  const { reader, openSource } = useDocumentReader(run, busy, notify);
  const matching = !data.resultMode || data.resultMode === mode;
  const searched = matching && data.resultQuery != null;
  const textOnly = mode === 'text';
  const invalidRange = !!start && !!end && start > end;
  const activeFilters = [
    tags.trim(),
    type,
    task.trim(),
    entity,
    start,
    end,
    !textOnly && budget !== 'mid',
    mode === 'recall' && prune,
    mode === 'recall' && dedup,
  ].filter(Boolean).length;
  function reset() {
    setTags('');
    setType('');
    setTask('');
    setEntity('');
    setStart('');
    setEnd('');
    setBudget('mid');
    setPrune('');
    setDedup('');
  }
  const suggestions = reflect
    ? [
        t('Quelles décisions avons-nous prises ?', 'What have we decided?'),
        t('Quels problèmes restent à résoudre ?', 'Which issues are still open?'),
        t('Quelles sont nos priorités ?', 'What are our priorities?'),
      ]
    : [
        t('Les dernières décisions', 'Recent decisions'),
        t('Les problèmes déjà résolus', 'Problems already solved'),
        t('Les prochaines étapes', 'Next steps'),
      ];
  const answering = !!data.answering;
  const hits: Row[] = matching && !(answering && reflect) ? data.hits || [] : [];
  function canSearch(text: string) {
    return (
      !busy && !answering && !invalidRange && (!!text.trim() || (textOnly && activeFilters > 0))
    );
  }
  async function search(text = query) {
    if (!canSearch(text)) return;
    setQuery(text);
    const until = new Date(end + 'T00:00:00');
    until.setDate(until.getDate() + 1);
    await run('search', {
      query: text.trim(),
      mode,
      budget,
      prune: mode !== 'recall' || prune === '' ? null : prune === 'true',
      dedup: mode !== 'recall' || dedup === '' ? null : dedup === 'true',
      tags: tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      types: type ? [type] : [],
      entity: reflect ? '' : entity,
      task: task.trim(),
      start: !reflect && start ? new Date(start + 'T00:00:00').toISOString() : null,
      end: !reflect && end ? until.toISOString() : null,
    });
  }
  return (
    <>
      <div className="search-workspace card">
        {!reflect && (
          <Tabs
            label={t('Mode de recherche', 'Search mode')}
            value={mode}
            onChange={setMode}
            items={[
              { id: 'recall', label: t('Recherche par le sens', 'Search by meaning') },
              { id: 'text', label: t('Texte exact', 'Exact text') },
            ]}
          />
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <div className="search-large">
            {reflect ? <Sparkles size={22} /> : <Search size={22} />}
            <input
              aria-label={
                reflect ? t('Votre question', 'Your question') : t('Votre recherche', 'Your search')
              }
              placeholder={
                mode === 'reflect'
                  ? t('Que souhaitez-vous comprendre ?', 'What would you like to understand?')
                  : t(
                      'Rechercher un fait, une décision, un sujet…',
                      'Search for a fact, a decision, a topic…',
                    )
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Button
              kind="primary"
              icon={mode === 'reflect' ? Sparkles : ArrowRight}
              disabled={!canSearch(query)}
            >
              {mode === 'reflect'
                ? t('Obtenir une réponse', 'Get an answer')
                : t('Rechercher', 'Search')}
            </Button>
          </div>
          <div className="search-bottom">
            <span>
              <CircleHelp size={14} />
              {mode === 'reflect'
                ? t(
                    'Vous confirmez chaque appel au modèle avant l’envoi.',
                    'You confirm each request before it is sent to the model.',
                  )
                : mode === 'text'
                  ? t(
                      'Vous pouvez utiliser les filtres seuls.',
                      'You can search with filters alone.',
                    )
                  : t('Résultats classés par pertinence', 'Results ranked by relevance')}
            </span>
            <button
              className="text-button"
              type="button"
              aria-expanded={filters}
              onClick={() => setFilters(!filters)}
            >
              <Tag size={14} />
              {t('Filtres', 'Filters')}
              {activeFilters ? ' · ' + activeFilters : ''}
            </button>
          </div>
          {filters && (
            <div className="filter-form">
              <label>
                {' '}
                {t('Étiquettes', 'Tags')}
                <input
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder={t('projet:horizon, décision', 'project:horizon, decision')}
                />
              </label>
              {!textOnly && (
                <label>
                  {t('Profondeur', 'Depth')}
                  <select value={budget} onChange={(e) => setBudget(e.target.value)}>
                    <option value="low">{t('Rapide', 'Quick')}</option>
                    <option value="mid">{t('Équilibrée', 'Balanced')}</option>
                    <option value="high">{t('Approfondie', 'Thorough')}</option>
                  </select>
                </label>
              )}
              <label>
                {t('Type de fait', 'Fact type')}
                <select value={type} onChange={(e) => setType(e.target.value)}>
                  <option value="">{t('Tous les types', 'All types')}</option>
                  <option value="world">{factTypePluralLabel('world')}</option>
                  <option value="experience">{factTypePluralLabel('experience')}</option>
                  <option value="observation">{factTypePluralLabel('observation')}</option>
                </select>
              </label>
              {!reflect && (
                <label>
                  {' '}
                  {t('Entité', 'Entity')}
                  <select value={entity} onChange={(e) => setEntity(e.target.value)}>
                    <option value="">{t('Toutes les entités', 'All entities')}</option>
                    {(data.entities || []).map((item: Row) => (
                      <option value={item.id} key={item.id}>
                        {item.canonical_name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                {' '}
                {t('Tâche', 'Task')}
                <input
                  value={task}
                  onChange={(e) => setTask(e.target.value)}
                  placeholder={t('Numéro de tâche', 'Task number')}
                />
              </label>
              {!reflect && (
                <>
                  <label>
                    {' '}
                    {t('À partir du', 'From')}
                    <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
                  </label>
                  <label>
                    {' '}
                    {t('Jusqu’au', 'Until')}
                    <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
                  </label>
                </>
              )}
              {mode === 'recall' && data.serverIs120 && (
                <>
                  <label>
                    {' '}
                    {t('Écarter les faits inutiles', 'Remove irrelevant facts')}
                    <select value={prune} onChange={(e) => setPrune(e.target.value)}>
                      <option value="">{t('Réglage de la banque', 'Bank setting')}</option>
                      <option value="true">
                        {' '}
                        {t('Activer pour cette recherche', 'Enable for this search')}
                      </option>
                      <option value="false">
                        {' '}
                        {t('Désactiver pour cette recherche', 'Disable for this search')}
                      </option>
                    </select>
                  </label>
                  <label>
                    {' '}
                    {t('Retirer les doublons', 'Remove duplicates')}
                    <select value={dedup} onChange={(e) => setDedup(e.target.value)}>
                      <option value="">{t('Réglage de la banque', 'Bank setting')}</option>
                      <option value="true">
                        {' '}
                        {t('Activer pour cette recherche', 'Enable for this search')}
                      </option>
                      <option value="false">
                        {' '}
                        {t('Désactiver pour cette recherche', 'Disable for this search')}
                      </option>
                    </select>
                  </label>
                  <p className="form-hint">
                    {' '}
                    {t(
                      'Sans effet tant que le serveur n’a pas de modèle de décision pour la recherche (Modèles). Retirer les doublons ajoute une requête ; les faits peuvent être envoyés au fournisseur choisi sur le serveur.',
                      'Has no effect until the server has a decision model configured for search (Models). Removing duplicates adds a request; facts may be sent to the provider selected on the server.',
                    )}
                  </p>
                </>
              )}
              {!!activeFilters && (
                <Button kind="ghost" type="button" onClick={reset}>
                  {t('Réinitialiser les filtres', 'Reset filters')}
                </Button>
              )}
            </div>
          )}
          {invalidRange && (
            <ErrorNotice
              message={t(
                'La date de fin précède la date de début.',
                'The end date is before the start date.',
              )}
            />
          )}
        </form>
      </div>
      {matching && <ErrorNotice message={data.error} />}
      {answering &&
        (reflect ? (
          <AnswerPending
            since={data.answeringSince}
            query={data.answeringQuery}
            onCancel={() => void run('search.cancel')}
          />
        ) : (
          <div className="notice" role="status">
            {t('Une réponse est en cours de rédaction.', 'An answer is being written.')}
            <Button kind="ghost" onClick={() => navigate('reflect')}>
              {t('Ouvrir Reflect', 'Open Reflect')}
            </Button>
          </div>
        ))}
      {!searched && !hits.length && !answering && !(matching && data.error) && !data.answer && (
        <div className="search-welcome">
          <h2>
            {reflect
              ? t('Exemples de questions', 'Example questions')
              : t('Recherches suggérées', 'Suggested searches')}
          </h2>
          <div className="suggestion-chips">
            {suggestions.map((s) => (
              <button onClick={() => void search(s)} key={s} disabled={!canSearch(s)}>
                {s}
                <ArrowRight size={14} />
              </button>
            ))}
          </div>
        </div>
      )}
      {data.answer && !answering && (
        <section className="card answer-card">
          <CardHeader
            title={data.resultQuery || t('Réponse', 'Answer')}
            action={
              <Badge tone="accent">
                <Sparkles size={12} />
                {t('Réponse générée', 'Generated answer')}
              </Badge>
            }
          />
          <Markdown text={data.answer.text} />
        </section>
      )}
      {!!hits.length && (
        <>
          <div className="results-heading">
            <h2>
              {data.answer
                ? t('Les faits à l’origine de la réponse', 'Facts behind the answer')
                : data.resultQuery || t('Souvenirs', 'Memories')}
            </h2>
            <span>
              {number(data.total ?? hits.length)}{' '}
              {(data.total ?? hits.length) === 1
                ? t('résultat', 'result')
                : t('résultats', 'results')}
            </span>
          </div>
          <div className="fact-list">
            {hits.map((hit) => (
              <article key={hit.id} className="fact-card">
                <div className="fact-card-top">
                  <Badge tone={hit.type === 'observation' ? 'lavender' : 'sage'}>
                    {factTypeLabel(hit.type)}
                  </Badge>
                  <span>{date(hit.occurredStart || hit.mentionedAt)}</span>
                  {hit.type === 'observation' && hit.proofCount != null && (
                    <span>
                      {hit.proofCount === 1
                        ? t('Appuyée par 1 fait', 'Backed by 1 fact')
                        : t(
                            `Appuyée par ${number(hit.proofCount)} faits`,
                            `Backed by ${number(hit.proofCount)} facts`,
                          )}
                    </span>
                  )}
                  {hit.score != null && (
                    <span className="match-score" title={scoreDetail(hit, t)}>
                      Score {formatScore(hit.score)}
                    </span>
                  )}
                </div>
                <p>{hit.text}</p>
                <div className="fact-card-bottom">
                  <div className="tag-list">
                    {(hit.tags || []).slice(0, 4).map((t: string) => (
                      <span key={t}>#{t}</span>
                    ))}
                  </div>
                  {(hit.documentID || hit.document_id) && (
                    <button
                      className="text-button"
                      onClick={() => void openSource(hit.documentID || hit.document_id)}
                    >
                      {' '}
                      {t('Voir le document source', 'View source document')}
                      <ArrowRight size={14} />
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
          {data.canLoadMore && (
            <Button disabled={busy} onClick={() => void run('search.more')}>
              {' '}
              {t('Afficher plus de résultats', 'Show more results')}
            </Button>
          )}
        </>
      )}
      {searched && !hits.length && !busy && !answering && !data.error && !data.answer && (
        <Empty
          icon={Search}
          title={t('Aucun résultat', 'No results')}
          description={t(
            'Essayez une autre formulation ou élargissez les filtres.',
            'Try different wording or broaden the filters.',
          )}
        />
      )}
      {reader}
    </>
  );
}

// Au-delà, trier toute la banque demanderait trop de pages : le tri porte sur ce qui est chargé, et le dit.
const sortLoadLimit = 2000;

/**
 * Les documents de la banque, dans la page Documents sous les dossiers de ce Mac qui les fournissent :
 * recherche, tri, lecteur. Le chargement suit la page (section « sources »).
 */
export function BankDocuments({
  data,
  run,
  busy,
  refresh,
  notify,
}: Pick<PageProps, 'data' | 'run' | 'busy' | 'refresh' | 'notify'>) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const { reader, openSource } = useDocumentReader(run, busy, notify);
  const [sort, setSort] = useState('recent');
  const documentName = (item: Row): string =>
    item.document_metadata?.title || item.title || item.id;
  const items: Row[] = [...(data.items || [])].sort((a, b) =>
    sort === 'facts'
      ? b.memory_unit_count - a.memory_unit_count
      : sort === 'name'
        ? documentName(a).localeCompare(documentName(b), getLocale(), {
            numeric: true,
            sensitivity: 'base',
          })
        : 0,
  );
  const bulk = useBulkSelection('documents', data, items, busy, run);
  // Requête réellement appliquée par le moteur (le champ peut avoir été modifié depuis).
  const activeQuery = (typeof data.query === 'string' ? data.query : query).trim();
  // « projet:horizon » se lit « horizon » : la clé de l'étiquette n'aide pas à reconnaître un document.
  const tagLabel = (tag: string) => tag.replace(/^[^:\s]+:/, '');
  return (
    <>
      <section className="card bank-documents">
        <CardHeader
          action={bulk.toolbar}
          title={t('Dans la banque', 'In the memory bank')}
          subtitle={t(
            'Les documents conservés par la banque, et les faits qui en ont été extraits.',
            'The documents kept by the bank, and the facts extracted from them.',
          )}
        />
        <form
          className="list-toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            void refresh({ query });
          }}
        >
          <div className="input-with-icon">
            <Search size={16} />
            <input
              aria-label={t('Rechercher un document', 'Search for a document')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Rechercher un document…', 'Search for a document…')}
            />
          </div>
          <Button icon={Search} disabled={busy}>
            {' '}
            {t('Rechercher', 'Search')}
          </Button>
          <select
            aria-label={t('Trier les documents', 'Sort documents')}
            value={sort}
            onChange={(e) => {
              const value = e.target.value;
              setSort(value);
              // Un tri autre que chronologique porte sur toute la banque, pas sur la première page.
              if (value !== 'recent' && data.canLoadMore && Number(data.total) <= sortLoadLimit)
                void run('documents.all');
            }}
          >
            <option value="recent">{t('Les plus récents', 'Most recent')}</option>
            <option value="name">{t('Par nom', 'By name')}</option>
            <option value="facts">{t('Nombre de faits', 'Fact count')}</option>
          </select>
          {typeof data.total === 'number' && (
            <span className="toolbar-count" role="status">
              {data.totalIsEstimate
                ? t(
                    `Au moins ${number(data.total)} document${data.total > 1 ? 's' : ''}`,
                    `At least ${number(data.total)} document${data.total === 1 ? '' : 's'}`,
                  )
                : t(
                    `${number(data.total)} document${data.total > 1 ? 's' : ''}`,
                    `${number(data.total)} document${data.total === 1 ? '' : 's'}`,
                  )}
              {sort !== 'recent' && data.canLoadMore
                ? t(
                    ` · tri parmi les ${number(items.length)} chargés`,
                    ` · sorted among the ${number(items.length)} loaded`,
                  )
                : ''}
            </span>
          )}
        </form>
        <ErrorNotice message={data.error} />
        {!data.items && !data.error ? (
          <Loading />
        ) : items.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {bulk.selecting && <th aria-label={t('Sélection', 'Selection')} />}
                  <th>Document</th>
                  <th>{t('Faits extraits', 'Extracted facts')}</th>
                  <th>{t('Longueur', 'Length')}</th>
                  <th>{t('Mis à jour', 'Updated')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    {bulk.selecting && <td>{bulk.checkbox(item, documentName(item))}</td>}
                    <td>
                      <button
                        className="document-cell"
                        title={documentName(item)}
                        disabled={busy}
                        onClick={() => void openSource(item.id)}
                      >
                        <span>
                          <strong>{documentName(item)}</strong>
                          <small>
                            {(item.tags || []).slice(0, 2).map(tagLabel).join(' · ') || item.id}
                          </small>
                        </span>
                      </button>
                    </td>
                    <td>
                      <Badge tone={item.memory_unit_count ? 'sage' : 'amber'}>
                        {number(item.memory_unit_count)}{' '}
                        {t(
                          item.memory_unit_count > 1 ? 'faits' : 'fait',
                          item.memory_unit_count === 1 ? 'fact' : 'facts',
                        )}
                      </Badge>
                    </td>
                    <td className="muted">
                      {t(
                        `${number(item.text_length || 0)} signe${(item.text_length || 0) > 1 ? 's' : ''}`,
                        `${number(item.text_length || 0)} character${(item.text_length || 0) === 1 ? '' : 's'}`,
                      )}
                    </td>
                    <td className="muted">{date(item.updated_at || item.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : data.error ? null : activeQuery ? (
          <Empty
            icon={Search}
            title={t('Aucun document ne correspond', 'No matching document')}
            description={t(
              'Essayez un autre mot ou effacez la recherche.',
              'Try another word or clear the search.',
            )}
          />
        ) : (
          <Empty
            title={t('Aucun document dans la banque', 'No documents in the memory bank yet')}
            description={t(
              'Les documents envoyés depuis un dossier de ce Mac, ou par un autre client, apparaîtront ici.',
              'Documents uploaded from a folder on this Mac, or by another client, will appear here.',
            )}
          />
        )}
        {data.canLoadMore && (
          <div className="card-footer">
            <Button onClick={() => void run('documents.more')} disabled={busy}>
              {' '}
              {t('Afficher plus de documents', 'Show more documents')}
            </Button>
            <span>
              {number(items.length)} {t('sur', 'of')} {number(data.total)}
            </span>
          </div>
        )}
      </section>
      {reader}
    </>
  );
}
