<?php

namespace App\Service\Email;

use App\Enums\SettingsKey;
use App\Models\Email\EmailMessage;
use App\Models\Setting;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

/**
 * The circuit breaker on our own sending reputation.
 *
 * Every other guard in this system protects the recipient — consent decides
 * who may be mailed, the send window decides when. This one protects the
 * sender. A bounce rate above roughly 5%, or a complaint rate above 0.1%, puts
 * an SES account under review and can end in suspension, and a suspended
 * domain does not stop at marketing: password resets and signing invitations
 * go with it. The blast radius of a bad list is the whole product.
 *
 * The design splits cost from correctness:
 *
 *   - {@see evaluate()} runs the aggregate. It is called once per scheduler
 *     tick, never on the send path, because `email_messages` is the largest
 *     table in the product.
 *   - {@see allows()} reads a cached verdict. It is O(1) and sits in front of
 *     every bulk send.
 *
 * The verdict is persisted rather than recomputed per send for a second
 * reason: a breaker whose state lives only in a rate is a breaker that flaps.
 * Once tripped it stays tripped until a human looks at why, and the record of
 * who resumed it and when is part of the audit trail.
 */
class EmailDeliverabilityGuard
{
    public const REASON_BOUNCE_RATE = 'bounce_rate';
    public const REASON_COMPLAINT_RATE = 'complaint_rate';
    public const REASON_MANUAL = 'manual';

    private const CACHE_KEY = 'email:deliverability:pause';

    /**
     * Whether mail in this category may be sent right now.
     *
     * Protected categories short-circuit before the state is even read: the
     * answer for a password reset is always yes, and it should not depend on a
     * cache being warm.
     */
    public function allows(string $category): bool
    {
        if (! $this->enabled()) {
            return true;
        }

        if ($this->isProtected($category)) {
            return true;
        }

        return $this->pauseState() === null;
    }

    /**
     * Why sending is held, or null when it is not.
     *
     * Returned rather than a bare bool so callers can log and display the
     * cause without a second lookup.
     */
    public function blockReason(string $category): ?string
    {
        if ($this->allows($category)) {
            return null;
        }

        return (string) ($this->pauseState()['reason'] ?? self::REASON_MANUAL);
    }

    public function isPaused(): bool
    {
        return $this->enabled() && $this->pauseState() !== null;
    }

    /**
     * The current pause record, or null when sending is flowing.
     *
     * @return array<string, mixed>|null
     */
    public function pauseState(): ?array
    {
        $seconds = max(0, (int) config('email.deliverability.cache_seconds', 30));

        if ($seconds === 0) {
            return $this->readState();
        }

        // Wrapped, because `Cache::remember` treats a cached null as a miss and
        // the healthy state *is* null. Caching the bare value would mean the
        // common case — nothing wrong, keep sending — re-queried the settings
        // table on every single send, which is the exact cost this exists to
        // avoid.
        $cached = Cache::remember(
            self::CACHE_KEY,
            $seconds,
            fn () => ['state' => $this->readState()],
        );

        return is_array($cached) ? ($cached['state'] ?? null) : null;
    }

    /**
     * Measure the window. Does not decide anything.
     *
     * Separated from {@see evaluate()} so the console can show the operator the
     * same numbers the breaker acts on, which is the difference between a
     * threshold they trust and one they override on sight.
     *
     * @return array<string, mixed>
     */
    public function snapshot(?Carbon $now = null): array
    {
        $now ??= now();
        $windowDays = max(1, (int) config('email.deliverability.window_days', 7));
        $since = $now->copy()->subDays($windowDays);

        $counts = EmailMessage::query()
            ->attempted()
            ->where('created_at', '>=', $since)
            ->selectRaw('status, count(*) as aggregate')
            ->groupBy('status')
            ->pluck('aggregate', 'status')
            ->map(fn ($count) => (int) $count)
            ->all();

        $attempted = array_sum($counts);
        $bounced = (int) ($counts[EmailMessage::STATUS_BOUNCED] ?? 0);
        $complained = (int) ($counts[EmailMessage::STATUS_COMPLAINED] ?? 0);
        $minimum = max(0, (int) config('email.deliverability.minimum_volume', 100));

        return [
            'window_days' => $windowDays,
            'since' => $since->toIso8601String(),
            'attempted' => $attempted,
            'bounced' => $bounced,
            'complained' => $complained,
            'bounce_rate' => $this->rate($bounced, $attempted),
            'complaint_rate' => $this->rate($complained, $attempted),
            'bounce_threshold' => (float) config('email.deliverability.bounce_rate', 5.0),
            'complaint_threshold' => (float) config('email.deliverability.complaint_rate', 0.1),
            'minimum_volume' => $minimum,
            // Below the floor the rates are reported but carry no authority,
            // and the console says so rather than showing an alarming 33%.
            'conclusive' => $attempted >= $minimum,
        ];
    }

    /**
     * Measure, and trip the breaker if the window says to.
     *
     * Idempotent: an already-paused system is left exactly as it was, so the
     * `paused_at` on the record is when the problem started rather than when
     * the scheduler last looked at it.
     *
     * @return array<string, mixed>
     */
    public function evaluate(?Carbon $now = null): array
    {
        $snapshot = $this->snapshot($now);

        if (! $this->enabled()) {
            return ['snapshot' => $snapshot, 'tripped' => false, 'state' => null];
        }

        $existing = $this->readState();

        if ($existing !== null) {
            return ['snapshot' => $snapshot, 'tripped' => false, 'state' => $existing];
        }

        if (! $snapshot['conclusive']) {
            return ['snapshot' => $snapshot, 'tripped' => false, 'state' => null];
        }

        $reason = match (true) {
            $snapshot['complaint_rate'] >= $snapshot['complaint_threshold'] => self::REASON_COMPLAINT_RATE,
            $snapshot['bounce_rate'] >= $snapshot['bounce_threshold'] => self::REASON_BOUNCE_RATE,
            default => null,
        };

        if ($reason === null) {
            return ['snapshot' => $snapshot, 'tripped' => false, 'state' => null];
        }

        $state = $this->pause($reason, $snapshot);

        Log::critical('Email sending paused by the deliverability guard', [
            'reason' => $reason,
            'bounce_rate' => $snapshot['bounce_rate'],
            'complaint_rate' => $snapshot['complaint_rate'],
            'attempted' => $snapshot['attempted'],
        ]);

        return ['snapshot' => $snapshot, 'tripped' => true, 'state' => $state];
    }

    /**
     * Hold all non-protected sending.
     *
     * @param  array<string, mixed>  $metrics
     * @return array<string, mixed>
     */
    public function pause(string $reason, array $metrics = [], ?User $by = null): array
    {
        $state = [
            'reason' => $reason,
            'paused_at' => now()->toIso8601String(),
            'paused_by' => $by?->id,
            'paused_by_name' => $by?->name,
            'metrics' => $metrics === [] ? null : [
                'attempted' => $metrics['attempted'] ?? null,
                'bounced' => $metrics['bounced'] ?? null,
                'complained' => $metrics['complained'] ?? null,
                'bounce_rate' => $metrics['bounce_rate'] ?? null,
                'complaint_rate' => $metrics['complaint_rate'] ?? null,
                'window_days' => $metrics['window_days'] ?? null,
            ],
        ];

        Setting::set(SettingsKey::EMAIL_DELIVERABILITY_PAUSE, $state);
        Cache::forget(self::CACHE_KEY);

        return $state;
    }

    /**
     * Resume sending.
     *
     * Deliberately does not re-check the rates first. The operator resuming has
     * seen them — they are on the same screen as the button — and a resume that
     * silently refuses because the window still contains yesterday's bounces
     * would be indistinguishable from a broken button. The next scheduler tick
     * will trip it again if the problem is genuinely still there, and that is
     * the honest sequence of events.
     */
    public function resume(?User $by = null): void
    {
        $previous = $this->readState();

        Setting::forget(SettingsKey::EMAIL_DELIVERABILITY_PAUSE);
        Cache::forget(self::CACHE_KEY);

        if ($previous !== null) {
            Log::warning('Email sending resumed after a deliverability pause', [
                'previous_reason' => $previous['reason'] ?? null,
                'resumed_by' => $by?->id,
            ]);
        }
    }

    /**
     * @return array<int, string>
     */
    public function protectedCategories(): array
    {
        $categories = config('email.deliverability.protected_categories', [
            EmailMessage::CATEGORY_TRANSACTIONAL,
            EmailMessage::CATEGORY_OPERATIONAL,
        ]);

        return is_array($categories) ? array_values($categories) : [];
    }

    public function isProtected(string $category): bool
    {
        return in_array($category, $this->protectedCategories(), true);
    }

    public function enabled(): bool
    {
        return (bool) config('email.deliverability.enabled', true);
    }

    /**
     * @return array<string, mixed>|null
     */
    private function readState(): ?array
    {
        $state = Setting::get(SettingsKey::EMAIL_DELIVERABILITY_PAUSE);

        return is_array($state) && $state !== [] ? $state : null;
    }

    private function rate(int $part, int $total): float
    {
        return $total > 0 ? round(($part / $total) * 100, 3) : 0.0;
    }
}
