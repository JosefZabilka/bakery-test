import { useState } from 'react';
import { czk } from '../../lib/format';
import type { SeriesPoint } from './api';
import { axis, pointLabel, pointTitle } from './helpers';
import styles from './BarChart.module.css';

type Props = { points: SeriesPoint[]; granularity: 'day' | 'week' | 'month'; metric: 'revenue' | 'orders' };

const PLOT_H = 204;
const orders = (n: number) => `${n} ${n === 1 ? 'objednávka' : n >= 2 && n <= 4 ? 'objednávky' : 'objednávek'}`;

/**
 * «Tržba po dnech» (S01): plain HTML bars, no chart library. Each bar is a focusable button with a
 * full aria-label and the hover/focus tooltip; a visually hidden table carries the same data.
 */
export function BarChart({ points, granularity, metric }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const value = (p: SeriesPoint) => (metric === 'revenue' ? p.revenueCzk : p.orders);
  const { max, step } = axis(Math.max(0, ...points.map(value)));
  const ticks = Array.from({ length: 6 }, (_, i) => i * step);
  const fmt = (n: number) => (metric === 'revenue' ? czk(n) : String(n));
  // Thin out x labels so they never collide (≈ 36 px per label).
  const every = Math.max(1, Math.ceil(points.length / 31));
  const shown = active !== null ? points[active] : undefined;

  return (
    <div className={styles.chart}>
      <div className={styles.plotRow} aria-hidden="false">
        <div className={styles.yAxis} aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ bottom: `${(t / max) * 100}%` }}>
              {fmt(t)}
            </span>
          ))}
        </div>
        <div className={styles.plot} onMouseLeave={() => setActive(null)}>
          <div className={styles.grid} aria-hidden="true">
            {ticks.map((t) => (
              <span key={t} className={t === 0 ? styles.baseline : undefined} style={{ bottom: `${(t / max) * 100}%` }} />
            ))}
          </div>
          <ul className={styles.bars} aria-label={metric === 'revenue' ? 'Tržba v grafu' : 'Objednávky v grafu'}>
            {points.map((p, i) => {
              const title = pointTitle(p, granularity, true);
              const label = p.closed ? `${title}: zavřeno` : `${title}: tržba ${czk(p.revenueCzk)}, ${orders(p.orders)}`;
              return (
                <li key={p.start} className={styles.slot}>
                  {p.closed ? (
                    <span className={styles.closed} aria-label={label} role="img">
                      zavř.
                    </span>
                  ) : (
                    <button
                      type="button"
                      className={`${styles.bar} ${active === i ? styles.activeBar : ''}`}
                      style={{ height: `${Math.round((value(p) / max) * PLOT_H)}px` }}
                      aria-label={label}
                      onMouseEnter={() => setActive(i)}
                      onFocus={() => setActive(i)}
                      onBlur={() => setActive(null)}
                    />
                  )}
                  <span className={`${styles.x} ${p.closed ? styles.xMuted : ''}`} aria-hidden="true">
                    {i % every === 0 ? pointLabel(p, granularity) : ''}
                  </span>
                </li>
              );
            })}
          </ul>
          {shown && active !== null ? (
            <div className={styles.tooltip} style={{ left: `clamp(80px, ${((active + 0.5) / points.length) * 100}%, calc(100% - 80px))` }} aria-hidden="true">
              <span className={styles.tipTitle}>{pointTitle(shown, granularity)}</span>
              <span>
                Tržba {czk(shown.revenueCzk)} · {orders(shown.orders)}
              </span>
            </div>
          ) : null}
        </div>
      </div>
      <table className="visually-hidden">
        <caption>{metric === 'revenue' ? 'Tržba' : 'Objednávky'} po obdobích</caption>
        <thead>
          <tr>
            <th scope="col">Období</th>
            <th scope="col">Tržba</th>
            <th scope="col">Objednávky</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.start}>
              <th scope="row">{pointTitle(p, granularity, true)}</th>
              <td>{p.closed ? 'zavřeno' : czk(p.revenueCzk)}</td>
              <td>{p.closed ? 'zavřeno' : p.orders}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
