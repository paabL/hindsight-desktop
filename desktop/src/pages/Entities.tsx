import { useState } from 'react';
import { ArrowRight, Network, Search, Users } from 'lucide-react';
import { useI18n } from '../i18n';
import { normalize, viewLabel } from '../navigation';
import { requestGraphMode } from '../graph-mode';
import { factTypeLabel } from '../fact-types';
import type { PageProps, Row } from '../types';
import { Badge, Button, Empty, ErrorNotice, Loading, Modal, PageHeader, date, number } from '../ui';
import { useDocumentReader } from './Library';

type Entity = {
  id: string;
  canonical_name: string;
  mention_count: number;
  first_seen?: string;
  last_seen?: string;
};

export default function Entities({ data, run, busy, navigate, notify }: PageProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [order, setOrder] = useState('mentions');
  const [detail, setDetail] = useState<{
    entity: Entity;
    facts: Row[];
    total: number;
    offset: number;
  }>();
  const { reader, openSource } = useDocumentReader(run, busy, notify);
  const items: Entity[] = data.items ?? [];
  const needle = normalize(query);
  const rows = items
    .filter((item) => normalize(item.canonical_name).includes(needle))
    .sort(
      (a, b) =>
        (order === 'mentions' ? b.mention_count - a.mention_count : 0) ||
        a.canonical_name.localeCompare(b.canonical_name),
    );
  async function open(entity: Entity, offset = 0) {
    const result = await run('entity.open', { id: entity.id, offset });
    if (!result?.facts) return;
    setDetail((previous) => {
      // Si la fiche a été fermée pendant la pagination, ne pas la rouvrir.
      if (offset && previous?.entity.id !== entity.id) return previous;
      const seen = new Set(offset ? previous?.facts.map((item) => item.id) : []);
      const added = result.facts.filter((item: Row) => !seen.has(item.id));
      return {
        entity,
        total: result.total,
        facts: offset ? [...(previous?.facts ?? []), ...added] : added,
        offset: added.length ? offset + result.facts.length : result.total,
      };
    });
  }
  return (
    <>
      <PageHeader
        title={viewLabel('entities')}
        description={t(
          'Ouvrez une personne, un lieu ou un sujet pour retrouver les souvenirs qui le mentionnent.',
          'Select a person, place or topic to see the memories that mention it.',
        )}
        actions={
          <Button
            icon={Network}
            onClick={() => {
              requestGraphMode('entities');
              navigate('graph');
            }}
          >
            {t('Voir les relations', 'View relations')}
          </Button>
        }
      />
      <ErrorNotice message={data.error} />
      {data.items == null && !data.error ? (
        <Loading />
      ) : items.length ? (
        <>
          <div className="list-toolbar knowledge-toolbar">
            <div className="input-with-icon standalone-search">
              <Search size={16} />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('Filtrer les entités chargées…', 'Filter loaded entities…')}
                aria-label={t('Filtrer les entités chargées', 'Filter loaded entities')}
              />
            </div>
            <select
              aria-label={t('Trier les entités chargées', 'Sort loaded entities')}
              value={order}
              onChange={(event) => setOrder(event.target.value)}
            >
              <option value="mentions">{t('Les plus citées', 'Most mentioned')}</option>
              <option value="name">{t('Nom', 'Name')}</option>
            </select>
            <span className="toolbar-count" role="status">
              {t(
                `${number(rows.length)} sur ${number(data.total)} entité${data.total > 1 ? 's' : ''}`,
                `${number(rows.length)} of ${number(data.total)} ${data.total === 1 ? 'entity' : 'entities'}`,
              )}
            </span>
          </div>
          {rows.length ? (
            <section className="card entity-list">
              <div className="entity-line">
                <span>{t('Entité', 'Entity')}</span>
                <span>Mentions</span>
                <span>{t('Dernière mention', 'Last seen')}</span>
              </div>
              {rows.map((entity) => (
                <button
                  key={entity.id}
                  className="entity-line"
                  disabled={busy}
                  onClick={() => void open(entity)}
                >
                  <strong>{entity.canonical_name}</strong>
                  <span>{number(entity.mention_count)}</span>
                  <span>{entity.last_seen ? date(entity.last_seen) : '—'}</span>
                  <ArrowRight size={14} />
                </button>
              ))}
            </section>
          ) : (
            <Empty
              icon={Search}
              title={t(
                'Aucun nom correspondant dans la liste chargée',
                'No matching names in the loaded list',
              )}
              action={
                <Button onClick={() => setQuery('')}>
                  {t('Effacer le filtre', 'Clear filter')}
                </Button>
              }
            />
          )}
          {data.canLoadMore && (
            <Button disabled={busy} onClick={() => void run('entities.more')}>
              {t('Afficher plus d’entités', 'Show more entities')}
            </Button>
          )}
        </>
      ) : (
        !data.error && (
          <Empty
            icon={Users}
            title={t('Aucune entité dans cette banque', 'No entities in this bank')}
          />
        )
      )}
      {detail && (
        <Modal
          wide
          title={detail.entity.canonical_name}
          subtitle={t(
            `${number(detail.facts.length)} sur ${number(detail.total)} souvenir${detail.total > 1 ? 's' : ''}`,
            `Showing ${number(detail.facts.length)} of ${number(detail.total)} ${detail.total === 1 ? 'memory' : 'memories'}`,
          )}
          onClose={() => setDetail(undefined)}
        >
          {detail.facts.length ? (
            <div className="fact-list">
              {detail.facts.map((fact) => (
                <article key={fact.id} className="fact-card">
                  <div className="fact-card-top">
                    <Badge>{factTypeLabel(fact.type)}</Badge>
                    <span>{date(fact.occurredStart || fact.mentionedAt)}</span>
                  </div>
                  <p>{fact.text}</p>
                  {fact.documentID && (
                    <button
                      className="text-button"
                      disabled={busy}
                      onClick={() => void openSource(fact.documentID)}
                    >
                      {t('Voir le document source', 'View source document')}{' '}
                      <ArrowRight size={14} />
                    </button>
                  )}
                </article>
              ))}
              {detail.offset < detail.total && (
                <Button disabled={busy} onClick={() => void open(detail.entity, detail.offset)}>
                  {t('Afficher plus de souvenirs', 'Show more memories')}
                </Button>
              )}
            </div>
          ) : (
            <Empty title={t('Aucun souvenir associé', 'No linked memories')} />
          )}
        </Modal>
      )}
      {reader}
    </>
  );
}
