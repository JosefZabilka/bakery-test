<?php

declare(strict_types=1);

namespace Bakery\Reservations;

use Bakery\Account\CustomerSession;
use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupCalendar;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\RateLimiter;

/**
 * The one cancel path for the guest link, the admin and (phase 3) the customer profile:
 * deadline + status check under the reservation's row lock, status Zrušená, history,
 * audit, E07b in the outbox, all in one transaction. The pieces and the window place
 * are free again at commit (stock counts only active reservations).
 */
final class ReservationCancelService
{
    public const RATE_MAX = 10;
    public const RATE_WINDOW_SECONDS = 600;

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly PickupCalendar $calendar,
        private readonly ReservationRepository $repo,
        private readonly ReservationEmails $emails,
        private readonly AuditLog $audit,
        private readonly OrderLinks $links,
        private readonly RateLimiter $rateLimiter,
    ) {}

    /**
     * Guest row of a signed link, or 404 invalid_link (same answer as an unknown number) / 410 link_expired.
     *
     * @return array<string, mixed>
     */
    public function guestReservation(int $number, string $token, bool $forUpdate = false): array
    {
        $row = $this->repo->findByNumber($number, $forUpdate);
        if ($row === null || !$this->links->verify($token, (int) $row['id'], is_string($row['customer_email']) ? $row['customer_email'] : null)) {
            throw new ApiError(404, 'invalid_link', 'Odkaz není platný. Zkontrolujte, že jste ho zkopírovali celý.');
        }
        $expires = PickupCalendar::parseDate($row['pickup_date'])->modify('+' . (OrderLinks::EXPIRES_DAYS_AFTER_PICKUP + 1) . ' days');
        if ($this->clock->now() >= $expires) {
            throw new ApiError(410, 'link_expired', 'Odkaz už neplatí. Objednávky ukazujeme 30 dní po vyzvednutí.');
        }

        return $row;
    }

    /**
     * POST /public/reservations/{number}/cancel. Repeating it after this link cancelled the
     * order returns the cancelled order again (200).
     *
     * @param callable(array<string, mixed>, list<array<string, mixed>>): array<string, mixed> $view
     * @return array{row: array<string, mixed>, alreadyCancelled: bool}
     */
    public function cancelByCustomer(int $number, string $token, string $ip, callable $view): array
    {
        $this->rateLimiter->hit('cancel:' . $ip . ':' . $number, self::RATE_MAX, self::RATE_WINDOW_SECONDS);

        return Database::retryingTransaction($this->pdo, fn(): array => $this->customerCancel($this->guestReservation($number, $token, true), $view));
    }

    /**
     * POST /me/reservations/{number}/cancel: same rules and answers as the signed link,
     * for a reservation the signed-in customer owns (404 otherwise).
     *
     * @param callable(array<string, mixed>, list<array<string, mixed>>): array<string, mixed> $view
     * @return array{row: array<string, mixed>, alreadyCancelled: bool}
     */
    public function cancelByAccount(int $number, CustomerSession $customer, string $ip, callable $view): array
    {
        $this->rateLimiter->hit('cancel:' . $ip . ':' . $number, self::RATE_MAX, self::RATE_WINDOW_SECONDS);

        return Database::retryingTransaction($this->pdo, function () use ($number, $customer, $view): array {
            $row = $this->repo->findOwned($number, $customer->customerId, $customer->email, true);
            if ($row === null) {
                throw new ApiError(404, 'not_found', 'Rezervace nenalezena.');
            }

            return $this->customerCancel($row, $view);
        });
    }

    /**
     * @param array<string, mixed> $row locked reservation row
     * @param callable(array<string, mixed>, list<array<string, mixed>>): array<string, mixed> $view
     * @return array{row: array<string, mixed>, alreadyCancelled: bool}
     */
    private function customerCancel(array $row, callable $view): array
    {
        $id = (int) $row['id'];
        if ($row['status'] === 'cancelled' && $row['cancel_source'] === 'customer') {
            return ['row' => $row, 'alreadyCancelled' => true];
        }
        $state = ReservationRepository::cancelState($row, $this->calendar->rules()->selfCancelEnabled, $this->clock);
        if ($state !== 'allowed') {
            $code = match ($state) {
                'cancelled' => 'already_cancelled',
                'picked_up' => 'picked_up',
                default => 'deadline_passed',
            };
            $message = match ($code) {
                'already_cancelled' => 'Objednávka už je zrušená.',
                'picked_up' => 'Objednávku jste už vyzvedli.',
                default => 'Lhůta pro zrušení už uplynula. Zavolejte nám prosím.',
            };
            throw new ApiError(409, $code, $message, [], ['reservation' => $view($row, $this->repo->items([$id])[$id])]);
        }

        return ['row' => $this->apply($row, 'customer', null, null, null), 'alreadyCancelled' => false];
    }

    /** @return array<string, mixed> the cancelled row */
    public function cancelByStaff(int $id, StaffSession $staff, ?string $reason, string $ip): array
    {
        return Database::retryingTransaction($this->pdo, function () use ($id, $staff, $reason, $ip): array {
            $row = $this->repo->get($id, true);
            if ($row['status'] === 'cancelled') {
                throw new ApiError(409, 'already_cancelled', 'Rezervace už je zrušená.');
            }
            if ($row['status'] === 'picked_up') {
                throw new ApiError(409, 'picked_up', 'Vyzvednutou rezervaci nejde zrušit.');
            }

            return $this->apply($row, 'staff', $staff->userId, $reason, $ip);
        });
    }

    /**
     * @param array<string, mixed> $row locked reservation row
     * @return array<string, mixed>
     */
    private function apply(array $row, string $source, ?int $staffId, ?string $reason, ?string $ip): array
    {
        $id = (int) $row['id'];
        $now = $this->clock->nowDb();
        $items = $this->repo->items([$id])[$id];
        $before = ReservationRepository::adminView($row, $items);
        Database::run($this->pdo, 'UPDATE reservations SET status = \'cancelled\', cancelled_at = ?, cancel_source = ?, cancelled_by = ?,
            cancel_reason = ?, updated_at = ? WHERE id = ?', [$now, $source, $staffId, $reason, $now, $id]);
        $this->repo->addHistory($id, (string) $row['status'], 'cancelled', 'cancel', $source === 'customer' ? 'customer' : 'staff', $staffId, $reason, $now);
        $after = $this->repo->get($id);
        $this->audit->record(
            $staffId,
            $source === 'customer' ? 'reservation.cancel_by_customer' : 'reservation.cancel',
            'reservation',
            $id,
            $before,
            ReservationRepository::adminView($after, $items),
            $ip
        );
        $this->emails->readyWithdrawn($after);
        $this->emails->cancelled($after, $items);

        return $after;
    }
}
