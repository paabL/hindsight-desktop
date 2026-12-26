import {
  Activity,
  BarChart3,
  BookOpen,
  Combine,
  Cpu,
  Database,
  FileText,
  GitBranch,
  History,
  House,
  Layers3,
  LayoutDashboard,
  Network,
  ScanSearch,
  ScrollText,
  Server,
  Settings,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { Section } from './types';
import { translate as t } from './i18n-core';

type View = Exclude<Section, 'documents'>;
type Label = [string, string];
type Destination = {
  title: Label;
  icon: LucideIcon;
  aliases?: string;
  shortcut?: string;
};

// Identifiants du pont conservés. Une seule définition pour les titres, le fil et ⌘K.
export const views: Record<View, Destination> = {
  dashboard: {
    title: ['Accueil', 'Home'],
    icon: House,
    aliases: 'Vue d’ensemble Overview',
    shortcut: '1',
  },
  facts: {
    title: ['Faits', 'Facts'],
    icon: Layers3,
    aliases: 'Observations Expérience World',
    shortcut: '2',
  },
  consolidation: { title: ['Consolidation', 'Consolidation'], icon: Combine },
  timeline: { title: ['Chronologie', 'Timeline'], icon: GitBranch },
  graph: { title: ['Graphe', 'Graph'], icon: Network, aliases: 'Relations' },
  models: {
    title: ['Pages', 'Pages'],
    icon: BookOpen,
    aliases: 'Connaissances Knowledge Modèles mentaux Mental models',
    shortcut: '3',
  },
  search: {
    title: ['Recall', 'Recall'],
    icon: ScanSearch,
    aliases: 'Recherche Search Texte exact Exact text',
    shortcut: '4',
  },
  reflect: { title: ['Reflect', 'Reflect'], icon: Sparkles, aliases: 'Réponses Answers Synthèse' },
  sources: {
    title: ['Documents', 'Documents'],
    icon: FileText,
    aliases: 'Sources Dossiers Folders Catalogue Catalog Retain',
    shortcut: '5',
  },
  entities: { title: ['Entités', 'Entities'], icon: Users },
  admin: {
    title: ['Général', 'General'],
    icon: LayoutDashboard,
    aliases: 'Profil Profile Directives',
  },
  memory: {
    title: ['Configuration', 'Configuration'],
    icon: SlidersHorizontal,
    aliases: 'Comportement de la mémoire Memory behavior',
  },
  operations: {
    title: ['Opérations', 'Operations'],
    icon: Activity,
    aliases: 'Activité Activity Traitements Processing Pause',
    shortcut: '6',
  },
  audit: {
    title: ['Journaux', 'Logs'],
    icon: ScrollText,
    aliases: 'Audit LLM Requests Activité Activity',
  },
  impact: { title: ['Impact', 'Impact'], icon: History, aliases: 'Activité Activity' },
  'model-settings': {
    title: ['Modèles', 'Models'],
    icon: Cpu,
    aliases: 'Comptes Accounts',
    shortcut: '7',
  },
  consumption: {
    title: ['Consommation', 'Usage'],
    icon: BarChart3,
    aliases: 'Coûts Costs Budget Activité Activity',
  },
  settings: {
    title: ['Application', 'Application'],
    icon: Settings2,
    aliases: 'Langue Language Thème Theme Updates Mises à jour',
    shortcut: ',',
  },
  server: { title: ['Serveur', 'Server'], icon: Server, aliases: 'Connexion Connection' },
};
export const ids = Object.keys(views) as View[];
export const groupTabs = {
  facts: {
    title: ['Souvenirs', 'Memories'],
    icon: Database,
    items: ['facts', 'consolidation', 'timeline', 'graph'],
  },
  admin: {
    title: ['Configuration de la banque', 'Bank Configuration'],
    icon: Settings,
    items: ['admin', 'memory', 'operations', 'audit', 'impact'],
  },
  settings: { title: ['Réglages', 'Settings'], icon: Settings2, items: ['settings', 'server'] },
} satisfies Record<string, { title: Label; icon: LucideIcon; items: View[] }>;
export const bankViews = [
  'dashboard',
  'facts',
  'models',
  'search',
  'reflect',
  'sources',
  'entities',
  'admin',
] as const;
export const globalViews = ['model-settings', 'consumption', 'settings'] as const;
export type NavigationGroup = (typeof bankViews)[number] | (typeof globalViews)[number];
export function groupFor(id: View): NavigationGroup {
  for (const key of Object.keys(groupTabs) as (keyof typeof groupTabs)[]) {
    const items: readonly View[] = groupTabs[key].items;
    if (items.includes(id)) return key;
  }
  return id as NavigationGroup;
}
export function navGroup(group: NavigationGroup) {
  return group === 'facts' || group === 'admin' || group === 'settings'
    ? groupTabs[group]
    : undefined;
}
export const viewLabel = (id: View) => t(...views[id].title);
export function groupLabel(id: NavigationGroup) {
  const [fr, en] = (navGroup(id) ?? views[id]).title;
  return t(fr, en);
}
export const normalize = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase().trim();
export function matchesView(id: View, query: string) {
  const view = views[id];
  const group = navGroup(groupFor(id));
  const terms = normalize([...(group?.title ?? []), ...view.title, view.aliases || ''].join(' '));
  return normalize(query)
    .split(/\s+/)
    .every((word) => terms.includes(word));
}
export function routeFromHash(): View {
  const id = location.hash.slice(1);
  // Anciens liens du Mac et noms utilisés par le Control Plane.
  const aliases: Record<string, View> = {
    coverage: 'sources',
    documents: 'sources',
    home: 'dashboard',
    data: 'facts',
    memories: 'facts',
    pages: 'models',
    recall: 'search',
    profile: 'admin',
  };
  if (Object.hasOwn(aliases, id)) return aliases[id];
  return ids.find((view) => view === id) ?? 'dashboard';
}
export type { View };
