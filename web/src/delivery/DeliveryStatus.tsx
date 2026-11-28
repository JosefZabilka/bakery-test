import { useSettings } from '../api/queries';
import type { Reservation } from '../api/types';
import { deliveryStatusLine } from './model';

/** Status line of a delivery order (05 §2): profile card, order detail, guest page. */
export function DeliveryStatus({ reservation: r, className }: { reservation: Pick<Reservation, 'pickupDate' | 'status' | 'delivery'>; className?: string }) {
  const replyHours = useSettings().data?.delivery?.replyWithinHours ?? 2;
  const text = r.delivery ? deliveryStatusLine(r.pickupDate, r.status, r.delivery, replyHours) : null;
  return text ? <p className={className}>{text}</p> : null;
}
