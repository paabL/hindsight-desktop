import { useRef, useState } from 'react';
import { RotateCw, Save, Settings2 } from 'lucide-react';
import { useI18n } from '../i18n';
import type { PageProps, Row } from '../types';
import { Button, ErrorNotice, Modal } from '../ui';

/**
 * Barre d'enregistrement de la page Modèles, collée en haut pendant le défilement. Tant que des choix sont
 * préparés, elle dit lesquels et propose Annuler ou Enregistrer ; une fois le script enregistré, elle rappelle
 * le redémarrage qui l'applique. Rien ne s'affiche quand il n'y a rien à faire. Les problèmes du script la suivent.
 */
export function ModelSaveBar({
  data,
  run,
  busy,
  navigate,
}: Pick<PageProps, 'data' | 'run' | 'busy' | 'navigate'>) {
  const { t } = useI18n();
  const [detail, setDetail] = useState(false);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const pending = useRef(false);
  async function request(command: string) {
    if (busy || pending.current) return;
    pending.current = true;
    setWorking(true);
    setError('');
    try {
      const result = await run(command);
      if (result?.error) setError(String(result.error));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      pending.current = false;
      setWorking(false);
    }
  }
  const locked = busy || working;
  const changes: Row[] = data.changes || [];
  const hasChanges = !!data.hasChanges;
  const restart = !hasChanges && !!data.needsRestart;

  /** Une valeur avec les mots de la page : nom du modèle ou du fournisseur, activé, non défini. */
  function shown(change: Row, value: unknown): string {
    if (value == null || value === '') return t('non défini', 'not set');
    const text = String(value);
    if (text === 'true') return t('activé', 'on');
    if (text === 'false') return t('désactivé', 'off');
    if (/_PROVIDER$/.test(change.name))
      return data.providerChoices?.find((p: Row) => p.id === text)?.title || text;
    if (/_MODEL$/.test(change.name))
      for (const models of Object.values((data.modelsByProvider || {}) as Record<string, Row[]>)) {
        const model = models.find((m) => m.id === text);
        if (model) return model.title;
      }
    return text;
  }
  const place = (change: Row) => (change.role ? `${change.role} › ${change.label}` : change.label);
  const values = (change: Row) =>
    t(
      `« ${shown(change, change.before)} » → « ${shown(change, change.after)} »`,
      `“${shown(change, change.before)}” → “${shown(change, change.after)}”`,
    );
  const count = changes.length;
  const headline = restart
    ? t('Redémarrage requis', 'Restart required')
    : count === 0
      ? t('Modifications préparées', 'Changes ready to save')
      : count === 1
        ? t('1 modification préparée', '1 change ready to save')
        : t(`${count} modifications préparées`, `${count} changes ready to save`);
  const line = restart
    ? t(
        'Le script est enregistré : le serveur appliquera ces choix à son prochain démarrage.',
        'The script is saved: the server applies these choices when it next starts.',
      )
    : count
      ? `${place(changes[0])}${t(' : ', ': ')}${values(changes[0])}${
          count > 1
            ? t(` et ${count - 1} autre${count > 2 ? 's' : ''}`, ` and ${count - 1} more`)
            : ''
        }`
      : t(
          'Rien n’est écrit dans le script tant que vous n’enregistrez pas.',
          'Nothing is written to the script until you save.',
        );
  const diff = (data.diff || [])
    .map(
      (row: Row) =>
        `${row.kind === 'added' ? '+ ' : row.kind === 'removed' ? '− ' : '  '}${row.text || row.line || ''}`,
    )
    .join('\n');
  return (
    <>
      {/* Annonce discrète pour les lecteurs d'écran ; la barre visible apparaît et disparaît avec l'état. */}
      <p className="sr-only" aria-live="polite">
        {hasChanges || restart ? `${headline}. ${line}` : ''}
      </p>
      {(hasChanges || restart) && (
        <div className={`save-bar${restart ? ' restart' : ''}`}>
          <span className="save-bar-dot" aria-hidden="true" />
          <div className="save-bar-text">
            <strong>{headline}</strong>
            <span title={line}>{line}</span>
          </div>
          {hasChanges && (
            <button type="button" className="save-bar-link" onClick={() => setDetail(true)}>
              {t('Voir le détail', 'See details')}
            </button>
          )}
          <div className="save-bar-actions">
            {hasChanges ? (
              <>
                <Button
                  kind="ghost"
                  disabled={locked}
                  onClick={() => void request('server.revert')}
                >
                  {t('Annuler', 'Cancel')}
                </Button>
                <Button
                  kind="primary"
                  icon={Save}
                  disabled={locked}
                  onClick={() => void request('server.save')}
                >
                  {t('Enregistrer', 'Save')}
                </Button>
              </>
            ) : data.service?.installed ? (
              <Button
                kind="primary"
                icon={RotateCw}
                disabled={locked || data.service?.busy}
                onClick={() => void request('service.restart')}
              >
                {t('Redémarrer le serveur…', 'Restart the server…')}
              </Button>
            ) : (
              <Button icon={Settings2} onClick={() => navigate('server')}>
                {t('Réglages › Serveur', 'Settings › Server')}
              </Button>
            )}
          </div>
        </div>
      )}
      <ErrorNotice message={error} />
      {(data.configurationProblems || []).map((problem: string) => (
        <ErrorNotice key={problem} message={problem} />
      ))}
      {(data.warnings || []).map((warning: string) => (
        <div className="notice" key={warning}>
          {warning}
        </div>
      ))}
      {detail && (
        <Modal
          title={headline}
          subtitle={t(
            'Rien n’est écrit dans le script tant que vous n’enregistrez pas ; les clés restent masquées.',
            'Nothing is written to the script until you save; keys stay masked.',
          )}
          onClose={() => setDetail(false)}
        >
          {count > 0 && (
            <ul className="change-list">
              {changes.map((change) => (
                <li key={change.name}>
                  <span>{place(change)}</span>
                  <span>
                    <del>{shown(change, change.before)}</del>
                    <span aria-hidden="true"> → </span>
                    <ins>{shown(change, change.after)}</ins>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {diff && (
            <details className="change-script" open={count === 0}>
              <summary>{t('Lignes du script', 'Script lines')}</summary>
              <pre className="json-view">{diff}</pre>
            </details>
          )}
          <div className="modal-actions">
            <Button onClick={() => setDetail(false)}>
              {t('Continuer à modifier', 'Keep editing')}
            </Button>
            <Button
              kind="primary"
              icon={Save}
              disabled={locked || !hasChanges}
              onClick={() => {
                setDetail(false);
                void request('server.save');
              }}
            >
              {t('Enregistrer', 'Save')}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
