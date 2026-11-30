import { useEffect, useState } from 'react';
import { Button } from '../../ui/Button';
import { useToast } from '../../ui/Toast';
import styles from './WebConnection.module.css';

/** Clipboard API, with the old textarea + execCommand way for plain-http admin addresses (no secure context). */
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  if (!ok) throw new Error('copy failed');
}

/** WN02: «Kopírovat» → «Zkopírováno» (check) for ~2 s + toast. Disabled without text (WN07). */
export function CopyButton({ text, label = 'Kopírovat', what, variant = 'text' }: { text: string | null; label?: string; what: string; variant?: 'text' | 'secondary' }) {
  const toast = useToast();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return undefined;
    const t = window.setTimeout(() => setDone(false), 2000);
    return () => window.clearTimeout(t);
  }, [done]);
  return (
    <Button
      variant={variant}
      icon={done ? 'check' : 'content_copy'}
      disabled={text === null}
      aria-label={`${label}: ${what}`}
      onClick={() => {
        if (text === null) return;
        copyText(text).then(
          () => {
            setDone(true);
            toast.show({ message: 'Zkopírováno.' });
          },
          () => toast.show({ message: 'Kopírování se nepovedlo. Označte text a zkopírujte ho ručně (Ctrl+C).' }),
        );
      }}
    >
      {done ? 'Zkopírováno' : label}
    </Button>
  );
}

/** Code block (clone of NS18 «Kód JavaScript»): label, monospace text, «Kopírovat» top right. */
export function CodeBlock({ label, code }: { label: string; code: string }) {
  return (
    <figure className={styles.code}>
      <figcaption className={styles.codeHead}>
        <span className="t-small t-secondary">{label}</span>
        <CopyButton text={code} what={label} />
      </figcaption>
      <pre>
        <code>{code}</code>
      </pre>
    </figure>
  );
}
