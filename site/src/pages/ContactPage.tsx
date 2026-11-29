import { useRef, useState, type FormEvent } from 'react';
import { config, demoLink } from '../config';
import { CONTACT_HEAD, DIRECT, ERRORS, FIELDS, SENT } from '../content/contact';
import { nb } from '../text';
import { Alert } from '../ui/Alert';
import { Button, ButtonLink } from '../ui/Button';
import { Checkbox, TextArea, TextField } from '../ui/Field';
import { Icon } from '../ui/Icon';
import { Section, SectionHead } from '../ui/Section';
import { EMPTY, ORDER, send, validate, validateField, type Errors, type FieldName, type Values } from './contactForm';
import styles from './ContactPage.module.css';

// Kontakt – frames P-D05–P-D09 / P-M05–P-M09: empty, errors, sending, failed (input kept), sent.

type Status = 'idle' | 'sending' | 'failed' | 'rate' | 'sent';

const FIELD_IDS: Record<FieldName, string> = { name: 'k-jmeno', email: 'k-email', bakery: 'k-pekarna', message: 'k-zprava', consent: 'k-souhlas' };

export default function ContactPage() {
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState<Status>('idle');
  const honeypot = useRef<HTMLInputElement>(null);
  const thanks = useRef<HTMLHeadingElement>(null);
  const demo = demoLink();

  const set = (field: FieldName, value: string | boolean) => {
    const next = { ...values, [field]: value };
    setValues(next);
    // An error goes away as soon as the field is right; new errors wait for blur or submit.
    if (errors[field] && !validateField(field, next)) setErrors((e) => ({ ...e, [field]: undefined }));
  };
  const blur = (field: FieldName) => {
    // Leaving an untouched empty field doesn't scold; the submit checks it.
    if (field !== 'consent' && !String(values[field]).trim() && !errors[field]) return;
    setErrors((e) => ({ ...e, [field]: validateField(field, values) }));
  };

  const focusFirst = (errs: Errors) => {
    const first = ORDER.find((f) => errs[f]);
    if (first) document.getElementById(FIELD_IDS[first])?.focus();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (status === 'sending') return;
    const errs = validate(values);
    setErrors(errs);
    if (Object.keys(errs).length) {
      focusFirst(errs);
      return;
    }
    setStatus('sending');
    const result = await send(values, honeypot.current?.value ?? '');
    if (result.ok) {
      setStatus('sent');
      requestAnimationFrame(() => thanks.current?.focus());
    } else if (result.kind === 'invalid') {
      setStatus('idle');
      setErrors(result.errors);
      focusFirst(result.errors);
    } else {
      setStatus(result.kind);
    }
  };

  return (
    <Section compact="top" labelledBy="kontakt" className={styles.band} innerClassName={styles.layout}>
      <div className={styles.text}>
        <SectionHead id="kontakt" level={1} size="h1" title={CONTACT_HEAD.title} intro={CONTACT_HEAD.intro} />
        {config.contactEmail ? (
          <p className={`t-body ${styles.soft}`}>
            {DIRECT.before}
            <a href={`mailto:${config.contactEmail}`}>{config.contactEmail}</a>.
          </p>
        ) : null}
      </div>

      {status === 'sent' ? (
        <div className={`${styles.card} ${styles.sent}`}>
          <Icon name="check_circle" size={40} className={styles.ok} />
          <h2 ref={thanks} tabIndex={-1} className={`t-h2 ${styles.sentTitle}`}>
            {SENT.title}
          </h2>
          <p className={`t-body ${styles.soft}`}>{nb(SENT.text)}</p>
          <ButtonLink href={demo.href} external={demo.external} variant="secondary" arrow fullWidth="mobile">
            Vyzkoušet ukázku
          </ButtonLink>
        </div>
      ) : (
        <form className={styles.card} noValidate onSubmit={submit} aria-label="Zpráva pro Preloaf">
          {status === 'failed' || status === 'rate' ? (
            <Alert tone="error" title="Zprávu se nepodařilo odeslat.">
              {status === 'rate' ? ERRORS.rateLimited : config.contactEmail ? 'Zkuste to za chvíli, nebo nám napište e-mailem.' : 'Zkuste to prosím za chvíli.'}
            </Alert>
          ) : null}
          <TextField
            id={FIELD_IDS.name}
            name="name"
            label={FIELDS.name.label}
            autoComplete="name"
            required
            maxLength={100}
            value={values.name}
            error={errors.name}
            onChange={(e) => set('name', e.target.value)}
            onBlur={() => blur('name')}
          />
          <TextField
            id={FIELD_IDS.email}
            name="email"
            type="email"
            label={FIELDS.email.label}
            hint={FIELDS.email.hint}
            autoComplete="email"
            inputMode="email"
            required
            maxLength={254}
            value={values.email}
            error={errors.email}
            onChange={(e) => set('email', e.target.value)}
            onBlur={() => blur('email')}
          />
          <TextField
            id={FIELD_IDS.bakery}
            name="bakery"
            label={`${FIELDS.bakery.label} ${FIELDS.bakery.optional}`}
            autoComplete="organization"
            maxLength={120}
            value={values.bakery}
            error={errors.bakery}
            onChange={(e) => set('bakery', e.target.value)}
            onBlur={() => blur('bakery')}
          />
          <TextArea
            id={FIELD_IDS.message}
            name="message"
            label={FIELDS.message.label}
            hint={FIELDS.message.hint}
            required
            maxLength={5000}
            value={values.message}
            error={errors.message}
            onChange={(e) => set('message', e.target.value)}
            onBlur={() => blur('message')}
          />
          {/* Honeypot for bots: hidden from people and assistive tech. */}
          <div className={styles.trap} aria-hidden="true">
            <label htmlFor="k-web">Web</label>
            <input ref={honeypot} id="k-web" name="web" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
          </div>
          <Checkbox
            id={FIELD_IDS.consent}
            name="consent"
            label={nb(FIELDS.consent.label)}
            required
            checked={values.consent}
            error={errors.consent}
            onChange={(e) => {
              set('consent', e.target.checked);
              setErrors((er) => ({ ...er, consent: e.target.checked ? undefined : er.consent }));
            }}
          />
          <div>
            <Button type="submit" loading={status === 'sending'} loadingLabel={FIELDS.sending} fullWidth="mobile">
              {FIELDS.submit}
            </Button>
          </div>
        </form>
      )}
    </Section>
  );
}
