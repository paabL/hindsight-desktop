import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDownToLine,
  ArrowDownWideNarrow,
  CalendarSearch,
  Check,
  ChevronDown,
  GitBranch,
  LockKeyhole,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  Trash2,
  Waypoints,
  type LucideIcon,
} from 'lucide-react';
import { getLocale, useI18n } from '../i18n';
import { localDecisionNotice, localDecisionStateLabel } from '../model-field-options';
import type { PageProps, Row } from '../types';
import { Badge, Button, CardHeader, ErrorNotice, IconButton, date } from '../ui';

type Special = 'decision' | 'reranker' | 'query' | 'embeddings';
/** Demande de montrer une ligne (depuis le schéma) ; `nonce` la répète pour la même ligne. */
export type SpecialFocus = { id: string; nonce: number };

const STEP_TONE: Record<string, string> = {
  ok: 'sage',
  running: 'amber',
  failed: 'red',
  pending: 'neutral',
};
const P = 'HINDSIGHT_API_';

/** Ce qu'apporte un moteur de ce Mac : qualité mesurée, temps de réponse, mémoire. */
function engineFacts(option: Row | undefined, t: (fr: string, en: string) => string): string {
  if (!option) return '';
  const quality =
    typeof option.quality === 'number'
      ? `${t('qualité', 'quality')} ${option.quality.toLocaleString(getLocale(), { maximumFractionDigits: 3 })}`
      : '';
  return [quality, option.latency, option.memory].filter(Boolean).join(' · ');
}

/**
 * Modèles › Modèles spécialisés : les petits modèles qui épargnent des appels au LLM (décision, classement),
 * la lecture des dates des questions et les embeddings. Une ligne chacun : où il tourne, d'un clic ; son détail
 * (service et moteur de ce Mac, dernier changement, tous ses réglages) se déplie dessous. C'est le seul endroit
 * où ils se règlent : le schéma « Qui fait quoi » y renvoie.
 */
export function SpecializedModels({
  data,
  run,
  busy,
  configure,
  accounts,
  focus,
}: Pick<PageProps, 'data' | 'run' | 'busy'> & {
  configure: (id: string) => void;
  accounts: () => void;
  focus?: SpecialFocus;
}) {
  const { t } = useI18n();
  const models: Row = data.hindsightModels || {};
  const local: Row = models.local || {};
  const running = local.phase === 'running';
  const old = !models.serverIs120;
  const manager: Row = models.localModels || {};
  const status: Row = manager.status || {};
  const job: Row | undefined = status.job || undefined;
  const working = job?.status === 'running';
  const [open, setOpen] = useState<Special | null>(working ? job?.role : null);
  const card = useRef<HTMLElement>(null);
  const reveal = useRef<Special | null>(null);
  function scrollTo(id: Special) {
    const row = card.current?.querySelector<HTMLElement>(`[data-special="${id}"]`);
    if (!row) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    row.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center' });
    row.querySelector<HTMLElement>('.special-toggle')?.focus({ preventScroll: true });
  }
  function show(id: Special) {
    if (open === id) scrollTo(id);
    else {
      reveal.current = id;
      setOpen(id);
    }
  }
  useEffect(() => {
    if (focus) show(focus.id as Special);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.nonce]);
  useEffect(() => {
    if (open && reveal.current === open) scrollTo(open);
    reveal.current = null;
  }, [open]);
  // Un changement de moteur en cours se suit dans sa ligne, ouverte d'elle-même.
  useEffect(() => {
    if (working && job?.role) setOpen(job.role);
  }, [working, job?.role]);
  const toggle = (id: Special) => setOpen((current) => (current === id ? null : id));

  const role = (id: string): Row => data.roles?.find((r: Row) => r.id === id) || {};
  const value = (id: string, name: string): string =>
    role(id).fields?.find((f: Row) => f.name === name)?.value || '';
  const engine = (id: string): Row | undefined =>
    (status.catalog?.[id] || []).find((o: Row) => o.id === status.selection?.[id]);
  const engineSummary = (id: string, fallback: string) => {
    const current = engine(id);
    return current
      ? [current.label, engineFacts(current, t)].filter(Boolean).join(' · ')
      : fallback;
  };
  const jobOf = (id: string) => job?.role === id && <JobView job={job} status={status} />;
  const engineOf = (id: Special, help: string, inUse: boolean) =>
    manager.available && (
      <EngineBlock
        role={id}
        status={status}
        disabled={busy || working}
        run={run}
        help={help}
        inUse={inUse}
      />
    );
  const more = (id: string, label: string) => (
    <div className="special-actions">
      <Button kind="ghost" icon={Settings2} disabled={busy} onClick={() => configure(id)}>
        {label}
      </Button>
    </div>
  );

  // Décision : Hindsight Cloud, le service de ce Mac, désactivée, ou un réglage fait à la main.
  const decision: string = models.decision || 'off';
  const decisionSummary =
    decision === 'local'
      ? `${engineSummary('decision', 'hs-decide-1-flash')} · ${
          running
            ? t(
                'en marche, libéré après 20 min sans demande',
                'running, released after 20 idle minutes',
              )
            : localDecisionStateLabel(local.phase).toLowerCase()
        }`
      : decision === 'cloud'
        ? t(
            'hs-decide-1-flash sur Hindsight Cloud, facturé au compte',
            'hs-decide-1-flash on Hindsight Cloud, billed to the account',
          )
        : decision === 'other'
          ? t(
              `Réglage personnalisé : ${role('decision').effective || ''}`,
              `Custom setting: ${role('decision').effective || ''}`,
            )
          : t('Le LLM prend ces décisions lui-même', 'The LLM makes these decisions itself');

  // Classement : le reranker hs-rerank-1 chargé par le serveur sur ce Mac, sur Hindsight Cloud, ou un autre.
  const reranker: string = models.reranker || 'other';
  const rerankerProvider = value('reranker', `${P}RERANKER_PROVIDER`) || 'local';
  const providerNames: Record<string, string> = {
    cohere: 'Cohere',
    tei: 'TEI',
    litellm: 'LiteLLM',
    google: 'Google',
    rrf: 'RRF',
    local: t('Autre modèle local', 'Other local model'),
  };
  const replacedInSearch = !!data.modelWorkflow?.decisions?.recall?.enabled;
  const rerankerSummary = [
    reranker === 'local'
      ? engineSummary(
          'reranker',
          t('hs-rerank-1, chargé par le serveur', 'hs-rerank-1, loaded by the server'),
        )
      : reranker === 'cloud'
        ? t(
            'hs-rerank-1 sur Hindsight Cloud, facturé au compte',
            'hs-rerank-1 on Hindsight Cloud, billed to the account',
          )
        : role('reranker').effective || rerankerProvider,
    replacedInSearch &&
      t('remplacé par la décision dans la recherche', 'replaced by the decision model in search'),
  ]
    .filter(Boolean)
    .join(' · ');

  // Dates des questions (serveur 1.3.1) : text2date par défaut, ou dateparser.
  const analyzer = value('query', `${P}QUERY_ANALYZER`);
  const analyzers = [
    { id: '', label: t('text2date · défaut', 'text2date · default') },
    { id: 'dateparser', label: t('dateparser · lecture d’avant', 'dateparser · previous reader') },
    ...(analyzer && analyzer !== 'dateparser' ? [{ id: analyzer, label: analyzer }] : []),
  ];
  const datesSummary = !models.serverIs131
    ? t(
        'dateparser : ce serveur n’a pas encore text2date (1.3.1)',
        'dateparser: this server does not have text2date yet (1.3.1)',
      )
    : analyzer === 'dateparser'
      ? t('Règles de dateparser, plus de 200 langues', 'dateparser rules, more than 200 languages')
      : t(
          'Un petit modèle du serveur lit « la semaine dernière » en 16 langues, sans appel au LLM',
          'A small server model reads “last week” in 16 languages, without an LLM call',
        );

  // Embeddings : le modèle est fixé par les vecteurs déjà calculés ; seul le moteur de ce Mac change sans réindexer.
  const embeddingsProvider = value('embeddings', `${P}EMBEDDINGS_PROVIDER`) || 'local';
  const embeddings: string = data.modelWorkflow?.embeddings || role('embeddings').effective || '';
  const embeddingsSummary = [
    embeddingsProvider === 'local'
      ? engineSummary('embeddings', embeddings)
      : role('embeddings').effective,
    t('changer de modèle oblige à réindexer', 'changing the model means reindexing'),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section
      className="card specialized-models"
      data-model-tools
      ref={card}
      aria-label={t('Modèles spécialisés', 'Specialized models')}
    >
      <CardHeader
        title={t('Modèles spécialisés', 'Specialized models')}
        subtitle={t(
          'Des petits modèles dédiés, sur Hindsight Cloud (facturés au compte) ou sur ce Mac : ils épargnent des appels au LLM.',
          'Small dedicated models, on Hindsight Cloud (billed to the account) or on this Mac: they save LLM calls.',
        )}
      />
      {old && (
        <div className="notice special-notice">
          {t(
            'Ces modèles demandent le serveur Hindsight 1.2.0 ; seul le classement sur ce Mac est déjà disponible.',
            'These models require Hindsight server 1.2.0; only ranking on this Mac is available on older versions.',
          )}
        </div>
      )}
      {models.needsCloudAccount && (
        <div className="notice special-notice">
          <span>
            {t(
              'Connectez le compte Hindsight Cloud : sans sa clé, le serveur refusera de démarrer avec ces choix.',
              'Connect your Hindsight Cloud account: without its key, the server cannot start with these choices.',
            )}
          </span>
          <Button kind="ghost" onClick={accounts}>
            {t('Voir les comptes', 'See accounts')}
          </Button>
        </div>
      )}
      {manager.problem && (
        <div className="special-notice">
          <ErrorNotice message={manager.problem} />
        </div>
      )}
      <SpecialRow
        id="decision"
        icon={GitBranch}
        tone="decision"
        name={t('Décision', 'Decision')}
        summary={decisionSummary}
        open={open === 'decision'}
        onToggle={() => toggle('decision')}
        control={
          <SourceChoices
            label={t('Où tourne la décision', 'Where the decision model runs')}
            value={decision}
            disabled={busy}
            onChange={(source) =>
              // Le service de ce Mac doit tourner avant d'être choisi : son détail dit comment.
              source === 'local' && !running
                ? show('decision')
                : void run('server.decision', { source })
            }
            options={[
              { id: 'cloud', label: 'Hindsight Cloud', disabled: old },
              { id: 'local', label: t('Sur ce Mac', 'On this Mac'), disabled: old },
              ...(decision === 'other'
                ? [{ id: 'other', label: t('Personnalisé', 'Custom') }]
                : []),
              { id: 'off', label: t('Désactivé', 'Off') },
            ]}
          />
        }
        alert={
          decision === 'local' &&
          !running && (
            <div className="notice special-alert">
              <span>{localDecisionNotice(local.phase)}</span>
              {!local.installed ? (
                <Button kind="ghost" disabled={busy || local.busy} onClick={() => show('decision')}>
                  {t('Installer…', 'Install…')}
                </Button>
              ) : (
                ['stopped', 'unknown'].includes(local.phase) && (
                  <Button
                    kind="ghost"
                    icon={Play}
                    disabled={busy || local.busy}
                    onClick={() => void run('decision.start')}
                  >
                    {t('Démarrer', 'Start')}
                  </Button>
                )
              )}
            </div>
          )
        }
      >
        <p className="special-hint">
          {t(
            'Un petit modèle tranche à la place du LLM : assez de preuves pour répondre ? ce fait mérite-t-il une consolidation ? cette page doit-elle changer ? Il ne rédige rien. Où il intervient se choisit fonction par fonction dans « Qui fait quoi ».',
            'A small model decides instead of the LLM: enough evidence to answer? does this fact need consolidating? should this page change? It writes nothing. Where it steps in is chosen function by function in “Who does what”.',
          )}
          {!running &&
            decision !== 'local' &&
            !old &&
            ` ${t(
              'Pour le faire tourner sur ce Mac, installez puis démarrez son service ci-dessous, et choisissez « Sur ce Mac ».',
              'To run it on this Mac, install then start its service below, and choose “On this Mac”.',
            )}`}
        </p>
        <DecisionService local={local} run={run} busy={busy} />
        {engineOf(
          'decision',
          t(
            'hs-decide-1-flash avec PyTorch ou MLX, mesurés sur vos données.',
            'hs-decide-1-flash with PyTorch or MLX, measured on your data.',
          ),
          decision === 'local',
        )}
        {jobOf('decision')}
        {more('decision', t('Tous les réglages de la décision…', 'All decision settings…'))}
      </SpecialRow>
      <SpecialRow
        id="reranker"
        icon={ArrowDownWideNarrow}
        tone="retrieval"
        name={t('Classement', 'Ranking')}
        summary={rerankerSummary}
        open={open === 'reranker'}
        onToggle={() => toggle('reranker')}
        control={
          <SourceChoices
            label={t('Où tourne le classement', 'Where ranking runs')}
            value={reranker}
            disabled={busy}
            onChange={(source) =>
              source === 'other' ? configure('reranker') : void run('server.reranker', { source })
            }
            options={[
              { id: 'cloud', label: 'Hindsight Cloud', disabled: old },
              { id: 'local', label: t('Sur ce Mac', 'On this Mac') },
              {
                id: 'other',
                label:
                  reranker === 'other'
                    ? providerNames[rerankerProvider] || rerankerProvider
                    : t('Autre…', 'Other…'),
              },
            ]}
          />
        }
      >
        <p className="special-hint">
          {t(
            'Le reranker réordonne les candidats de chaque recherche avant les bonus de date, de récence et de preuves. En changer ne touche pas aux vecteurs : pas de réindexation.',
            'The reranker reorders the candidates of every search before the date, recency and evidence boosts. Changing it leaves vectors alone: no reindexing.',
          )}
        </p>
        {engineOf(
          'reranker',
          t(
            'Qualité : nDCG@10 sur 15 vraies requêtes étiquetées.',
            'Quality: nDCG@10 on 15 real labeled queries.',
          ),
          reranker === 'local',
        )}
        {jobOf('reranker')}
        {more('reranker', t('Autre fournisseur et réglages…', 'Other provider and settings…'))}
      </SpecialRow>
      <SpecialRow
        id="query"
        icon={CalendarSearch}
        tone="retrieval"
        name={t('Dates des questions', 'Dates in questions')}
        summary={datesSummary}
        open={open === 'query'}
        onToggle={() => toggle('query')}
        control={
          models.serverIs131 ? (
            <select
              aria-label={t('Lecture des dates', 'Date reading')}
              value={analyzer}
              disabled={busy}
              onChange={(e) =>
                void run('server.field', { name: `${P}QUERY_ANALYZER`, value: e.target.value })
              }
            >
              {analyzers.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          ) : (
            <span className="special-locked">dateparser</span>
          )
        }
      >
        <p className="special-hint">
          {t(
            'Quand une question cite une date (« la semaine dernière », « en mars »), la recherche privilégie les faits de cette période. text2date, livré avec le serveur 1.3.1, la lit en 16 langues en 1 ms environ ; dateparser, la lecture d’avant, applique des règles et connaît plus de 200 langues.',
            'When a question mentions a date (“last week”, “in March”), search favors facts from that period. text2date, shipped with server 1.3.1, reads it in 16 languages in about 1 ms; dateparser, the previous reader, applies rules and knows more than 200 languages.',
          )}
        </p>
        {more(
          'query',
          t('Tous les réglages de la lecture des questions…', 'All question reading settings…'),
        )}
      </SpecialRow>
      <SpecialRow
        id="embeddings"
        icon={Waypoints}
        tone="locked"
        name="Embeddings"
        summary={embeddingsSummary}
        open={open === 'embeddings'}
        onToggle={() => toggle('embeddings')}
        control={
          <span
            className="special-locked"
            title={t('Modèle des vecteurs existants', 'Model of the existing vectors')}
          >
            <LockKeyhole size={13} />
            {embeddings || t('Configuration conservée', 'Configuration preserved')}
          </span>
        }
      >
        <p className="special-hint">
          {t(
            'Les embeddings représentent le sens des faits et des questions. Changer de modèle ou de dimension rend les vecteurs existants incompatibles : la recherche se dégrade jusqu’au recalcul de tous les vecteurs.',
            'Embeddings represent the meaning of facts and questions. Changing the model or its dimensions makes existing vectors incompatible: search degrades until every vector is recomputed.',
          )}
        </p>
        {engineOf(
          'embeddings',
          t(
            'Seuls des moteurs du même modèle sont proposés : mêmes vecteurs, pas de réindexation.',
            'Only engines of the same model are offered: same vectors, no reindexing.',
          ),
          embeddingsProvider === 'local',
        )}
        {jobOf('embeddings')}
        {more('embeddings', t('Changer de modèle…', 'Change model…'))}
      </SpecialRow>
      {manager.available && status.selectionFile && (
        <p className="card-footer special-footer">
          <span>
            {t('Moteurs de ce Mac :', 'Engines on this Mac:')} {status.selectionFile}
            {status.updated ? ` · ${t('modifié le', 'changed')} ${date(status.updated, true)}` : ''}
          </span>
        </p>
      )}
    </section>
  );
}

/** Une ligne de « Modèles spécialisés » : nom et état d'un coup d'œil, choix rapide, détail dépliable. */
function SpecialRow({
  id,
  icon: Icon,
  tone,
  name,
  summary,
  control,
  alert,
  open,
  onToggle,
  children,
}: {
  id: Special;
  icon: LucideIcon;
  tone: string;
  name: string;
  summary: string;
  control: ReactNode;
  alert?: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const details = `special-${id}-details`;
  return (
    <div className={`special-row${open ? ' open' : ''}`} data-special={id}>
      <div className="special-head">
        <span className={`special-icon ${tone}`} aria-hidden="true">
          <Icon size={17} />
        </span>
        {/* Le nom ouvre aussi le détail à la souris ; le bouton à droite le fait au clavier. */}
        <div className="special-name" onClick={onToggle}>
          <strong>{name}</strong>
          <span>{summary}</span>
        </div>
        <div className="special-control">{control}</div>
        <IconButton
          icon={ChevronDown}
          className="special-toggle"
          label={
            open
              ? t(`Masquer le détail · ${name}`, `Hide details · ${name}`)
              : t(`Détail · ${name}`, `Details · ${name}`)
          }
          aria-expanded={open}
          aria-controls={details}
          onClick={onToggle}
        />
      </div>
      {alert}
      <div className="special-details" id={details} hidden={!open}>
        {children}
      </div>
    </div>
  );
}

function SourceChoices({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  options: { id: string; label: string; disabled?: boolean }[];
  onChange: (id: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="model-choices" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          disabled={disabled || option.disabled}
          onClick={() => value !== option.id && onChange(option.id)}
        >
          {value === option.id && <Check size={13} />}
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Service du modèle de décision sur ce Mac (127.0.0.1:8766) : installer, démarrer, arrêter, journal. */
function DecisionService({ local, run, busy }: Pick<PageProps, 'run' | 'busy'> & { local: Row }) {
  const { t } = useI18n();
  const running = local.phase === 'running';
  return (
    <div className="special-block">
      <div className="local-decision">
        <div>
          <strong>{t('Service sur ce Mac', 'Service on this Mac')}</strong>
          <p>
            {local.summary}
            {local.installed
              ? t(
                  ' · 127.0.0.1:8766, chargé à la première demande, libéré après 20 min sans demande',
                  ' · 127.0.0.1:8766, loaded on the first request, released after 20 idle minutes',
                )
              : t(
                  ' · environ 2 Go à télécharger, puis rien ne sort du Mac',
                  ' · about 2 GB to download, then processing stays on this Mac',
                )}
          </p>
        </div>
        <Badge tone={running ? 'sage' : local.installed ? 'amber' : 'neutral'}>
          <span className={`status-dot ${running ? 'green' : 'warning'}`} />
          {localDecisionStateLabel(local.phase)}
        </Badge>
        {!local.installed ? (
          <Button
            icon={ArrowDownToLine}
            disabled={busy || local.busy}
            onClick={() => void run('decision.install')}
          >
            {t('Installer…', 'Install…')}
          </Button>
        ) : running ? (
          <Button
            icon={Pause}
            disabled={busy || local.busy}
            onClick={() => void run('decision.stop')}
          >
            {t('Arrêter', 'Stop')}
          </Button>
        ) : (
          <Button
            icon={Play}
            disabled={busy || local.busy}
            onClick={() => void run('decision.start')}
          >
            {t('Démarrer', 'Start')}
          </Button>
        )}
      </div>
      <ErrorNotice message={local.problem} />
      {(local.log || local.installed) && (
        <details className="local-decision-log">
          <summary>{t('Journal du service', 'Service log')}</summary>
          <pre className="json-view">
            {local.log || t('Aucun journal disponible.', 'No log available.')}
          </pre>
          <p>
            {t('Dossier :', 'Folder:')} {local.root} {t('· journal :', '· log:')} {local.logPath}
          </p>
          {local.installed && (
            <Button
              kind="danger"
              icon={Trash2}
              disabled={busy || local.busy}
              onClick={() => void run('decision.uninstall')}
            >
              {t('Désinstaller le modèle local', 'Uninstall local model')}
            </Button>
          )}
        </details>
      )}
    </div>
  );
}

/** Moteur de ce Mac pour un rôle : installé, testé, activé et vérifié en un clic ; l'ancien revient en cas d'échec. */
function EngineBlock({
  role,
  status,
  disabled,
  run,
  help,
  inUse,
}: {
  role: Special;
  status: Row;
  disabled: boolean;
  run: PageProps['run'];
  help: string;
  /** Faux quand ce modèle ne tourne pas sur ce Mac : le moteur choisi n'y sert alors à rien. */
  inUse: boolean;
}) {
  const { t } = useI18n();
  const options: Row[] = status.catalog?.[role] || [];
  const active: string = status.selection?.[role] || '';
  const [choice, setChoice] = useState(active);
  useEffect(() => setChoice(active), [active]);
  const chosen = options.find((o) => o.id === choice);
  const current = options.find((o) => o.id === active);
  const previous = options.find((o) => o.id === status.previous?.[role]);
  const server = status.servers?.[current?.engine === 'external' ? 'decision-alt' : role] || {};
  const label = t('Moteur sur ce Mac', 'Engine on this Mac');
  return (
    <div className="special-block special-engine">
      <div className="special-engine-head">
        <strong>{label}</strong>
        {current && (
          <span>
            {t('Actif :', 'Active:')} {current.label}
            {current.engine !== 'cpu' &&
              (server.running ? ' ✓' : t(' · serveur arrêté', ' · server stopped'))}
          </span>
        )}
      </div>
      <p className="special-hint">
        {help}
        {!inUse &&
          ` ${t(
            'Il ne sert que lorsque ce modèle tourne sur ce Mac.',
            'It only matters when this model runs on this Mac.',
          )}`}
      </p>
      <div className="special-engine-controls">
        <select
          value={choice}
          disabled={disabled}
          onChange={(e) => setChoice(e.target.value)}
          aria-label={label}
        >
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
              {o.id === active ? t(' (actif)', ' (active)') : ''}
            </option>
          ))}
        </select>
        <Button
          icon={ArrowDownToLine}
          disabled={disabled || !choice || choice === active}
          onClick={() => void run('models.local.apply', { role, option: choice })}
        >
          {t('Installer et activer', 'Install and activate')}
        </Button>
        {previous && (
          <Button
            kind="ghost"
            icon={RotateCcw}
            disabled={disabled}
            title={t(`Revenir à ${previous.label}`, `Go back to ${previous.label}`)}
            onClick={() => void run('models.local.rollback', { role })}
          >
            {t('Revenir', 'Go back')}
          </Button>
        )}
      </div>
      <p className={chosen && chosen.id !== active ? 'local-model-note' : 'special-hint'}>
        {chosen && chosen.id !== active
          ? [engineFacts(chosen, t), chosen.note].filter(Boolean).join('. ')
          : engineFacts(current, t)}
      </p>
      <p className="special-hint">
        {t(
          'Installer et activer télécharge le moteur, le teste sur une vraie recherche, l’active quand rien ne tourne, puis vérifie la recherche ; en cas d’échec, le moteur actuel revient seul.',
          'Install and activate downloads the engine, tests it on a real search, activates it when nothing is running, then checks search; on failure, the current engine comes back on its own.',
        )}
        {!status.hook &&
          status.catalog &&
          ` ${t(
            'Le script de lancement ne lit pas encore ces choix : le premier changement l’y ajoutera, après une sauvegarde datée.',
            'The launch script does not read these choices yet: the first change adds it, after a dated backup.',
          )}`}
      </p>
    </div>
  );
}

function JobView({ job, status }: { job: Row; status: Row }) {
  const { t } = useI18n();
  const label =
    (status.catalog?.[job.role] || []).find((o: Row) => o.id === job.option)?.label || job.option;
  const tone =
    job.status === 'ok'
      ? 'sage'
      : job.status === 'running'
        ? 'amber'
        : job.status === 'rolled_back'
          ? 'amber'
          : 'red';
  const verdict: Record<string, string> = {
    running: t('en cours', 'running'),
    ok: t('actif et vérifié', 'active and verified'),
    rolled_back: t('échec, retour automatique', 'failed, rolled back'),
    failed: t('échec', 'failed'),
  };
  return (
    <div className="special-block local-model-job">
      <div className="local-model-job-head">
        <strong>
          {t('Dernier changement :', 'Last change:')} {label}
        </strong>
        <Badge tone={tone}>{verdict[job.status] || job.status}</Badge>
      </div>
      <ol>
        {(job.steps || []).map((s: Row) => (
          <li key={s.id}>
            <Badge tone={STEP_TONE[s.status] || 'neutral'}>{s.title}</Badge>
            {s.detail && <span>{s.detail}</span>}
          </li>
        ))}
      </ol>
      {job.message && <p>{job.message}</p>}
      <details>
        <summary>{t('Journal', 'Log')}</summary>
        <pre className="json-view">{(job.log || []).join('\n')}</pre>
      </details>
    </div>
  );
}
