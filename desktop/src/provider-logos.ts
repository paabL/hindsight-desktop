/**
 * Logos décoratifs des comptes de la page Modèles, dessinés en local dans
 * components/AccountLogo.tsx (SVG inline : aucun fichier à charger, aucun appel réseau).
 * Les identifiants sont ceux des comptes du serveur (LLMAccount, LLMConnections.swift).
 */
export type AccountLogoKind = 'claude' | 'openai' | 'antigravity' | 'hindsight';
const accountLogos: Record<string, AccountLogoKind> = {
  'claude-code': 'claude',
  'openai-codex': 'openai',
  antigravity: 'antigravity',
  hindsight: 'hindsight',
};
/** Le logo du compte, ou undefined si ce fournisseur n'en a pas : on n'affiche alors rien. */
export function accountLogo(id: string): AccountLogoKind | undefined {
  return accountLogos[id];
}
