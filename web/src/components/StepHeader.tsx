import { useNavigate } from 'react-router';
import { Icon } from '../ui/Icon';
import styles from './StepHeader.module.css';

const STEPS = ['Košík', 'Převzetí', 'Kontakt'];

/** Mobile checkout step header (W-M07–W-M15): back, title, «Krok N ze 3», three bars. */
export function StepHeader({ step, backTo }: { step: 1 | 2 | 3; backTo: string }) {
  const navigate = useNavigate();
  const title = STEPS[step - 1];
  return (
    <div className={styles.head}>
      <div className={styles.row}>
        <button type="button" className={styles.back} aria-label="Zpět" onClick={() => navigate(backTo)}>
          <Icon name="arrow_back" size={24} />
        </button>
        <h1 className={styles.title}>{title}</h1>
        <span className={styles.step} aria-hidden="true">
          Krok {step} ze 3
        </span>
      </div>
      <ol className={styles.bars} aria-label={`Krok ${step} ze 3: ${title}`}>
        {STEPS.map((s, i) => (
          <li key={s} className={i < step ? styles.done : ''} aria-current={i === step - 1 ? 'step' : undefined}>
            <span className="visually-hidden">{s}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
