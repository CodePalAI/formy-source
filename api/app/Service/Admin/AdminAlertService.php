<?php

namespace App\Service\Admin;

use App\Models\AdminAlert;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * The only writer of the `/admin/alerts` moderation queue.
 *
 * This exists because automated abuse detection used to block accounts by
 * itself. A single false positive from the spam prompt suspended a paying
 * customer, drafted every form they owned and emailed them a suspension notice,
 * and the only trace was a Slack line nobody was watching. Detection now
 * proposes; a human disposes.
 *
 * Two things have to hold for that trade to be safe, and both live here:
 *
 * - **The operator is actually told.** Every new alert emails the deployment's
 *   moderation mailbox (or `ADMIN_EMAILS`), because a queue nobody opens is
 *   worse than the block it replaced.
 * - **A loop cannot bury the queue.** A detector that re-fires on every save
 *   would otherwise open one alert (and send one email) per keystroke, so an
 *   identical, still-open alert for the same subject inside
 *   {@see self::DEDUPE_HOURS} is folded into the existing row instead.
 *
 * Raising an alert must never break the request that triggered it — a
 * moderation signal is not worth failing a customer's form save over — so
 * failures are reported and swallowed.
 */
class AdminAlertService
{
    /**
     * How long an open alert absorbs repeats of itself. Long enough that a
     * detector re-running on every edit stays quiet, short enough that an
     * ignored problem re-announces itself the next day.
     */
    public const DEDUPE_HOURS = 24;

    /**
     * Record a moderation alert and tell the operators about it.
     *
     * Returns the alert (existing or new), or `null` when nothing could be
     * written — callers are expected to treat that as "already handled".
     *
     * `$fold: false` is for a caller that already raises each event once: an
     * open alert of the same type and target does not absorb it.
     *
     * @param  array<string, mixed>  $meta
     */
    public function raise(
        string $type,
        string $title,
        ?User $user = null,
        ?string $reason = null,
        string $severity = AdminAlert::SEVERITY_WARNING,
        ?Model $target = null,
        array $meta = [],
        bool $fold = true,
    ): ?AdminAlert {
        try {
            return DB::transaction(fn () => $this->record($type, $title, $user, $reason, $severity, $target, $meta, $fold));
        } catch (\Throwable $exception) {
            report($exception);
            Log::error('Failed to raise admin alert.', [
                'type' => $type,
                'user_id' => $user?->id,
                'exception' => $exception->getMessage(),
            ]);

            return null;
        }
    }

    private function record(string $type, string $title, ?User $user, ?string $reason, string $severity, ?Model $target, array $meta, bool $fold): AdminAlert
    {
        $targetType = $target ? class_basename($target) : null;
        $targetId = $target ? (string) $target->getKey() : null;

        $existing = $fold ? $this->findOpenDuplicate($type, $user?->id, $targetType, $targetId) : null;

        if ($existing) {
            $escalated = $this->rank($severity) > $this->rank($existing->severity);

            // Keep the newest verdict visible without re-notifying: the
            // operator opening the queue tomorrow should read the most
            // recent reason, not the first one.
            $existing->forceFill([
                'severity' => $escalated ? $severity : $existing->severity,
                'reason' => $reason ?? $existing->reason,
                'meta' => array_merge($existing->meta ?? [], $meta, [
                    'repeat_count' => (int) ($existing->meta['repeat_count'] ?? 1) + 1,
                    'last_seen_at' => now()->toIso8601String(),
                ]),
            ])->save();

            /*
             * An escalation is new information, not a repeat.
             *
             * The first pass may have said "a human should look"; a later
             * one concluding "this would have been an automatic block" is
             * the single transition most worth pushing, and silencing it
             * would leave the operators' only notification describing a
             * verdict the detector has since revised upwards.
             */
            if ($escalated) {
                $this->notify($existing);
            }

            return $existing;
        }

        $alert = AdminAlert::create([
            'type' => $type,
            'severity' => $severity,
            'user_id' => $user?->id,
            'user_name' => $user?->name,
            'user_email' => $user?->email,
            'target_type' => $targetType,
            'target_id' => $targetId,
            'title' => mb_substr($title, 0, 255),
            'reason' => $reason,
            'meta' => $meta,
        ]);

        $this->notify($alert);

        return $alert;
    }

    /**
     * The open-alert count behind the tab badge.
     */
    public function unacknowledgedCount(): int
    {
        return AdminAlert::query()->unacknowledged()->count();
    }

    private function findOpenDuplicate(
        string $type,
        ?int $userId,
        ?string $targetType,
        ?string $targetId,
    ): ?AdminAlert {
        return AdminAlert::query()
            ->unacknowledged()
            ->where('type', $type)
            ->where('created_at', '>=', now()->subHours(self::DEDUPE_HOURS))
            ->when($userId === null, fn ($query) => $query->whereNull('user_id'))
            ->when($userId !== null, fn ($query) => $query->where('user_id', $userId))
            ->when($targetType === null, fn ($query) => $query->whereNull('target_type'))
            ->when($targetType !== null, fn ($query) => $query
                ->where('target_type', $targetType)
                ->where('target_id', $targetId))
            ->latest('id')
            ->lockForUpdate()
            ->first();
    }

    /**
     * Email first, Slack second. Slack was already the channel this signal used
     * and stays for the people watching it, but email is the one the request
     * explicitly asked for and the one that survives a channel nobody reads.
     */
    private function notify(AdminAlert $alert): void
    {
        app(AdminAlertNotification::class)->enqueue($alert);

        Log::channel('slack_alerts')->info('🚨 Admin alert raised 🚨', [
            'alert_id' => $alert->id,
            'type' => $alert->type,
            'severity' => $alert->severity,
            'user_id' => $alert->user_id,
            'user_email' => $alert->user_email,
            'title' => $alert->title,
            'reason' => $alert->reason,
            'actions' => [
                'Alerts' => front_url('/admin/alerts'),
                'Admin Panel' => $alert->user_id
                    ? front_url('/admin/lookup?user_id='.$alert->user_id)
                    : front_url('/admin'),
            ],
        ]);
    }

    private function rank(?string $severity): int
    {
        return match ($severity) {
            AdminAlert::SEVERITY_CRITICAL => 3,
            AdminAlert::SEVERITY_WARNING => 2,
            default => 1,
        };
    }
}
