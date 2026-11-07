<?php

namespace App\Service\Sales;

use App\Models\AbandonedCheckoutAlert;
use App\Models\AdminAuditLog;
use App\Models\Billing\DiscountEligibilityRequest;
use App\Models\Billing\ProGrantOffer;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Acquisition\AcquisitionChannel;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Who to talk to today.
 *
 * Every Israeli competitor with real traction puts a person in the funnel:
 * a phone number, a WhatsApp chat, someone who helps set up the first form.
 * Formy is self-serve, so the founder only learns who is close to buying by
 * querying production. This collects the accounts that showed buying intent
 * in the last day, from signals the product already records, so a short
 * personal message can go to the right people the same morning.
 *
 * Read-only. Staff accounts are left out.
 */
final class SalesDigest
{
    public const CHECKOUT_ACTIONS = [
        'pricing.viewed',
        'checkout.plan_selected',
        'checkout.open_requested',
        'checkout.opened',
        'checkout.failed',
        'checkout.closed',
    ];

    private const STAGE_RANK = [
        'pricing.viewed' => 1,
        'checkout.plan_selected' => 2,
        'checkout.open_requested' => 3,
        'checkout.opened' => 4,
        'checkout.closed' => 5,
        'checkout.failed' => 5,
    ];

    /** A free workspace this far into its signed-document allowance is worth a note. */
    public const NEAR_QUOTA_RATIO = 0.6;

    public const TRIAL_ENDING_DAYS = 3;

    /**
     * @return array{
     *     since: Carbon,
     *     signer_blocked: list<array>,
     *     checkout_interest: list<array>,
     *     near_quota: list<array>,
     *     trials_started: list<array>,
     *     trials_ending: list<array>,
     *     signups: list<array>,
     *     discount_requests: list<array>,
     *     totals: array<string, int>,
     * }
     */
    public function collect(Carbon $since, ?Carbon $until = null): array
    {
        $until ??= now();

        return [
            'since' => $since,
            'signer_blocked' => $this->signerBlocked($since, $until),
            'checkout_interest' => $this->checkoutInterest($since, $until),
            'near_quota' => $this->nearQuota(),
            'trials_started' => $this->trialsStarted($since, $until),
            'trials_ending' => $this->trialsEnding($until),
            'signups' => $this->signups($since, $until),
            'discount_requests' => $this->discountRequests($since),
            'totals' => $this->totals($since, $until),
        ];
    }

    public static function isEmpty(array $digest): bool
    {
        foreach (['signer_blocked', 'checkout_interest', 'near_quota', 'trials_started', 'trials_ending', 'signups', 'discount_requests'] as $section) {
            if (! empty($digest[$section])) {
                return false;
            }
        }

        return true;
    }

    /**
     * Nonprofits and students waiting for a decision, oldest first. Every one
     * of them is a buyer who asked to pay; an unanswered request is a sale
     * left waiting, so the whole queue is listed, not only yesterday's.
     */
    private function discountRequests(Carbon $since): array
    {
        return DiscountEligibilityRequest::query()
            ->pending()
            ->with('user')
            ->orderBy('created_at')
            ->orderBy('id')
            ->get()
            ->filter(fn (DiscountEligibilityRequest $request) => $this->isCustomer($request->user))
            ->map(fn (DiscountEligibilityRequest $request) => $this->person($request->user) + [
                'type' => $request->type,
                'organization' => $request->organization_name,
                'submitted_at' => $request->created_at?->toDateString(),
                'new' => $request->created_at !== null && $request->created_at->gte($since),
                'review_url' => front_url('/admin/discount-requests?request='.$request->id),
            ])
            ->values()
            ->all();
    }

    private function signerBlocked(Carbon $since, Carbon $until): array
    {
        $walls = [
            'plan.signer_blocked' => 'signatures',
            'plan.uploads_unavailable_notified' => 'uploads',
            'plan.storage_blocked' => 'storage',
        ];

        return AdminAuditLog::query()
            ->whereIn('action', array_keys($walls))
            ->whereBetween('created_at', [$since, $until])
            ->orderBy('id')
            ->get()
            ->groupBy('target_id')
            ->map(function (Collection $events) use ($walls) {
                $user = User::find((int) $events->first()->target_id);
                if (! $this->isCustomer($user)) {
                    return null;
                }
                $formIds = $events->map(fn ($event) => (int) ($event->meta['form_id'] ?? 0))->filter()->unique();

                return $this->person($user) + [
                    'forms' => Form::query()->whereIn('id', $formIds)->pluck('title')->all(),
                    'times' => $events->count(),
                    'walls' => $events->pluck('action')->unique()
                        ->map(fn (string $action) => $walls[$action])
                        ->values()->all(),
                ];
            })
            ->filter()
            ->values()
            ->all();
    }

    private function checkoutInterest(Carbon $since, Carbon $until): array
    {
        return AdminAuditLog::query()
            ->whereIn('action', self::CHECKOUT_ACTIONS)
            ->whereNotNull('actor_id')
            ->whereBetween('created_at', [$since, $until])
            ->orderBy('id')
            ->get()
            ->groupBy('actor_id')
            ->map(function (Collection $events, $actorId) use ($since, $until) {
                $user = User::find((int) $actorId);
                if (! $this->isCustomer($user) || $this->pays($user)) {
                    return null;
                }
                $furthest = $events->sortByDesc(fn ($event) => self::STAGE_RANK[$event->action] ?? 0)->first();
                $plan = $events->map(fn ($event) => $this->metaValue($event, 'plan_family'))->filter()->last();

                return $this->person($user) + [
                    'furthest' => $furthest->action,
                    'plan' => $plan,
                    'events' => $events->count(),
                    // Already reported by the unfinished-checkout alert.
                    'alerted_at' => AbandonedCheckoutAlert::query()
                        ->where('user_id', $user->id)
                        ->where('outcome', AbandonedCheckoutAlert::OUTCOME_ALERTED)
                        ->whereBetween('alerted_at', [$since, $until])
                        ->orderByDesc('alerted_at')
                        ->first()?->alerted_at,
                ];
            })
            ->filter()
            ->sortByDesc(fn (array $row) => self::STAGE_RANK[$row['furthest']] ?? 0)
            ->values()
            ->all();
    }

    private function nearQuota(): array
    {
        $monthStart = now()->startOfMonth();
        $workspaceIds = DB::table('form_submissions')
            ->join('forms', 'forms.id', '=', 'form_submissions.form_id')
            ->where('form_submissions.is_signed', true)
            ->where('form_submissions.created_at', '>=', $monthStart)
            ->groupBy('forms.workspace_id')
            ->havingRaw('count(*) >= 2')
            ->pluck('forms.workspace_id');

        $rows = [];
        $seen = [];
        foreach (Workspace::query()->whereIn('id', $workspaceIds)->get() as $workspace) {
            $owner = PlanPolicy::quotaOwner($workspace);
            if (! $this->isCustomer($owner) || isset($seen[$owner->id])) {
                continue;
            }
            $allowance = PlanPolicy::signedSubmissionsAllowance($workspace);
            if ($allowance === null || $allowance <= 0) {
                continue;
            }
            $used = PlanPolicy::signedSubmissionsUsed($workspace);
            if ($used < $allowance * self::NEAR_QUOTA_RATIO) {
                continue;
            }
            $seen[$owner->id] = true;
            $rows[] = $this->person($owner) + [
                'tier' => PlanPolicy::tierForWorkspace($workspace),
                'used' => $used,
                'allowance' => $allowance,
            ];
        }

        usort($rows, fn (array $a, array $b) => ($b['used'] / $b['allowance']) <=> ($a['used'] / $a['allowance']));

        return $rows;
    }

    private function trialsStarted(Carbon $since, Carbon $until): array
    {
        return ProGrantOffer::query()
            ->where('source', ProGrantOffer::SOURCE_TRIAL)
            ->whereBetween('accepted_at', [$since, $until])
            ->with('user')
            ->get()
            ->filter(fn (ProGrantOffer $offer) => $this->isCustomer($offer->user))
            ->map(fn (ProGrantOffer $offer) => $this->person($offer->user) + [
                'tier' => $offer->tier(),
                'ends_at' => $offer->access_ends_at?->toDateString(),
            ])
            ->values()
            ->all();
    }

    private function trialsEnding(Carbon $until): array
    {
        return ProGrantOffer::query()
            ->where('source', ProGrantOffer::SOURCE_TRIAL)
            ->where('status', ProGrantOffer::STATUS_ACCEPTED)
            ->whereBetween('access_ends_at', [$until, $until->copy()->addDays(self::TRIAL_ENDING_DAYS)])
            ->with('user')
            ->get()
            ->filter(fn (ProGrantOffer $offer) => $this->isCustomer($offer->user) && ! $this->pays($offer->user))
            ->map(fn (ProGrantOffer $offer) => $this->person($offer->user) + [
                'tier' => $offer->tier(),
                'ends_at' => $offer->access_ends_at?->toDateString(),
                'signed' => $this->signedSince($offer->user, $offer->accepted_at),
            ])
            ->values()
            ->all();
    }

    private function signups(Carbon $since, Carbon $until): array
    {
        return User::query()
            ->whereBetween('created_at', [$since, $until])
            ->orderBy('id')
            ->get()
            ->filter(fn (User $user) => $this->isCustomer($user))
            ->map(function (User $user) {
                $forms = Form::query()->where('creator_id', $user->id)->orderBy('id')->get(['id', 'title', 'visibility', 'properties']);

                return $this->person($user) + [
                    'source' => $user->first_utm_source ?: (AcquisitionChannel::forUser($user) ?: null),
                    'forms' => $forms->take(3)->pluck('title')->all(),
                    'form_count' => $forms->count(),
                    'published' => $forms->where('visibility', 'public')->count(),
                    'signature' => $forms->contains(fn (Form $form) => collect($form->properties ?? [])
                        ->contains(fn ($field) => is_array($field) && ($field['type'] ?? null) === 'signature')),
                ];
            })
            ->values()
            ->all();
    }

    private function totals(Carbon $since, Carbon $until): array
    {
        return [
            'signups' => User::query()->whereBetween('created_at', [$since, $until])->count(),
            'responses' => DB::table('form_submissions')->whereBetween('created_at', [$since, $until])->count(),
            'signed' => DB::table('form_submissions')->where('is_signed', true)->whereBetween('created_at', [$since, $until])->count(),
            'new_subscriptions' => DB::table('subscriptions')
                ->whereBetween('created_at', [$since, $until])
                ->where(fn ($query) => $query->whereNull('paddle_id')->orWhere('paddle_id', 'not like', 'manual_%'))
                ->count(),
        ];
    }

    private function signedSince(User $user, ?Carbon $since): int
    {
        return DB::table('form_submissions')
            ->join('forms', 'forms.id', '=', 'form_submissions.form_id')
            ->where('forms.creator_id', $user->id)
            ->where('form_submissions.is_signed', true)
            ->when($since, fn ($query) => $query->where('form_submissions.created_at', '>=', $since))
            ->count();
    }

    public function person(User $user): array
    {
        return [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'lookup_url' => front_url('/admin/lookup?user_id='.$user->id),
        ];
    }

    /**
     * The team's own mail domains. Its QA accounts publish signature forms
     * and hit the walls in production too, and were listed as leads. (The
     * revenue contract also drops example.* addresses, which only tests use.)
     */
    private const INTERNAL_DOMAINS = ['formy.co.il', 'codepal.ai'];

    public function isCustomer(?User $user): bool
    {
        if (! $user instanceof User || $user->admin || $user->moderator || $user->template_editor || $user->blocked_at !== null) {
            return false;
        }

        $domain = strtolower((string) substr(strrchr(trim((string) $user->email), '@') ?: '', 1));

        return ! in_array($domain, self::INTERNAL_DOMAINS, true);
    }

    /** A real, paid subscription: not a staff gift or the trial, which are manual grants. */
    public function pays(User $user): bool
    {
        return $user->subscriptions()
            ->whereIn('status', ['active', 'trialing', 'past_due'])
            ->where(fn ($query) => $query->whereNull('paddle_id')->orWhere('paddle_id', 'not like', 'manual_%'))
            ->exists();
    }

    private function metaValue(AdminAuditLog $event, string $key): ?string
    {
        $meta = is_array($event->meta) ? $event->meta : [];
        $value = $meta[$key] ?? ($meta['properties'][$key] ?? null);

        return is_string($value) && $value !== '' ? $value : null;
    }
}
