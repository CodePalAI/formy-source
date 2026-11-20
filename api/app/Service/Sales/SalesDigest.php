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

    /** Trials that ended this recently, without a subscription after them, are the warmest leads. */
    public const TRIAL_ENDED_DAYS = 3;

    /**
     * Every section, highest priority first. An account is listed once, in
     * the first section it qualifies for; what the lower sections knew about
     * it rides along on that row as `also`.
     */
    public const SECTIONS = [
        'signer_blocked',
        'trials_ended',
        'discount_requests',
        'checkout_interest',
        'trials_ending',
        'near_quota',
        'trials_started',
        'signups',
    ];

    /** The sections the subject line counts as warm leads. */
    public const HOT_SECTIONS = ['signer_blocked', 'trials_ended', 'discount_requests', 'checkout_interest', 'trials_ending'];

    /** A queue of decisions, kept oldest first; every other section is a lead list, hottest first. */
    private const UNRANKED_SECTIONS = ['discount_requests'];

    /**
     * @return array{
     *     since: Carbon,
     *     signer_blocked: list<array>,
     *     trials_ended: list<array>,
     *     discount_requests: list<array>,
     *     checkout_interest: list<array>,
     *     trials_ending: list<array>,
     *     near_quota: list<array>,
     *     trials_started: list<array>,
     *     signups: list<array>,
     *     signup_count: int,
     *     totals: array<string, int>,
     * }
     */
    public function collect(Carbon $since, ?Carbon $until = null): array
    {
        $until ??= now();

        $sections = [
            'signer_blocked' => $this->signerBlocked($since, $until),
            'trials_ended' => $this->trialsEnded($until),
            'discount_requests' => $this->discountRequests($since),
            'checkout_interest' => $this->checkoutInterest($since, $until),
            'trials_ending' => $this->trialsEnding($until),
            'near_quota' => $this->nearQuota($since, $until),
            'trials_started' => $this->trialsStarted($since, $until),
            'signups' => $this->signups($since, $until),
        ];
        $signupCount = count($sections['signups']);

        foreach ($sections as $section => $rows) {
            if (! in_array($section, self::UNRANKED_SECTIONS, true)) {
                $sections[$section] = self::byEngagement($rows);
            }
        }

        return ['since' => $since]
            + self::dedupe($sections)
            + [
                'signup_count' => $signupCount,
                'totals' => $this->totals($since, $until),
            ];
    }

    public static function isEmpty(array $digest): bool
    {
        foreach (self::SECTIONS as $section) {
            if (! empty($digest[$section])) {
                return false;
            }
        }

        return true;
    }

    /** Warm leads, each counted once: the subject line's number. */
    public static function hotCount(array $digest): int
    {
        return (int) collect(self::HOT_SECTIONS)->sum(fn (string $section) => count($digest[$section] ?? []));
    }

    /**
     * Most signed documents first, then most responses. Stable, so rows that
     * tie keep the section's own order (furthest checkout step, fullest quota).
     */
    private static function byEngagement(array $rows): array
    {
        $indexed = array_map(null, array_keys($rows), $rows);
        usort($indexed, fn (array $a, array $b) => [($b[1]['activity']['signed'] ?? 0), ($b[1]['activity']['responses'] ?? 0), $a[0]]
            <=> [($a[1]['activity']['signed'] ?? 0), ($a[1]['activity']['responses'] ?? 0), $b[0]]);

        return array_column($indexed, 1);
    }

    /**
     * Each account once, in its highest-priority section. The other signals
     * become `also` entries on that row, so the founder still sees them; a
     * trial started after hitting a wall is called out, since pitching a
     * payment to someone already on a trial is the wrong message.
     */
    private static function dedupe(array $sections): array
    {
        $out = array_fill_keys(self::SECTIONS, []);
        $home = [];

        foreach (self::SECTIONS as $section) {
            foreach ($sections[$section] ?? [] as $row) {
                $id = $row['id'];
                if (! isset($home[$id]) || ($home[$id][0] === $section && $section === 'discount_requests')) {
                    $row['also'] = [];
                    $out[$section][] = $row;
                    $home[$id] ??= [$section, array_key_last($out[$section])];

                    continue;
                }
                [$homeSection, $index] = $home[$id];
                if ($homeSection === $section) {
                    continue;
                }
                $out[$homeSection][$index]['also'][] = self::signal($section, $row, $out[$homeSection][$index]);
            }
        }

        return $out;
    }

    private static function signal(string $section, array $row, array $home): array
    {
        $signal = ['kind' => $section];

        return $signal + match ($section) {
            'trials_ended' => ['tier' => $row['tier'], 'days_ago' => $row['days_ago']],
            'discount_requests' => ['type' => $row['type'], 'review_url' => $row['review_url']],
            'checkout_interest' => ['furthest' => $row['furthest'], 'plan' => $row['plan']],
            'trials_ending' => ['tier' => $row['tier'], 'days_left' => $row['days_left'], 'ends_time' => $row['ends_time'] ?? null],
            'near_quota' => ['used' => $row['used'], 'allowance' => $row['allowance']],
            'trials_started' => [
                'tier' => $row['tier'],
                'ends_at' => $row['ends_at'],
                'after_wall' => isset($home['last_at'], $row['accepted_at']) && $row['accepted_at']->gte($home['last_at']),
            ],
            'signups' => ['duplicate_of' => $row['duplicate_of'] ?? null],
            default => [],
        };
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
            ->map(function (Collection $events) use ($walls, $since, $until) {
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
                    'last_at' => $events->max('created_at'),
                    'activity' => $this->activity($user, $since, $until),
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
                    'activity' => $this->activity($user, $since, $until),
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

    private function nearQuota(Carbon $since, Carbon $until): array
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
                'activity' => $this->activity($owner, $since, $until),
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
                'ends_at' => self::localDate($offer->access_ends_at),
                'accepted_at' => $offer->accepted_at,
                'activity' => $this->activity($offer->user, $since, $until),
            ])
            ->values()
            ->all();
    }

    /**
     * Still running, ending within {@see self::TRIAL_ENDING_DAYS} days. Only
     * future ends: one that already ended belongs in {@see trialsEnded()}.
     */
    private function trialsEnding(Carbon $until): array
    {
        return ProGrantOffer::query()
            ->where('source', ProGrantOffer::SOURCE_TRIAL)
            ->where('status', ProGrantOffer::STATUS_ACCEPTED)
            ->where('access_ends_at', '>', $until)
            ->where('access_ends_at', '<=', $until->copy()->addDays(self::TRIAL_ENDING_DAYS))
            ->orderBy('access_ends_at')
            ->with('user')
            ->get()
            ->filter(fn (ProGrantOffer $offer) => $this->isCustomer($offer->user) && ! $this->pays($offer->user))
            ->unique('user_id')
            ->map(fn (ProGrantOffer $offer) => $this->trialRow($offer, $until) + [
                'days_left' => self::daysBetween($until, $offer->access_ends_at),
                'ends_time' => self::daysBetween($until, $offer->access_ends_at) === 0 ? self::localTime($offer->access_ends_at) : null,
            ])
            ->values()
            ->all();
    }

    /**
     * Ended in the last {@see self::TRIAL_ENDED_DAYS} days with no paid
     * subscription since: back on Free and feeling the difference.
     */
    private function trialsEnded(Carbon $until): array
    {
        return ProGrantOffer::query()
            ->where('source', ProGrantOffer::SOURCE_TRIAL)
            ->whereIn('status', [ProGrantOffer::STATUS_ACCEPTED, ProGrantOffer::STATUS_ENDED])
            ->where('access_ends_at', '>', $until->copy()->subDays(self::TRIAL_ENDED_DAYS))
            ->where('access_ends_at', '<=', $until)
            ->orderByDesc('access_ends_at')
            ->with('user')
            ->get()
            ->filter(fn (ProGrantOffer $offer) => $this->isCustomer($offer->user) && ! $this->pays($offer->user))
            ->unique('user_id')
            ->map(fn (ProGrantOffer $offer) => $this->trialRow($offer, $until) + [
                'days_ago' => self::daysBetween($offer->access_ends_at, $until),
            ])
            ->values()
            ->all();
    }

    private function trialRow(ProGrantOffer $offer, Carbon $until): array
    {
        $activity = $this->activity($offer->user, $offer->accepted_at, min($until, $offer->access_ends_at));

        return $this->person($offer->user) + [
            'tier' => $offer->tier(),
            'ends_at' => self::localDate($offer->access_ends_at),
            'signed' => $activity['signed'],
            'activity' => $activity,
        ];
    }

    private function signups(Carbon $since, Carbon $until): array
    {
        return User::query()
            ->whereBetween('created_at', [$since, $until])
            ->orderBy('id')
            ->get()
            ->filter(fn (User $user) => $this->isCustomer($user))
            ->map(function (User $user) use ($since, $until) {
                $forms = Form::query()->where('creator_id', $user->id)->orderBy('id')->get(['id', 'title', 'visibility', 'properties']);

                return $this->person($user) + [
                    'source' => $user->first_utm_source ?: (AcquisitionChannel::forUser($user) ?: null),
                    'forms' => $forms->take(3)->pluck('title')->all(),
                    'form_count' => $forms->count(),
                    'published' => $forms->where('visibility', 'public')->count(),
                    'signature' => $forms->contains(fn (Form $form) => collect($form->properties ?? [])
                        ->contains(fn ($field) => is_array($field) && ($field['type'] ?? null) === 'signature')),
                    'duplicate_of' => $this->likelyDuplicateOf($user),
                    'activity' => $this->activity($user, $since, $until),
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

    /**
     * Responses and signed documents on the account's own forms in a window:
     * how busy it is, which orders each lead section.
     *
     * @return array{signed: int, responses: int}
     */
    private function activity(User $user, ?Carbon $from, ?Carbon $to): array
    {
        $row = DB::table('form_submissions')
            ->join('forms', 'forms.id', '=', 'form_submissions.form_id')
            ->where('forms.creator_id', $user->id)
            ->when($from, fn ($query) => $query->where('form_submissions.created_at', '>=', $from))
            ->when($to, fn ($query) => $query->where('form_submissions.created_at', '<=', $to))
            ->selectRaw('count(*) as responses, sum(case when form_submissions.is_signed then 1 else 0 end) as signed')
            ->first();

        return ['signed' => (int) ($row->signed ?? 0), 'responses' => (int) ($row->responses ?? 0)];
    }

    /** Numbers that differ this little are a second account, not a namesake. */
    private const DUPLICATE_MAX_NUMBER_GAP = 3;

    private const DUPLICATE_MIN_STEM = 4;

    /**
     * An older account this signup probably duplicates, judged by email only
     * and conservatively: same domain, and either the same address apart
     * from a `+tag`, or the same stem of at least four characters followed by
     * a number of the same length that differs by at most three
     * (iship2026@ and iship2028@). Nothing looser: a false "duplicate" would
     * make the founder skip a real lead.
     */
    private function likelyDuplicateOf(User $user): ?int
    {
        $address = self::splitEmail($user->email);
        if ($address === null) {
            return null;
        }
        [$local, $domain] = $address;
        $numbered = self::numbered($local);
        $prefix = $numbered[0] ?? $local;

        $like = fn (string $value) => str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $value);

        return User::query()
            ->where('id', '<', $user->id)
            ->whereRaw("lower(email) like ? escape '!'", [$like($prefix).'%@'.$like($domain)])
            ->orderBy('id')
            ->limit(50)
            ->get(['id', 'email'])
            ->first(fn (User $other) => self::looksLikeSameOwner($address, self::splitEmail($other->email)))
            ?->id;
    }

    private static function looksLikeSameOwner(array $a, ?array $b): bool
    {
        if ($b === null || $a[1] !== $b[1]) {
            return false;
        }
        if ($a[0] === $b[0]) {
            return true;
        }
        $na = self::numbered($a[0]);
        $nb = self::numbered($b[0]);

        return $na !== null && $nb !== null
            && $na[0] === $nb[0]
            && strlen($na[1]) === strlen($nb[1])
            && abs((int) $na[1] - (int) $nb[1]) <= self::DUPLICATE_MAX_NUMBER_GAP;
    }

    /** @return array{0: string, 1: string}|null local part without its `+tag`, and domain */
    private static function splitEmail(?string $email): ?array
    {
        $email = strtolower(trim((string) $email));
        $at = strrpos($email, '@');
        if ($at === false || $at === 0) {
            return null;
        }
        $local = explode('+', substr($email, 0, $at), 2)[0];
        $domain = substr($email, $at + 1);

        return $local === '' || $domain === '' ? null : [$local, $domain];
    }

    /** @return array{0: string, 1: string}|null stem and trailing number, when the stem is long enough to mean something */
    private static function numbered(string $local): ?array
    {
        if (! preg_match('/^(.*?[a-z].*?)(\d+)$/', $local, $match) || strlen($match[1]) < self::DUPLICATE_MIN_STEM) {
            return null;
        }

        return [$match[1], $match[2]];
    }

    private static function timezone(): string
    {
        return (string) config('email.send_window.timezone', 'Asia/Jerusalem');
    }

    private static function localDate(?Carbon $at): ?string
    {
        return $at?->copy()->setTimezone(self::timezone())->toDateString();
    }

    private static function localTime(?Carbon $at): ?string
    {
        return $at?->copy()->setTimezone(self::timezone())->format('H:i');
    }

    /** Calendar days, in Israel, from one moment to a later one: 0 is the same day. */
    private static function daysBetween(Carbon $from, Carbon $to): int
    {
        $start = $from->copy()->setTimezone(self::timezone())->startOfDay();
        $end = $to->copy()->setTimezone(self::timezone())->startOfDay();

        return (int) round($start->diffInDays($end, false));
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
