import { useState } from 'react';
import { ChevronRight, RotateCw, History } from 'lucide-react';
import { translate as t, useI18n } from '../i18n';
import { PageHeader, Button, Tabs, Badge, Empty } from '../ui';
import {
  discoveries,
  outcomes,
  diagnostics,
  groupEvents,
  signal,
  type EventRow,
  type Review,
} from '../impact';
import type { PageProps } from '../types';
import '../styles/impact.css';

const agentName = (s: string) =>
  (
    ({ 'claude-code': 'Claude', codex: 'Codex', 'antigravity-cli': 'Antigravity' }) as Record<
      string,
      string
    >
  )[s] || s;
function labels(): Record<string, string> {
  return {
    ok: t('disponible', 'available'),
    timeout: t('délai dépassé', 'timed out'),
    error: t('erreur', 'error'),
    possible: t('Proposition à vérifier', 'Possible suggestion'),
    all: t('Tout', 'All'),
    action: t('Action réalisée', 'Action taken'),
    spontaneous: t('Spontané', 'Unprompted'),
    assisted: t('Après un indice', 'After a hint'),
    missed: t('Occasion manquée', 'Missed opportunity'),
    unclear: t('Indéterminé', 'Unclear'),
    proposal: t('Piste proposée', 'Suggested idea'),
    corrected: t('Correction appliquée', 'Correction applied'),
    undone: t('Correction annulée', 'Correction undone'),
    correction: t('Rectification retrouvée', 'Earlier correction found'),
    cited: t('Mémoire citée', 'Memory cited'),
    matched: t('Source mentionnée', 'Source mentioned'),
    consulted: t('Outil sollicité', 'Tool requested'),
    memory: t('Souvenir fourni', 'Memory returned'),
    local: t('Piste locale seule', 'Local lead only'),
    delivered: t('Piste fournie', 'Lead returned'),
    quiet: t('Sans piste', 'No lead'),
    unavailable: t('Indisponible', 'Unavailable'),
    helpful: t('Utile', 'Helpful'),
    avoided: t('Erreur évitée', 'Mistake avoided'),
    wrong: t('Trompeur', 'Misleading'),
    ignored: t('Sans effet', 'No effect'),
    idea: t('Idée retenue', 'Idea adopted'),
    gain: t('Mieux avec la banque', 'Better with memory'),
    same: t('Résultat identique', 'Same result'),
    loss: t('Moins bien avec la banque', 'Worse with memory'),
  };
}
function load(key: string): Record<string, Review> {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}') || {};
  } catch {
    return {};
  }
}
function MemorySource({
  id,
  run,
  busy,
  demo,
}: Pick<PageProps, 'run' | 'busy' | 'demo'> & { id: string }) {
  const [detail, setDetail] = useState<{ text?: string; document_id?: string }>();
  if (!demo && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) return <p>{id}</p>;
  return (
    <div>
      <Button
        disabled={busy}
        onClick={async () => {
          if (detail) return setDetail(undefined);
          const result = await run('fact.open', { id });
          const raw = result?.raw;
          setDetail(
            raw && raw.id === id && typeof raw.text === 'string'
              ? {
                  text: raw.text,
                  document_id: typeof raw.document_id === 'string' ? raw.document_id : undefined,
                }
              : {},
          );
        }}
      >
        {detail ? t('Fermer', 'Close') : t('Lire le souvenir', 'Read memory')} · {id.slice(0, 8)}
      </Button>
      {detail && (
        <div>
          <p>
            {detail.text ||
              t('Souvenir indisponible dans cette banque.', 'Memory unavailable in this bank.')}
          </p>
          <p>
            {t('Version actuelle', 'Current version')} ·{' '}
            {detail.document_id && <>{detail.document_id} · </>}
            {id}
          </p>
        </div>
      )}
    </div>
  );
}
export default function Impact({
  bank,
  data,
  demo,
  refresh,
  run,
  busy,
  navigate,
}: PageProps & { bank: string }) {
  useI18n();
  const name = labels();
  const [view, setView] = useState('cases'),
    [days, setDays] = useState(7),
    [agent, setAgent] = useState('all'),
    [filter, setFilter] = useState('activity');
  const [limit, setLimit] = useState(20),
    [err, setErr] = useState(false);
  const storage = 'impact-v1/' + bank;
  const [reviews, setReviews] = useState<Record<string, Review>>(() => (demo ? {} : load(storage)));
  const events: EventRow[] = data.events ?? [];
  const since = Date.now() - days * 86400000;
  const all = groupEvents(events, since, agent);
  const stats = diagnostics(all);
  const found = discoveries(all, reviews);
  const agents = [...new Set(events.map((e) => e.harness))];
  const label = (k: string) => reviews[k]?.label;
  const opinions = ['helpful', 'avoided', 'idea', 'action', 'ignored', 'wrong'];
  const shown = all.filter((c) => {
    if (filter === 'all') return true;
    if (filter === 'corrections') return !!c.correction || signal(c) === 'correction';
    if (filter === 'judged') return !!label(c.key);
    if (filter === 'citations') return c.usage?.credited || c.review;
    if (filter === 'proposals') return c.usage?.proposal || signal(c) === 'proposal';
    if (filter === 'connections') return found.has(c.key);
    if (outcomes.some((k) => k === filter)) return found.get(c.key)?.kind === filter;
    if (filter === 'activity')
      return found.has(c.key) || !!c.review || !!c.usage || !!c.correction || !!reviews[c.key];
    return label(c.key) === filter;
  });
  function update(k: string, r: Review) {
    const next = { ...reviews, [k]: { ...reviews[k], ...r } };
    if (!next[k].label && !next[k].comparison && !next[k].finding) delete next[k];
    try {
      if (!demo) localStorage.setItem(storage, JSON.stringify(next));
      setErr(false);
      setReviews(next);
    } catch {
      setErr(true);
    }
  }
  const tally = (s: string) => all.filter((c) => reviews[c.key]?.comparison === s).length;
  const date = (d: number) =>
    new Date(d).toLocaleString(undefined, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  const evidence = all.filter((c) => c.review || c.usage?.credited).length;
  const reviewed = all.filter((c) => label(c.key)).length;
  const applied = all.filter((c) => signal(c) === 'corrected').length;
  const metrics = (pairs: [string, string | number][]) => (
    <div className="impact-metrics">
      {pairs.map(([label, value]) => (
        <div key={label}>
          <strong>{value}</strong>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
  return (
    <>
      <PageHeader
        title={t('Impact de la mémoire', 'Memory impact')}
        description={t(
          'Qu’a retrouvé l’agent et quelle suite a été donnée ?',
          'What did the agent find and what happened next?',
        )}
        actions={
          <Button icon={RotateCw} disabled={busy} onClick={() => void refresh()}>
            {t('Actualiser', 'Refresh')}
          </Button>
        }
      />
      <div className="impact">
        {data.unsupported ? (
          <Empty
            title={t('Serveur local requis', 'Local server required')}
            description={t(
              'Cette vue lit les journaux locaux du serveur sur le port 8888.',
              'This view reads local logs for the server on port 8888.',
            )}
          />
        ) : (
          <>
            <div className="impact-tools">
              <Tabs
                value={view}
                onChange={setView}
                items={[
                  { id: 'cases', label: t('Cas observés', 'Cases') },
                  { id: 'health', label: t('Rappels', 'Recall') },
                  { id: 'compare', label: t('Mesurer le gain', 'Measure gains') },
                ]}
              />
              <select
                aria-label={t('Agent', 'Agent')}
                value={agent}
                onChange={(e) => {
                  setAgent(e.target.value);
                  setLimit(20);
                }}
              >
                <option value="all">{t('Tous les agents', 'All agents')}</option>
                {agents.map((a) => (
                  <option key={a} value={a}>
                    {agentName(a)}
                  </option>
                ))}
              </select>
              <select
                aria-label={t('Période', 'Period')}
                value={days}
                onChange={(e) => {
                  setDays(+e.target.value);
                  setLimit(20);
                }}
              >
                {[1, 7, 30].map((d) => (
                  <option key={d} value={d}>
                    {d === 1 ? '24 h' : d + ' ' + t('jours', 'days')}
                  </option>
                ))}
              </select>
            </div>
            {data.limited && (
              <p className="notice">
                {t(
                  'Historique limité aux événements récents disponibles sur ce Mac.',
                  'History is limited to recent events available on this Mac.',
                )}
              </p>
            )}
            {err && (
              <p role="alert">
                {t(
                  'Impossible de conserver cet avis sur ce Mac.',
                  'Could not save this review on this Mac.',
                )}
              </p>
            )}
            {view === 'health' ? (
              <>
                {metrics([
                  [t('Demandes', 'Attempts'), stats.total],
                  [name.delivered, stats.delivered],
                  [name.quiet, stats.quiet],
                  [name.unavailable, stats.unavailable],
                ])}
                <section className="card impact-block">
                  <h2>{t('Disponibilité par agent', 'Availability by agent')}</h2>
                  <div className="impact-table">
                    <table>
                      <thead>
                        <tr>
                          {[
                            t('Agent', 'Agent'),
                            name.delivered,
                            name.quiet,
                            name.unavailable,
                            t('Délai médian', 'Median time'),
                          ].map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {agents.map((a) => {
                          const s = diagnostics(all.filter((c) => c.agent === a));
                          return s.total ? (
                            <tr key={a}>
                              <td>{agentName(a)}</td>
                              <td>{s.delivered}</td>
                              <td>{s.quiet}</td>
                              <td>{s.unavailable}</td>
                              <td>{s.median === null ? '—' : Math.round(s.median) + ' ms'}</td>
                            </tr>
                          ) : null;
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p>
                    {t(
                      'Un rappel peut fournir un lien local même si la banque ne répond pas. Les consultations explicites sont distinctes.',
                      'A local link can be returned even if the bank fails. Explicit tool requests are separate.',
                    )}
                  </p>
                </section>
                <section className="card impact-block">
                  <h2>{t('Origine des pistes', 'Origin of leads')}</h2>
                  <p>
                    {stats.measured} / {stats.total}{' '}
                    {t(
                      'rappels distinguent les deux sources. Les anciens journaux ne donnent pas toujours ce détail.',
                      'recalls distinguish both sources. Older logs may lack this detail.',
                    )}
                  </p>
                  {metrics([
                    [t('Avec souvenir', 'With memory'), stats.bank],
                    [name.local, stats.localOnly],
                    [t('Échecs de la banque', 'Bank failures'), stats.failed],
                    [t('Dont délais dépassés', 'Of which timed out'), stats.timeouts],
                  ])}
                </section>
              </>
            ) : view === 'compare' ? (
              <>
                <section className="card impact-block">
                  <h2>
                    {t(
                      'Comparer la même tâche avec et sans la banque',
                      'Compare the same task with and without memory',
                    )}
                  </h2>
                  <p>
                    {t(
                      'Avant le rejeu, fixer la preuve attendue et figer les fichiers et la mémoire tels qu’ils étaient avant la demande. Écarter la réponse originale.',
                      'Before replay, define the expected evidence and freeze files and memory as they were before the request. Exclude the original answer.',
                    )}
                  </p>
                  <ol>
                    <li>
                      {t('Dépôt et consignes communes.', 'Repository and shared instructions.')}
                    </li>
                    <li>
                      {t(
                        'Ajouter les notices et les fiches locales.',
                        'Add local notes and report indexes.',
                      )}
                    </li>
                    <li>{t('Ajouter la banque et ses outils.', 'Add the bank and its tools.')}</li>
                  </ol>
                  <p>
                    {t(
                      'Sessions distinctes, même modèle et même budget. Comparer à l’aveugle les réponses et les tests. Simuler toute action externe. À qualité égale, examiner le temps et le coût.',
                      'Use separate sessions with the same model and budget. Blindly assess answers and tests. Simulate external actions. For equal quality, compare time and cost.',
                    )}
                  </p>
                  <p>
                    {t(
                      'Dans chaque cas observé, consigner le résultat du troisième essai face au deuxième. Aucun rejeu automatique ni dépense de quota ici.',
                      'For each case, record the third result against the second. This view never runs replays or uses model quota.',
                    )}
                  </p>
                </section>
                {metrics(['gain', 'same', 'loss'].map((k) => [name[k], tally(k)]))}
                <p>
                  {t(
                    'Seuls les rejeux évalués manuellement sont comptés.',
                    'Only manually scored replays count.',
                  )}
                </p>
              </>
            ) : (
              <>
                {metrics([
                  [t('Citations ou cas documentés', 'Citations or documented cases'), evidence],
                  [t('Corrections actives', 'Active corrections'), applied],
                  [t('Cas évalués', 'Reviewed cases'), reviewed],
                ])}
                {!!found.size && (
                  <section className="card impact-block">
                    <h2>{t('Quand le lien a-t-il été fait ?', 'When was the connection made?')}</h2>
                    <div className="impact-tools">
                      {outcomes.map((k) => (
                        <Button
                          key={k}
                          onClick={() => {
                            setFilter(filter === k ? 'activity' : k);
                            setLimit(20);
                          }}
                        >
                          {name[k]} · {[...found.values()].filter((v) => v.kind === k).length}
                        </Button>
                      ))}
                    </div>
                    <p>
                      {t(
                        'Un cas par question. Les détections sont à vérifier. Ouvre un cas pour confirmer ou corriger le classement.',
                        'One case per question. Automated suggestions need review. Open a case to confirm or change the classification.',
                      )}
                    </p>
                  </section>
                )}
                {reviewed > 0 && (
                  <div
                    className="impact-line"
                    aria-label={t('Bilan de mes avis', 'My review summary')}
                  >
                    {opinions.map((k) => {
                      const count = all.filter((c) => label(c.key) === k).length;
                      return count ? (
                        <Badge key={k}>
                          {name[k]} · {count}
                        </Badge>
                      ) : null;
                    })}
                  </div>
                )}
                <div className="impact-tools">
                  <select
                    aria-label={t('Filtrer les cas', 'Filter cases')}
                    value={filter}
                    onChange={(e) => {
                      setFilter(e.target.value);
                      setLimit(20);
                    }}
                  >
                    {Object.entries({
                      activity: t('Avec une suite', 'With follow-up'),
                      citations: t('Citations et cas documentés', 'Citations and documented cases'),
                      proposals: t('Propositions', 'Suggestions'),
                      corrections: t('Corrections', 'Corrections'),
                      judged: t('Mes avis', 'My reviews'),
                      connections: t('Rapprochements', 'Connections'),
                      spontaneous: name.spontaneous,
                      assisted: name.assisted,
                      missed: name.missed,
                      all: t('Tous les événements', 'All events'),
                    }).map(([k, n]) => (
                      <option key={k} value={k}>
                        {n}
                      </option>
                    ))}
                    {reviewed > 0 && (
                      <optgroup label={t('Mes avis', 'My reviews')}>
                        {opinions.map((k) => (
                          <option key={k} value={k}>
                            {name[k]} ({all.filter((c) => label(c.key) === k).length})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <span>
                    {shown.length} {t('cas', 'cases')}
                  </span>
                </div>
                {!shown.length && (
                  <Empty
                    icon={History}
                    title={t('Aucun cas pour cette sélection', 'No cases for this selection')}
                    description={t(
                      'Les rappels seuls figurent dans « Tous les événements ». Les appels et citations nécessitent un journal d’usage compatible.',
                      'See All events for recalls alone. Tool requests and citations require a compatible usage log.',
                    )}
                  />
                )}
                {shown.slice(0, limit).map((c) => {
                  const finding = found.get(c.key);
                  const r = c.recall,
                    u = c.usage,
                    v = c.review,
                    f = c.correction,
                    s = signal(c);
                  const title =
                    v?.title ||
                    f?.detail ||
                    u?.page ||
                    r?.precedent ||
                    u?.matched?.[0] ||
                    r?.local?.[0] ||
                    u?.calls?.join(' · ') ||
                    name[s];
                  return (
                    <details key={c.key} className="card impact-case">
                      <summary>
                        <ChevronRight size={16} />
                        <div>
                          <div className="impact-line">
                            <Badge
                              tone={
                                s === 'action' || s === 'corrected'
                                  ? 'green'
                                  : s === 'proposal' || s === 'possible'
                                    ? 'purple'
                                    : 'blue'
                              }
                            >
                              {name[s] || s}
                            </Badge>
                            {finding && (
                              <Badge tone={finding.kind === 'missed' ? 'purple' : 'blue'}>
                                {name[finding.kind]}
                                {finding.evidence === 'trace' ? t(' · à vérifier', ' · check') : ''}
                              </Badge>
                            )}
                            <span>{agentName(c.agent)}</span>
                            <time>{date(c.date)}</time>
                            {label(c.key) && <Badge>{name[label(c.key)!]}</Badge>}
                          </div>
                          {title !== name[s] && <h3>{title}</h3>}
                          {v?.detail && <p>{v.detail}</p>}
                        </div>
                      </summary>
                      <div className="impact-trail">
                        {finding && (
                          <div className="impact-sequence">
                            <strong>
                              {finding.evidence === 'manual'
                                ? t('Mon classement', 'My rating')
                                : finding.evidence === 'review'
                                  ? t('Cas documenté', 'Documented case')
                                  : t('Rapprochement possible', 'Possible connection')}
                            </strong>
                            {finding.first.key !== c.key && (
                              <p>
                                {t('Première demande', 'Initial question')} ·{' '}
                                {date(
                                  Date.parse(finding.first.recall?.ts || '') || finding.first.date,
                                )}{' '}
                                ·{' '}
                                {finding.first.recall?.precedent ||
                                  finding.first.recall?.local?.join(' · ') ||
                                  name[finding.first.recall?.reason || ''] ||
                                  '—'}
                              </p>
                            )}
                            {finding.cue && (
                              <p>
                                {t('Indice détecté', 'Hint detected')} ·{' '}
                                {date(Date.parse(finding.cue.recall!.ts))}
                              </p>
                            )}
                            {finding.evidence === 'trace' && (
                              <p>
                                {finding.kind === 'missed'
                                  ? t(
                                      'Une relance a suivi une première piste, sans citation détectée. Vérifie si la piste était utile.',
                                      'A hint followed a lead without a detected citation. Check whether it was relevant.',
                                    )
                                  : finding.kind === 'assisted'
                                    ? t(
                                        'La première citation détectée suit un indice.',
                                        'The first detected citation follows a hint.',
                                      )
                                    : t(
                                        'Une source a été citée avant tout indice détecté.',
                                        'A source was cited before any detected hint.',
                                      )}
                              </p>
                            )}
                          </div>
                        )}
                        {v?.evidence && <p>{v.evidence}</p>}
                        {r?.contextual && (
                          <p>
                            {t(
                              'La recherche a repris le sujet de la demande précédente.',
                              'Recall used the previous topic.',
                            )}
                          </p>
                        )}
                        {r?.precedent && (
                          <p>
                            {t(
                              'Hypothèse proposée par le rappel',
                              'Earlier hypothesis surfaced by recall',
                            )}{' '}
                            · {r.precedent}
                            {r.line ? ' · ' + t('ligne ', 'line ') + r.line : ''}
                          </p>
                        )}
                        {f && (
                          <>
                            <p>
                              {t('Reçu de correction', 'Correction receipt')} · {f.id} · {f.reason}
                            </p>
                            {f.sources?.map((id) => (
                              <MemorySource key={id} id={id} run={run} busy={busy} demo={demo} />
                            ))}
                            <Button onClick={() => navigate('sources')}>
                              {t('Voir les dossiers dans Documents', 'View folders in Documents')}
                            </Button>
                          </>
                        )}
                        {r && (
                          <>
                            <p>
                              {t('Rappel automatique', 'Automatic recall')} ·{' '}
                              {name[r.reason || ''] || '—'} · {r.ms} ms
                            </p>
                            {r.bankState && (
                              <p>
                                {t('Banque', 'Bank')} · {name[r.bankState] || r.bankState} ·{' '}
                                {r.bankMs} ms{' · '}
                                {t('Fichiers', 'Files')} ·{' '}
                                {name[r.localState || ''] || r.localState || '—'} · {r.localMs} ms
                              </p>
                            )}
                            {r.sources?.map((id) => (
                              <MemorySource key={id} id={id} run={run} busy={busy} demo={demo} />
                            ))}
                            {!!r.local?.length && (
                              <p>
                                {t('Pistes locales', 'Local leads')} · {r.local.join(' · ')}
                              </p>
                            )}
                          </>
                        )}
                        {!!u?.calls?.length && (
                          <p>
                            {t('Outils sollicités', 'Tools requested')} · {u.calls.join(' · ')}
                          </p>
                        )}
                        {u?.credited && (
                          <p>
                            {t(
                              'L’agent cite la mémoire dans sa réponse.',
                              'The agent credits memory in the reply.',
                            )}{' '}
                            {u.page}
                          </p>
                        )}
                        {!!u?.matched?.length && (
                          <p>
                            {t(
                              'Noms repris dans une action ou une réponse',
                              'Names repeated in an action or reply',
                            )}{' '}
                            · {u.matched.join(' · ')}
                          </p>
                        )}
                        {u?.proposal && (
                          <p>
                            {t(
                              'Proposition possible détectée dans la réponse. À vérifier.',
                              'Possible suggestion detected in the reply. Verify before using.',
                            )}
                          </p>
                        )}
                        {(r?.thread || u?.thread) && (
                          <p>
                            {t('Fil local', 'Local thread')} ·{' '}
                            {(r?.thread || u?.thread)?.slice(0, 10)}
                          </p>
                        )}
                        <div className="impact-tools">
                          {(['label', 'finding', 'comparison'] as const).map((field) => (
                            <label key={field}>
                              {field === 'label'
                                ? t('Mon avis', 'My review')
                                : field === 'finding'
                                  ? t('Rapprochement', 'Connection')
                                  : t('Rejeu avec la banque', 'Replay with memory')}
                              <select
                                value={reviews[c.key]?.[field] || ''}
                                onChange={(e) =>
                                  update(c.key, { [field]: e.target.value || undefined })
                                }
                              >
                                <option value="">{t('Non évalué', 'Unrated')}</option>
                                {(field === 'label'
                                  ? opinions
                                  : field === 'finding'
                                    ? [...outcomes, 'unclear']
                                    : ['gain', 'same', 'loss']
                                ).map((k) => (
                                  <option key={k} value={k}>
                                    {name[k]}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ))}
                        </div>
                      </div>
                    </details>
                  );
                })}
                {shown.length > limit && (
                  <Button onClick={() => setLimit(limit + 20)}>
                    {t('Voir la suite', 'Show more')}
                  </Button>
                )}
                <p>
                  {t(
                    'Une mention indique un usage possible. Seuls les reçus attestent une correction de la banque. Les avis restent sur ce Mac.',
                    'Mentions suggest possible use. Only receipts confirm bank corrections. Reviews stay on this Mac.',
                  )}
                </p>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}
