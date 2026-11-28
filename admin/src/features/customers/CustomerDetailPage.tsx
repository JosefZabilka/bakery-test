import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ApiError } from '../../api/client';
import { useMe } from '../../auth/auth';
import { czk, numericDate, phone, plural, pragueToday } from '../../lib/format';
import { Alert } from '../../ui/Alert';
import { Badge, type Tone } from '../../ui/Badge';
import { Button, ButtonLink } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { Skeleton } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { STATUS_LABEL } from '../reservations/api';
import { downloadJob, fileSize, useExportJob } from '../exports/useExportJob';
import { STATE_BADGE, useBlock, useCustomer, useCustomerOrders, useSaveNote, useStartGdprExport, type CustomerDetail } from './api';
import { GdprDialog } from './GdprDialog';
import styles from './CustomerDetailPage.module.css';

const NOTE_MAX = 1000;
const HISTORY_ROWS = 6;
/** History context: picked up = Success (Bragi T-1053 §9), the rest as R01. */
const ORDER_TONE: Record<string, Tone> = { new: 'warning', confirmed: 'neutral', picked_up: 'success', cancelled: 'danger' };
const day = (iso: string | null | undefined) => (iso ? numericDate(pragueToday(new Date(iso))) : null);
const shortDay = (date: string) => `${Number(date.slice(8, 10))}. ${Number(date.slice(5, 7))}.`;
const firstName = (c: CustomerDetail) => c.name.split(/\s+/)[0] ?? c.name;

/** K08–K16, KM02: customer detail with metrics, history, staff note, block/unblock and the GDPR tools. */
export function CustomerDetailPage() {
  const id = Number(useParams().id);
  const location = useLocation();
  const navigate = useNavigate();
  const me = useMe();
  const can = (p: string) => me.data?.permissions.includes(p) ?? false;
  const customer = useCustomer(id);
  const orders = useCustomerOrders(id, 1);
  const block = useBlock();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [gdprOpen, setGdprOpen] = useState(false);
  // The list's filters travel in the query, so «zpět» returns to the same page of the list.
  const backTo = `/zakaznici${location.search}`;

  const c = customer.data;
  useEffect(() => {
    document.title = `${c ? c.name : 'Zákazník'} · Zákazníci · Pekárna U Lípy`;
  }, [c]);

  const setBlocked = (blocked: boolean, undo = true) => {
    setError(null);
    block.mutate(
      { id, blocked },
      {
        onSuccess: () =>
          toast.show({
            message: blocked ? 'Účet je zablokovaný' : 'Účet je odblokovaný',
            ...(undo ? { actionLabel: 'Vrátit', onAction: () => setBlocked(!blocked, false) } : {}),
          }),
        onError: (e) => setError(e instanceof ApiError ? e.message : 'Změnu se nepodařilo uložit.'),
      },
    );
  };

  if (customer.isPending) return <DetailSkeleton backTo={backTo} />;
  if (customer.isError || !c) {
    const missing = customer.error instanceof ApiError && customer.error.status === 404;
    return (
      <div className={styles.page}>
        <Header backTo={backTo} title="Zákazník" />
        <div className={styles.errorRow}>
          <Alert title={missing ? 'Tento zákazník neexistuje nebo byl smazán.' : 'Zákazníka se nepodařilo načíst'}>{missing ? undefined : 'Spojení se serverem vypadlo. Zkuste to znovu – nic se neztratilo.'}</Alert>
          {missing ? (
            <ButtonLink to="/zakaznici" variant="secondary">
              Zpět na zákazníky
            </ButtonLink>
          ) : (
            <Button variant="secondary" icon="refresh" onClick={() => void customer.refetch()} loading={customer.isFetching}>
              Zkusit znovu
            </Button>
          )}
        </div>
      </div>
    );
  }

  const anonymised = c.state === 'anonymised';
  const badge = STATE_BADGE[c.state];
  const m = c.metrics;
  const total = orders.data?.total ?? m.orders + m.cancelled;
  const since = c.account?.createdAt ?? c.customerSince;

  return (
    <div className={styles.page}>
      <Header
        backTo={backTo}
        title={c.name}
        badge={<Badge tone={badge.tone}>{badge.label}</Badge>}
        lead={anonymised ? `Č. zákazníka ${c.number}${since ? ` · účet založen ${day(since)}` : ''}` : `Č. zákazníka ${c.number}${c.email ? ` · ${c.email}` : ''}`}
      />
      {error ? <Alert title="Změnu se nepodařilo uložit">{error}</Alert> : null}
      {c.state === 'blocked' && c.account?.blockedAt ? (
        <Alert tone="warning" title={`Účet je zablokovaný od ${day(c.account.blockedAt)}`}>
          {firstName(c)} se nepřihlásí a nemůže rezervovat. Už potvrzené rezervace platí – pokud je nechcete, zrušte je v Rezervacích.
        </Alert>
      ) : null}
      {anonymised ? (
        <Alert tone="info" title={`Osobní údaje byly odstraněny${c.anonymisedAt ? ` ${day(c.anonymisedAt)}` : ''}`}>
          Objednávky zůstávají pro statistiky a účetnictví bez vazby na osobu.
        </Alert>
      ) : null}

      <div className={styles.columns}>
        <div className={styles.main}>
          <div className={styles.metrics}>
            <Metric label="Objednávky" value={String(m.orders)} note={m.cancelled ? `z toho ${m.cancelled} ${plural(m.cancelled, 'zrušená', 'zrušené', 'zrušených')}` : undefined} />
            <Metric label="Utraceno celkem" value={czk(m.spentCzk)} note={m.orders ? 'bez zrušených' : undefined} />
            <Metric label="Průměrná objednávka" value={m.orders ? czk(m.averageCzk) : '–'} />
            <Metric
              label="Poslední objednávka"
              value={m.lastOrder ? (day(m.lastOrder.createdAt) ?? '') : 'Zatím žádná'}
              short={m.lastOrder ? (day(m.lastOrder.createdAt) ?? '').replace(/ \d{4}$/, '') : undefined}
              note={m.lastOrder ? `č. ${m.lastOrder.number} na ${shortDay(m.lastOrder.pickupDate)}` : undefined}
            />
          </div>

          <section className={styles.card} aria-labelledby="history-title">
            <header className={styles.cardHeader}>
              <h2 id="history-title" className="t-section-title">
                Historie objednávek
              </h2>
              <p className="t-small t-muted">
                {total > 0
                  ? `${total} ${plural(total, 'objednávka', 'objednávky', 'objednávek')}${c.customerSince ? ` od ${day(c.customerSince)}` : ''}`
                  : since && day(since) === numericDate(pragueToday())
                    ? 'Účet založen dnes'
                    : 'Zatím bez objednávek'}
              </p>
            </header>
            {orders.isPending ? (
              <div className={styles.historyBody} role="status" aria-busy="true">
                <span className="visually-hidden">Načítáme objednávky…</span>
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} height={16} width={`${90 - i * 12}%`} />
                ))}
              </div>
            ) : orders.isError ? (
              <div className={styles.historyBody}>
                <Alert title="Objednávky se nepodařilo načíst">Zkuste to znovu.</Alert>
                <Button variant="secondary" icon="refresh" onClick={() => void orders.refetch()}>
                  Zkusit znovu
                </Button>
              </div>
            ) : orders.data.orders.length === 0 ? (
              <div className={styles.emptyHistory}>
                <Icon name="receipt_long" size={24} className={styles.emptyIcon} />
                <p className="t-body-strong">Zatím žádná objednávka</p>
                <p className="t-body t-secondary">{anonymised ? 'Zákazník nemá žádné objednávky.' : `Až si ${firstName(c)} něco rezervuje na webu, uvidíte to tady.`}</p>
              </div>
            ) : (
              <>
                <table className={`${styles.history} ${styles.desktopOnly}`}>
                  <caption className="visually-hidden">Historie objednávek</caption>
                  <thead>
                    <tr>
                      <th scope="col">Č.</th>
                      <th scope="col">Na den</th>
                      <th scope="col" className={styles.wayCol}>
                        Způsob
                      </th>
                      <th scope="col">Položky</th>
                      <th scope="col" className={styles.amount}>
                        Částka
                      </th>
                      <th scope="col">Stav</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.data.orders.slice(0, HISTORY_ROWS).map((o) => (
                      <tr key={o.id} className={styles.historyRow} onClick={() => navigate(`/rezervace/${o.id}`)}>
                        <td>
                          <Link to={`/rezervace/${o.id}`} className={styles.orderLink} onClick={(e) => e.stopPropagation()}>
                            {o.number}
                          </Link>
                        </td>
                        <td className="t-secondary">{numericDate(o.pickupDate)}</td>
                        <td className={`t-secondary ${styles.wayCol}`}>{o.fulfilment === 'delivery' ? 'Doručení' : 'Vyzvednutí'}</td>
                        <td className={`t-secondary ${styles.items}`}>
                          <span title={o.itemsSummary}>{o.itemsSummary}</span>
                        </td>
                        <td className={styles.amount}>{czk(o.totalCzk)}</td>
                        <td>
                          <Badge tone={ORDER_TONE[o.status] ?? 'neutral'}>{o.fulfilment === 'delivery' && o.status === 'picked_up' ? 'Doručená' : STATUS_LABEL[o.status]}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ul className={`${styles.historyList} ${styles.mobileOnly}`}>
                  {orders.data.orders.slice(0, 4).map((o) => (
                    <li key={o.id}>
                      <Link to={`/rezervace/${o.id}`} className={styles.historyItem}>
                        <span className={styles.historyText}>
                          <span className="t-body-strong">
                            č. {o.number} · {shortDay(o.pickupDate)}
                          </span>
                          <span className="t-small t-secondary">
                            {o.fulfilment === 'delivery' ? 'Doručení' : 'Vyzvednutí'} · {czk(o.totalCzk)}
                          </span>
                        </span>
                        <Badge tone={ORDER_TONE[o.status] ?? 'neutral'}>{STATUS_LABEL[o.status]}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
                {total > 1 ? (
                  <div className={styles.cardFooter}>
                    <ButtonLink to={`/rezervace?zakaznik=${c.id}`} variant="text">
                      {`Zobrazit všech ${total} ${plural(total, 'objednávku', 'objednávky', 'objednávek')}`}
                    </ButtonLink>
                  </div>
                ) : null}
              </>
            )}
          </section>
        </div>

        <aside className={styles.side} aria-label="Údaje zákazníka">
          <section className={styles.card} aria-labelledby="contact-title">
            <header className={styles.cardHeader}>
              <h2 id="contact-title" className="t-section-title">
                Kontakt
              </h2>
            </header>
            <dl className={styles.facts}>
              <Fact label="E-mail" value={anonymised ? null : c.email} gone={anonymised} />
              <Fact label="Telefon" value={anonymised ? null : c.phone ? phone(c.phone) : null} gone={anonymised} />
              <Fact label="Doručovací adresa" value={anonymised || !c.address ? null : `${c.address.street}, ${c.address.postcode.replace(/^(\d{3})(\d{2})$/, '$1 $2')} ${c.address.city}`} gone={anonymised} />
              <Fact label="Účet založen" value={day(c.account?.createdAt) ?? (c.account ? null : 'Bez účtu (host)')} desktopOnly />
              <Fact label="Poslední přihlášení" value={anonymised ? null : day(c.account?.lastLoginAt)} gone={anonymised} desktopOnly />
            </dl>
          </section>

          {anonymised ? null : can('customers.manage') ? <NoteCard customer={c} /> : null}

          <section className={styles.card} aria-labelledby="account-title">
            <header className={styles.cardHeader}>
              <h2 id="account-title" className="t-section-title">
                Stav účtu
              </h2>
            </header>
            <div className={styles.cardBody}>
              {anonymised ? (
                <p className="t-body t-secondary">Účet je zrušený, přihlásit se do něj nejde.</p>
              ) : !c.account ? (
                <p className="t-body t-secondary">Zákazník nemá účet na webu, objednává jako host.</p>
              ) : c.state === 'blocked' ? (
                <>
                  <p className="t-body t-secondary">
                    {`Zablokováno ${day(c.account.blockedAt) ?? ''}${c.account.blockedBy ? ` (${c.account.blockedBy})` : ''}. ${firstName(c)} se nepřihlásí a nemůže rezervovat.`}
                  </p>
                  {can('customers.manage') ? (
                    <Button variant="secondary" icon="undo" className={styles.sideButton} loading={block.isPending} onClick={() => setBlocked(false)}>
                      Odblokovat účet
                    </Button>
                  ) : null}
                </>
              ) : (
                <>
                  <p className="t-body t-secondary">{`Účet je aktivní. ${firstName(c)} se může přihlásit a rezervovat.`}</p>
                  {can('customers.manage') ? (
                    <Button variant="secondary" icon="block" className={styles.sideButton} loading={block.isPending} onClick={() => setBlocked(true)}>
                      Zablokovat účet
                    </Button>
                  ) : null}
                </>
              )}
            </div>
          </section>

          {can('customers.gdpr') ? (
            <section className={styles.card} aria-labelledby="gdpr-title">
              <header className={styles.cardHeader}>
                <h2 id="gdpr-title" className="t-section-title">
                  Osobní údaje (GDPR)
                </h2>
              </header>
              <div className={styles.cardBody}>
                {anonymised ? (
                  <p className="t-body t-secondary">Údaje už nejsou uložené. Export ani blokace nejsou potřeba.</p>
                ) : (
                  <>
                    <p className="t-body t-secondary">Na žádost zákazníka mu můžete vydat všechny údaje, které o něm máme, nebo je odstranit.</p>
                    <GdprExport customerId={c.id} />
                    <Button variant="danger" icon="person_off" className={styles.sideButton} onClick={() => setGdprOpen(true)}>
                      Odstranit osobní údaje
                    </Button>
                  </>
                )}
              </div>
            </section>
          ) : null}
        </aside>
      </div>

      {gdprOpen ? (
        <GdprDialog
          customer={c}
          orderCount={total}
          onClose={() => setGdprOpen(false)}
          onAnonymised={() => {
            setGdprOpen(false);
            toast.show({ message: 'Osobní údaje jsou anonymizované' });
          }}
          onDeleted={() => {
            setGdprOpen(false);
            toast.show({ message: 'Účet zákazníka je smazaný' });
            navigate('/zakaznici', { replace: true });
          }}
        />
      ) : null}
    </div>
  );
}

function Header({ backTo, title, badge, lead }: { backTo: string; title: string; badge?: React.ReactNode; lead?: string }) {
  return (
    <header className={styles.header}>
      <Link to={backTo} className={styles.back} aria-label="Zpět na zákazníky">
        <Icon name="arrow_back" />
      </Link>
      <div className={styles.headText}>
        <div className={styles.titleRow}>
          <h1 className="t-page-title">{title}</h1>
          {badge}
        </div>
        {lead ? <p className={`t-body t-secondary ${styles.lead}`}>{lead}</p> : null}
      </div>
    </header>
  );
}

function Metric({ label, value, note, short }: { label: string; value: string; note?: string; short?: string }) {
  return (
    <div className={styles.metric}>
      <span className="t-small t-secondary">{label}</span>
      <span className="t-metric">
        {short ? (
          <>
            <span className={styles.desktopOnly}>{value}</span>
            <span className={styles.mobileOnly}>{short}</span>
          </>
        ) : (
          value
        )}
      </span>
      {note ? <span className="t-small t-muted">{note}</span> : null}
    </div>
  );
}

function Fact({ label, value, gone = false, desktopOnly = false }: { label: string; value: string | null | undefined; gone?: boolean; desktopOnly?: boolean }) {
  return (
    <div className={`${styles.fact} ${desktopOnly ? styles.desktopOnly : ''}`}>
      <dt className="t-small t-muted">{label}</dt>
      <dd className={value ? 't-body' : 't-body t-muted'}>{value ?? (gone ? 'Odstraněno' : 'Nevyplněno')}</dd>
    </div>
  );
}

function NoteCard({ customer }: { customer: CustomerDetail }) {
  const save = useSaveNote();
  const toast = useToast();
  const [note, setNote] = useState(customer.staffNote ?? '');
  const dirty = note.trim() !== (customer.staffNote ?? '').trim();
  return (
    <section className={styles.card} aria-labelledby="note-title">
      <header className={styles.cardHeader}>
        <h2 id="note-title" className="t-section-title">
          Poznámka pro prodejnu
        </h2>
      </header>
      <div className={styles.cardBody}>
        <label htmlFor="staff-note" className="visually-hidden">
          Poznámka pro prodejnu
        </label>
        <textarea
          id="staff-note"
          className={styles.textarea}
          rows={4}
          maxLength={NOTE_MAX}
          placeholder="Např. alergie, oblíbený čas vyzvednutí…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          aria-describedby="staff-note-help"
        />
        {save.isError ? <Alert title="Poznámku se nepodařilo uložit">{save.error instanceof ApiError ? save.error.message : 'Zkuste to znovu.'}</Alert> : null}
        <div className={styles.noteRow}>
          <span id="staff-note-help" className="t-small t-muted">
            Vidí jen obsluha, zákazník ne.{note.length >= 900 ? ` ${note.length}/${NOTE_MAX}` : ''}
          </span>
          <Button variant="secondary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate({ id: customer.id, note: note.trim() }, { onSuccess: () => toast.show({ message: 'Poznámka je uložená.' }) })}>
            Uložit poznámku
          </Button>
        </div>
      </div>
    </section>
  );
}

/** K12–K14: async ZIP export of the customer's data, polled until done; the link is valid 24 h. */
function GdprExport({ customerId }: { customerId: number }) {
  const start = useStartGdprExport();
  const toast = useToast();
  const [jobId, setJobId] = useState<number | null>(null);
  const job = useExportJob(jobId, () => toast.show({ message: 'Export údajů je připravený' }));
  const run = () => start.mutate(customerId, { onSuccess: (data) => setJobId(data.jobId) });
  const j = job.data;

  if (start.isError || j?.status === 'failed' || job.isError) {
    return (
      <div className={`${styles.exportBox} ${styles.exportFailed}`} role="alert">
        <p className={styles.exportTitle}>
          <Icon name="error" /> Export se nepodařilo připravit
        </p>
        <p className="t-small">{start.error instanceof ApiError && start.error.status === 429 ? start.error.message : 'Server neodpověděl včas. Údaje se nezměnily, zkuste to znovu.'}</p>
        <Button variant="secondary" icon="refresh" loading={start.isPending} onClick={run}>
          Zkusit znovu
        </Button>
      </div>
    );
  }
  if (j?.status === 'done') {
    return (
      <div className={`${styles.exportBox} ${styles.exportDone}`} role="status">
        <p className={styles.exportTitle}>
          <Icon name="check" /> Export je připravený
        </p>
        <p className="t-small t-secondary">
          {j.fileName} (JSON + CSV{j.fileSize ? `, ${fileSize(j.fileSize)}` : ''}) · odkaz platí 24 hodin
        </p>
        <Button icon="download" onClick={() => downloadJob(j)}>
          Stáhnout export
        </Button>
      </div>
    );
  }
  if (start.isPending || (jobId !== null && j?.status !== 'expired')) {
    const progress = j?.progress ?? 0;
    return (
      <div className={styles.exportProgress}>
        <p className="t-body-strong" id="gdpr-progress-label">
          Připravuji export údajů…
        </p>
        <div className={styles.track} role="progressbar" aria-labelledby="gdpr-progress-label" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <span className={styles.bar} style={{ width: `${Math.max(progress, 8)}%` }} />
        </div>
        <p className="t-small t-muted">Obvykle do 30 sekund. Můžete mezitím pracovat dál.</p>
      </div>
    );
  }
  return (
    <Button variant="secondary" icon="download" className={styles.sideButton} onClick={run}>
      Exportovat údaje
    </Button>
  );
}

function DetailSkeleton({ backTo }: { backTo: string }) {
  return (
    <div className={styles.page} role="status" aria-busy="true">
      <span className="visually-hidden">Načítáme zákazníka…</span>
      <header className={styles.header}>
        <Link to={backTo} className={styles.back} aria-label="Zpět na zákazníky">
          <Icon name="arrow_back" />
        </Link>
        <div className={styles.headText}>
          <Skeleton width={220} height={22} />
          <Skeleton width={280} height={14} />
        </div>
      </header>
      <div className={styles.columns} aria-hidden="true">
        <div className={styles.main}>
          <div className={styles.metrics}>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={styles.metric}>
                <Skeleton width={90} height={12} />
                <Skeleton width={110} height={24} />
              </div>
            ))}
          </div>
          <div className={`${styles.card} ${styles.historyBody}`}>
            <Skeleton width={180} height={16} />
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} height={12} width={`${95 - (i % 3) * 10}%`} />
            ))}
          </div>
        </div>
        <div className={styles.side}>
          {[5, 2, 2].map((n, i) => (
            <div key={i} className={`${styles.card} ${styles.historyBody}`}>
              <Skeleton width={120} height={16} />
              {Array.from({ length: n }, (_, k) => (
                <span key={k} className={styles.fact}>
                  <Skeleton width={80} height={10} />
                  <Skeleton width={220} height={14} />
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
