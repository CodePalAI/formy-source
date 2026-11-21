<?php

namespace App\Service\Sales;

use App\Models\AbandonedCheckoutAlert;
use App\Models\AdminAuditLog;
use App\Models\Billing\ProGrantOffer;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Acquisition\AcquisitionChannel;
use App\Service\Audit\CheckoutEvidencePolicy;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Laravel\Paddle\Cashier;

/**
 * Unfinished checkouts, reported to the founder while the person is still
 * deciding.
 *
 * The morning digest lists everyone who opened checkout yesterday, which can
 * be most of a day after they left. This finds the same people about an hour
 * later, from the same first-party checkout evidence, so a personal note can
 * go out the same day. Internal only: nothing here ever writes to the
 * customer (see docs/seo/growth-2026-10/payments.md on the Communications
 * Law), it only drafts a note the founder may send himself.
 *
 * An attempt counts once the payment form actually loaded (`checkout.opened`:
 * Paddle has created the transaction, so its id links the dashboard and the
 * purchase records) or once paying failed (`checkout.failed`: a declined card,
 * Paddle.js blocked or timing out, a server error). `checkout.open_requested`
 * alone is not enough: it fires on page mount before anything is validated,
 * on every refresh, and for accounts the server then turns away.
 *
 * The clock starts at the account's last checkout activity, not at the first
 * open, so nobody is reported while still comparing plans or retrying, and a
 * burst of attempts becomes one alert.
 */
final class AbandonedCheckouts
{
    /** How old an attempt may be and still be reported. Older ones are the digest's. */
    public const HORIZON_HOURS = 24;

    /** At most one alert per account in this many hours. */
    public const COOLDOWN_HOURS = 24;

    private const CONTEXT_KEYS = ['flow', 'plan_family', 'billing_interval', 'source_surface', 'gate', 'transaction_id'];

    public function __construct(private readonly SalesDigest $digest)
    {
    }

    /**
     * Accounts with undecided attempts whose checkout has been quiet for at
     * least `$delayMinutes`, oldest activity first.
     *
     * @return list<array{user: User, attempts: list<array>, attempt_count: int, last_activity_at: Carbon}>
     */
    public function due(Carbon $now, int $delayMinutes): array
    {
        $horizon = $now->copy()->subHours(self::HORIZON_HOURS);
        $quietSince = $now->copy()->subMinutes(max(1, $delayMinutes));

        $actorIds = AdminAuditLog::query()
            ->whereIn('action', ['checkout.opened', 'checkout.failed'])
            ->whereNotNull('actor_id')
            ->whereNull('impersonator_id')
            ->whereBetween('created_at', [$horizon, $quietSince])
            ->distinct()
            ->pluck('actor_id');

        $due = [];
        foreach ($actorIds as $actorId) {
            $user = User::find((int) $actorId);
            if (! $this->digest->isCustomer($user)) {
                continue;
            }

            $rows = AdminAuditLog::query()
                ->where('actor_id', $user->id)
                ->whereIn('action', CheckoutEvidencePolicy::EVENTS)
                ->whereBetween('created_at', [$horizon, $now])
                ->orderBy('id')
                ->get(['id', 'action', 'meta', 'impersonator_id', 'created_at']);

            $lastActivity = $rows->max('created_at');
            if ($lastActivity === null || $lastActivity->greaterThan($quietSince)) {
                continue;
            }

            $attempts = $this->attempts($rows);
            $decided = AbandonedCheckoutAlert::query()
                ->whereIn('attempt_id', array_keys($attempts))
                ->pluck('attempt_id')
                ->all();
            $undecided = array_values(array_filter(
                array_diff_key($attempts, array_flip($decided)),
                fn (array $attempt) => $attempt['qualifies'],
            ));

            if ($undecided !== []) {
                $due[] = [
                    'user' => $user,
                    'attempts' => $undecided,
                    'attempt_count' => count($attempts),
                    'last_activity_at' => $lastActivity,
                ];
            }
        }

        usort($due, fn (array $a, array $b) => $a['last_activity_at'] <=> $b['last_activity_at']);

        return $due;
    }

    /**
     * What to do with an account's undecided attempts, one outcome per attempt.
     *
     * In order: paid in the meantime (nothing to report), a transaction that
     * was already reported, an account already reported within the cooldown,
     * and otherwise an alert.
     *
     * @param  list<array>  $attempts
     * @return array{alert: bool, outcomes: array<string, string>}
     */
    public function decide(User $user, array $attempts, Carbon $now): array
    {
        $outcomes = [];
        $since = collect($attempts)->min('started_at');
        $transactionIds = collect($attempts)->pluck('transaction_id')->filter()->unique()->values()->all();

        if ($this->paidSince($user, $since, $transactionIds)) {
            foreach ($attempts as $attempt) {
                $outcomes[$attempt['attempt_id']] = AbandonedCheckoutAlert::OUTCOME_PAID;
            }

            return ['alert' => false, 'outcomes' => $outcomes];
        }

        $reported = $transactionIds === [] ? [] : AbandonedCheckoutAlert::query()
            ->whereIn('transaction_id', $transactionIds)
            ->where('outcome', AbandonedCheckoutAlert::OUTCOME_ALERTED)
            ->pluck('transaction_id')
            ->all();

        $throttled = AbandonedCheckoutAlert::query()
            ->where('user_id', $user->id)
            ->where('outcome', AbandonedCheckoutAlert::OUTCOME_ALERTED)
            ->where('alerted_at', '>=', $now->copy()->subHours(self::COOLDOWN_HOURS))
            ->exists();

        $alert = false;
        foreach ($attempts as $attempt) {
            if ($attempt['transaction_id'] !== null && in_array($attempt['transaction_id'], $reported, true)) {
                $outcomes[$attempt['attempt_id']] = AbandonedCheckoutAlert::OUTCOME_DUPLICATE;
            } elseif ($throttled) {
                $outcomes[$attempt['attempt_id']] = AbandonedCheckoutAlert::OUTCOME_THROTTLED;
            } else {
                $outcomes[$attempt['attempt_id']] = AbandonedCheckoutAlert::OUTCOME_ALERTED;
                $alert = true;
            }
        }

        return ['alert' => $alert, 'outcomes' => $outcomes];
    }

    /**
     * Everything the alert email shows about the account and its attempts.
     *
     * @param  list<array>  $attempts  the attempts being reported
     */
    public function alert(User $user, array $attempts, int $attemptCount, Carbon $lastActivityAt): array
    {
        $forms = Form::query()->where('creator_id', $user->id)->orderBy('id')->get(['id', 'title', 'visibility', 'properties']);
        $responses = DB::table('form_submissions')
            ->join('forms', 'forms.id', '=', 'form_submissions.form_id')
            ->where('forms.creator_id', $user->id);
        $trial = ProGrantOffer::query()
            ->where('user_id', $user->id)
            ->where('source', ProGrantOffer::SOURCE_TRIAL)
            ->where('status', ProGrantOffer::STATUS_ACCEPTED)
            ->where('access_ends_at', '>', now())
            ->orderByDesc('access_ends_at')
            ->first();

        return [
            'user' => $this->digest->person($user),
            'signed_up_at' => $user->created_at,
            'source' => $user->first_utm_source ?: (AcquisitionChannel::forUser($user) ?: null),
            'tier' => PlanPolicy::tierForUser($user),
            'trial' => $trial ? ['tier' => $trial->tier(), 'ends_at' => $trial->access_ends_at] : null,
            'forms' => [
                'count' => $forms->count(),
                'published' => $forms->where('visibility', 'public')->count(),
                'signature' => $forms->contains(fn (Form $form) => collect($form->properties ?? [])
                    ->contains(fn ($field) => is_array($field) && ($field['type'] ?? null) === 'signature')),
                'titles' => $forms->take(3)->pluck('title')->map(fn ($title) => (string) $title)->all(),
            ],
            'responses' => [
                'total' => (clone $responses)->count(),
                'signed' => (clone $responses)->where('form_submissions.is_signed', true)->count(),
            ],
            'paddle_customer_url' => $user->paddle_id ? self::paddleUrl('customers-v2', $user->paddle_id) : null,
            'attempts' => array_map(fn (array $attempt) => array_merge($attempt, [
                'paddle_url' => $attempt['transaction_id'] ? self::paddleUrl('transactions-v2', $attempt['transaction_id']) : null,
            ]), $attempts),
            'attempt_count' => $attemptCount,
            'last_activity_at' => $lastActivityAt,
        ];
    }

    /**
     * The Paddle Billing dashboard page for a transaction or customer, the
     * same `*-v2` routes the admin console links to. Paddle's sandbox is a
     * separate dashboard host.
     */
    public static function paddleUrl(string $section, string $id): string
    {
        $host = config('cashier.sandbox') ? 'https://sandbox-vendors.paddle.com' : 'https://vendors.paddle.com';

        return $host.'/'.$section.'/'.rawurlencode($id);
    }

    /**
     * Checkout-evidence rows grouped into attempts, keyed by attempt id.
     *
     * Only rows that carry the current contract count, read through the same
     * allow-list the endpoint stored them with.
     *
     * @return array<string, array>
     */
    private function attempts(Collection $rows): array
    {
        $groups = [];
        foreach ($rows as $row) {
            $meta = is_array($row->meta) ? $row->meta : [];
            $raw = $meta['properties'] ?? null;
            if (! is_array($raw) || ($meta['reported_by'] ?? null) !== 'client'
                || ($raw['checkout_contract'] ?? null) !== CheckoutEvidencePolicy::CONTRACT) {
                continue;
            }
            $properties = CheckoutEvidencePolicy::properties($raw);
            if (isset($properties['attempt_id'])) {
                $groups[$properties['attempt_id']][] = [$row, $properties];
            }
        }

        $attempts = [];
        foreach ($groups as $attemptId => $events) {
            $stages = [];
            $context = array_fill_keys(self::CONTEXT_KEYS, null);
            $impersonated = false;
            foreach ($events as [$row, $properties]) {
                $stages[$row->action] ??= ['at' => $row->created_at, 'properties' => $properties];
                $impersonated = $impersonated || $row->impersonator_id !== null;
                foreach (self::CONTEXT_KEYS as $key) {
                    $value = $properties[$key] ?? null;
                    // A recovery checkout learns its real flow after it opens.
                    if ($value === null || ($key === 'flow' && $value === 'recovery_unknown' && $context['flow'] !== null)) {
                        continue;
                    }
                    $context[$key] = $value;
                }
            }

            $failed = $stages['checkout.failed']['properties'] ?? null;
            $failure = $failed === null ? null : ['stage' => $failed['stage'] ?? null, 'reason' => $failed['reason'] ?? null];
            $furthest = match (true) {
                $failure !== null => 'checkout.failed',
                isset($stages['checkout.closed']) => 'checkout.closed',
                isset($stages['checkout.opened']) => 'checkout.opened',
                default => array_key_last($stages),
            };

            $attempts[$attemptId] = $context + [
                'attempt_id' => $attemptId,
                'started_at' => $events[0][0]->created_at,
                'opened_at' => $stages['checkout.opened']['at'] ?? null,
                'failed_at' => $stages['checkout.failed']['at'] ?? null,
                'furthest' => $furthest,
                'failure' => $failure,
                // A URL without a plan is not somebody trying to pay.
                'qualifies' => ! $impersonated
                    && $context['flow'] !== 'payment_method_update'
                    && ! isset($stages['checkout.completion_reported'])
                    && (isset($stages['checkout.opened']) || ($failure !== null && $failure['reason'] !== 'invalid_plan')),
            ];
        }

        return $attempts;
    }

    /**
     * Bought since the first of these attempts, by any record we have: a paid
     * subscription now, one started since (even if already cancelled), a
     * completed Paddle transaction, or the browser reporting a completed
     * checkout (Paddle's webhook can lag behind it).
     */
    private function paidSince(User $user, Carbon $since, array $transactionIds): bool
    {
        if ($this->digest->pays($user)) {
            return true;
        }

        $subscribed = $user->subscriptions()
            ->where('created_at', '>=', $since)
            ->where(fn ($query) => $query->whereNull('paddle_id')->orWhere('paddle_id', 'not like', 'manual_%'))
            ->exists();
        if ($subscribed) {
            return true;
        }

        $transaction = Cashier::$transactionModel::query()
            ->where(fn ($query) => $query
                ->where(fn ($query) => $query
                    ->where('billable_type', $user->getMorphClass())
                    ->where('billable_id', $user->getKey())
                    ->where('created_at', '>=', $since))
                ->when($transactionIds !== [], fn ($query) => $query->orWhereIn('paddle_id', $transactionIds)))
            ->exists();
        if ($transaction) {
            return true;
        }

        return AdminAuditLog::query()
            ->where('actor_id', $user->id)
            ->whereIn('action', ['checkout.completion_reported', 'checkout.return_viewed'])
            ->where('created_at', '>=', $since)
            ->get(['action', 'meta'])
            ->contains(fn (AdminAuditLog $row) => $row->action === 'checkout.completion_reported'
                || (is_array($row->meta) && ($row->meta['properties']['return_status'] ?? null) === 'success'));
    }
}
