<?php

namespace App\Service\Plans;

use App\Mail\PlanTrialStartedEmail;
use App\Models\Billing\ProGrantOffer;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Admin\GrantDuration;
use App\Service\Audit\AuditLogger;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * The signature-form trial: a Free account gets a paid tier for a few days
 * the first time it has a public form that collects signatures.
 *
 * Every payer so far converted in the first days, at a hard limit — more than
 * five signed documents a month, the field cap, file upload. Everyone else
 * never met the paid plan at all. The trial puts it in front of the people
 * whose job is the one that pays (a recurring signed workflow) at the moment
 * they start it, and then lets it lapse back to Free without a card or a
 * cancellation.
 *
 * It is a manual grant underneath ({@see AdminSubscriptionService::grantTier()}),
 * tracked by an already-accepted {@see ProGrantOffer} marked
 * {@see ProGrantOffer::SOURCE_TRIAL}. That offer is what hands the reminder,
 * the downgrade and the ended email to the hourly
 * `subscriptions:process-pro-grants` run, exactly as for a staff gift.
 *
 * How it starts is {@see self::startMode()}. By default (`hybrid`) the first
 * public form that collects signatures starts it by itself: that is the
 * account whose job is the one that pays, and an offer it had to accept
 * reached too few of them. Every other account is still offered it, quietly,
 * at any plan wall the trial's plan would lift (a locked feature, the
 * question cap, a quota near its end), once it has built at least one form.
 * `offer` (nothing starts unasked) and `auto` (start on publish, no offers)
 * stay as rollbacks. It is one trial per account, ever, with no card.
 */
class PlanTrialService
{
    /** The AI composer's offer, which may start before the first form exists. */
    public const SURFACE_AI_CREATE = 'ai_create';

    /** What an automatic start records as its surface, beside the offers' own. */
    public const SURFACE_PUBLISH = 'publish';

    /** Nothing starts unasked: the owner starts the trial from the offer. */
    public const START_OFFER = 'offer';

    /** Publishing a signature form starts the trial, and nothing offers it. */
    public const START_AUTO = 'auto';

    /** Publishing a signature form starts it; the plan walls still offer it. */
    public const START_HYBRID = 'hybrid';

    /** How long the app keeps telling an account its trial has ended. */
    public const ENDED_NOTICE_DAYS = 14;

    /** The last-day reminder goes in the trial's final this-many hours. */
    public const LAST_DAY_HOURS = 24;

    /**
     * A reminder sent this recently (held over Shabbat, or a trial started
     * late) makes the last-day one a repeat; it waits until the gap has passed.
     */
    public const LAST_DAY_REMINDER_GAP_HOURS = 12;

    /** Checkout gates of the two emails' links, for the checkout funnel. */
    public const MIDPOINT_GATE = 'trial_midpoint_email';

    public const LAST_DAY_GATE = 'trial_last_day_email';

    /**
     * What the offer names as the reason to try the plan, in order: the limits
     * and features a signature form runs into on Free. Only the ones the trial
     * tier actually improves are listed, so a change to config/plans.php
     * changes the copy instead of making it wrong.
     */
    private const REASONS = [
        ['key' => 'signed_submissions_limit', 'kind' => 'limit'],
        ['key' => 'file_upload', 'kind' => 'feature'],
        ['key' => 'remove_branding', 'kind' => 'feature'],
    ];

    public function __construct(private readonly AdminSubscriptionService $grants)
    {
    }

    public static function enabled(): bool
    {
        return (bool) config('formy.plan_trial.enabled') && pricing_enabled();
    }

    /**
     * `hybrid`, `auto` or `offer` as configured. Anything else is `offer`: an
     * unknown value must not start trials nobody chose.
     */
    public static function startMode(): string
    {
        $mode = config('formy.plan_trial.start');

        return in_array($mode, [self::START_HYBRID, self::START_AUTO], true) ? $mode : self::START_OFFER;
    }

    /** Publishing a signature form starts the trial by itself (`hybrid`, `auto`). */
    public static function startsOnPublish(): bool
    {
        return self::enabled() && self::startMode() !== self::START_OFFER;
    }

    /** The app and the emails offer the trial; the owner starts it (`hybrid`, `offer`). */
    public static function offered(): bool
    {
        return self::enabled() && self::startMode() !== self::START_AUTO;
    }

    /** Depth of {@see withoutPublishStart()} calls in progress. */
    private static int $publishStartHeld = 0;

    /**
     * Runs $callback with the publish-time start held: a signature form it
     * opens starts no trial, while every other FormSaved listener (the offer
     * refresh included) runs as usual. For forms made for the account rather
     * than by it, such as the Fireberry starter forms created at connect.
     *
     * @template T
     *
     * @param  callable(): T  $callback
     * @return T
     */
    public static function withoutPublishStart(callable $callback): mixed
    {
        self::$publishStartHeld++;

        try {
            return $callback();
        } finally {
            self::$publishStartHeld--;
        }
    }

    public static function publishStartHeld(): bool
    {
        return self::$publishStartHeld > 0;
    }

    public static function tier(): string
    {
        return (string) config('formy.plan_trial.tier', PlanPolicy::TIER_BASIC);
    }

    public static function duration(): GrantDuration
    {
        return GrantDuration::make(max(1, (int) config('formy.plan_trial.days', 14)), GrantDuration::UNIT_DAY);
    }

    /**
     * Did this save make a form that collects signatures public for the
     * first time?
     *
     * Two ways in: a signature form is published (or created public), or a
     * form that is already public gains a signature field or a signing flow.
     * Reads the in-memory model only, so it must run inside the model's
     * `saved` event, before Eloquent syncs the originals.
     */
    public static function saveOpensSignatureForm(Form $form): bool
    {
        if ($form->visibility !== 'public' || $form->deleted_at !== null) {
            return false;
        }

        if (! self::collectsSignatures($form->properties, $form->signing_flow_enabled)) {
            return false;
        }

        if ($form->wasRecentlyCreated || $form->getOriginal('visibility') !== 'public') {
            return true;
        }

        return ! self::collectsSignatures(
            $form->getOriginal('properties'),
            $form->getOriginal('signing_flow_enabled'),
        );
    }

    /**
     * Start the trial for the account that owns the form's quota, if it is
     * eligible. Returns the tracking offer, or null when nothing started.
     *
     * The publish-time path, so only in `hybrid` and `auto` mode. In `offer`
     * mode a job queued before the switch, or a listener that slipped
     * through, grants nothing: the owner has not said yes.
     */
    public function startForForm(Form $form): ?ProGrantOffer
    {
        if (! self::startsOnPublish()) {
            return null;
        }

        $workspace = $form->workspace ?? Workspace::find($form->workspace_id);
        $owner = $workspace ? PlanPolicy::quotaOwner($workspace) : null;

        if (! $owner instanceof User || ! $this->eligible($owner)) {
            return null;
        }

        return $this->start($owner, [
            'trigger' => 'form_published',
            'surface' => self::SURFACE_PUBLISH,
            'mode' => self::startMode(),
            'form_id' => $form->id,
        ], accepted: false);
    }

    /**
     * The owner said yes to the offer. Same grant, offer row, audit entry and
     * email as the publish-time start; the email reads as a receipt.
     *
     * Requires a form the owner has built, published or not. The trial is
     * offered where the account reaches for something Free does not include:
     * the signature form on its share page, and since then any plan wall a
     * form runs into (a locked feature, the question cap, a quota running
     * low). A trial started before anything exists to try it on is fourteen
     * days spent on an empty account, so an account with no form is refused.
     * The one exception is the AI composer (`ai_create`): there the owner is
     * about to build the form the trial is for, and the offer answers the
     * Free limits it shows before building.
     * Safe to call twice: the second call finds the trial already recorded
     * under the user lock and returns null.
     */
    public function startByOffer(User $owner, ?Form $form = null, ?string $surface = null): ?ProGrantOffer
    {
        $needsForm = $surface !== self::SURFACE_AI_CREATE;

        if (! self::enabled() || ! $this->eligible($owner) || ($needsForm && ! $this->hasForm($owner))) {
            return null;
        }

        return $this->start($owner, array_filter([
            'trigger' => 'offer_accepted',
            'surface' => $surface,
            'form_id' => $form?->id,
        ], fn ($value) => $value !== null), accepted: true);
    }

    /**
     * @param  array<string, mixed>  $meta  why it started, for the audit entry
     */
    private function start(User $owner, array $meta, bool $accepted): ?ProGrantOffer
    {
        $tier = self::tier();
        $duration = self::duration();

        $offer = app(NativeEntitlementChanges::class)->run([$owner->id], [], function () use ($owner, $tier, $duration) {
            // Re-checked under the user lock: two tabs publishing at once must
            // not both win. The partial unique index is the backstop.
            User::whereKey($owner->id)->lockForUpdate()->first();
            if (! $this->eligible($owner)) {
                return null;
            }

            $subscription = $this->grants->grantTier($owner, $tier, $duration);
            $now = Carbon::now();

            return $owner->proGrantOffers()->create([
                'granted_by_id' => null,
                'source' => ProGrantOffer::SOURCE_TRIAL,
                'tier' => $tier,
                'number_of_days' => $duration->inDays(),
                'duration_amount' => $duration->amount,
                'duration_unit' => $duration->unit,
                'token' => ProGrantOffer::generateToken(),
                'status' => ProGrantOffer::STATUS_ACCEPTED,
                'offer_expires_at' => $now,
                'accepted_at' => $now,
                'access_ends_at' => $subscription->ends_at,
                'subscription_id' => $subscription->id,
            ]);
        });

        if (! $offer instanceof ProGrantOffer) {
            return null;
        }

        AuditLogger::record('plan.trial_started', [
            'actor' => $accepted ? $owner : null,
            'target' => $owner,
            'summary' => $accepted
                ? 'The owner started the signature-form trial from the offer.'
                : 'Started the signature-form trial.',
            'meta' => array_merge([
                'tier' => $offer->tier,
                'days' => $offer->number_of_days,
                'ends_at' => $offer->access_ends_at?->toIso8601String(),
                'offer_id' => $offer->id,
            ], $meta),
        ]);

        $owner->forget('plan_trial_offer');
        $owner->forget('active_plan_grant');

        try {
            Mail::to($owner)->send(new PlanTrialStartedEmail(
                $owner,
                $offer->access_ends_at,
                $offer->number_of_days,
                front_url('/pricing'),
                $offer->tier,
                $accepted,
            ));
        } catch (\Throwable $e) {
            // The trial is already running; a lost welcome email must not
            // undo it or surface as a failed form save.
            Log::error('plan_trial.start_email_failed', ['user_id' => $owner->id, 'error' => $e->getMessage()]);
        }

        return $offer;
    }

    /**
     * One trial per account, ever, and only for an account that has never
     * held a subscription of any kind — paid, cancelled or a staff grant.
     * Staff accounts are excluded; they are not the audience.
     */
    public function eligible(User $user): bool
    {
        if ($user->admin || $user->moderator) {
            return false;
        }

        if (PlanPolicy::resolveUserTier($user) !== PlanPolicy::TIER_FREE) {
            return false;
        }

        if ($user->subscriptions()->exists()) {
            return false;
        }

        return ! $user->proGrantOffers()
            ->where(function ($query): void {
                $query->where('source', ProGrantOffer::SOURCE_TRIAL)
                    ->orWhereIn('status', [ProGrantOffer::STATUS_ACCEPTED, ProGrantOffer::STATUS_ENDED]);
            })
            ->exists();
    }

    /**
     * Has this account built a form, draft or public, in a workspace it
     * administers? The bar for starting the trial: something to try it on.
     */
    public function hasForm(User $user): bool
    {
        return Form::query()
            ->whereIn('workspace_id', $user->workspaces()->wherePivot('role', 'admin')->select('workspaces.id'))
            ->whereNull('deleted_at')
            ->exists();
    }

    /**
     * Does this account have a live form that collects signatures, in a
     * workspace it administers? Checked newest first and stops at the first
     * match; only public, undeleted forms are read.
     */
    public function hasPublicSignatureForm(User $user): bool
    {
        $forms = Form::query()
            ->whereIn('workspace_id', $user->workspaces()->wherePivot('role', 'admin')->select('workspaces.id'))
            ->where('visibility', 'public')
            ->whereNull('deleted_at')
            ->orderByDesc('id')
            ->select(['id', 'properties', 'signing_flow_enabled']);

        foreach ($forms->cursor() as $form) {
            if (self::collectsSignatures($form->properties, $form->signing_flow_enabled)) {
                return true;
            }
        }

        return false;
    }

    /**
     * How many of this account's live forms ask more questions than Free
     * allows: the ones the trial let it publish. On Free they stay up and
     * keep collecting, but a change to one is saved only on a paid plan or
     * once it is cut back to the cap, so the end of the trial says so.
     */
    public function longFormCount(User $user): int
    {
        $limit = PlanPolicy::limit(PlanPolicy::TIER_FREE, 'fields_per_form');
        if (! is_numeric($limit)) {
            return 0;
        }

        $forms = Form::query()
            ->whereIn('workspace_id', $user->workspaces()->wherePivot('role', 'admin')->select('workspaces.id'))
            ->where('visibility', '!=', 'draft')
            ->whereNull('deleted_at')
            ->select(['id', 'properties']);

        $count = 0;
        foreach ($forms->cursor() as $form) {
            if (PlanPolicy::fieldCount($form->properties) > (int) $limit) {
                $count++;
            }
        }

        return $count;
    }

    /**
     * What a trial's end means for this account's own forms, for the app's
     * trial surfaces: whether Free's monthly signing allowance concerns it at
     * all, and how many live forms are over Free's question cap.
     *
     * @return array{collects_signatures: bool, long_forms: int, free_fields: int|null}
     */
    public function formFacts(User $user, bool $withLongForms = true): array
    {
        $freeFields = PlanPolicy::limit(PlanPolicy::TIER_FREE, 'fields_per_form');

        return [
            'collects_signatures' => $this->hasPublicSignatureForm($user),
            'long_forms' => $withLongForms ? $this->longFormCount($user) : 0,
            'free_fields' => is_numeric($freeFields) ? (int) $freeFields : null,
        ];
    }

    /**
     * What the app needs to offer the trial, or null when there is nothing to
     * offer: `auto` mode, the trial switched off, or an ineligible account.
     *
     * `starts_on_publish` tells the app that publishing a signature form will
     * start the trial by itself (`hybrid`), so the share page waits for it
     * and says it started rather than offering it for that form.
     *
     * The eligibility queries run only for an account on Free; everyone else
     * costs a cached attribute read. `ends_at_if_started` is added by the
     * caller, outside the cache, so the date it shows is today's.
     *
     * `has_signature_form` decides the surfaces that offer the trial unasked
     * (the share page, the sidebar). `has_form` decides the plan walls, where
     * the owner has just reached for something the trial would open.
     *
     * @return array{eligible: bool, tier: string, days: int, reasons: list<array{key: string, free: mixed, trial: mixed}>, withheld: list<string>, has_signature_form: bool, has_form: bool, dismissed_at: string|null, starts_on_publish: bool}|null
     */
    public function offerFor(User $user): ?array
    {
        if (! self::offered() || $user->plan_tier !== PlanPolicy::TIER_FREE || ! $this->eligible($user)) {
            return null;
        }

        $tier = self::tier();
        $hasSignatureForm = $this->hasPublicSignatureForm($user);

        return [
            'eligible' => true,
            'tier' => $tier,
            'days' => self::duration()->inDays(),
            'reasons' => self::reasons($tier),
            'withheld' => array_values(array_filter(
                PlanPolicy::TRIAL_WITHHELD_FEATURES,
                fn (string $feature) => PlanPolicy::feature($tier, $feature),
            )),
            'has_signature_form' => $hasSignatureForm,
            'has_form' => $hasSignatureForm || $this->hasForm($user),
            'dismissed_at' => data_get($user->meta, 'plan_trial.offer_dismissed_at'),
            'starts_on_publish' => self::startsOnPublish(),
        ];
    }

    /**
     * The trial, offered again from an email at signing-quota pressure: the
     * plan, its length, its signed-document allowance and a link that opens
     * the offer in the app. Null when there is nothing to offer.
     *
     * @return array{tier: string, days: int, allowance: int|null, url: string}|null
     */
    public function reofferFor(User $owner, string $surface): ?array
    {
        if (! self::offered() || ! $this->eligible($owner) || ! $this->hasPublicSignatureForm($owner)) {
            return null;
        }

        $tier = self::tier();
        $allowance = PlanPolicy::limit($tier, 'signed_submissions_limit');

        return [
            'tier' => $tier,
            'days' => self::duration()->inDays(),
            'allowance' => is_numeric($allowance) ? (int) $allowance : null,
            'url' => front_url('/plan-trial?'.http_build_query(['surface' => $surface])),
        ];
    }

    /**
     * The trial, offered again from a storage email, only where it would
     * actually take the files: its plan stores more than Free, and at least
     * `$requiredBytes` (or without limit). A trial that leaves the workspace
     * as full as it was is no offer at all. Null when there is nothing to
     * offer.
     *
     * @return array{tier: string, days: int, storage_bytes: int|null, url: string}|null
     */
    public function reofferForStorage(User $owner, string $surface, int $requiredBytes): ?array
    {
        if (! self::offered() || ! $this->eligible($owner) || ! $this->hasForm($owner)) {
            return null;
        }

        $tier = self::tier();
        $storage = PlanPolicy::limit($tier, 'workspace_storage_bytes');
        $free = PlanPolicy::limit(PlanPolicy::TIER_FREE, 'workspace_storage_bytes');
        if ($storage !== null && ((int) $storage < $requiredBytes || ($free !== null && (int) $storage <= (int) $free))) {
            return null;
        }

        return [
            'tier' => $tier,
            'days' => self::duration()->inDays(),
            'storage_bytes' => $storage === null ? null : (int) $storage,
            'url' => front_url('/plan-trial?'.http_build_query(['surface' => $surface])),
        ];
    }

    /**
     * The trial that ended in the last {@see self::ENDED_NOTICE_DAYS} days, for
     * the one-time "you are back on Free" notice. Null once the owner closed
     * it, once anything else supplies a plan, or when there is no such trial.
     *
     * @return array{offer_id: int, tier: string, ended_at: string|null, free_signed: int, usage: array<string, mixed>|null}|null
     */
    public function endedNoticeFor(User $user): ?array
    {
        if (! self::enabled() || $user->plan_tier !== PlanPolicy::TIER_FREE) {
            return null;
        }

        $offer = $user->proGrantOffers()
            ->where('source', ProGrantOffer::SOURCE_TRIAL)
            ->where('status', ProGrantOffer::STATUS_ENDED)
            ->where('access_ends_at', '>=', Carbon::now()->subDays(self::ENDED_NOTICE_DAYS))
            ->orderByDesc('access_ends_at')
            ->first();

        if (! $offer instanceof ProGrantOffer
            || (int) data_get($user->meta, 'plan_trial.ended_notice_dismissed_offer_id') === (int) $offer->id) {
            return null;
        }

        return [
            'offer_id' => $offer->id,
            'tier' => $offer->tier(),
            'ended_at' => $offer->access_ends_at?->toIso8601String(),
            'free_signed' => (int) PlanPolicy::limit(PlanPolicy::TIER_FREE, 'signed_submissions_limit'),
            'usage' => self::usageFor($offer),
            ...$this->formFacts($user),
        ];
    }

    /**
     * Running trials past their halfway point that have not had the check-in.
     *
     * Only while more than the reminder's window is left: a trial that is
     * already in its last days gets the reminder instead, and a check-in held
     * by the send window into those days is dropped. Who is still actually on
     * the trial is checked at send time.
     *
     * @return Collection<int, ProGrantOffer>
     */
    public function offersNeedingMidpoint(?CarbonInterface $now = null): Collection
    {
        $now = $now ? Carbon::instance($now) : Carbon::now();

        return ProGrantOffer::query()
            ->with('user')
            ->where('source', ProGrantOffer::SOURCE_TRIAL)
            ->where('status', ProGrantOffer::STATUS_ACCEPTED)
            ->whereNull('midpoint_sent_at')
            ->whereNotNull('accepted_at')
            ->where('access_ends_at', '>', $now->copy()->addDays(AdminSubscriptionService::REMINDER_DAYS))
            ->get()
            ->filter(fn (ProGrantOffer $offer) => $now->greaterThanOrEqualTo(self::midpointOf($offer)))
            ->values();
    }

    /** Halfway between the trial's start and its end. */
    public static function midpointOf(ProGrantOffer $offer): Carbon
    {
        $start = Carbon::instance($offer->accepted_at);
        $seconds = (int) floor(abs($start->diffInSeconds($offer->access_ends_at)) / 2);

        return $start->copy()->addSeconds($seconds);
    }

    /**
     * Running trials in their final {@see self::LAST_DAY_HOURS} hours that
     * have not had the last-day reminder: not one that started less than that
     * long ago, and not within {@see self::LAST_DAY_REMINDER_GAP_HOURS} of the
     * earlier reminder. Who is still actually on the trial is checked at send
     * time.
     *
     * @return Collection<int, ProGrantOffer>
     */
    public function offersNeedingLastDay(?CarbonInterface $now = null): Collection
    {
        $now = $now ? Carbon::instance($now) : Carbon::now();

        return ProGrantOffer::query()
            ->with('user')
            ->where('source', ProGrantOffer::SOURCE_TRIAL)
            ->where('status', ProGrantOffer::STATUS_ACCEPTED)
            ->whereNull('last_day_sent_at')
            ->whereNotNull('accepted_at')
            ->where('accepted_at', '<=', $now->copy()->subHours(self::LAST_DAY_HOURS))
            ->where('access_ends_at', '>', $now)
            ->where('access_ends_at', '<=', $now->copy()->addHours(self::LAST_DAY_HOURS))
            ->where(fn ($query) => $query
                ->whereNull('reminder_sent_at')
                ->orWhere('reminder_sent_at', '<=', $now->copy()->subHours(self::LAST_DAY_REMINDER_GAP_HOURS)))
            ->get();
    }

    /**
     * {@see TrialUsageSummary} for the app: the same numbers the emails quote,
     * without the email's tracked checkout link (the app opens its own).
     *
     * @return array{forms: int, signed: int, responses: int, free_signed: int, checkout_tier: string, checkout_signed: int|null}|null
     */
    public static function usageFor(ProGrantOffer $offer): ?array
    {
        $usage = TrialUsageSummary::for($offer);
        if ($usage === null) {
            return null;
        }
        unset($usage['checkout_url']);

        return $usage;
    }

    /**
     * Free against the trial tier, for the limits and features a signature
     * form meets first. Read from config/plans.php, never written out.
     *
     * @return list<array{key: string, free: mixed, trial: mixed}>
     */
    public static function reasons(string $tier): array
    {
        $reasons = [];
        foreach (self::REASONS as $reason) {
            $free = $reason['kind'] === 'limit'
                ? PlanPolicy::limit(PlanPolicy::TIER_FREE, $reason['key'])
                : PlanPolicy::feature(PlanPolicy::TIER_FREE, $reason['key']);
            $trial = $reason['kind'] === 'limit'
                ? PlanPolicy::limit($tier, $reason['key'])
                : PlanPolicy::feature($tier, $reason['key']);

            $better = $reason['kind'] === 'limit'
                ? ($free !== null && ($trial === null || (int) $trial > (int) $free))
                : (! $free && $trial);

            if ($better) {
                $reasons[] = ['key' => $reason['key'], 'free' => $free, 'trial' => $trial];
            }
        }

        return $reasons;
    }

    /**
     * @param  mixed  $properties  the form's field list (cast array, or null for a new model)
     */
    private static function collectsSignatures(mixed $properties, mixed $signingFlowEnabled): bool
    {
        return SignedAllowance::definitionCollectsSignatures($properties, $signingFlowEnabled);
    }
}
