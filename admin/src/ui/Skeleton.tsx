import styles from './Skeleton.module.css';

/** Loading placeholder (bg/muted), announced once by the region that holds it. */
export function Skeleton({ width = '100%', height = 16 }: { width?: number | string; height?: number }) {
  return <span className={styles.skeleton} style={{ width, height }} aria-hidden="true" />;
}

export function SkeletonRows({ rows = 5, label = 'Načítáme…' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-busy="true" className={styles.rows}>
      <span className="visually-hidden">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={20} width={`${90 - (i % 3) * 15}%`} />
      ))}
    </div>
  );
}
