import { useId } from 'react';
import { accountLogo } from '../provider-logos';

/**
 * Logo décoratif d'un compte (page Modèles › Comptes), à côté du nom déjà écrit en texte :
 * aria-hidden, sans <title>. SVG inline dessinés ici — légers, locaux, aucun appel réseau.
 * Couleurs choisies pour rester lisibles sur les thèmes clair et sombre ; celui d'OpenAI
 * suit currentColor (l'encre du thème), celui de Hindsight reprend les couleurs du favicon.
 * Ce sont des évocations simplifiées, pas les assets officiels des marques.
 */
export function AccountLogo({ id }: { id: string }) {
  const kind = accountLogo(id);
  const irisId = useId();
  if (!kind) return null;
  switch (kind) {
    case 'claude':
      // « Spark » de Claude : étoile à huit rayons arrondis, terracotta de la marque.
      return (
        <svg className="account-logo" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <g stroke="#d97757" strokeWidth={2.4} strokeLinecap="round">
            <path d="M12 3.6v16.8" />
            <path d="M3.6 12h16.8" />
            <path d="M6.1 6.1l11.8 11.8" />
            <path d="M17.9 6.1L6.1 17.9" />
          </g>
        </svg>
      );
    case 'openai':
      // Rosace à six pétales, monochrome comme le logo officiel : suit l'encre du thème.
      return (
        <svg className="account-logo" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <g fill="none" stroke="currentColor" strokeWidth={1.5}>
            {[0, 60, 120, 180, 240, 300].map((angle) => (
              <ellipse
                key={angle}
                cx={12}
                cy={12}
                rx={8.6}
                ry={3.4}
                transform={`rotate(${angle} 12 12)`}
              />
            ))}
          </g>
        </svg>
      );
    case 'antigravity':
      // Fleur à quatre pétales aux couleurs de Google, qui édite Antigravity.
      return (
        <svg className="account-logo" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <ellipse
            cx={8.6}
            cy={8.6}
            rx={3.1}
            ry={6.4}
            transform="rotate(-45 8.6 8.6)"
            fill="#4285f4"
          />
          <ellipse
            cx={15.4}
            cy={8.6}
            rx={3.1}
            ry={6.4}
            transform="rotate(45 15.4 8.6)"
            fill="#ea4335"
          />
          <ellipse
            cx={8.6}
            cy={15.4}
            rx={3.1}
            ry={6.4}
            transform="rotate(45 8.6 15.4)"
            fill="#fbbc05"
          />
          <ellipse
            cx={15.4}
            cy={15.4}
            rx={3.1}
            ry={6.4}
            transform="rotate(-45 15.4 15.4)"
            fill="#34a853"
          />
        </svg>
      );
    case 'hindsight':
      // L’œil de l’icône de l’app (public/favicon.svg), simplifié : iris dégradé, pupille, reflet.
      return (
        <svg className="account-logo" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id={irisId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#3f8ff0" />
              <stop offset="1" stopColor="#12bfaa" />
            </linearGradient>
          </defs>
          <circle cx={12} cy={12} r={9.2} fill={`url(#${irisId})`} />
          <circle cx={12} cy={12} r={4.4} fill="#0c2340" />
          <circle cx={10.4} cy={10.4} r={1.5} fill="#ffffff" opacity={0.92} />
        </svg>
      );
  }
}
