import {
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronRight,
  FileText,
  X,
  type LucideIcon,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { nativeRequest } from './transport';
import { getLocale, translate as tr, useI18n } from './i18n';

// Formateurs créés une seule fois : en construire un par appel coûtait environ 30 µs, soit 150 ms
// pour une liste de 5 000 dates à chaque rendu.
const numberFormats = new Map<
  string,
  { standard: Intl.NumberFormat; compact: Intl.NumberFormat; money: Intl.NumberFormat }
>();
function formats() {
  const locale = getLocale();
  let value = numberFormats.get(locale);
  if (!value) {
    value = {
      standard: new Intl.NumberFormat(locale, { notation: 'standard', maximumFractionDigits: 0 }),
      compact: new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }),
      money: new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: 2,
      }),
    };
    numberFormats.set(locale, value);
  }
  return value;
}
type DateFormats = {
  offset: number;
  locale: string;
  day: Intl.DateTimeFormat;
  time: Intl.DateTimeFormat;
  dayYear: Intl.DateTimeFormat;
  timeYear: Intl.DateTimeFormat;
};
let dateFormats: DateFormats | undefined;
/** Jour et mois ; l'année s'ajoute dès que la date n'est pas de l'année en cours (comme les dates du moteur). */
function dateFormat(full: boolean, withYear: boolean) {
  // Recréés si le fuseau de la machine change en cours de session, comme un formateur créé à chaque appel.
  const offset = new Date().getTimezoneOffset();
  const locale = getLocale();
  if (dateFormats?.offset !== offset || dateFormats?.locale !== locale) {
    const day = { day: 'numeric', month: 'short' } as const;
    const time = { ...day, hour: '2-digit', minute: '2-digit' } as const;
    dateFormats = {
      offset,
      locale,
      day: new Intl.DateTimeFormat(locale, day),
      time: new Intl.DateTimeFormat(locale, time),
      dayYear: new Intl.DateTimeFormat(locale, { ...day, year: 'numeric' }),
      timeYear: new Intl.DateTimeFormat(locale, { ...time, year: 'numeric' }),
    };
  }
  if (withYear) return full ? dateFormats.timeYear : dateFormats.dayYear;
  return full ? dateFormats.time : dateFormats.day;
}

export const number = (n: unknown, compact = false) =>
  typeof n === 'number' ? formats()[compact ? 'compact' : 'standard'].format(n) : '—';
export const money = (n: unknown) => (typeof n === 'number' ? formats().money.format(n) : '—');
export function date(value: unknown, full = false) {
  if (!value) return tr('Date inconnue', 'Unknown date');
  const d = new Date(String(value));
  return Number.isNaN(d.getTime())
    ? tr('Date inconnue', 'Unknown date')
    : dateFormat(full, d.getFullYear() !== new Date().getFullYear()).format(d);
}
export const display = (value: unknown) =>
  typeof value === 'string' ? value : JSON.stringify(value, null, 2);
export const shortName = (value: string) => value?.split('/').filter(Boolean).at(-1) || value;
/** Nom d’une banque à l’écran : son nom (ce que « Renommer » modifie) avant l’alias affiché, qui n’est
 * qu’un second identifiant, et l’identifiant en dernier recours. */
export function bankLabel(
  bank?: { bank_id?: unknown; name?: unknown; display_alias?: unknown } | null,
) {
  if (!bank) return '';
  const id = typeof bank.bank_id === 'string' ? bank.bank_id : '';
  const name = typeof bank.name === 'string' ? bank.name.trim() : '';
  const alias = typeof bank.display_alias === 'string' ? bank.display_alias : '';
  return (name && name !== id ? name : '') || alias || name || id;
}

// Le tourbillon Iris de l'icône de l'application, avec ses couleurs : deux bras identiques, face à face
// autour de l'iris, qui vont du bleu au turquoise.
const irisDots: [number, number, number, string][] = [
  [98.44, 47.94, 6, '#2f63e0'],
  [84.37, 33.78, 5.43, '#2972de'],
  [67.68, 29.14, 4.87, '#2380db'],
  [53.08, 32, 4.3, '#1e8fd9'],
  [42.69, 39.17, 3.73, '#199dcb'],
  [36.66, 47.8, 3.17, '#16aab9'],
  [34.06, 55.98, 2.6, '#12b8a6'],
  [29.56, 80.06, 6, '#2f63e0'],
  [43.63, 94.22, 5.43, '#2972de'],
  [60.32, 98.86, 4.87, '#2380db'],
  [74.92, 96, 4.3, '#1e8fd9'],
  [85.31, 88.83, 3.73, '#199dcb'],
  [91.34, 80.2, 3.17, '#16aab9'],
  [93.94, 72.02, 2.6, '#12b8a6'],
];
// Points par bras : ceux de même rang s'allument ensemble sur les deux bras, et le tourbillon reste symétrique.
const irisArm = irisDots.length / 2;
/** La marque. `busy` anime le tourbillon : c'est aussi l'indicateur d'une action en cours. */
export function Logo({ small = false, busy = false }: { small?: boolean; busy?: boolean }) {
  const gradient = useId();
  return (
    <span
      className={`brandmark ${small ? 'small' : ''} ${busy ? 'is-busy' : ''}`}
      aria-hidden="true"
    >
      <svg viewBox="21 21 86 86">
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#3f8ff0" />
            <stop offset="1" stopColor="#12bfaa" />
          </linearGradient>
        </defs>
        {irisDots.map(([cx, cy, r, fill], index) => (
          <circle
            key={index}
            cx={cx}
            cy={cy}
            r={r}
            fill={fill}
            style={{ '--i': index % irisArm } as CSSProperties}
          />
        ))}
        <path
          fill={`url(#${gradient})`}
          fillRule="evenodd"
          d="M52 64a12 12 0 1 0 24 0a12 12 0 1 0-24 0ZM58.84 64a5.16 5.16 0 1 0 10.32 0a5.16 5.16 0 1 0-10.32 0Z"
        />
      </svg>
    </span>
  );
}

/** Place l'indicateur glissant d'un groupe (onglets, barre latérale) sur son élément actif : sa position
 * et sa taille vont dans des variables CSS, que la feuille de styles anime. Sans élément actif, l'attribut
 * disparaît et la feuille retombe sur son rendu statique. */
export function useSlidingIndicator(
  ref: RefObject<HTMLElement | null>,
  selector: string,
  axis: 'x' | 'y' = 'x',
) {
  const place = useRef(() => {});
  place.current = () => {
    const container = ref.current;
    if (!container) return;
    const active = container.querySelector<HTMLElement>(selector);
    if (!active || active.offsetParent !== container) {
      container.removeAttribute('data-indicator');
      return;
    }
    if (axis === 'x') {
      container.style.setProperty('--ind-left', `${active.offsetLeft}px`);
      container.style.setProperty('--ind-width', `${active.offsetWidth}px`);
    } else {
      container.style.setProperty('--ind-top', `${active.offsetTop}px`);
      container.style.setProperty('--ind-height', `${active.offsetHeight}px`);
    }
    if (!container.hasAttribute('data-indicator')) {
      // Première mise en place sans animation ; les suivantes glissent.
      container.setAttribute('data-indicator', '');
      requestAnimationFrame(() => {
        if (container.hasAttribute('data-indicator'))
          container.setAttribute('data-indicator', 'ready');
      });
    }
  };
  useLayoutEffect(() => place.current());
  useEffect(() => {
    const container = ref.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    // Fenêtre redimensionnée, police chargée, libellés traduits : l'indicateur suit sans glisser.
    const observer = new ResizeObserver(() => {
      container.removeAttribute('data-indicator');
      place.current();
    });
    observer.observe(container);
    for (const child of Array.from(container.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [ref]);
}

const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Un nombre qui compte jusqu'à sa valeur : depuis zéro à l'ouverture, depuis l'ancienne valeur ensuite. */
export function AnimatedNumber({
  value,
  format = number,
}: {
  value: unknown;
  format?: (n: unknown) => string;
}) {
  const target = typeof value === 'number' && Number.isFinite(value) ? value : null;
  const still = () => reducedMotion() || document.hidden;
  const [shown, setShown] = useState<number | null>(() =>
    target === null || still() ? target : 0,
  );
  const current = useRef(shown ?? 0);
  useEffect(() => {
    if (target === null || still() || current.current === target) {
      current.current = target ?? 0;
      setShown(target);
      return;
    }
    const start = current.current;
    const began = performance.now();
    const whole = Number.isInteger(target) && Number.isInteger(start);
    let frame = requestAnimationFrame(function tick(now) {
      const progress = Math.min(1, (now - began) / 650);
      const eased = 1 - (1 - progress) ** 4;
      const between = start + (target - start) * eased;
      current.current = progress === 1 ? target : whole ? Math.round(between) : between;
      setShown(current.current);
      if (progress < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return <>{format(target === null ? value : shown)}</>;
}

export function Button({
  children,
  icon: Icon,
  kind = 'secondary',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: LucideIcon;
  kind?: 'primary' | 'secondary' | 'ghost' | 'danger';
  children?: ReactNode;
}) {
  return (
    <button
      type={props.onClick ? 'button' : 'submit'}
      {...props}
      className={`button ${kind} ${className}`}
    >
      {Icon && <Icon size={16} strokeWidth={1.8} />} {children}
    </button>
  );
}
export function IconButton({
  icon: Icon,
  label,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string }) {
  return (
    <button
      type="button"
      {...props}
      className={`icon-button ${props.className || ''}`}
      aria-label={label}
      title={label}
    >
      <Icon size={18} strokeWidth={1.7} />
    </button>
  );
}
export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: string }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
export function ErrorNotice({ message }: { message?: string | null }) {
  return message ? (
    <div className="notice error" role="alert">
      <AlertCircle size={17} />
      <span>{message}</span>
    </div>
  ) : null;
}
export function Empty({
  icon: Icon = FileText,
  title,
  description,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon size={28} strokeWidth={1.3} />
      </span>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="header-actions">{actions}</div>
    </div>
  );
}
export function CardHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="card-header">
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
export function Metric({
  label,
  value,
  note,
  icon: Icon,
  tone = 'accent',
  onClick,
}: {
  label: string;
  value: ReactNode;
  note?: string;
  icon: LucideIcon;
  tone?: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <div className="metric-top">
        <span>{label}</span>
      </div>
      <strong>{value}</strong>
      {note && <p>{note}</p>}
    </>
  );
  return onClick ? (
    <button type="button" className="metric metric-link" onClick={onClick}>
      {content}
    </button>
  ) : (
    <article className="metric">{content}</article>
  );
}
export function Tabs({
  value,
  onChange,
  items,
}: {
  value: string;
  onChange: (s: string) => void;
  items: { id: string; label: string; count?: number }[];
}) {
  const list = useRef<HTMLDivElement>(null);
  useSlidingIndicator(list, 'button.active');
  return (
    <div className="tabs" role="tablist" ref={list}>
      {items.map((item, index) => (
        <button
          type="button"
          key={item.id}
          role="tab"
          aria-selected={value === item.id}
          tabIndex={value === item.id ? 0 : -1}
          className={value === item.id ? 'active' : ''}
          onClick={() => onChange(item.id)}
          onKeyDown={(event) => {
            const next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? items.length - 1
                  : event.key === 'ArrowRight'
                    ? (index + 1) % items.length
                    : event.key === 'ArrowLeft'
                      ? (index + items.length - 1) % items.length
                      : -1;
            if (next < 0) return;
            event.preventDefault();
            event.currentTarget.parentElement
              ?.querySelectorAll<HTMLElement>('[role="tab"]')
              [next]?.focus();
            onChange(items[next].id);
          }}
        >
          {item.label}
          {item.count != null && <span>{number(item.count)}</span>}
        </button>
      ))}
    </div>
  );
}
export function Modal({
  title,
  children,
  onClose,
  wide = false,
  palette = false,
  subtitle,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  /** Navigation rapide : en haut de la fenêtre, sans en-tête visible (le titre reste annoncé). */
  palette?: boolean;
  subtitle?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const preferredFocus = useRef<() => HTMLElement | undefined>(() => undefined);
  const openedAt = useRef(Date.now());
  // Une boîte ouverte pendant une action a ses boutons désactivés : le focus les rejoint dès qu'ils sont
  // utilisables, tant que personne n'a encore rien choisi.
  useEffect(() => {
    const active = document.activeElement;
    if (
      (active !== ref.current && active !== document.body) ||
      Date.now() - openedAt.current > 3000
    )
      return;
    preferredFocus.current()?.focus();
  });
  useEffect(() => {
    const old = document.activeElement as HTMLElement;
    const container = ref.current;
    const focusable = () => {
      const collapsed = Array.from(container?.querySelectorAll('details:not([open])') || []);
      return Array.from(
        container?.querySelectorAll<HTMLElement>(
          'button,input,textarea,select,summary,[tabindex],a[href]',
        ) || [],
      ).filter(
        (element) =>
          !element.matches(':disabled') &&
          element.tabIndex >= 0 &&
          !element.closest('[inert]') &&
          !collapsed.some(
            (details) =>
              details.contains(element) &&
              !details.querySelector(':scope > summary')?.contains(element),
          ) &&
          element.getClientRects().length > 0 &&
          getComputedStyle(element).visibility !== 'hidden',
      );
    };
    preferredFocus.current = () => {
      // Le focus va au champ, sinon à l'action principale (Annuler pour une action destructive), jamais à
      // la croix de fermeture : Retour confirme comme dans une alerte macOS.
      const list = focusable();
      return (
        list.find((element) => element.matches('[autofocus],input,textarea')) ||
        list.find((element) => element.matches('.modal-actions .button.primary')) ||
        list.find((element) => element.matches('.modal-actions .button')) ||
        list.find((element) => !element.closest('.modal-header'))
      );
    };
    (preferredFocus.current() || container)?.focus();
    const listener = (event: KeyboardEvent) => {
      if (
        document.querySelectorAll('.modal').item(document.querySelectorAll('.modal').length - 1) !==
        container
      )
        return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
      }
      if (event.key === 'Tab') {
        const list = focusable();
        if (!list.length) {
          event.preventDefault();
          container?.focus();
          return;
        }
        const first = list[0],
          last = list[list.length - 1];
        if (!list.includes(document.activeElement as HTMLElement)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', listener);
    return () => {
      document.removeEventListener('keydown', listener);
      old?.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={`modal ${wide ? 'wide' : ''} ${palette ? 'palette' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <div className="modal-header">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <IconButton icon={X} label={tr('Fermer', 'Close')} onClick={onClose} />
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
// Mémorisé : sans cela, chaque réponse du moteur faisait réanalyser tout le Markdown affiché.
export const Markdown = memo(function Markdown({
  text,
  highlight = '',
}: {
  text?: string | null;
  highlight?: string;
}) {
  const { t } = useI18n();
  const highlightPlugin = () => (tree: any) => {
    const query = highlight.trim().toLocaleLowerCase(getLocale());
    if (!query) return;
    const visit = (node: any) => {
      if (!node.children) return;
      node.children = node.children.flatMap((child: any) => {
        if (child.type !== 'text') {
          visit(child);
          return [child];
        }
        const value = child.value as string,
          lower = value.toLocaleLowerCase(getLocale());
        const parts = [];
        let start = 0,
          index = lower.indexOf(query);
        while (index >= 0) {
          if (index > start) parts.push({ type: 'text', value: value.slice(start, index) });
          parts.push({
            type: 'emphasis',
            data: { hName: 'mark' },
            children: [{ type: 'text', value: value.slice(index, index + query.length) }],
          });
          start = index + query.length;
          index = lower.indexOf(query, start);
        }
        if (start < value.length) parts.push({ type: 'text', value: value.slice(start) });
        return parts.length ? parts : [child];
      });
    };
    visit(tree);
  };
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, highlightPlugin]}
        components={{
          a: ({ href, children }) => (
            <button
              type="button"
              className="inline-link"
              title={href}
              onClick={() => {
                if (href && /^(https:\/\/|codex:|claude:)/.test(href))
                  void nativeRequest('external.open', { url: href }).catch(() => {});
              }}
            >
              {children}
              <ArrowUpRight size={12} />
            </button>
          ),
          img: ({ alt }) => (
            <span className="image-placeholder">
              {t('Image :', 'Image:')} {alt || t('pièce jointe', 'attachment')}
            </span>
          ),
        }}
      >
        {text || ''}
      </ReactMarkdown>
    </div>
  );
});
export function Loading() {
  return (
    <div className="loading-state" role="status">
      <Logo busy />
      <span>{tr('Chargement de votre mémoire…', 'Loading your memory…')}</span>
    </div>
  );
}
export function Success({ children }: { children: ReactNode }) {
  return (
    <div className="notice success">
      <CheckCircle2 size={17} />
      {children}
    </div>
  );
}
export function Step({
  number: n,
  title,
  text,
  active = false,
}: {
  number: number;
  title: string;
  text: string;
  active?: boolean;
}) {
  return (
    <div className={`pipeline-step ${active ? 'active' : ''}`}>
      <span>{active ? <Check size={14} /> : n}</span>
      <div>
        <strong>{title}</strong>
        <p>{text}</p>
      </div>
      <ChevronRight size={14} />
    </div>
  );
}
