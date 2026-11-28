import { WEEKDAY_SHORT_TITLES, WEEKDAY_TITLES } from '../../lib/format';
import type { StatsHeatmap } from './api';
import { windowShort } from './helpers';
import styles from './Heatmap.module.css';

/**
 * «Nejvytíženější dny a časy»: a real table (weekday × pickup window) with the number in every cell,
 * so colour is never the only cue. Opacity = 10 % + count / max × 60 % (Bragi T-1053 §5).
 */
export function Heatmap({ data }: { data: StatsHeatmap }) {
  const max = Math.max(1, data.max);
  return (
    <div className={styles.wrap}>
      <table className={styles.table}>
        <caption className="visually-hidden">Objednávky podle dne a času vyzvednutí</caption>
        <thead>
          <tr>
            <td />
            {data.windows.map((w) => (
              <th key={w} scope="col">
                {windowShort(w)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((r) => (
            <tr key={r.weekday}>
              <th scope="row">
                <abbr title={WEEKDAY_TITLES[r.weekday]}>{WEEKDAY_SHORT_TITLES[r.weekday]}</abbr>
              </th>
              {data.windows.map((w) => {
                const cell = r.cells.find((c) => c.window === w);
                if (!cell) {
                  return (
                    <td key={w} className={styles.empty}>
                      –
                    </td>
                  );
                }
                const alpha = cell.orders === 0 ? 0 : Math.min(70, 10 + (cell.orders / max) * 60);
                return (
                  <td key={w} style={{ background: `color-mix(in srgb, var(--accent-default) ${alpha.toFixed(0)}%, var(--bg-subtle))` }}>
                    {cell.orders}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
