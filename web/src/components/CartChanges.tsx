import type { CartLineCheck } from '../api/types';
import { formatDay, formatPieces } from '../lib/format';
import { Alert } from '../ui/Alert';

export function issueText(line: CartLineCheck): string {
  switch (line.issue) {
    case 'reduced':
      return `zbývá už jen ${formatPieces(line.qty)}, máte ${line.qty} místo ${line.requested}`;
    case 'sold_out':
      return 'je vyprodaný, odebrali jsme ho';
    case 'not_baked':
      return 'tento den nepečeme, odebrali jsme ho';
    default:
      return 'teď není v nabídce, odebrali jsme ho';
  }
}

/** What the server changed in the cart (day change, stock lowered meanwhile). */
export function CartChanges({ date, lines, title }: { date?: string; lines: CartLineCheck[]; title?: string }) {
  return (
    <Alert type="warning" title={title ?? (date ? `Košík jsme upravili pro ${formatDay(date)}` : 'Košík jsme upravili')}>
      <ul style={{ margin: 0, paddingLeft: 20 }}>
        {lines.map((l) => (
          <li key={l.productId}>
            {l.name}: {issueText(l)}
          </li>
        ))}
      </ul>
    </Alert>
  );
}
