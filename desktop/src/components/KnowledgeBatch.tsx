import { useState } from 'react';
import { useI18n } from '../i18n';
import { nativeSystemMessage } from '../native-messages';
import type { PageProps } from '../types';
import { Button, number } from '../ui';

export default function KnowledgeBatch({
  data,
  run,
  busy,
}: Pick<PageProps, 'data' | 'run' | 'busy'>) {
  const { t } = useI18n();
  const [dismissed, setDismissed] = useState('');
  const batch = data.refreshBatch;
  if (!batch || batch.id === dismissed) return null;
  const { total, completed, failed, skipped, phase } = batch;
  const done = completed + failed + skipped;
  const active = phase === 'running' || phase === 'waiting';
  const label = t('Régénération des connaissances', 'Knowledge regeneration');
  const status =
    phase === 'waiting'
      ? t('En attente des régénérations déjà lancées', 'Waiting for existing regenerations')
      : phase === 'stopped'
        ? t(
            'Envois arrêtés. Les traitements déjà envoyés continuent sur le serveur.',
            'Submissions stopped. Work already sent continues on the server.',
          )
        : phase === 'interrupted'
          ? t(
              'Envois interrompus. Vérifiez les traitements avant de réessayer.',
              'Submissions interrupted. Check processing before trying again.',
            )
          : phase === 'completed'
            ? t('Lot terminé', 'Batch finished')
            : batch.currentName;
  return (
    <section className="card knowledge-batch" aria-label={label}>
      <div className="batch-heading">
        <strong>{label}</strong>
        <span>
          {number(done)} {t('sur', 'of')} {number(total)}
        </span>
        <span className="spacer" />
        {active ? (
          <Button
            kind="ghost"
            disabled={busy}
            onClick={() => void run('model.stopRefreshAll', { id: batch.id })}
            title={t(
              'La page déjà envoyée continuera sur le serveur.',
              'The current item will continue on the server.',
            )}
          >
            {t('Arrêter les prochains envois', 'Stop further submissions')}
          </Button>
        ) : (
          <Button kind="ghost" onClick={() => setDismissed(batch.id)}>
            {t('Masquer', 'Dismiss')}
          </Button>
        )}
      </div>
      <div
        className="progress-track"
        role="progressbar"
        aria-label={label}
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
      >
        <span style={{ width: String((100 * done) / total) + '%' }} />
      </div>
      <div role="status">
        <div className="batch-current">
          {phase === 'running' && <strong>{t('En cours', 'In progress')} · </strong>}
          {status}
        </div>
        <div className="batch-stats">
          <span>
            {number(completed)} {t(completed > 1 ? 'réussies' : 'réussie', 'succeeded')}
          </span>
          <span>
            {number(failed)} {t('en échec', 'failed')}
          </span>
          {skipped > 0 && (
            <span>
              {number(skipped)} {t(skipped > 1 ? 'déjà lancées' : 'déjà lancée', 'already started')}
            </span>
          )}
          <span>
            {number(total - done)} {t(total - done > 1 ? 'restantes' : 'restante', 'remaining')}
          </span>
        </div>
        {batch.issue && <div className="operation-error">{nativeSystemMessage(batch.issue)}</div>}
      </div>
    </section>
  );
}
