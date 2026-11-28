<?php

declare(strict_types=1);

namespace Bakery\Reservations;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupCalendar;
use Bakery\Support\Clock;
use Bakery\Support\Database;

/** Staff status steps: Potvrdit, Vydat (+ E08 Děkujeme), Obnovit (after cancel) and undo of the last step. */
final class ReservationStatusService
{
    /** Undo toast lasts 6 s; the server accepts an undo for a while longer (slow networks, reloads). */
    public const UNDO_MINUTES = 15;

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly PickupCalendar $calendar,
        private readonly StockGuard $guard,
        private readonly ReservationRepository $repo,
        private readonly ReservationEmails $emails,
        private readonly AuditLog $audit,
    ) {}

    /** @return array<string, mixed> row after */
    public function confirm(int $id, StaffSession $staff, string $ip): array
    {
        return $this->step($id, $staff, $ip, ['new'], 'confirmed', 'confirm');
    }

    /** @return array<string, mixed> row after */
    public function handOver(int $id, StaffSession $staff, string $ip): array
    {
        return $this->step($id, $staff, $ip, ['new', 'confirmed'], 'picked_up', 'hand_over');
    }

    /**
     * Back from Zrušená to the status before the cancel, while the pieces are still free.
     *
     * @return array<string, mixed> row after
     */
    public function restore(int $id, StaffSession $staff, string $ip): array
    {
        return Database::retryingTransaction($this->pdo, fn(): array => $this->restoreLocked($this->repo->get($id, true), $staff, $ip, 'restore'));
    }

    /**
     * Reverts the last status step (Potvrdit, Vydat or Zrušit) of the last few minutes.
     *
     * @return array<string, mixed> row after
     */
    public function undo(int $id, StaffSession $staff, string $ip): array
    {
        return Database::retryingTransaction($this->pdo, function () use ($id, $staff, $ip): array {
            $row = $this->repo->get($id, true);
            $last = Database::run($this->pdo, 'SELECT action, from_status, to_status, created_at FROM reservation_status_history
                WHERE reservation_id = ? AND action <> \'edit\' ORDER BY id DESC LIMIT 1', [$id])->fetch();
            $since = $this->clock->now()->modify('-' . self::UNDO_MINUTES . ' minutes');
            if (!is_array($last) || !in_array($last['action'], ['confirm', 'hand_over', 'cancel'], true)
                || $last['to_status'] !== $row['status'] || ReservationRepository::utc((string) $last['created_at']) < $since) {
                throw new ApiError(409, 'nothing_to_undo', 'Tento krok už vrátit nejde.');
            }
            if ($last['action'] === 'cancel') {
                return $this->restoreLocked($row, $staff, $ip, 'undo');
            }
            $from = (string) $last['from_status'];
            $now = $this->clock->nowDb();
            Database::run($this->pdo, 'UPDATE reservations SET status = ?, updated_at = ? WHERE id = ?', [$from, $now, $id]);
            $this->repo->addHistory($id, (string) $row['status'], $from, 'undo', 'staff', $staff->userId, null, $now);
            $this->audit->record($staff->userId, 'reservation.undo', 'reservation', $id, ['status' => $row['status']], ['status' => $from], $ip);
            if ($last['action'] === 'hand_over') {
                $this->emails->thanksWithdrawn($row); // E08 is still held back, it never leaves
            }

            return $this->repo->get($id);
        });
    }

    /**
     * @param list<string> $from
     * @return array<string, mixed>
     */
    private function step(int $id, StaffSession $staff, string $ip, array $from, string $to, string $action): array
    {
        return Database::retryingTransaction($this->pdo, function () use ($id, $staff, $ip, $from, $to, $action): array {
            $row = $this->repo->get($id, true);
            if ($row['status'] === $to) {
                return $row; // a repeated tap changes nothing
            }
            if (!in_array($row['status'], $from, true)) {
                throw new ApiError(409, 'invalid_transition', 'Rezervace je v jiném stavu. Obnovte stránku.');
            }
            $now = $this->clock->nowDb();
            Database::run($this->pdo, 'UPDATE reservations SET status = ?, updated_at = ? WHERE id = ?', [$to, $now, $id]);
            $this->repo->addHistory($id, (string) $row['status'], $to, $action, 'staff', $staff->userId, null, $now);
            $this->audit->record($staff->userId, 'reservation.' . $action, 'reservation', $id, ['status' => $row['status']], ['status' => $to], $ip);
            $after = $this->repo->get($id);
            if ($to === 'picked_up') {
                $this->emails->thanks($after);
            }

            return $after;
        });
    }

    /**
     * @param array<string, mixed> $row locked row
     * @return array<string, mixed>
     */
    private function restoreLocked(array $row, StaffSession $staff, string $ip, string $action): array
    {
        $id = (int) $row['id'];
        if ($row['status'] !== 'cancelled') {
            throw new ApiError(409, 'not_cancelled', 'Rezervace není zrušená.');
        }
        $date = PickupCalendar::parseDate($row['pickup_date']);
        if ($date < $this->calendar->today()) {
            throw new ApiError(409, 'day_passed', 'Den vyzvednutí už proběhl, rezervaci nejde obnovit.');
        }
        $items = $this->repo->items([$id])[$id];
        $cart = array_map(static fn(array $i): array => ['productId' => $i['productId'], 'qty' => $i['qty']], $items);
        // Pieces must still be free; the window may be overbooked by staff.
        $check = $this->guard->check($date, $cart, (int) $row['window_id'], false, $id, true);
        if ($check->stockChanged()) {
            throw new ApiError(409, 'stock_unavailable', 'Obnovit nejde: část zboží už je rezervovaná pro jiné zákazníky.', [], ['cart' => $check->toArray()]);
        }
        $previous = Database::run($this->pdo, 'SELECT from_status FROM reservation_status_history WHERE reservation_id = ? AND action = \'cancel\' ORDER BY id DESC LIMIT 1', [$id])->fetchColumn();
        $to = in_array($previous, ['new', 'confirmed'], true) ? (string) $previous : 'confirmed';
        $now = $this->clock->nowDb();
        Database::run($this->pdo, 'UPDATE reservations SET status = ?, cancelled_at = NULL, cancel_source = NULL, cancelled_by = NULL,
            cancel_reason = NULL, updated_at = ? WHERE id = ?', [$to, $now, $id]);
        $this->repo->addHistory($id, 'cancelled', $to, $action, 'staff', $staff->userId, null, $now);
        $after = $this->repo->get($id);
        $this->audit->record(
            $staff->userId,
            'reservation.' . $action,
            'reservation',
            $id,
            ReservationRepository::adminView($row, $items),
            ReservationRepository::adminView($after, $items),
            $ip
        );
        $this->emails->changed(
            $after,
            $items,
            [],
            $this->calendar->rules()->selfCancelEnabled,
            'Vaši rezervaci č. ' . (int) $after['number'] . ' jsme obnovili. Platí, jak je uvedeno níže.'
        );

        return $after;
    }
}
