import type { ReactNode } from 'react';
import styles from './Table.module.css';

export type Column<T> = { key: string; header: string; cell: (row: T) => ReactNode; align?: 'left' | 'right'; width?: string };

/** Data table: head h-9 bg-subtle text-xs, rows h-11, cells px-3. Semantic <table>. */
export function Table<T>({ caption, columns, rows, rowKey, muted }: { caption: string; columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string | number; muted?: (row: T) => boolean }) {
  return (
    <div className={styles.wrap}>
      <table className={styles.table}>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" style={{ width: c.width, textAlign: c.align ?? 'left' }}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className={muted?.(row) ? styles.muted : undefined}>
              {columns.map((c) => (
                <td key={c.key} style={{ textAlign: c.align ?? 'left' }}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
