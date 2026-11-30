import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Alert } from '../../ui/Alert';
import { Button } from '../../ui/Button';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { useWebConnection, useWebSettings } from './api';
import { GuideTab } from './GuideTab';
import { KeysTab } from './KeysTab';
import styles from './WebConnection.module.css';

const TABS = [
  { id: 'navod', label: 'Návod' },
  { id: 'klice', label: 'Klíče a domény' },
];

/**
 * Napojení na web (T-1191 WN01–WN08 + NS13–NS17, owner only): the guide with snippets filled with this
 * installation's addresses, and the website address, allowed addresses and site keys. The «Kód pro
 * web» snippets of NS18 live in the guide's step 5 (there is no embed widget yet).
 */
export function WebConnectionPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('zalozka') === 'klice' ? 'klice' : 'navod';
  const connection = useWebConnection();
  const web = useWebSettings();
  // The secret of a key made in this visit: shown once by the API, used in the guide's snippets.
  const [siteKey, setSiteKey] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Napojení na web · Administrace';
  }, []);

  const openTab = (id: string) => {
    setParams(id === 'klice' ? { zalozka: 'klice' } : {}, { replace: true });
    window.scrollTo(0, 0);
  };
  const loading = connection.isPending || web.isPending;
  const failed = connection.isError || web.isError;

  return (
    <div className={styles.page}>
      <PageHeader
        title="Napojení na web"
        lead="Tady propojíte pekárnu s webem, kde zákazníci objednávají. Řekneme vám, co nahrát, co nastavit a jak si ověřit, že všechno funguje."
      />
      <Tabs label="Napojení na web" idPrefix="napojeni" tabs={TABS} value={tab} onChange={openTab} />
      <div id="napojeni-panel" role="tabpanel" aria-labelledby={`napojeni-tab-${tab}`}>
        {loading ? (
          <div className={styles.layout} aria-busy="true" aria-label="Načítáme napojení…">
            <div className={styles.main}>
              {[96, 180, 240].map((h) => (
                <div key={h} className={styles.card}>
                  <Skeleton width="40%" height={20} />
                  <Skeleton height={h} />
                </div>
              ))}
            </div>
            <div className={styles.aside}>
              <div className={styles.card}>
                <Skeleton width="60%" height={20} />
                <Skeleton height={160} />
              </div>
            </div>
          </div>
        ) : failed ? (
          <div className={styles.loadError}>
            <Alert title="Údaje instalace se nenačetly">{(connection.error ?? web.error)?.message}</Alert>
            <Button
              variant="secondary"
              icon="refresh"
              loading={connection.isFetching || web.isFetching}
              onClick={() => {
                void connection.refetch();
                void web.refetch();
              }}
            >
              Zkusit znovu
            </Button>
          </div>
        ) : tab === 'navod' ? (
          <GuideTab data={connection.data} web={web.data.values} siteKey={siteKey} onOpenKeys={() => openTab('klice')} />
        ) : (
          <KeysTab web={web.data.values} onKeyCreated={setSiteKey} />
        )}
      </div>
    </div>
  );
}
