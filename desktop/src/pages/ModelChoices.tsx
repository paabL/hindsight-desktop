import { useState } from 'react';
import { Settings2 } from 'lucide-react';
import { SpecializedModels, type SpecialFocus } from '../components/LocalModels';
import { ModelSaveBar } from '../components/ModelSaveBar';
import { ModelWorkflowSettings } from '../components/ModelWorkflow';
import { useI18n } from '../i18n';
import type { PageProps } from '../types';
import { Button, Empty, ErrorNotice, Loading, PageHeader } from '../ui';
import { ModelManagement, type ModelRequest } from './Manage';

/**
 * Modèles : le seul endroit où se règlent les modèles, de haut en bas. La barre d'enregistrement ; « Qui fait
 * quoi », le schéma de chaque fonction avec le modèle de chaque étape ; les modèles spécialisés (décision,
 * classement, dates des questions, embeddings) ; les comptes ; le réglage fin de chaque rôle, replié.
 */
export default function ModelChoices(props: PageProps) {
  const { data, run, busy, navigate } = props;
  const { t } = useI18n();
  const [request, setRequest] = useState<ModelRequest>();
  const [focus, setFocus] = useState<SpecialFocus>();
  const configure = (id: string) => setRequest({ kind: 'role', id, nonce: Date.now() });
  const accounts = () => setRequest({ kind: 'accounts', nonce: Date.now() });
  const specialized = (id: string) => setFocus({ id, nonce: Date.now() });
  const configured = Boolean(data.modelWorkflow || data.roles?.length || data.accounts?.length);
  return (
    <>
      <PageHeader
        title={t('Modèles', 'Models')}
        description={t(
          'Quel modèle fait quoi, et où il tourne. Vos choix préparent le script du serveur : enregistrez-les, puis redémarrez.',
          'Which model does what, and where it runs. Your choices prepare the server script: save them, then restart.',
        )}
      />
      <ErrorNotice message={data.error} />
      {configured && <ModelSaveBar data={data} run={run} busy={busy} navigate={navigate} />}
      {data.modelWorkflow ? (
        <ModelWorkflowSettings
          data={data}
          run={run}
          busy={busy}
          configure={configure}
          specialized={specialized}
        />
      ) : busy && !configured ? (
        <Loading />
      ) : (
        <Empty
          icon={Settings2}
          title={t('Choisissez le script du serveur', 'Choose the server script')}
          description={t(
            'Les modèles et leurs fournisseurs sont lus dans le script de lancement du serveur, à choisir dans Réglages › Serveur.',
            'Models and their providers are read from the server launch script, chosen in Settings › Server.',
          )}
          action={
            <Button onClick={() => navigate('server')}>
              {t('Ouvrir Réglages › Serveur', 'Open Settings › Server')}
            </Button>
          }
        />
      )}
      {data.hindsightModels && (
        <SpecializedModels
          data={data}
          run={run}
          busy={busy}
          configure={configure}
          accounts={accounts}
          focus={focus}
        />
      )}
      {configured && <ModelManagement {...props} request={request} />}
    </>
  );
}
