<?php

declare(strict_types=1);

namespace Bakery\Production;

use Bakery\Reservations\ReservationEmails;
use Bakery\Reservations\ReservationRepository;
use Bakery\Support\Clock;
use Bakery\Support\Database;

/**
 * Order status that follows the items' progress (phase 5):
 * - Nová/Potvrzená → Ve výrobě (in_production) at the first tick,
 * - → Připravená (ready) when every item is packed, with E04 Připraveno k vyzvednutí,
 * - back from Připravená to Ve výrobě when an item is un-packed (undo, staff changed a
 *   quantity), E04 withdrawn while it still waits out its short hold,
 * - back from Ve výrobě to the status before production when no item has progress left.
 * A Připravená set by hand («Připravená» in the admin, owner's override) is not reverted
 * by ticks. Called inside the caller's transaction with the reservation row locked.
 */
final class OrderStatusSync
{
    /** Statuses in which production may change (ticks, split, auto status). */
    public const OPEN = ['new', 'confirmed', 'in_production', 'ready'];

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly ReservationRepository $repo,
        private readonly ReservationEmails $emails,
    ) {}

    /**
     * @param array<string, mixed> $row locked reservation row
     * @return array<string, mixed> the row after
     */
    public function sync(array $row, ?int $staffId, ?string $note = null): array
    {
        $id = (int) $row['id'];
        $status = (string) $row['status'];
        if (!in_array($status, self::OPEN, true)) {
            return $row;
        }
        $c = Database::run($this->pdo, 'SELECT COUNT(*) AS total, COALESCE(SUM(progress_status = \'packed\'), 0) AS packed,
            COALESCE(SUM(progress_status <> \'to_bake\'), 0) AS started FROM reservation_items WHERE reservation_id = ?', [$id])->fetch();
        \assert(is_array($c));
        [$total, $packed, $started] = [(int) $c['total'], (int) $c['packed'], (int) $c['started']];
        $allPacked = $total > 0 && $packed === $total;

        $to = $status;
        $action = null;
        if (in_array($status, ['new', 'confirmed', 'in_production'], true) && $allPacked) {
            [$to, $action] = ['ready', 'ready_auto'];
        } elseif (in_array($status, ['new', 'confirmed'], true) && $started > 0) {
            [$to, $action] = ['in_production', 'production_start'];
        } elseif ($status === 'in_production' && $started === 0) {
            [$to, $action] = [$this->statusBeforeProduction($id), 'production_reset'];
        } elseif ($status === 'ready' && !$allPacked && !$this->readyByHand($id)) {
            [$to, $action] = [$started === 0 ? $this->statusBeforeProduction($id) : 'in_production', 'ready_reopen'];
        }
        if ($action === null || $to === $status) {
            return $row;
        }

        $now = $this->clock->nowDb();
        Database::run($this->pdo, 'UPDATE reservations SET status = ?, updated_at = ? WHERE id = ?', [$to, $now, $id]);
        $this->repo->addHistory($id, $status, $to, $action, $staffId === null ? 'system' : 'staff', $staffId, $note, $now);
        $after = $this->repo->get($id);
        if ($to === 'ready') {
            $this->emails->ready($after, $this->repo->items([$id])[$id]);
        } elseif ($status === 'ready') {
            $this->emails->readyWithdrawn($after);
        }

        return $after;
    }

    /** The status the order had when production started (new or confirmed). */
    public function statusBeforeProduction(int $id): string
    {
        $from = Database::run($this->pdo, 'SELECT from_status FROM reservation_status_history WHERE reservation_id = ?
            AND to_status IN (\'in_production\', \'ready\') AND from_status IN (\'new\', \'confirmed\') ORDER BY id DESC LIMIT 1', [$id])->fetchColumn();

        return is_string($from) ? $from : 'confirmed';
    }

    private function readyByHand(int $id): bool
    {
        $action = Database::run($this->pdo, 'SELECT action FROM reservation_status_history WHERE reservation_id = ? AND to_status = \'ready\' ORDER BY id DESC LIMIT 1', [$id])->fetchColumn();

        return $action === 'ready_manual';
    }
}
