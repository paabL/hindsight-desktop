import { useState } from 'react';
import { useI18n } from '../i18n';
import { Button } from '../ui';
import type { Request, Row } from '../types';

export function useBulkSelection(
  kind: 'facts' | 'documents',
  data: Row,
  rows: Row[],
  busy: boolean,
  run: Request,
) {
  const { t } = useI18n();
  const facts = kind === 'facts';
  const scope = JSON.stringify([data.bulkBank, data.query, data.type]);
  const [active, setActive] = useState('');
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const eligible = (row: Row) =>
    !facts || (['world', 'experience'].includes(row.type) && row.state !== 'invalidated');
  const ids = rows.filter((row) => eligible(row) && checked.has(row.id)).map((row) => row.id);
  function reset(next = '') {
    setActive(next);
    setReason('');
    setChecked(new Set());
  }
  if (active && active !== scope) reset();
  const selecting = active === scope && !!data.bulkBank;
  const toolbar =
    !data.bulkBank || !rows.some(eligible) ? null : !selecting ? (
      <Button kind="ghost" disabled={busy} onClick={() => reset(scope)}>
        {t('Sélectionner', 'Select')}
      </Button>
    ) : (
      <div className="bulk-tools">
        {facts && (
          <input
            aria-label={t('Motif', 'Reason')}
            placeholder={t('Motif facultatif', 'Optional reason')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
        <Button disabled={busy} onClick={() => reset()}>
          {t('Annuler', 'Cancel')}
        </Button>
        <Button
          disabled={busy || !ids.length}
          onClick={async () => {
            const result = await run(facts ? 'facts.invalidate' : 'documents.delete', {
              ids,
              bank: data.bulkBank,
              reason,
            });
            if (result?.confirmations?.length) reset();
          }}
        >
          {facts
            ? t('Invalider', 'Invalidate')
            : t('Prévisualiser la suppression', 'Preview deletion')}{' '}
          ({ids.length})
        </Button>
      </div>
    );
  function checkbox(row: Row, label: string) {
    if (!selecting || !eligible(row)) return null;
    return (
      <input
        type="checkbox"
        aria-label={label}
        disabled={busy}
        checked={checked.has(row.id)}
        onChange={(e) => {
          const next = new Set(checked);
          if (e.target.checked) next.add(row.id);
          else next.delete(row.id);
          setChecked(next);
        }}
      />
    );
  }
  return { toolbar, selecting, checkbox };
}
