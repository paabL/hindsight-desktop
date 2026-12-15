import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import {
  Activity,
  History,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Combine,
  Command,
  Cpu,
  Database,
  Eye,
  FileText,
  Gauge,
  GitBranch,
  Layers3,
  LayoutDashboard,
  ListTodo,
  LoaderCircle,
  Moon,
  Network,
  Plus,
  RefreshCw,
  Search,
  Server,
  Settings2,
  Sun,
  X,
} from 'lucide-react';
import type { PageProps, Row, Section, Snapshot } from './types';
import { version as appVersion } from '../package.json';
import { useI18n, translate as tr, type Language } from './i18n';
import { localizeNativeSnapshot, nativeSystemMessage } from './native-messages';
import { nativeRequest, host } from './transport';
import { exampleRequest } from './demo';
import { startExampleContent } from './demo-en';
import {
  Badge,
  Button,
  CardHeader,
  Empty,
  ErrorNotice,
  IconButton,
  Loading,
  Logo,
  Modal,
  PageHeader,
  bankLabel,
  number,
  shortName,
  useSlidingIndicator,
} from './ui';
import Sources from './pages/Sources';
import { mergeSourceSnapshot } from './source-snapshot';
import Updates from './pages/Updates';
import { Models, SearchPage } from './pages/Library';
import Consumption from './pages/Consumption';
const Audit = lazy(() => import('./pages/Explore').then((m) => ({ default: m.Audit })));
const Dashboard = lazy(() => import('./pages/Explore').then((m) => ({ default: m.Dashboard })));
const Graph = lazy(() => import('./pages/Graph'));
const Timeline = lazy(() => import('./pages/Explore').then((m) => ({ default: m.Timeline })));
const Facts = lazy(() => import('./pages/Explore').then((m) => ({ default: m.Facts })));
import Operations from './pages/Operations';
import Impact from './pages/Impact';
const Admin = lazy(() => import('./pages/Manage').then((m) => ({ default: m.Admin })));
const MemoryDesign = lazy(() =>
  import('./pages/Manage').then((m) => ({ default: m.MemoryDesign })),
);
const ServerSettings = lazy(() =>
  import('./pages/Manage').then((m) => ({ default: m.ServerSettings })),
);
const ModelChoices = lazy(() => import('./pages/ModelChoices'));
const Consolidation = lazy(() => import('./pages/Consolidation'));

// Vues de la banque choisie, puis, sous un trait, ce qui vaut pour tout le serveur (⌘1…7 dans cet ordre).
const basePrimary = [
  { id: 'dashboard', label: 'Vue d’ensemble', english: 'Overview', icon: LayoutDashboard },
  { id: 'facts', label: 'Mémoire', english: 'Memory', icon: Layers3 },
  { id: 'models', label: 'Connaissances', english: 'Knowledge', icon: BookOpen },
  { id: 'search', label: 'Recherche', icon: Search },
  { id: 'sources', label: 'Documents', english: 'Documents', icon: FileText },
  { id: 'operations', label: 'Activité', english: 'Activity', icon: Activity },
  { id: 'model-settings', label: 'Modèles', english: 'Models', icon: Cpu },
] as const;
const generalViews: readonly Section[] = ['model-settings'];
const baseSections = [
  { id: 'dashboard', label: 'Vue d’ensemble', icon: LayoutDashboard },
  { id: 'facts', label: 'Faits', icon: Layers3 },
  { id: 'models', label: 'Connaissances', icon: BookOpen },
  { id: 'search', label: 'Recherche', icon: Search },
  { id: 'sources', label: 'Documents', icon: FileText },
  { id: 'consolidation', label: 'Consolidation', icon: Combine },
  { id: 'operations', label: 'Traitements', icon: ListTodo },
  { id: 'impact', label: 'Impact', icon: History },
  { id: 'consumption', label: 'Consommation', icon: BarChart3 },
  { id: 'audit', label: 'Journaux', icon: Activity },
  { id: 'timeline', label: 'Chronologie', icon: GitBranch },
  { id: 'graph', label: 'Graphe', icon: Network },
  { id: 'server', label: 'Serveur', icon: Server },
  { id: 'model-settings', label: 'Modèles', icon: Cpu },
  { id: 'admin', label: 'Banque', icon: Database },
  { id: 'memory', label: 'Comportement de la mémoire', icon: Layers3 },
  { id: 'settings', label: 'Application', icon: Settings2 },
] as const;
const englishLabels: Record<Section, string> = {
  sources: 'Documents',
  facts: 'Facts',
  models: 'Knowledge',
  'model-settings': 'Models',
  search: 'Search',
  impact: 'Impact',
  consumption: 'Usage',
  documents: 'Documents',
  consolidation: 'Consolidation',
  dashboard: 'Overview',
  memory: 'Memory behavior',
  operations: 'Processing',
  audit: 'Logs',
  timeline: 'Timeline',
  graph: 'Graph',
  server: 'Server',
  admin: 'Memory bank',
  settings: 'Application',
};
type NavigationGroup =
  | 'overview'
  | 'memory'
  | 'knowledge'
  | 'search'
  | 'sources'
  | 'activity'
  | 'settings'
  | 'model-settings';
const viewGroups: Partial<
  Record<NavigationGroup, { label: string; english: string; views: readonly Section[] }>
> = {
  memory: {
    label: 'Vues de la mémoire',
    english: 'Memory views',
    views: ['facts', 'consolidation', 'timeline', 'graph'],
  },
  activity: {
    label: 'Vues de l’activité',
    english: 'Activity views',
    views: ['operations', 'impact', 'consumption', 'audit'],
  },
  settings: {
    label: 'Vues des réglages',
    english: 'Settings views',
    views: ['settings', 'admin', 'memory', 'server'],
  },
};
function groupFor(section: Section): NavigationGroup {
  if (['facts', 'consolidation', 'timeline', 'graph'].includes(section)) return 'memory';
  if (section === 'sources' || section === 'documents') return 'sources';
  if (['operations', 'impact', 'consumption', 'audit'].includes(section)) return 'activity';
  if (['settings', 'admin', 'memory', 'server'].includes(section)) return 'settings';
  if (section === 'models') return 'knowledge';
  if (section === 'model-settings') return 'model-settings';
  if (section === 'search') return 'search';
  return 'overview';
}
const initial: Snapshot = {
  app: { connected: false, serverURL: 'http://127.0.0.1:8888', banks: [], bank: null },
  section: 'dashboard',
  data: {},
  confirmations: [],
  messages: [],
};
function initialRoute(): Section {
  const id = location.hash.slice(1);
  // Ancien lien « Dossiers suivis » : les dossiers de la banque sont désormais dans Documents.
  if (id === 'coverage') return 'sources';
  // Les documents de la banque et les dossiers qui les fournissent ont une seule page : Documents.
  if (id === 'documents') return 'sources';
  return baseSections.some((s) => s.id === id) ? (id as Section) : 'dashboard';
}

class PageBoundary extends Component<{ children: ReactNode }, { error: boolean }> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? (
      <Empty
        title={tr('Cette vue n’a pas pu s’afficher', 'This view could not be displayed')}
        description={tr(
          'Actualisez la fenêtre pour recharger les données.',
          'Reload the window to try again.',
        )}
        action={<Button onClick={() => location.reload()}>{tr('Recharger', 'Reload')}</Button>}
      />
    ) : (
      this.props.children
    );
  }
}

/** Onglets des vues d'un groupe : un sélecteur segmenté dont la pastille glisse d'une vue à l'autre. */
function ViewTabs({
  label,
  views,
  route,
  names,
  navigate,
}: {
  label: string;
  views: readonly Section[];
  route: Section;
  names: (id: Section) => string | undefined;
  navigate: (id: Section) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useSlidingIndicator(list, 'button.active');
  return (
    <div className="tabs workspace-tabs" role="tablist" aria-label={label} ref={list}>
      {views.map((id, index, items) => (
        <button
          key={id}
          id={`view-tab-${id}`}
          type="button"
          role="tab"
          aria-selected={route === id}
          aria-controls={`view-panel-${id}`}
          tabIndex={route === id ? 0 : -1}
          className={route === id ? 'active' : ''}
          onClick={() => navigate(id)}
          onKeyDown={(event) => {
            let next = index;
            if (event.key === 'ArrowRight') next = (index + 1) % items.length;
            else if (event.key === 'ArrowLeft') next = (index - 1 + items.length) % items.length;
            else if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = items.length - 1;
            else return;
            event.preventDefault();
            navigate(items[next]);
            requestAnimationFrame(() =>
              document.getElementById(`view-tab-${items[next]}`)?.focus(),
            );
          }}
        >
          {names(id)}
        </button>
      ))}
    </div>
  );
}

const toastTime = 9500;
/** Message passager : il entre avec un léger rebond, décompte son temps sous le texte, attend tant que le
 * pointeur est dessus, puis s'efface. */
function Toast({ message, onClose }: { message: string | null; onClose: () => void }) {
  const { t } = useI18n();
  const [shown, setShown] = useState(message);
  const [paused, setPaused] = useState(false);
  const remaining = useRef(toastTime);
  useEffect(() => {
    remaining.current = toastTime;
    if (message) {
      setShown(message);
      return;
    }
    setPaused(false);
    const timeout = setTimeout(() => setShown(null), 200);
    return () => clearTimeout(timeout);
  }, [message]);
  useEffect(() => {
    if (!message || paused) return;
    const started = Date.now();
    const timeout = setTimeout(onClose, remaining.current);
    return () => {
      clearTimeout(timeout);
      remaining.current = Math.max(1500, remaining.current - (Date.now() - started));
    };
  }, [message, paused, onClose]);
  if (!shown) return null;
  return (
    <div
      key={shown}
      className={`toast ${message ? '' : 'leaving'}`}
      role="status"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <Logo small />
      <span>{nativeSystemMessage(shown)}</span>
      <IconButton icon={X} label={t('Fermer le message', 'Dismiss message')} onClick={onClose} />
    </div>
  );
}

/** Fait tourner une fois l'icône d'un bouton (actualiser) : le geste a une réponse immédiate. */
function turnOnce(button: HTMLElement) {
  button.classList.remove('is-turning');
  void button.offsetWidth;
  button.classList.add('is-turning');
  button.addEventListener('animationend', () => button.classList.remove('is-turning'), {
    once: true,
  });
}

export default function App() {
  const { t } = useI18n();
  const localize = <T extends { id: Section; label: string; english?: string }>(item: T) => ({
    ...item,
    label: t(item.label, item.english || englishLabels[item.id]),
  });
  const primary = basePrimary.map(localize);
  const sections = baseSections.map(localize);
  const [route, setRoute] = useState<Section>(initialRoute);
  const routeRef = useRef(route);
  routeRef.current = route;
  const [rawSnapshot, setSnapshot] = useState<Snapshot>(initial);
  const snapshot = localizeNativeSnapshot(rawSnapshot);
  const [demo, setDemo] = useState(new URLSearchParams(location.search).get('demo') === '1');
  const demoRef = useRef(demo);
  demoRef.current = demo;
  const [ready, setReady] = useState(false);
  const [busyCount, setBusyCount] = useState(0);
  const [lastViews, setLastViews] = useState<Partial<Record<NavigationGroup, Section>>>(() => {
    const section = initialRoute();
    return { [groupFor(section)]: section };
  });
  const lastViewsRef = useRef(lastViews);
  lastViewsRef.current = lastViews;
  const [command, setCommand] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [commandIndex, setCommandIndex] = useState(0);
  const commandResults = useRef<HTMLDivElement>(null);
  const sidebarScroll = useRef<HTMLDivElement>(null);
  useSlidingIndicator(sidebarScroll, '.nav-item.active', 'y');
  const [scrolled, setScrolled] = useState(false);
  const [bankMenu, setBankMenu] = useState(false);
  const [typed, setTyped] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [theme, setTheme] = useState(
    () => localStorage.getItem('hindsight-desktop-theme-v2') || 'dark',
  );
  const seenMessages = useRef(new Set<string>());
  const sourcesCache = useRef<{ key: string; data: Row } | null>(null);
  const requestSequence = useRef(0);
  const appliedSequence = useRef(0);
  const contextGeneration = useRef(0);
  const contextTransition = useRef<number | null>(null);
  const foregroundRequests = useRef(new Set<number>());
  const [contextRevision, setContextRevision] = useState(0);
  const sourceKey = (app: Snapshot['app']) =>
    `${app.serverURL}|${app.bank || ''}|${app.folder || ''}`;
  const notify = useCallback((message: string) => setToast(message), []);
  const closeToast = useCallback(() => setToast(null), []);
  const busy = busyCount > 0;
  // Le tourbillon de la marque s'anime pendant une action, et finit son tour même si l'action est brève.
  const [spinning, setSpinning] = useState(false);
  useEffect(() => {
    if (busy) {
      setSpinning(true);
      return;
    }
    const timeout = setTimeout(() => setSpinning(false), 900);
    return () => clearTimeout(timeout);
  }, [busy]);
  /** Change de thème : le nouveau s'ouvre en cercle depuis le bouton, là où le moteur web le permet. */
  const switchTheme = useCallback((next: string, origin?: HTMLElement | null) => {
    const root = document.documentElement;
    type Transition = Partial<
      Record<'ready' | 'finished' | 'updateCallbackDone', Promise<unknown>>
    >;
    const transition = (
      document as Document & { startViewTransition?: (update: () => void) => Transition }
    ).startViewTransition;
    if (
      !transition ||
      root.dataset.theme === next ||
      document.hidden ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setTheme(next);
      return;
    }
    const rect = origin?.getBoundingClientRect();
    root.style.setProperty('--reveal-x', `${rect ? rect.left + rect.width / 2 : innerWidth}px`);
    root.style.setProperty('--reveal-y', `${rect ? rect.top + rect.height / 2 : 0}px`);
    const started = transition.call(document, () => {
      root.dataset.theme = next;
      flushSync(() => setTheme(next));
    });
    // Le moteur peut renoncer à l'effet (page trop occupée, fenêtre masquée entre-temps) : le thème est
    // appliqué quand même, il n'y a rien à signaler.
    for (const step of [started?.ready, started?.finished, started?.updateCallbackDone])
      step?.catch(() => {});
  }, []);
  // Bandeau : ce que la pause suspend vraiment (envois, consolidations, régénérations), un worker serveur
  // arrêté à part, et les banques dont la consolidation automatique n'a pas encore pu être coupée.
  const pauseState = snapshot.app.pause;
  const pausedBankName = (id: string) =>
    bankLabel(snapshot.app.banks.find((b) => b.bank_id === id)) || id;
  const pauseBanner = (() => {
    const parts: string[] = [];
    if (snapshot.app.consultationOnly)
      parts.push(
        t(
          'Serveur en mode consultation : il refuse les écritures (envois, réglages, traitements).',
          'Server in read-only mode: it refuses writes (uploads, settings, processing).',
        ),
      );
    if (!pauseState) return parts.length ? parts.join(' ') : null;
    const paused = pauseState.all
      ? t('Pause sur toutes les banques', 'All banks paused')
      : pauseState.banks?.length
        ? `${t('En pause :', 'Paused:')} ${pauseState.banks.map(pausedBankName).join(', ')}`
        : null;
    if (paused)
      parts.push(
        paused +
          t(
            ' — envois, consolidation automatique et régénérations suspendus.',
            ' — uploads, automatic consolidation and regenerations suspended.',
          ),
      );
    if (pauseState.uncut?.length)
      parts.push(
        `${t('Consolidation automatique pas encore coupée :', 'Automatic consolidation not turned off yet:')} ${pauseState.uncut.map(pausedBankName).join(', ')}.`,
      );
    if (pauseState.unreleased?.length)
      parts.push(
        `${t('Consolidation automatique pas encore rétablie :', 'Automatic consolidation not restored yet:')} ${pauseState.unreleased.map(pausedBankName).join(', ')}.`,
      );
    if (pauseState.workerOff)
      parts.push(
        t(
          'Worker du serveur arrêté : les opérations attendent.',
          'Server worker off: operations wait.',
        ),
      );
    return parts.length ? parts.join(' ') : null;
  })();
  const run = useCallback(async (action: string, args: Row = {}) => {
    const quiet = action === 'snapshot' || args.polling === true;
    if (quiet && (foregroundRequests.current.size || contextTransition.current !== null))
      return null;
    const sequence = ++requestSequence.current;
    const changesContext = ['bank.select', 'server.url', 'folder.choose', 'folder.close'].includes(
      action,
    );
    if (changesContext) {
      viewArgs.current = {};
      contextGeneration.current++;
      contextTransition.current = sequence;
      sourcesCache.current = null;
      appliedSequence.current = sequence;
      setSnapshot((old) => ({ ...old, data: {}, confirmations: [] }));
    }
    const generation = contextGeneration.current;
    if (!quiet) {
      foregroundRequests.current.add(sequence);
      setBusyCount(foregroundRequests.current.size);
    }
    const sourceBase = sourcesCache.current;
    try {
      const result = demoRef.current
        ? await exampleRequest(action, args, routeRef.current)
        : await nativeRequest(action, {
            ...args,
            background: true,
            sourceRevision: sourceBase?.data.catalogRevision,
          });
      if (
        result?.app &&
        result?.section &&
        sequence >= appliedSequence.current &&
        generation === contextGeneration.current &&
        (contextTransition.current === null || contextTransition.current === sequence) &&
        (!quiet || foregroundRequests.current.size === 0)
      ) {
        appliedSequence.current = sequence;
        if (result.section === 'sources') {
          result.data = mergeSourceSnapshot(
            sourceBase?.key === sourceKey(result.app) ? sourceBase.data : undefined,
            result.data,
          );
          sourcesCache.current = { key: sourceKey(result.app), data: result.data };
        }
        setSnapshot((old) => ({
          ...result,
          section: routeRef.current,
          data: result.section === routeRef.current ? result.data : old.data,
        }));
      }
      // Une fois par occurrence : le moteur donne une nouvelle clé à un message produit de nouveau (même
      // texte), l’exemple n’a que le texte. Lu aussi dans une réponse écartée par une action au premier plan,
      // pour ne pas perdre un résultat que le moteur ne renverra plus.
      if (result?.app && result?.section && generation === contextGeneration.current)
        (result.messages || []).forEach((message: string, index: number) => {
          const key = result.messageKeys?.[index] || message;
          if (!seenMessages.current.has(key)) {
            seenMessages.current.add(key);
            setToast(message);
          }
        });
      return result;
    } catch (error) {
      const message =
        (error instanceof Error ? error.message : typeof error === 'string' ? error : '') ||
        tr('L’action n’a pas abouti.', 'The action could not be completed.');
      if (generation === contextGeneration.current) setToast(message);
      return { error: nativeSystemMessage(message) };
    } finally {
      if (!quiet) {
        foregroundRequests.current.delete(sequence);
        setBusyCount(foregroundRequests.current.size);
      }
      if (changesContext && contextTransition.current === sequence) {
        contextTransition.current = null;
        setContextRevision((value) => value + 1);
      }
    }
  }, []);
  // Recherche et filtres de la vue ouverte (texte, type, statut…) : une actualisation sans eux (↻, après une
  // confirmation, sondage) repart de la même vue au lieu d’afficher toute la banque sous des champs encore
  // remplis. Une navigation ou un changement de banque repart d’une vue neuve.
  const viewArgs = useRef<Row>({});
  const refresh = useCallback(
    (args: Row = {}) => {
      for (const [key, value] of Object.entries(args))
        if (key !== 'polling' && key !== 'explicit') viewArgs.current[key] = value;
      return run('section', { section: routeRef.current, ...viewArgs.current, ...args });
    },
    [run],
  );
  function navigate(target: Section) {
    // Une seule page Documents : l’ancien onglet Mémoire › Documents y mène.
    const section: Section = target === 'documents' ? 'sources' : target;
    viewArgs.current = {};
    routeRef.current = section;
    setRoute(section);
    location.hash = section;
    setSnapshot((old) => ({
      ...old,
      section,
      data:
        section === 'sources' && sourcesCache.current?.key === sourceKey(old.app)
          ? sourcesCache.current.data
          : {},
    }));
    setLastViews((old) => ({ ...old, [groupFor(section)]: section }));
    setCommand(false);
    setBankMenu(false);
  }
  const changeDemo = useCallback((value: boolean) => {
    setReady(false);
    contextGeneration.current++;
    contextTransition.current = null;
    foregroundRequests.current.clear();
    setBusyCount(0);
    if (value) startExampleContent();
    setDemo(value);
    demoRef.current = value;
    seenMessages.current.clear();
    sourcesCache.current = null;
    setSnapshot(initial);
  }, []);

  useEffect(() => {
    let active = true;
    setReady(false);
    const start = async () => {
      if (demo || host !== 'Navigateur') {
        await run('bootstrap');
        if (!active) return;
        // La banque n'est choisie qu'à la connexion : l'attendre évite de charger deux fois la section
        // ouverte (sans banque, puis avec). Le moteur traitant les requêtes une à une, ce premier
        // chargement attendait de toute façon la fin de la connexion.
        if (!demo) await run('connect');
        if (!active) return;
        setReady(true);
      } else {
        setReady(true);
      }
    };
    void start();
    return () => {
      active = false;
    };
  }, [demo, run]);
  useEffect(() => {
    if (ready && (demo || host !== 'Navigateur')) void refresh();
  }, [
    route,
    snapshot.app.bank,
    snapshot.app.serverURL,
    snapshot.app.folder,
    contextRevision,
    demo,
    ready,
    refresh,
  ]);
  // Le suivi ne lance aucun traitement. La surveillance reste active si des plafonds sont autorisés.
  // Page Serveur : suit l’installation du modèle local et la connexion à un compte, sans recharger.
  const serverWork =
    !!snapshot.serviceBusy ||
    (['server', 'model-settings'].includes(route) &&
      !!(
        snapshot.data?.checkingAccounts ||
        snapshot.data?.connectingAccount ||
        snapshot.data?.hindsightModels?.local?.busy
      )) ||
    // Modèles : un changement de modèle local se suit jusqu'à sa vérification (ou son retour arrière).
    (route === 'model-settings' &&
      snapshot.data?.hindsightModels?.localModels?.status?.job?.status === 'running');
  const sourcesWork =
    route === 'sources' && !!(snapshot.data?.refreshing || snapshot.data?.collecting);
  // Réponse en cours : Recherche se relit souvent pour l’afficher dès qu’elle arrive ; ailleurs, l’état suffit.
  const answerWork = !!snapshot.answering;
  // Connaissances : une régénération en file ou en cours se suit jusqu'à la fin, sans recharger à la main.
  const knowledgeWork =
    route === 'models' &&
    (snapshot.data?.batchRunning ||
      (Array.isArray(snapshot.data?.refreshing) && snapshot.data.refreshing.length > 0));
  useEffect(() => {
    if (
      !ready ||
      demo ||
      host === 'Navigateur' ||
      (!snapshot.app.connected && route !== 'settings' && !serverWork && !sourcesWork)
    )
      return;
    const seconds = sourcesWork
      ? 0.3
      : answerWork
        ? route === 'search'
          ? 1.5
          : 4
        : route === 'settings' || serverWork
          ? 2
          : route === 'operations' || route === 'consolidation'
            ? 20
            : route === 'consumption'
              ? 30
              : route === 'models' && knowledgeWork
                ? 10
                : 0;
    if (!seconds) return;
    let polling = false;
    const interval = setInterval(async () => {
      if (!document.hidden && !polling) {
        polling = true;
        try {
          if (
            route === 'settings' ||
            serverWork ||
            sourcesWork ||
            (answerWork && route !== 'search')
          )
            await run('snapshot');
          else await refresh({ polling: true });
        } finally {
          polling = false;
        }
      }
    }, seconds * 1000);
    return () => clearInterval(interval);
  }, [
    route,
    snapshot.app.connected,
    ready,
    demo,
    refresh,
    serverWork,
    sourcesWork,
    knowledgeWork,
    answerWork,
  ]);
  // Une réponse arrivée pendant qu’une autre page est ouverte : un message dit où la lire.
  const answerReady = !!snapshot.answerReady;
  useEffect(() => {
    if (answerReady && routeRef.current !== 'search')
      setToast(t('La réponse est prête dans Recherche.', 'The answer is ready in Search.'));
  }, [answerReady, t]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('hindsight-desktop-theme-v2', theme);
  }, [theme]);
  // Une lueur suit le pointeur sur les cartes qui mènent quelque part (chiffres clés, connaissances).
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const card = (event.target as Element | null)?.closest?.<HTMLElement>(
        '.metric-link, .model-card, .role-card',
      );
      if (!card) return;
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${event.clientX - rect.left}px`);
      card.style.setProperty('--my', `${event.clientY - rect.top}px`);
    };
    document.addEventListener('pointermove', move, { passive: true });
    return () => document.removeEventListener('pointermove', move);
  }, []);
  useEffect(() => {
    setTyped('');
  }, [snapshot.confirmations[0]?.id]);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandQuery('');
        setCommandIndex(0);
        setCommand((open) => !open);
      } else if (event.key === ',') {
        event.preventDefault();
        navigate('settings');
      } else if (event.key.toLowerCase() === 'r') {
        event.preventDefault();
        void refresh();
      } else if (/^[1-9]$/.test(event.key) && primary[Number(event.key) - 1]) {
        event.preventDefault();
        // Comme un clic dans la barre latérale : retour au dernier onglet ouvert du groupe.
        const id = primary[Number(event.key) - 1].id;
        navigate(lastViewsRef.current[groupFor(id)] || id);
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [refresh]);
  // Volet de la barre des menus (menubar.rs) : ouvrir une vue, changer de banque comme depuis la barre
  // latérale, relire l’état après une action faite dans le volet (pause, service).
  const fromMenu = useRef({ navigate, run, app: snapshot.app });
  fromMenu.current = { navigate, run, app: snapshot.app };
  useEffect(() => {
    if (host === 'Navigateur') return;
    let stop: (() => void) | undefined;
    let stopped = false;
    void import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen<{ kind: string; section?: string; id?: string }>('menu-action', ({ payload }) => {
          const { navigate, run, app } = fromMenu.current;
          if (payload.kind === 'open' && baseSections.some((s) => s.id === payload.section))
            navigate(payload.section as Section);
          else if (
            payload.kind === 'bank' &&
            payload.id !== app.bank &&
            app.banks.some((b) => b.bank_id === payload.id)
          )
            void run('bank.select', { id: payload.id });
          else if (payload.kind === 'changed') void run('snapshot');
        }).then((unlisten) => (stopped ? unlisten() : (stop = unlisten))),
      )
      // Sans l’API d’événements de Tauri (aperçus et tests avec un Tauri simulé), la fenêtre se passe du volet.
      .catch(() => {});
    return () => {
      stopped = true;
      stop?.();
    };
  }, []);
  useEffect(() => {
    const changed = () => {
      const next = initialRoute();
      if (location.hash.slice(1) !== next) history.replaceState(null, '', `#${next}`);
      if (next !== routeRef.current) {
        routeRef.current = next;
        setRoute(next);
        setSnapshot((old) => ({
          ...old,
          section: next,
          data:
            next === 'sources' && sourcesCache.current?.key === sourceKey(old.app)
              ? sourcesCache.current.data
              : {},
        }));
        setLastViews((old) => ({ ...old, [groupFor(next)]: next }));
      }
    };
    changed();
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);

  const props: PageProps = { data: snapshot.data, run, busy, navigate, refresh, notify, demo };
  function navItem({ id, label, icon: Icon }: (typeof primary)[number]) {
    const shortcut = primary.findIndex((item) => item.id === id) + 1;
    return (
      <button
        key={id}
        className={`nav-item ${currentGroup === groupFor(id) ? 'active' : ''}`}
        onClick={() => navigate(lastViews[groupFor(id)] || id)}
        aria-current={currentGroup === groupFor(id) ? 'page' : undefined}
      >
        <Icon size={18} strokeWidth={1.6} />
        <span>{label}</span>
        <kbd>⌘{shortcut}</kbd>
      </button>
    );
  }
  const bank = snapshot.app.banks.find((b) => b.bank_id === snapshot.app.bank);
  const bankName = bankLabel(bank) || t('Aucune banque', 'No memory bank');
  const title = sections.find((s) => s.id === route)?.label || 'Hindsight';
  const currentGroup = groupFor(route);
  const groupTitle =
    currentGroup === 'settings'
      ? t('Réglages', 'Settings')
      : primary.find((item) => groupFor(item.id) === currentGroup)?.label || title;
  const views = viewGroups[currentGroup];
  function sectionName(section: { id: Section; label: string }) {
    const group = groupFor(section.id);
    if (!viewGroups[group]) return section.label;
    const name =
      group === 'settings'
        ? t('Réglages', 'Settings')
        : primary.find((item) => groupFor(item.id) === group)?.label;
    return `${name} · ${section.label}`;
  }
  const searchText = (value: string) =>
    value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
  // Navigation rapide : les vues, puis quelques actions (autre banque, thème, actualiser). ↑ ↓ parcourent
  // l'ensemble, Entrée ouvre.
  const commandViews = sections
    .filter((s) => searchText(sectionName(s)).includes(searchText(commandQuery)))
    .map(({ id, icon, label }) => {
      const shortcut = primary.findIndex((item) => item.id === id) + 1;
      return {
        key: id as string,
        icon,
        label: sectionName({ id, label }),
        hint: shortcut ? `⌘${shortcut}` : id === 'settings' ? '⌘ ,' : '',
        run: () => navigate(id),
      };
    });
  const commandActions = [
    ...snapshot.app.banks
      .filter((b) => b.bank_id !== snapshot.app.bank)
      .map((b) => ({
        key: `bank-${b.bank_id}`,
        icon: Database,
        label: `${t('Ouvrir la banque', 'Open memory bank')} ${bankLabel(b)}`,
        hint: '',
        run: () => {
          setCommand(false);
          void run('bank.select', { id: b.bank_id });
        },
      })),
    {
      key: 'theme',
      icon: theme === 'dark' ? Sun : Moon,
      label:
        theme === 'dark'
          ? t('Passer au thème clair', 'Switch to light theme')
          : t('Passer au thème sombre', 'Switch to dark theme'),
      hint: '',
      run: () => {
        setCommand(false);
        switchTheme(theme === 'dark' ? 'light' : 'dark');
      },
    },
    {
      key: 'refresh',
      icon: RefreshCw,
      label: t('Actualiser cette vue', 'Refresh this view'),
      hint: '⌘R',
      run: () => {
        setCommand(false);
        void refresh({ explicit: true });
      },
    },
  ].filter((action) => searchText(action.label).includes(searchText(commandQuery)));
  const commandItems = [...commandViews, ...commandActions];
  const commandActive = Math.min(commandIndex, commandItems.length - 1);
  useEffect(() => {
    if (command)
      commandResults.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' });
  }, [command, commandActive, commandQuery]);
  const confirmation = snapshot.confirmations[0];
  const needsBank = !['sources', 'settings', 'server', 'model-settings', 'consumption'].includes(
    route,
  );
  const disconnected =
    needsBank && !snapshot.app.bank && !demo && !(route === 'admin' && snapshot.app.connected);

  function page() {
    if (!ready) return <Loading />;
    if (disconnected)
      return (
        <>
          <PageHeader
            title={title}
            description={
              snapshot.app.connected
                ? t(
                    'Créez une banque pour commencer à mémoriser.',
                    'Create a memory bank to start remembering.',
                  )
                : t(
                    'Connectez votre serveur Hindsight pour retrouver vos banques.',
                    'Connect your Hindsight server to reach your memory banks.',
                  )
            }
          />
          <Empty
            icon={Database}
            title={
              snapshot.app.connected
                ? t('Votre première banque', 'Your first memory bank')
                : t('Votre mémoire vous attend', 'Your memory is waiting')
            }
            description={
              snapshot.app.connected
                ? t(
                    'Créez une banque pour commencer à mémoriser vos sources.',
                    'Create a memory bank to start remembering your sources.',
                  )
                : t(
                    'Hindsight Desktop affiche les banques d’un serveur Hindsight, sur ce Mac ou à distance. L’exemple permet de découvrir l’application avec des données fictives.',
                    'Hindsight Desktop shows the memory banks of a Hindsight server, on this Mac or remote. The example lets you discover the app with fictional data.',
                  )
            }
            action={
              <div className="action-row">
                <Button
                  kind="primary"
                  disabled={busy}
                  onClick={() => {
                    if (snapshot.app.connected) navigate('admin');
                    else navigate('server');
                  }}
                >
                  {snapshot.app.connected
                    ? t('Créer une banque', 'Create a memory bank')
                    : t('Connecter mon serveur', 'Connect my server')}
                </Button>
                <Button onClick={() => changeDemo(true)}>
                  {t('Explorer un exemple', 'Explore an example')}
                </Button>
              </div>
            }
          />
          <ErrorNotice message={snapshot.app.connectionError} />
        </>
      );
    switch (route) {
      case 'sources':
        return (
          <Sources
            {...props}
            data={{ ...props.data, folder: props.data.folder ?? snapshot.app.folder }}
            serverConnected={snapshot.app.connected}
            banks={snapshot.app.banks}
            onExploreExample={() => changeDemo(true)}
          />
        );
      case 'models':
        return <Models {...props} />;
      case 'facts':
        return <Facts {...props} />;
      case 'search':
        return <SearchPage {...props} />;
      case 'consolidation':
        return <Consolidation {...props} />;
      case 'impact':
        return (
          <Impact
            key={String(demo) + snapshot.app.bank}
            {...props}
            bank={snapshot.app.bank || ''}
          />
        );
      case 'consumption':
        return <Consumption {...props} />;
      case 'dashboard':
        return <Dashboard {...props} />;
      case 'operations':
        return <Operations {...props} pause={snapshot.app.pause} bank={snapshot.app.bank} />;
      case 'timeline':
        return <Timeline {...props} />;
      case 'graph':
        return <Graph {...props} />;
      case 'audit':
        return <Audit {...props} />;
      case 'memory':
        return <MemoryDesign {...props} />;
      case 'admin':
        return <Admin {...props} bank={bank} banks={snapshot.app.banks} />;
      case 'server':
        return (
          <ServerSettings
            {...props}
            connection={<ServerConnection snapshot={snapshot} run={run} demo={demo} busy={busy} />}
          />
        );
      case 'model-settings':
        return <ModelChoices {...props} />;
      case 'settings':
        return (
          <Settings
            snapshot={snapshot}
            run={run}
            demo={demo}
            setDemo={changeDemo}
            theme={theme}
            setTheme={switchTheme}
            busy={busy}
          />
        );
    }
  }

  return (
    <div className={`app-shell host-${host.toLowerCase()}`}>
      <aside className="sidebar">
        <div className="window-drag" data-tauri-drag-region />
        <div className="sidebar-scroll" ref={sidebarScroll}>
          <div className="brand">
            <Logo busy={spinning} />
            <div>
              <strong>Hindsight</strong>
            </div>
          </div>
          <div className="workspace-wrapper">
            <button
              className="workspace-switch"
              aria-expanded={bankMenu}
              onClick={() => setBankMenu(!bankMenu)}
            >
              <span className="workspace-avatar">
                {bank ? (
                  bankName
                    .split(/[\s-]+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((s: string) => s[0])
                    .join('')
                    .toUpperCase()
                ) : (
                  <Database size={15} />
                )}
              </span>
              <span>
                <strong>{bankName}</strong>
                <small>
                  {bank
                    ? t(
                        `${number(bank.fact_count)} fait${bank.fact_count > 1 ? 's' : ''} en mémoire`,
                        `${number(bank.fact_count)} fact${bank.fact_count === 1 ? '' : 's'} in memory`,
                      )
                    : snapshot.app.connected
                      ? t('Choisissez une banque', 'Choose a memory bank')
                      : t('Serveur non connecté', 'Server not connected')}
                </small>
              </span>
              <ChevronDown size={14} />
            </button>
            {bankMenu && (
              <>
                <button
                  className="menu-dismiss"
                  aria-label={t('Fermer le choix de banque', 'Close memory bank menu')}
                  onClick={() => setBankMenu(false)}
                />
                <div className="bank-menu">
                  <span className="eyebrow">{t('Vos banques', 'Your memory banks')}</span>
                  {snapshot.app.banks.map((b) => (
                    <button
                      key={b.bank_id}
                      onClick={() => {
                        setBankMenu(false);
                        void run('bank.select', { id: b.bank_id });
                      }}
                    >
                      <Database size={15} />
                      <span>{bankLabel(b)}</span>
                      {snapshot.app.bank === b.bank_id && <Check size={14} />}
                    </button>
                  ))}
                  {!snapshot.app.banks.length && (
                    <p className="muted">
                      {snapshot.app.connected
                        ? t('Aucune banque sur ce serveur', 'No memory banks on this server')
                        : t('Serveur Hindsight déconnecté', 'Hindsight server disconnected')}
                    </p>
                  )}
                  <button onClick={() => navigate('admin')}>
                    <Settings2 size={15} />
                    {t('Réglages de la banque', 'Memory bank settings')}
                  </button>
                  <button onClick={() => navigate('memory')}>
                    <Layers3 size={15} />
                    {t('Comportement de la mémoire', 'Memory behavior')}
                  </button>
                </div>
              </>
            )}
          </div>
          <div className="sidebar-label">{t('Votre mémoire', 'Your memory')}</div>
          <nav aria-label={t('Navigation principale', 'Main navigation')}>
            {primary.filter(({ id }) => !generalViews.includes(id)).map((item) => navItem(item))}
          </nav>
          <div className="sidebar-bottom">
            <nav
              className="sidebar-general"
              aria-label={t('Réglages du serveur et de l’application', 'Server and app settings')}
            >
              {primary.filter(({ id }) => generalViews.includes(id)).map((item) => navItem(item))}
            </nav>
            <button
              className={`nav-item ${currentGroup === 'settings' ? 'active' : ''}`}
              aria-current={currentGroup === 'settings' ? 'page' : undefined}
              onClick={() => navigate('settings')}
            >
              <Settings2 size={17} />
              <span>{t('Réglages', 'Settings')}</span>
              <kbd>⌘ ,</kbd>
            </button>
            <div className="connection-footer">
              <span className={`status-dot ${snapshot.app.connected ? 'green' : ''}`} />
              <div>
                <strong>
                  {demo
                    ? t('Espace de démonstration', 'Example workspace')
                    : snapshot.app.connected
                      ? t('Hindsight est connecté', 'Hindsight is connected')
                      : t('Hindsight n’est pas connecté', 'Hindsight is not connected')}
                </strong>
                <span>
                  {demo
                    ? t('Toutes les données sont fictives', 'All data is fictional')
                    : snapshot.app.connected
                      ? t('Votre mémoire est à portée de main', 'Your memory is within reach')
                      : t(
                          'Réessayez ou vérifiez l’adresse du serveur',
                          'Retry or check the server address',
                        )}
                </span>
              </div>
              <IconButton
                icon={RefreshCw}
                label={t('Vérifier la connexion au serveur', 'Check the server connection')}
                disabled={busy}
                onClick={() => void run('connect')}
              />
            </div>
          </div>
        </div>
      </aside>
      <main className={`main-shell ${scrolled ? 'is-scrolled' : ''}`}>
        <header className="topbar" data-tauri-drag-region>
          <div className="breadcrumb">
            {/* Pages globales (réglages, serveur, consommation) : pas de banque dans le fil d’Ariane. */}
            {(needsBank || (route === 'sources' && !!bank)) && (
              <>
                <span>{bankName}</span>
                <ChevronRight size={13} />
              </>
            )}
            {views && (
              <>
                <span>{groupTitle}</span>
                <ChevronRight size={13} />
              </>
            )}
            <strong>{title}</strong>
          </div>
          <div className="topbar-actions">
            {demo ? (
              <button className="demo-badge" onClick={() => changeDemo(false)}>
                <span />
                {t('Exemple · données fictives', 'Example · fictional data')}
                <X size={12} />
              </button>
            ) : host === 'Navigateur' ? (
              <button className="preview-badge" onClick={() => changeDemo(true)}>
                {t('Explorer un exemple', 'Explore an example')}
                <ArrowRight size={12} />
              </button>
            ) : null}
            <button
              className="command-trigger"
              onClick={() => {
                setCommandQuery('');
                setCommandIndex(0);
                setCommand(true);
              }}
            >
              <Search size={15} />
              <span>{t('Aller à…', 'Go to…')}</span>
              <kbd>⌘ K</kbd>
            </button>
            <IconButton
              icon={theme === 'dark' ? Sun : Moon}
              label={
                theme === 'dark'
                  ? t('Activer le thème clair', 'Use light theme')
                  : t('Activer le thème sombre', 'Use dark theme')
              }
              onClick={(event) =>
                switchTheme(theme === 'dark' ? 'light' : 'dark', event.currentTarget)
              }
            />
            <IconButton
              icon={RefreshCw}
              label={t('Actualiser la vue', 'Refresh view')}
              disabled={busy}
              onClick={(event) => {
                turnOnce(event.currentTarget);
                void refresh({ explicit: true });
              }}
            />
          </div>
        </header>
        {busy && (
          <div
            className="top-loading"
            role="status"
            aria-label={t('Action en cours', 'Action in progress')}
          />
        )}
        {pauseBanner ? (
          <div className="pause-banner">
            <span className="status-dot warning" />
            <span>{pauseBanner}</span>
            {/* Rien n'est réécrit sans clic : ce qui n'a pas pu être coupé ou rétabli se relance ici. */}
            {(pauseState?.uncut?.length || pauseState?.unreleased?.length) && (
              <button disabled={busy} onClick={() => void run('pause.reconcile')}>
                {t('Réessayer', 'Try again')}
              </button>
            )}
            <button onClick={() => navigate('operations')}>
              {t('Voir les traitements', 'View processing')}
              <ArrowRight size={13} />
            </button>
          </div>
        ) : null}
        <div
          className="page-scroll"
          onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 2)}
        >
          <div className="page-content">
            {views && (
              <ViewTabs
                label={t(views.label, views.english)}
                views={views.views}
                route={route}
                names={(id) => sections.find((section) => section.id === id)?.label}
                navigate={navigate}
              />
            )}
            <div
              id={`view-panel-${route}`}
              className="page-view"
              role={views ? 'tabpanel' : undefined}
              aria-labelledby={views ? `view-tab-${route}` : undefined}
              tabIndex={views ? 0 : undefined}
            >
              <PageBoundary
                key={`${route}-${snapshot.app.serverURL}-${snapshot.app.bank}-${route === 'sources' ? snapshot.app.folder : ''}-${contextGeneration.current}-${demo}`}
              >
                <Suspense fallback={<Loading />}>{page()}</Suspense>
              </PageBoundary>
            </div>
          </div>
        </div>
      </main>
      <Toast message={toast} onClose={closeToast} />
      {command && (
        <Modal
          palette
          title={t('Un raccourci vers votre mémoire', 'A shortcut to your memory')}
          onClose={() => setCommand(false)}
        >
          <div className="command-search input-with-icon">
            <Search size={19} />
            <input
              autoFocus
              value={commandQuery}
              onChange={(e) => {
                setCommandQuery(e.target.value);
                setCommandIndex(0);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || !commandItems.length) return;
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  const step = event.key === 'ArrowDown' ? 1 : -1;
                  setCommandIndex(
                    (commandActive + step + commandItems.length) % commandItems.length,
                  );
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  commandItems[commandActive]?.run();
                }
              }}
              placeholder={t('Où souhaitez-vous aller ?', 'Where would you like to go?')}
              aria-label={t('Rechercher une vue', 'Find a view')}
            />
          </div>
          <div className="command-results" ref={commandResults}>
            {commandViews.length > 0 && (
              <>
                <div className="command-group">{t('Vues', 'Views')}</div>
                <div className="command-list">
                  {commandViews.map(({ key, icon: Icon, label, hint, run }, index) => (
                    <button
                      key={key}
                      data-active={index === commandActive ? '' : undefined}
                      onMouseMove={() => setCommandIndex(index)}
                      onClick={run}
                    >
                      <Icon size={17} strokeWidth={1.7} />
                      <span>{label}</span>
                      {hint ? <kbd>{hint}</kbd> : <ArrowRight size={15} />}
                    </button>
                  ))}
                </div>
              </>
            )}
            {commandActions.length > 0 && (
              <>
                <div className="command-group">{t('Actions', 'Actions')}</div>
                <div className="command-actions">
                  {commandActions.map(({ key, icon: Icon, label, hint, run }, index) => (
                    <button
                      key={key}
                      data-active={commandViews.length + index === commandActive ? '' : undefined}
                      onMouseMove={() => setCommandIndex(commandViews.length + index)}
                      onClick={run}
                    >
                      <Icon size={17} strokeWidth={1.7} />
                      <span>{label}</span>
                      {hint ? <kbd>{hint}</kbd> : <ArrowRight size={15} />}
                    </button>
                  ))}
                </div>
              </>
            )}
            {!commandItems.length && (
              <p className="command-empty">
                {t('Aucune vue ni action à ce nom.', 'No view or action by that name.')}
              </p>
            )}
          </div>
          <div className="command-footer" aria-hidden="true">
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd>
              {t('Parcourir', 'Browse')}
            </span>
            <span>
              <kbd>↵</kbd>
              {t('Ouvrir', 'Open')}
            </span>
            <span>
              <kbd>esc</kbd>
              {t('Fermer', 'Close')}
            </span>
          </div>
        </Modal>
      )}
      {confirmation && (
        <Modal
          title={confirmation.title}
          subtitle={
            demo
              ? t(
                  'Mode exemple · aucune donnée réelle ne sera modifiée',
                  'Example mode · no real data will be changed',
                )
              : t(
                  'Vérifiez les détails avant de continuer.',
                  'Review the details before continuing.',
                )
          }
          onClose={() => {
            if (!busy) void run('cancel');
          }}
        >
          <div className="confirmation-message">{confirmation.message}</div>
          {confirmation.requiredText && (
            <label className="form-stack">
              {t('Pour confirmer, retapez', 'To confirm, type')} « {confirmation.requiredText} »
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                aria-label={t('Texte de confirmation', 'Confirmation text')}
              />
            </label>
          )}
          <div className="modal-actions">
            <Button disabled={busy} onClick={() => void run('cancel')}>
              {t('Annuler', 'Cancel')}
            </Button>
            <Button
              kind={confirmation.destructive ? 'danger' : 'primary'}
              disabled={
                busy || (!!confirmation.requiredText && typed !== confirmation.requiredText)
              }
              onClick={() =>
                void run('confirm', { id: confirmation.id, typed }).then(() => refresh())
              }
            >
              {busy ? <LoaderCircle size={15} className="spin" /> : null}
              {confirmation.confirmTitle}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Adresse du serveur Hindsight : en tête de Réglages › Serveur. */
function ServerConnection({
  snapshot,
  run,
  demo,
  busy,
}: {
  snapshot: Snapshot;
  run: PageProps['run'];
  demo: boolean;
  busy: boolean;
}) {
  const { t } = useI18n();
  const [url, setURL] = useState(snapshot.app.serverURL);
  useEffect(() => setURL(snapshot.app.serverURL), [snapshot.app.serverURL]);
  return (
    <section className="card settings-card">
      <div className="settings-section-heading">
        <div>
          <h2>{t('Connexion à Hindsight', 'Connect to Hindsight')}</h2>
          <p>
            {t(
              'Le serveur qui conserve les faits et génère les connaissances.',
              'The server that stores facts and builds knowledge.',
            )}
          </p>
        </div>
      </div>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run('server.url', { url });
        }}
      >
        <label>
          {t('Adresse du serveur', 'Server address')}
          <input
            type="url"
            required
            value={url}
            onChange={(e) => setURL(e.target.value)}
            placeholder="http://127.0.0.1:8888"
          />
        </label>
        <Button kind="primary" disabled={busy || demo}>
          {t('Appliquer et reconnecter', 'Apply and reconnect')}
        </Button>
      </form>
      <ErrorNotice message={snapshot.app.connectionError} />
      {snapshot.app.serverURLNotice && (
        <div className="notice" role="status">
          {nativeSystemMessage(snapshot.app.serverURLNotice)}
        </div>
      )}
      <p className="form-hint">
        {t(
          'L’application se connecte à un serveur Hindsight installé séparément. Vous pouvez utiliser un serveur sur ce Mac ou un serveur distant. Aucun serveur n’est installé au premier lancement.',
          'The app connects to a separately installed Hindsight server, on this Mac or remotely. No server is installed when you first open the app.',
        )}
      </p>
      <p className="form-hint">
        {t(
          'Les connexions distantes utilisent HTTPS. Les adresses avec des identifiants intégrés sont refusées.',
          'Remote connections use HTTPS. Addresses with embedded credentials are not allowed.',
        )}
      </p>
    </section>
  );
}

function Settings({
  snapshot,
  run,
  demo,
  setDemo,
  theme,
  setTheme,
  busy,
}: {
  snapshot: Snapshot;
  run: PageProps['run'];
  demo: boolean;
  setDemo: (value: boolean) => void;
  theme: string;
  setTheme: (value: string, origin?: HTMLElement | null) => void;
  busy: boolean;
}) {
  const { t, language, setLanguage } = useI18n();
  return (
    <>
      <PageHeader
        eyebrow={t('À votre façon', 'Make it yours')}
        title={t('Application', 'Application')}
        description={t(
          'Langue, apparence, mises à jour et préférences de l’application.',
          'Language, appearance, updates and application preferences.',
        )}
      />
      <section className="card settings-card">
        <CardHeader
          title={t('Langue', 'Language')}
          subtitle={t('Enregistrée sur cet appareil.', 'Saved on this device.')}
        />
        <label>
          {t('Langue de l’interface', 'Interface language')}
          <select
            aria-label={t('Langue de l’interface', 'Interface language')}
            value={language}
            onChange={(event) => setLanguage(event.target.value as Language)}
          >
            <option value="fr">Français</option>
            <option value="en">English</option>
          </select>
        </label>
        <p className="form-hint">
          {t(
            'Les documents et le contenu fourni par le serveur conservent leur langue d’origine.',
            'Documents and content provided by the server keep their original language.',
          )}
        </p>
      </section>
      <Updates data={snapshot.updates || {}} run={run} demo={demo} busy={busy} />
      <section className="card settings-card">
        <div className="settings-section-heading">
          <div>
            <h2>{t('Apparence', 'Appearance')}</h2>
            <p>
              {t(
                'Thème clair ou sombre, enregistré sur cet appareil.',
                'Light or dark theme, saved on this device.',
              )}
            </p>
          </div>
        </div>
        <div className="theme-choices">
          {[
            ['light', t('Clair', 'Light'), Sun],
            ['dark', t('Sombre', 'Dark'), Moon],
          ].map(([id, label, Icon]: any) => (
            <button
              key={id}
              className={theme === id ? 'selected' : ''}
              onClick={(event) => setTheme(id, event.currentTarget)}
            >
              <div className={`theme-preview ${id}`}>
                <i />
                <i />
                <i />
              </div>
              <span>
                <Icon size={16} />
                {label}
                {theme === id && <Check size={15} />}
              </span>
            </button>
          ))}
        </div>
      </section>
      <section className="card settings-card">
        <div className="settings-section-heading">
          <div>
            <h2>{t('Explorer à votre rythme', 'Explore at your own pace')}</h2>
            <p>
              {t(
                'Un exemple fictif pour découvrir les vues sans toucher à vos données.',
                'Discover the app with a fictional example, without touching your data.',
              )}
            </p>
          </div>
        </div>
        <Button icon={demo ? ArrowLeft : Eye} onClick={() => setDemo(!demo)}>
          {demo
            ? t('Revenir à mes données', 'Return to my data')
            : t('Explorer l’exemple', 'Explore the example')}
        </Button>
      </section>
      <section className="card settings-card">
        <h2>{t('Quelques raccourcis', 'Keyboard shortcuts')}</h2>
        <div className="shortcut-list">
          <div>
            <span>{t('Ouvrir la navigation rapide', 'Open quick navigation')}</span>
            <kbd>⌘ K</kbd>
          </div>
          <div>
            <span>{t('Actualiser la vue', 'Refresh view')}</span>
            <kbd>⌘ R</kbd>
          </div>
          <div>
            <span>{t('Ouvrir les réglages', 'Open settings')}</span>
            <kbd>⌘ ,</kbd>
          </div>
          <div>
            <span>{t('Parcourir les vues principales', 'Browse the main views')}</span>
            <kbd>⌘ 1…7</kbd>
          </div>
        </div>
      </section>
      <p className="page-footnote">
        Hindsight Desktop {appVersion} · {host} · HindsightCore ·{' '}
        {t('macOS 15 et plus', 'macOS 15 or later')}
      </p>
      <p className="page-footnote">
        {t(
          'Client communautaire indépendant, sans affiliation à Hindsight AI (Vectorize AI, Inc.).',
          'Independent community client, not affiliated with Hindsight AI (Vectorize AI, Inc.).',
        )}{' '}
        {[
          ['LICENSE', t('Licence', 'License')],
          ['PRIVACY.md', t('Confidentialité', 'Privacy')],
          ['NOTICE', t('Attributions', 'Attributions')],
        ].map(([file, label]) => (
          <button
            key={file}
            className="inline-link"
            onClick={() =>
              void run('external.open', {
                url: `https://github.com/paabL/hindsight-desktop/blob/main/${file}`,
              })
            }
          >
            {label}
          </button>
        ))}
      </p>
    </>
  );
}
