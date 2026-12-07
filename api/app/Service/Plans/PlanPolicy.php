<?php

namespace App\Service\Plans;

use App\Models\Enterprise\EnterpriseContract;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Enterprise\EnterpriseMessagingQuota;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\UserHelper;

/**
 * PlanPolicy — single backend read API for tier-based limits and feature gates.
 *
 * Resolves a Workspace (or arbitrary User) to its effective tier using the
 * existing `is_pro` / license accessors, then exposes typed accessors for the
 * limit matrix declared in `config/plans.php`. Designed to fail closed: an
 * unknown feature or limit returns the most restrictive value.
 */
class PlanPolicy
{
    public const TIER_FREE = 'free';
    public const TIER_LITE = 'lite';
    public const TIER_BASIC = 'basic';
    public const TIER_PRO = 'pro';
    public const TIER_ENTERPRISE = 'enterprise';

    /**
     * Resolve the effective tier name for a workspace. Delegates to the
     * cached `plan_tier` accessor (invalidated by subscription webhooks via
     * flushCache) so repeated limit checks stay cheap. Heavy resolution lives
     * in resolveWorkspaceTier().
     */
    public static function tierForWorkspace(Workspace $workspace): string
    {
        return self::normalizeTier($workspace->plan_tier);
    }

    /**
     * Heavy resolution for a workspace's tier: the highest tier held by any
     * of its admin owners, or by the enterprise contract the workspace is
     * linked to. When billing is disabled (self-hosted without Paddle
     * credentials) every workspace is treated as Unlimited so the matrix
     * never blocks self-hosted operators.
     */
    public static function resolveWorkspaceTier(Workspace $workspace): string
    {
        if (($scope = app(NativeEntitlementRoots::class)->current()) !== null) {
            $workspace = $scope->workspace($workspace->id);
        }
        if (!pricing_enabled()) {
            return self::TIER_ENTERPRISE;
        }

        $owners = $workspace->relationLoaded('users')
            ? $workspace->users->where('pivot.role', 'admin')
            : $workspace->owners()->get();

        // A contract is a floor, never a ceiling: an owner on a higher plan
        // still lifts the workspace above it.
        $best = self::contractTier($workspace) ?? self::TIER_FREE;
        foreach ($owners as $owner) {
            $tier = self::tierForUser($owner);
            if (self::tierRank($tier) > self::tierRank($best)) {
                $best = $tier;
            }
        }

        return $best;
    }

    /**
     * Resolve the effective tier for a user. Delegates to the cached
     * `plan_tier` accessor; heavy resolution lives in resolveUserTier().
     */
    public static function tierForUser(User $user): string
    {
        return self::normalizeTier($user->plan_tier);
    }

    /**
     * The tier that governs what `$user` may do inside `$workspace`.
     *
     * Per-user gates (AI generation, prompt length, attachments, the field
     * ceiling a generated form is built to) read the acting user's own tier.
     * Inside a workspace covered by an enterprise contract the contract decides
     * instead, so a colleague whose personal account is Free gets the plan the
     * organisation bought while working on its forms. Everywhere else this is
     * exactly `tierForUser()`.
     */
    public static function tierForActor(?User $user, ?Workspace $workspace = null): string
    {
        $own = $user === null ? self::TIER_FREE : self::tierForUser($user);
        $contract = $workspace === null ? null : self::contractTier($workspace);

        if ($contract === null) {
            return $own;
        }

        return self::tierRank($own) > self::tierRank($contract) ? $own : $contract;
    }

    /**
     * The tier an enterprise contract gives a linked workspace, or null when
     * none covers it right now.
     */
    public static function contractTier(Workspace $workspace): ?string
    {
        if (!pricing_enabled()) {
            return null;
        }

        $contract = app(EnterpriseContracts::class)->entitledContract($workspace);

        return $contract === null ? null : self::normalizeTier((string) $contract->tier);
    }

    /**
     * Whether an enterprise contract covers this workspace right now.
     */
    public static function workspaceUnderContract(?Workspace $workspace): bool
    {
        return $workspace !== null && self::contractTier($workspace) !== null;
    }

    /**
     * The plan features an enterprise contract adds to a linked workspace.
     *
     * @return array<int, string>
     */
    private static function contractFeatures(Workspace $workspace): array
    {
        if (!pricing_enabled()) {
            return [];
        }

        $contract = app(EnterpriseContracts::class)->entitledContract($workspace);
        if ($contract === null) {
            return [];
        }

        return array_values(array_filter(
            EnterpriseContract::FEATURES,
            static fn (string $feature): bool => $contract->hasFeature($feature),
        ));
    }

    /**
     * Heavy resolution for a user's tier. Order matters: enterprise contracts
     * and lifetime licenses outrank self-serve plans, and an active default
     * subscription with an unrecognised product id is grandfathered to
     * Unlimited (it predates tiering) so a paying customer never loses access.
     */
    public static function resolveUserTier(User $user): string
    {
        if (($scope = app(NativeEntitlementRoots::class)->current()) !== null) {
            $user = $scope->user($user->id);
        }
        if (!pricing_enabled()) {
            return self::TIER_ENTERPRISE;
        }

        if ($user->hasActiveEnterpriseSubscription()) {
            return self::TIER_ENTERPRISE;
        }

        if (!is_null($user->activeLicense())) {
            return self::TIER_ENTERPRISE;
        }

        if (in_array($user->email, (array) config('opnform.extra_pro_users_emails', []), true)) {
            return self::TIER_ENTERPRISE;
        }

        $subscription = $user->activeDefaultSubscription();
        if ($subscription) {
            $tier = self::tierForSubscription($subscription);
            if ($tier !== null) {
                return $tier;
            }

            // Active paid subscription whose product id maps to no configured
            // tier: a pre-tiering "legacy Pro" subscriber or a price misconfig.
            // Grandfather to Unlimited so access is never silently lost, and
            // log it so the mapping can be corrected.
            \Illuminate\Support\Facades\Log::warning('plan.unmapped_default_subscription', [
                'user_id' => $user->id,
                'subscription_id' => $subscription->id,
            ]);
            return self::TIER_ENTERPRISE;
        }

        return self::TIER_FREE;
    }

    /**
     * Resolve a subscription to a plan tier by inspecting its line items'
     * product ids. Returns null when no item maps to a known plan product.
     */
    public static function tierForSubscription(\App\Models\Billing\Subscription $subscription): ?string
    {
        if (($scope = app(NativeEntitlementRoots::class)->current()) !== null) {
            $subscription = $scope->subscription($subscription->id);
        }
        foreach ($subscription->items as $item) {
            $tier = \App\Service\BillingHelper::tierForProductId($item->product_id);
            if ($tier !== null) {
                return $tier;
            }
        }
        return null;
    }

    /**
     * Read a numeric limit for a tier. `null` is returned when the limit is
     * uncapped. Unknown limits / tiers also resolve to `null` to avoid
     * accidentally over-restricting a valid path; the explicit gates that
     * call `limit()` should treat `null` as "no quota".
     */
    public static function limit(string $tier, string $key)
    {
        $tier = self::normalizeTier($tier);
        return config("plans.tiers.$tier.limits.$key");
    }

    /**
     * Read a boolean feature gate for a tier. Defaults to `false` (closed)
     * when the feature is unknown so new gates fail safe.
     */
    public static function feature(string $tier, string $key): bool
    {
        $tier = self::normalizeTier($tier);
        return (bool) config("plans.tiers.$tier.features.$key", false);
    }

    /**
     * Convenience: numeric limit for a workspace. Mirrors `limit()`.
     */
    public static function workspaceLimit(Workspace $workspace, string $key)
    {
        if (in_array($key, self::TRIAL_WITHHELD_LIMITS, true)
            && ($withholdingTier = self::trialWithholdingTier($workspace)) !== null) {
            return self::partnerTrialSuppliesPlan($workspace)
                ? self::partnerTrialLimit($key, $withholdingTier)
                : self::withheldLimit($withholdingTier, $key);
        }

        return self::limit(self::tierForWorkspace($workspace), $key);
    }

    /**
     * What the signature-form trial does not unlock. A trial needs no card,
     * so anything that spends money per use or reaches people who never
     * asked to hear from this account (bulk send, SMS and WhatsApp delivery)
     * waits for a payment. So do teammates: when a trial ended, Free's
     * missing `team_invites` detached everyone it had let the owner invite,
     * without a word to anyone. Everything the trial is for (signed
     * documents, uploads, branding, fields) is unaffected.
     *
     * These follow {@see self::trialWithholdingTier()} rather than the
     * workspace's tier while the trial is what lifts it.
     */
    public const TRIAL_WITHHELD_FEATURES = ['bulk_send', 'phone_delivery', 'team_invites'];

    public const TRIAL_WITHHELD_LIMITS = ['messaging_credits_per_month'];

    /**
     * Whether a signature-form trial is what puts this workspace on its plan.
     */
    public static function workspaceOnTrial(Workspace $workspace): bool
    {
        return self::trialWithholdingTier($workspace) !== null;
    }

    /**
     * What the Fireberry (partner) trial keeps that the signature-form trial
     * withholds. Sending a form from a CRM card to a customer by SMS is the
     * point of that trial, so phone delivery stays on — bounded by a small
     * SMS allowance instead of the plan's monthly one. Bulk send and
     * teammates stay withheld exactly as in the other trial.
     */
    public const PARTNER_TRIAL_KEPT_FEATURES = ['phone_delivery'];

    /**
     * Whether a Fireberry trial is what puts this workspace on its plan.
     */
    public static function partnerTrialSuppliesPlan(Workspace $workspace): bool
    {
        if (self::trialWithholdingTier($workspace) === null) {
            return false;
        }

        return (bool) $workspace->remember('plan_partner_trial', 0, function () use ($workspace): bool {
            if (($scope = app(NativeEntitlementRoots::class)->current()) !== null) {
                $workspace = $scope->workspace($workspace->id);
            }

            $owners = $workspace->relationLoaded('users')
                ? $workspace->users->where('pivot.role', 'admin')
                : $workspace->owners()->get();

            foreach ($owners as $owner) {
                if ($owner->isOnPartnerTrial()) {
                    return true;
                }
            }

            return false;
        });
    }

    private static function partnerTrialLimit(string $key, string $withholdingTier): int|string|null
    {
        return $key === 'messaging_credits_per_month'
            ? max(0, (int) config('fireberry.trial.sms_allowance', 20))
            : self::withheldLimit($withholdingTier, $key);
    }

    /**
     * The tier the trial-withheld features and limits are read from, or null
     * when they follow the workspace's own tier.
     *
     * A workspace runs on the best plan among its admins. When that plan is
     * an admin's signature-form trial, and no admin whose plan comes from
     * anywhere else (a payment, a licence, a staff gift) matches it, the
     * withheld features follow the best of those other admins' plans instead,
     * which is Free when there are none. So a teammate who pays gets what
     * they paid for, and the restriction lifts the moment the trial holder
     * pays or is given a plan.
     *
     * Memoised for the request only: it must change the moment anyone pays
     * or the grant ends.
     */
    public static function trialWithholdingTier(Workspace $workspace): ?string
    {
        // `remember()` treats a null as "not yet resolved", so "none" is ''.
        $tier = $workspace->remember('plan_trial_withholding_tier', 0, function () use ($workspace): string {
            if (self::tierForWorkspace($workspace) === self::TIER_FREE) {
                return '';
            }
            // The organisation's contract is not anybody's trial.
            if (self::contractTier($workspace) !== null) {
                return '';
            }
            if (($scope = app(NativeEntitlementRoots::class)->current()) !== null) {
                $workspace = $scope->workspace($workspace->id);
            }

            $owners = $workspace->relationLoaded('users')
                ? $workspace->users->where('pivot.role', 'admin')
                : $workspace->owners()->get();

            $bestTrial = null;
            $bestOther = self::TIER_FREE;
            foreach ($owners as $owner) {
                $ownerTier = self::tierForUser($owner);
                if ($ownerTier === self::TIER_FREE) {
                    continue;
                }
                if ($owner->planTrialSource() !== null) {
                    if ($bestTrial === null || self::tierRank($ownerTier) > self::tierRank($bestTrial)) {
                        $bestTrial = $ownerTier;
                    }
                } elseif (self::tierRank($ownerTier) > self::tierRank($bestOther)) {
                    $bestOther = $ownerTier;
                }
            }

            return $bestTrial !== null && self::tierRank($bestTrial) > self::tierRank($bestOther) ? $bestOther : '';
        });

        return $tier === '' ? null : $tier;
    }

    /**
     * A withheld limit as the tier without the trial sets it. `limit()` reads
     * a missing key as unlimited; here a missing key has to mean none, or a
     * trial would lift a restriction the matrix simply forgot to declare.
     */
    private static function withheldLimit(string $tier, string $key): int|string|null
    {
        $limits = (array) config('plans.tiers.' . self::normalizeTier($tier) . '.limits', []);

        return array_key_exists($key, $limits) ? $limits[$key] : 0;
    }

    /**
     * The features the workspace's tier includes but its trial is holding
     * back right now, for the client to explain a lock as "after the trial"
     * rather than "on a higher plan".
     *
     * @param  array<string, bool>|null  $features  the resolved map, when the caller already has it
     * @return array<int, string>
     */
    public static function trialWithheldFeatures(Workspace $workspace, ?array $features = null): array
    {
        if (self::trialWithholdingTier($workspace) === null) {
            return [];
        }

        $tier = self::tierForWorkspace($workspace);
        $features ??= self::workspaceFeatures($workspace);

        $withheld = self::partnerTrialSuppliesPlan($workspace)
            ? array_diff(self::TRIAL_WITHHELD_FEATURES, self::PARTNER_TRIAL_KEPT_FEATURES)
            : self::TRIAL_WITHHELD_FEATURES;

        return array_values(array_filter(
            $withheld,
            static fn (string $key): bool => self::feature($tier, $key) && ! ($features[$key] ?? false),
        ));
    }

    /**
     * Convenience: feature gate for a workspace.
     *
     * Two independent ways to satisfy a feature: the plan the workspace is on,
     * or an account feature flag granted to one of its admin owners from the
     * admin panel. The override is checked second and only ever adds — a plan
     * that already includes the feature is never revoked by a missing flag,
     * so a paying customer cannot lose an entitlement to this layer. A trial
     * withholding a feature is a plan decision, so a flag lifts it too.
     */
    public static function workspaceHasFeature(Workspace $workspace, string $key): bool
    {
        if (self::contractExcludesMessagingFeature($workspace, $key)) {
            return false;
        }

        $planTier = in_array($key, self::TRIAL_WITHHELD_FEATURES, true)
            && ! (in_array($key, self::PARTNER_TRIAL_KEPT_FEATURES, true) && self::partnerTrialSuppliesPlan($workspace))
            ? (self::trialWithholdingTier($workspace) ?? self::tierForWorkspace($workspace))
            : self::tierForWorkspace($workspace);

        if (self::feature($planTier, $key)) {
            return true;
        }

        // Only features the plan matrix declares somewhere. A flag pointing at
        // a retired or misspelled feature grants nothing, here or in
        // `workspaceFeatures()` — the two have to agree, or a capability would
        // pass the server gate while the map the client gates its UI on still
        // reported false, leaving it reachable by API and invisible in the
        // product.
        if (!in_array($key, self::declaredFeatureKeys(), true)) {
            return false;
        }

        // A third grant source, and like the flags it only ever adds: the
        // features an enterprise contract sold on top of its tier.
        if (in_array($key, self::contractFeatures($workspace), true)) {
            return true;
        }

        return FeatureFlags::workspaceGrantsPlanFeature($workspace, $key);
    }

    private static function contractExcludesMessagingFeature(Workspace $workspace, string $key): bool
    {
        if (!in_array($key, ['sms', 'whatsapp', 'phone_delivery'], true)) {
            return false;
        }

        $contracts = app(EnterpriseContracts::class);

        return $key === 'phone_delivery'
            ? $contracts->excludesChannel($workspace, 'sms') && $contracts->excludesChannel($workspace, 'whatsapp')
            : $contracts->excludesChannel($workspace, $key);
    }

    /**
     * Convenience: feature gate for a user, before any workspace is in hand.
     *
     * Mirrors `workspaceHasFeature()` exactly — plan first, account flag
     * second, the flag only ever adding — for the paths that must answer
     * without knowing which workspace the result will land in. AI generation is
     * the case that needs it: the author has not chosen where the generated
     * form will live, and refusing them a capability their own flag grants
     * would leave the generator stricter than the save gate that follows it.
     */
    public static function userHasFeature(User $user, string $key): bool
    {
        if (self::feature(self::tierForUser($user), $key)) {
            return true;
        }

        if (!in_array($key, self::declaredFeatureKeys(), true)) {
            return false;
        }

        return FeatureFlags::userGrantsPlanFeature($user, $key);
    }

    /**
     * Every feature key declared by any tier.
     *
     * The plan matrix is the vocabulary of features that exist; individual
     * tiers only decide which of them they include. Account overrides are
     * validated against the whole vocabulary rather than the holder's own
     * tier, so a flag stays meaningful for a customer whose tier happens not
     * to list the key.
     *
     * @return array<int, string>
     */
    public static function declaredFeatureKeys(): array
    {
        $keys = [];

        foreach ((array) config('plans.tiers', []) as $tier) {
            foreach (array_keys((array) ($tier['features'] ?? [])) as $key) {
                $keys[$key] = true;
            }
        }

        return array_keys($keys);
    }

    /**
     * The full resolved feature map for a workspace's tier. Exposed on API
     * resources so the frontend can gate UI without re-deriving the tier from
     * the public matrix.
     *
     * Account flag overrides are folded in here rather than shipped as a
     * separate list, so every client-side gate that already reads
     * `workspace.features` honours them without being taught about flags.
     *
     * @return array<string, bool>
     */
    public static function workspaceFeatures(Workspace $workspace): array
    {
        $tier = self::tierForWorkspace($workspace);
        $features = (array) config("plans.tiers.$tier.features", []);
        $features = array_map(static fn ($v): bool => (bool) $v, $features);

        // Before the flags below, which may lift a trial's restriction just as
        // `workspaceHasFeature()` lets them.
        if (($withholdingTier = self::trialWithholdingTier($workspace)) !== null) {
            $partnerTrial = self::partnerTrialSuppliesPlan($workspace);
            foreach (self::TRIAL_WITHHELD_FEATURES as $withheld) {
                if ($partnerTrial && in_array($withheld, self::PARTNER_TRIAL_KEPT_FEATURES, true)) {
                    continue;
                }
                $features[$withheld] = self::feature($withholdingTier, $withheld);
            }
        }

        $declared = self::declaredFeatureKeys();

        foreach (FeatureFlags::planFeaturesForWorkspace($workspace) as $granted) {
            // Any feature the plan matrix declares, not merely those this tier
            // happens to list. Restricting it to the current tier's map would
            // make this disagree with `workspaceHasFeature()`, which grants the
            // same flag regardless of tier.
            if (in_array($granted, $declared, true)) {
                $features[$granted] = true;
            }
        }

        foreach (self::contractFeatures($workspace) as $granted) {
            if (in_array($granted, $declared, true)) {
                $features[$granted] = true;
            }
        }

        foreach (['sms', 'whatsapp', 'phone_delivery'] as $key) {
            if (self::contractExcludesMessagingFeature($workspace, $key)) {
                $features[$key] = false;
            }
        }

        return $features;
    }

    /**
     * The full resolved limit map for a workspace's tier. Null values remain
     * null because they mean unlimited on the client as well as the server.
     *
     * @return array<string, int|string|null>
     */
    public static function workspaceLimits(Workspace $workspace): array
    {
        $tier = self::tierForWorkspace($workspace);
        $limits = (array) config("plans.tiers.$tier.limits", []);

        if (($withholdingTier = self::trialWithholdingTier($workspace)) !== null) {
            $partnerTrial = self::partnerTrialSuppliesPlan($workspace);
            foreach (self::TRIAL_WITHHELD_LIMITS as $withheld) {
                $limits[$withheld] = $partnerTrial
                    ? self::partnerTrialLimit($withheld, $withholdingTier)
                    : self::withheldLimit($withholdingTier, $withheld);
            }
        }

        return $limits;
    }

    /**
     * Public-facing matrix used by the feature-flags endpoint. Strips internal
     * Paddle/billing context so the FE renders the same numbers the backend
     * enforces against without leaking config it does not need.
     */
    public static function publicMatrix(): array
    {
        $tiers = (array) config('plans.tiers', []);
        $out = [];
        foreach ($tiers as $key => $tier) {
            $out[$key] = [
                'name' => $tier['name'] ?? ucfirst($key),
                'price' => $tier['price'] ?? ['monthly' => null, 'yearly' => null],
                'limits' => $tier['limits'] ?? [],
                'features' => $tier['features'] ?? [],
            ];
        }
        return [
            'currency' => config('plans.currency', 'ILS'),
            'tier_order' => (array) config('plans.tier_order', []),
            'tiers' => $out,
            // Seats are sold per plan and billed per extra head, so the price
            // belongs on the pricing page next to the bundle sizes. Shipping it
            // here keeps the marketing number and the charged number together.
            'extra_seat_price' => [
                'monthly' => config('plans.extra_seat_price.monthly'),
                'yearly' => config('plans.extra_seat_price.yearly'),
            ],
            // Which self-serve families have a usable Paddle price behind them.
            // The client uses this to avoid sending anyone into a checkout that
            // cannot complete; see SubscriptionModal.
            'purchasable' => \App\Service\BillingHelper::purchasableFamilies(),
            // The first-time-buyer trial, per plan and cycle, or null while no
            // trial price is configured. Whether a signed-in account still
            // qualifies is on the user (`checkout_trial_eligible`).
            'trial' => \App\Service\Billing\PaddleTrialOffer::publicOffer(),
            // The no-card signature-form trial, so the pricing page can
            // promise exactly what the app offers. Null unless an owner can
            // start it themselves (`hybrid` and `offer` mode); whether an account still
            // qualifies is on the user (`plan_trial_offer`).
            'plan_trial' => PlanTrialService::offered() ? [
                'tier' => PlanTrialService::tier(),
                'days' => PlanTrialService::duration()->inDays(),
                // What the trial's plan has but the trial holds back until a
                // payment, so the page never promises the whole plan.
                'withheld' => array_values(array_filter(
                    self::TRIAL_WITHHELD_FEATURES,
                    fn (string $feature) => self::feature(PlanTrialService::tier(), $feature),
                )),
            ] : null,
            'pro_integrations' => (array) config('plans.pro_integrations', []),
        ];
    }

    private static function normalizeTier(?string $tier): string
    {
        $tier = strtolower((string) $tier);
        return in_array($tier, [
            self::TIER_FREE,
            self::TIER_LITE,
            self::TIER_BASIC,
            self::TIER_PRO,
            self::TIER_ENTERPRISE,
        ], true) ? $tier : self::TIER_FREE;
    }

    /**
     * Customer-facing name of a tier, in the current locale — "פרו", "בייסיק",
     * "ללא הגבלה". Falls back to the English `config('plans.tiers.*.name')`
     * when a locale has no translation, so an email never renders a bare
     * machine key like `enterprise` at a customer.
     */
    public static function tierLabel(string $tier, ?string $locale = null): string
    {
        $tier = self::normalizeTier($tier);
        $key = "messages.plan_grant.tiers.$tier";
        $label = trans($key, [], $locale);

        if ($label !== $key && is_string($label) && $label !== '') {
            return $label;
        }

        return (string) config("plans.tiers.$tier.name", ucfirst($tier));
    }

    /**
     * Ordinal position of a tier in the ascending ladder declared by
     * `config('plans.tier_order')`. Unknown tiers rank lowest (0).
     */
    public static function tierRank(string $tier): int
    {
        $order = (array) config('plans.tier_order', [
            self::TIER_FREE,
            self::TIER_LITE,
            self::TIER_BASIC,
            self::TIER_PRO,
            self::TIER_ENTERPRISE,
        ]);
        $idx = array_search(self::normalizeTier($tier), $order, true);
        return $idx === false ? 0 : (int) $idx;
    }

    /**
     * True when $tier sits at or above $minimum on the ladder.
     */
    public static function tierAtLeast(string $tier, string $minimum): bool
    {
        return self::tierRank($tier) >= self::tierRank($minimum);
    }

    /**
     * The first tier that explicitly enables a boolean feature, or null when
     * no plan offers it. An unavailable feature is not an upgrade opportunity.
     */
    public static function minimumTierForFeature(string $featureKey): ?string
    {
        $tiers = (array) config('plans.tiers', []);
        foreach ((array) config('plans.tier_order', []) as $tier) {
            if (($tiers[$tier]['features'][$featureKey] ?? false) === true) {
                return self::normalizeTier($tier);
            }
        }
        return null;
    }

    /**
     * The first tier whose numeric quota can hold the attempted usage.
     * A declared null limit is unlimited; a missing limit key is skipped.
     * Return null rather than recommend a plan that cannot lift the limit.
     */
    public static function minimumTierForLimit(string $limitKey, int $requiredValue, ?string $aboveTier = null): ?string
    {
        $tiers = (array) config('plans.tiers', []);
        foreach ((array) config('plans.tier_order', []) as $tier) {
            if ($aboveTier !== null && self::tierRank($tier) <= self::tierRank($aboveTier)) {
                continue;
            }
            $limits = (array) ($tiers[$tier]['limits'] ?? []);
            if (!array_key_exists($limitKey, $limits)) {
                continue;
            }
            if ($limits[$limitKey] === null || $requiredValue <= (int) $limits[$limitKey]) {
                return self::normalizeTier($tier);
            }
        }
        return null;
    }

    /**
     * Count the workspace's currently active (i.e. publicly listed) forms.
     *
     * "Active" intentionally maps to `visibility = public` only — drafts and
     * closed forms do not consume the Free 3-form active quota. Pass
     * `$excludeFormId` when answering "if I flip this specific form to
     * public, would I be over the cap?" so the form itself isn't double-counted.
     */
    public static function activeFormCount(Workspace $workspace, ?int $excludeFormId = null): int
    {
        $query = $workspace->forms()->where('visibility', 'public');
        if ($excludeFormId !== null) {
            $query->where('id', '!=', $excludeFormId);
        }
        return (int) $query->count();
    }

    /**
     * Serialise concurrent active-form cap checks on a workspace.
     *
     * The lock exists only so a capacity check and the visibility write that
     * follows it cannot interleave with a competing request. Every shipping
     * tier is uncapped on `forms`, so taking it unconditionally would
     * serialise every create/duplicate/publish in a workspace behind a check
     * that cannot fail. Self-hosted deployments that reintroduce a cap still
     * get the lock.
     */
    public static function lockFormsForCapCheck(Workspace $workspace): void
    {
        if (self::workspaceLimit($workspace, 'forms') === null) {
            return;
        }
        Workspace::whereKey($workspace->id)->lockForUpdate()->firstOrFail();
    }

    /**
     * True when the workspace has room for one additional active form.
     * Uncapped tiers (Pro/Enterprise/self-hosted) always return true.
     */
    public static function canActivateForm(Workspace $workspace, ?int $excludeFormId = null): bool
    {
        $limit = self::workspaceLimit($workspace, 'forms');
        if ($limit === null) {
            return true;
        }
        return self::activeFormCount($workspace, $excludeFormId) < (int) $limit;
    }

    /**
     * Throw a structured `PlanLimitException` when the workspace is at its
     * active-form cap. Callers that want to *soft-coerce* (e.g. duplicate
     * over cap creates a draft) should use `canActivateForm()` directly and
     * surface a `plan_limit_warning` payload instead.
     */
    public static function assertCanActivateForm(Workspace $workspace, ?int $excludeFormId = null): void
    {
        $limit = self::workspaceLimit($workspace, 'forms');
        if ($limit === null) {
            return;
        }
        $current = self::activeFormCount($workspace, $excludeFormId);
        if ($current >= (int) $limit) {
            throw new \App\Exceptions\PlanLimitException(
                limitCode: 'active_forms',
                feature: 'forms',
                limit: (int) $limit,
                current: $current,
                targetPlan: self::minimumTierForLimit('forms', $current + 1, self::tierForWorkspace($workspace)),
            );
        }
    }

    /**
     * The owner whose plan the workspace is actually running on — the
     * highest-tier admin. It is the billing account, so it is also the unit
     * quota is pooled across (see `quotaWorkspaceIds()`).
     */
    public static function quotaOwner(Workspace $workspace): ?User
    {
        if (($scope = app(NativeEntitlementRoots::class)->current()) !== null) {
            $workspace = $scope->workspace($workspace->id);
        }
        $owners = $workspace->relationLoaded('users')
            ? $workspace->users->where('pivot.role', 'admin')
            : $workspace->owners()->get();

        $best = null;
        $bestRank = -1;

        foreach ($owners as $owner) {
            $rank = self::tierRank(self::tierForUser($owner));
            if ($rank > $bestRank) {
                $bestRank = $rank;
                $best = $owner;
            }
        }

        return $best;
    }

    /**
     * Every workspace that shares this workspace's billing account.
     *
     * Metering per workspace while Pro grants unlimited workspaces let one
     * subscription multiply its own allowance arbitrarily: create a second
     * workspace, get a second full quota, repeat. The allowance is sold per
     * *account*, so it has to be counted per account.
     *
     * @return array<int, int>
     */
    public static function quotaWorkspaceIds(Workspace $workspace): array
    {
        $scope = app(NativeEntitlementRoots::class)->current();
        $scope?->assertQuotaWorkspaces($workspace->id, []);
        $owner = self::quotaOwner($workspace);

        if (!$owner) {
            return [$workspace->id];
        }

        $query = $owner->workspaces()->wherePivot('role', 'admin');
        if ($scope !== null) {
            $query->limit(app(EntitlementLimits::class)->get('max_workspace_roots') + 1);
        }
        $ids = $query
            ->pluck('workspaces.id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        // The workspace under test always counts, even if the pivot read above
        // missed it (unsaved relation state, a role changed in this request).
        if (!in_array((int) $workspace->id, $ids, true)) {
            $ids[] = (int) $workspace->id;
        }

        $ids = array_values(array_unique($ids));
        $scope?->assertQuotaWorkspaces($workspace->id, $ids);

        return $ids;
    }

    /**
     * The declared counting window for a workspace's tier: `period` (the
     * subscription's own billing period), `month` (calendar month, Free),
     * `year` (legacy rolling 12 months) or `total` (legacy lifetime).
     */
    public static function signedSubmissionsWindow(Workspace $workspace): string
    {
        $tier = self::tierForWorkspace($workspace);

        return (string) config("plans.tiers.{$tier}.limits.signed_submissions_window", 'period');
    }

    /**
     * How many months one billing period covers: twelve for an annual
     * subscription, one for a monthly one. This is what turns a single
     * per-month number in the matrix into "25/month or 300/year pooled"
     * without the matrix having to carry both.
     *
     * Read from the *quota owner's* own subscription rather than from
     * `$workspace->is_yearly_plan`, which is true when **any** admin owner is
     * on an annual cycle. The tier, the allowance and the window anchor all
     * come from `quotaOwner()` (the highest-tier admin), so taking the cadence
     * from a different owner lets the two disagree: a workspace whose quota
     * owner pays monthly for Pro, sharing an admin who pays yearly for Lite,
     * would pool 500 x 12 = 6,000 documents over a twelve-month window against
     * a monthly subscription. That is defect #1 — a monthly subscriber drawing
     * a year of quota — re-entering through the co-admin.
     */
    public static function billingPeriodMonths(Workspace $workspace): int
    {
        $subscription = self::quotaOwner($workspace)?->activeDefaultSubscription();

        if (!$subscription) {
            return 1;
        }

        return \App\Service\BillingHelper::getSubscriptionInterval($subscription) === 'yearly' ? 12 : 1;
    }

    /**
     * Start of the current billing period, anchored to the subscription's own
     * anniversary rather than to the calendar.
     *
     * The defect this replaces: usage was counted over `now()->subYear()` on
     * every paid tier, so a *monthly* subscriber drew down a full annual
     * allowance and could cancel after one month having consumed twelve
     * months of quota for one month of revenue.
     *
     * Falls back to the calendar month when there is no subscription to anchor
     * to (Free, self-hosted, admin grants), which is the same period a Free
     * allowance already uses.
     */
    public static function billingPeriodStart(Workspace $workspace): \Illuminate\Support\Carbon
    {
        return self::billingPeriodBounds($workspace)[0];
    }

    private static function billingPeriodBounds(Workspace $workspace): array
    {
        $subscription = self::quotaOwner($workspace)?->activeDefaultSubscription();
        $anchor = $subscription?->created_at;

        if (!$anchor) {
            $start = now()->startOfMonth();

            return [$start, $start->copy()->addMonth()];
        }

        $anchor = \Illuminate\Support\Carbon::parse($anchor);
        $now = now();
        $months = max(1, self::billingPeriodMonths($workspace));
        $start = self::nativeBillingPeriodStart($anchor, $months, $now);
        $elapsed = max(0, intdiv((int) $anchor->diffInMonths($now), $months));
        $anniversary = $anchor->copy()->addMonths(($elapsed + 1) * $months);
        // Native Carbon overflow can change the start at a month edge before its anniversary.
        $candidates = [
            $anchor->copy()->addMonths($elapsed * $months),
            $anniversary->copy()->startOfMonth(),
            $anniversary,
        ];
        $end = null;
        foreach ($candidates as $candidate) {
            if ($candidate->gt($now) && ! self::nativeBillingPeriodStart($anchor, $months, $candidate)->eq($start)
                && ($end === null || $candidate->lt($end))) {
                $end = $candidate;
            }
        }
        if ($end === null) {
            throw new \LogicException('The native billing period has no next boundary.');
        }

        return [$start, $end];
    }

    private static function nativeBillingPeriodStart(
        \Illuminate\Support\Carbon $anchor,
        int $months,
        \Illuminate\Support\Carbon $now,
    ): \Illuminate\Support\Carbon {
        // A subscription that starts in the future has not billed a period
        // yet; its first period is the one we are in.
        if ($anchor->greaterThanOrEqualTo($now)) {
            return $anchor->copy();
        }

        $elapsed = intdiv((int) $anchor->diffInMonths($now), $months);
        $start = $anchor->copy()->addMonths($elapsed * $months);

        // diffInMonths truncates, so the computed start can land a day or two
        // ahead of `now` on a short month. Step back one whole period when it
        // does, rather than opening a window that has not begun.
        if ($start->greaterThan($now)) {
            $start = $start->subMonths($months);
        }

        return $start;
    }

    public static function signedSubmissionsWindowEnd(Workspace $workspace): ?\Illuminate\Support\Carbon
    {
        return match (self::signedSubmissionsWindow($workspace)) {
            'total', 'year' => null,
            'month' => now()->startOfMonth()->addMonth(),
            default => self::billingPeriodBounds($workspace)[1],
        };
    }

    /**
     * The signed-document window as the allowance surfaces state it.
     *
     * While the signature-form trial supplies the plan, the trial's plan ends
     * with the trial, not at the end of the billing period its grant is
     * anchored to: the account returns to Free and a fresh Free month starts
     * (see afterEndedTrial()). So `resets_at` is the trial's end, and `trial`
     * says that a trial is running, when it ends and what Free allows after.
     *
     * Display only. Counting and enforcement keep signedSubmissionsWindow(),
     * signedSubmissionsWindowStart() and signedSubmissionsWindowEnd(), and the
     * entitlement witness keeps signedSubmissionsWindowEnd().
     *
     * @return array{resets_at: \Illuminate\Support\Carbon|null, trial: array{ends_at: \Illuminate\Support\Carbon, free_limit: int}|null}
     */
    public static function signedSubmissionsShownWindow(Workspace $workspace): array
    {
        $end = self::signedSubmissionsWindowEnd($workspace);
        $trial = self::signedSubmissionsTrial($workspace);

        if ($trial !== null && ($end === null || $trial['ends_at']->lt($end))) {
            $end = $trial['ends_at']->copy();
        }

        return ['resets_at' => $end, 'trial' => $trial];
    }

    /**
     * The trial a payload states, as ISO dates; null when none is running.
     *
     * @return array{ends_at: string, free_limit: int}|null
     */
    public static function signedSubmissionsTrialPayload(?array $trial): ?array
    {
        return $trial === null ? null : [
            'ends_at' => $trial['ends_at']->toIso8601String(),
            'free_limit' => $trial['free_limit'],
        ];
    }

    /**
     * When the quota owner's signature-form trial ends, and Free's monthly
     * signed-document allowance after it. Null unless that trial is what
     * supplies the workspace's plan right now.
     *
     * @return array{ends_at: \Illuminate\Support\Carbon, free_limit: int}|null
     */
    private static function signedSubmissionsTrial(Workspace $workspace): ?array
    {
        $owner = self::quotaOwner($workspace);
        if (! $owner || ! $owner->isOnPlanTrial()) {
            return null;
        }

        $grant = $owner->activeDefaultSubscription();
        $endsAt = $grant === null ? null : \App\Models\Billing\ProGrantOffer::query()
            ->where('subscription_id', $grant->id)
            ->where('source', \App\Models\Billing\ProGrantOffer::SOURCE_TRIAL)
            ->where('status', \App\Models\Billing\ProGrantOffer::STATUS_ACCEPTED)
            ->orderByDesc('accepted_at')
            ->orderByDesc('id')
            ->value('access_ends_at');
        $endsAt ??= $grant?->ends_at;

        if ($endsAt === null) {
            return null;
        }

        return [
            'ends_at' => \Illuminate\Support\Carbon::parse($endsAt),
            'free_limit' => (int) self::limit(self::TIER_FREE, 'signed_submissions_limit'),
        ];
    }

    /**
     * The instant the current quota window opened, or null when the tier
     * counts for the lifetime of the account.
     */
    public static function signedSubmissionsWindowStart(Workspace $workspace): ?\Illuminate\Support\Carbon
    {
        return match (self::signedSubmissionsWindow($workspace)) {
            'total' => null,
            'month' => self::afterEndedTrial($workspace, now()->startOfMonth()),
            'year' => now()->subYear(),
            default => self::billingPeriodStart($workspace),
        };
    }

    /**
     * A Free month that began during a signature-form trial starts over when
     * the trial ends. The documents signed on the trial's plan were the
     * trial's; counted against Free, a well-used trial turned every signer
     * away from the hour it ended until the next month, while its emails said
     * nothing would change.
     */
    private static function afterEndedTrial(Workspace $workspace, \Illuminate\Support\Carbon $start): \Illuminate\Support\Carbon
    {
        $owner = self::quotaOwner($workspace);
        if (! $owner) {
            return $start;
        }

        $endedAt = \App\Models\Billing\ProGrantOffer::query()
            ->where('user_id', $owner->id)
            ->where('source', \App\Models\Billing\ProGrantOffer::SOURCE_TRIAL)
            ->where('access_ends_at', '>', $start)
            ->where('access_ends_at', '<=', now())
            ->max('access_ends_at');

        return $endedAt ? \Illuminate\Support\Carbon::parse($endedAt) : $start;
    }

    /**
     * Signed documents allowed in the *current* window.
     *
     * `signed_submissions_limit` is declared per month; a period window
     * multiplies it by the months the period covers, so an annual subscriber
     * receives twelve months' worth pooled across the year and a monthly one
     * receives exactly one month's. `null` stays unlimited.
     */
    public static function signedSubmissionsAllowance(Workspace $workspace): ?int
    {
        $limit = self::workspaceLimit($workspace, 'signed_submissions_limit');

        if ($limit === null) {
            return null;
        }

        $months = self::signedSubmissionsWindow($workspace) === 'period'
            ? self::billingPeriodMonths($workspace)
            : 1;

        return (int) $limit * max(1, $months);
    }

    /**
     * Count the signed **documents** on the billing account within the current
     * window (see `signedSubmissionsWindowStart()`). This is the canonical
     * counter consulted by `assertCanSubmitSigned()` and is exposed so
     * dashboards / near-cap nudges reuse the same source of truth. Unsigned
     * submissions are never metered.
     */
    public static function signedSubmissionsUsed(Workspace $workspace): int
    {
        $since = self::signedSubmissionsWindowStart($workspace);

        $formIds = \App\Models\Forms\Form::query()
            ->whereIn('workspace_id', self::quotaWorkspaceIds($workspace))
            ->select('id');

        // The unit is the document, not the signature. Routing one document to
        // three managers is one unit, exactly as it is at 2SIGN and easy2sign,
        // which both meter document sends regardless of signer count. Chain
        // length is charged for up front instead, by `max_signing_steps`.
        //
        // A document counts once it is *committed*, by either route:
        //
        //  - the respondent signed it and the submission completed; or
        //  - it is out for signature — at least one participant is routed to
        //    sign and has not released the reservation by declining, expiring
        //    or being superseded.
        //
        // A chain that collapses before anyone signs therefore hands the unit
        // back, and an in-flight chain keeps holding it. Both clauses are
        // windowed on the *submission's* created_at, so a document submitted on
        // the last day of a period and routed on the first day of the next one
        // is charged once, to the period that produced it — counting
        // participants on their own created_at used to split it across two.
        $documents = \App\Models\Forms\FormSubmission::query()
            ->whereIn('form_id', $formIds)
            ->where(function ($query): void {
                $query
                    ->where(function ($signed): void {
                        $signed
                            ->where('status', \App\Models\Forms\FormSubmission::STATUS_COMPLETED)
                            ->where('is_signed', true);
                    })
                    ->orWhereHas('participants', function ($participants): void {
                        $participants->consumingQuota();
                    });
            });

        if ($since !== null) {
            $documents->where('created_at', '>=', $since);
        }

        // A test completion before the Fireberry trial (scanning the QR, or a
        // form sent to oneself) is free: it never counts as a document. A
        // test after the trial started was reserved at send and counts.
        $documents->whereNotExists(function ($query): void {
            $query->selectRaw('1')->from('fill_links')
                ->whereColumn('fill_links.submission_id', 'form_submissions.id')
                ->where('fill_links.is_test', true)
                ->where('fill_links.entitled_at_send', false);
        });

        return (int) $documents->count();
    }

    private static int $signedQuotaExemptions = 0;

    /**
     * Run a write whose signed document was already reserved elsewhere: a
     * personal fill link sent while the workspace could send it, which must
     * complete whatever happened to the plan since (the Fireberry soft lock,
     * a month that filled up after sending). Only the limit is lifted; the
     * entitlement scope's own integrity checks still run.
     */
    public static function withoutSignedQuota(\Closure $write): mixed
    {
        self::$signedQuotaExemptions++;
        try {
            return $write();
        } finally {
            self::$signedQuotaExemptions--;
        }
    }

    /**
     * Throw a structured plan-limit exception when the workspace exhausted its
     * signed-submission quota. Only submissions that carry a digital signature
     * consume quota; unsigned submissions are unlimited on every tier. Public
     * respondent paths surface a neutral unavailable state in the UI; the
     * structured payload exists so frontend telemetry can classify the failure.
     *
     * @param int $documents How many signed documents this submission will
     *                       consume. One for anything that gets signed or goes
     *                       out for signature, however many people are on the
     *                       chain; bulk send passes one per recipient, because
     *                       each recipient receives their own document.
     */
    public static function assertCanSubmitSigned(Workspace $workspace, int $documents = 1): void
    {
        if (self::$signedQuotaExemptions > 0) {
            return;
        }
        $limit = self::signedSubmissionsAllowance($workspace);
        if ($limit === null) {
            return;
        }
        $documents = max(1, $documents);
        $current = self::signedSubmissionsUsed($workspace);
        if ($current + $documents > $limit) {
            throw new \App\Exceptions\PlanLimitException(
                limitCode: 'signed_submissions',
                feature: 'signed_submissions_limit',
                limit: $limit,
                current: $current,
                targetPlan: self::minimumTierForSignedSubmissions($workspace, $current + $documents),
            );
        }
    }

    public static function assertSignedUsageAfterWrite(Workspace $workspace, int $previousUsage): void
    {
        $scope = app(NativeEntitlementRoots::class)->current()
            ?? throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        $scope->assertQuotaWorkspaces($workspace->id, []);
        $scope->assertUnchanged();
        if ($previousUsage < 0) {
            throw new \InvalidArgumentException('Previous signed usage must be a nonnegative native count.');
        }
        if (self::$signedQuotaExemptions > 0) {
            return;
        }
        $limit = self::signedSubmissionsAllowance($workspace);
        if ($limit === null) {
            return;
        }
        $current = self::signedSubmissionsUsed($workspace);
        if ($current > $previousUsage && $current > $limit) {
            throw new \App\Exceptions\PlanLimitException(
                limitCode: 'signed_submissions',
                feature: 'signed_submissions_limit',
                limit: $limit,
                current: $current,
                targetPlan: self::minimumTierForSignedSubmissions($workspace, $current),
            );
        }
    }

    /**
     * The cheapest tier whose allowance covers `$required` signed documents in
     * the window the *buyer* would land in. Scaling by the current period keeps
     * the recommendation honest for an annual subscriber, whose 6,000/year is
     * compared against a per-month number in the matrix.
     */
    public static function minimumTierForSignedSubmissions(Workspace $workspace, int $required): ?string
    {
        $months = self::signedSubmissionsWindow($workspace) === 'period'
            ? max(1, self::billingPeriodMonths($workspace))
            : 1;

        return self::minimumTierForLimit(
            'signed_submissions_limit',
            (int) ceil($required / $months),
            self::tierForWorkspace($workspace),
        );
    }

    /**
     * Assert a workspace has room to persist `$incomingBytes` more of file
     * storage. `workspace_storage_bytes: null` means unlimited. Throws a
     * structured plan-limit exception (code `workspace_storage`) otherwise.
     * Only submission uploads + signatures are metered against this allotment.
     */
    public static function assertCanStoreFile(Workspace $workspace, int $incomingBytes): void
    {
        $limit = self::workspaceLimit($workspace, 'workspace_storage_bytes');
        if ($limit === null) {
            return;
        }
        $used = \App\Service\Storage\WorkspaceStorageService::usedBytes($workspace);
        if ($used + max(0, $incomingBytes) > (int) $limit) {
            throw new \App\Exceptions\PlanLimitException(
                limitCode: 'workspace_storage',
                feature: 'workspace_storage_bytes',
                limit: (int) $limit,
                current: $used,
                targetPlan: self::minimumTierForLimit('workspace_storage_bytes', $used + max(0, $incomingBytes), self::tierForWorkspace($workspace)),
            );
        }
    }

    /**
     * Assert a workspace is allowed to register / save custom domains.
     * Free tiers (`custom_domains: 0`) are forbidden entirely; tiered limits
     * (`custom_domains: N`) are enforced against `$proposedCount`.
     */
    public static function assertCanUseCustomDomain(Workspace $workspace, int $proposedCount = 1): void
    {
        $limit = self::workspaceLimit($workspace, 'custom_domains');
        if ($limit === null) {
            return;
        }
        if ($proposedCount > (int) $limit) {
            throw new \App\Exceptions\PlanLimitException(
                limitCode: 'custom_domain',
                feature: 'custom_domains',
                limit: (int) $limit,
                current: $proposedCount,
                targetPlan: self::minimumTierForLimit('custom_domains', $proposedCount, self::tierForWorkspace($workspace)),
            );
        }
    }

    /**
     * Assert the workspace's plan allows configuring this integration.
     *
     * Two layers: the legacy `config('plans.pro_integrations')` id list
     * (unchanged), plus a registry-driven `required_feature` so a new gated
     * integration is a registry entry rather than another bespoke list.
     */
    public static function assertCanUseIntegration(Workspace $workspace, string $integrationId): void
    {
        self::assertCanUseProIntegration($workspace, $integrationId);

        if ($integrationId === '') {
            return;
        }

        $integration = \App\Models\Integration\FormIntegration::getIntegration($integrationId);
        $requiredFeature = $integration['required_feature'] ?? null;
        if ($requiredFeature === null || self::workspaceHasFeature($workspace, $requiredFeature)) {
            return;
        }

        throw new \App\Exceptions\PlanLimitException(
            limitCode: $requiredFeature,
            feature: $requiredFeature,
            targetPlan: self::minimumTierForFeature($requiredFeature),
            context: ['integration_id' => $integrationId],
        );
    }

    /**
     * Assert the integration id is allowed for the workspace's plan tier.
     * No-op for integrations that are not Pro-restricted (the public
     * registry in `config/plans.pro_integrations`).
     */
    public static function assertCanUseProIntegration(Workspace $workspace, string $integrationId): void
    {
        if ($integrationId === '') {
            return;
        }
        $proIntegrations = (array) config('plans.pro_integrations', []);
        if (!in_array($integrationId, $proIntegrations, true)) {
            return;
        }
        if (self::workspaceHasFeature($workspace, 'pro_integrations')) {
            return;
        }
        throw new \App\Exceptions\PlanLimitException(
            limitCode: 'pro_integration',
            feature: 'pro_integrations',
            targetPlan: self::minimumTierForFeature('pro_integrations'),
            context: ['integration_id' => $integrationId],
        );
    }

    /**
     * Boolean-feature gate helpers. Each throws a structured plan-limit
     * exception keyed to its limit-code so the frontend composable can
     * map directly to a scenario without inspecting feature names.
     */
    public static function assertCanUseCustomSmtp(Workspace $workspace): void
    {
        self::assertFeature($workspace, 'custom_smtp', 'custom_smtp');
    }

    public static function assertCanUseAdvancedEmailRecipients(Workspace $workspace): void
    {
        self::assertFeature($workspace, 'email_advanced_recipients', 'email_recipients');
    }

    public static function assertCanUseCustomCode(Workspace $workspace): void
    {
        self::assertFeature($workspace, 'custom_code', 'custom_code');
    }

    /**
     * The workspace brand (and a form's PDF letterhead) is "your brand
     * instead of ours", sold as `remove_branding`.
     */
    public static function assertCanUseWorkspaceBrand(Workspace $workspace): void
    {
        self::assertFeature($workspace, 'remove_branding', 'remove_branding');
    }

    public static function assertCanViewAnalytics(Workspace $workspace): void
    {
        self::assertFeature($workspace, 'analytics', 'analytics');
    }

    /**
     * Reading a per-question summary of your own answers.
     *
     * Split from `analytics` deliberately. `analytics` is about the form -
     * views, completion, drop-off, traffic - and stays paid. This is about the
     * answers, and a form whose responses cannot be read is not a finished
     * product, which is precisely the comparison we lose to Google Forms.
     *
     * `response_summary` is true on every tier, so the throw below is currently
     * unreachable. It is still expressed as a feature check rather than deleted
     * so `config/plans.php` remains the single source of truth: gating it later
     * is a config edit, not a code change. It borrows the `analytics` limit code
     * because a scenario that cannot be reached needs no upgrade copy of its
     * own - give it one when, and if, it is ever gated.
     */
    public static function assertCanViewResponseSummary(Workspace $workspace): void
    {
        self::assertFeature($workspace, 'response_summary', 'analytics');
    }

    /** Running numbers and generated ids, and the settings that shape them. */
    public static function assertCanUseGeneratedIds(Workspace $workspace): void
    {
        self::assertFeature($workspace, 'generated_ids', 'generated_ids');
    }

    /**
     * A company stamp under a signature ("חתימה וחותמת"): the signer uploads
     * an image, so it is sold with uploading a signature image.
     */
    public static function assertCanUseSignatureStamp(Workspace $workspace): void
    {
        self::assertFeature($workspace, self::SIGNATURE_STAMP_FEATURE, 'signature_stamp');
    }

    public static function assertCanInviteTeamMember(Workspace $workspace): void
    {
        self::assertFeature($workspace, 'team_invites', 'team_seats');
    }

    /**
     * Sending one document to a list of people.
     *
     * Gated rather than merely metered because a batch multiplies *two* costs
     * at once: every recipient is a signature against the quota and, when the
     * chain routes over a phone channel, a paid message as well. It starts at
     * the tier whose volume and included seats imply an office sending them.
     */
    public static function assertCanUseBulkSend(Workspace $workspace): void
    {
        self::assertFeature($workspace, 'bulk_send', 'bulk_send');
    }

    /**
     * The plan feature batch fill (creating responses on the owner's behalf
     * from a saved list) is sold on.
     *
     * Bulk send's, for now: the same tiers (Lite and up) and withheld by the
     * signature-form trial for the same reason, since a run can mail a copy to
     * every address typed into the list. Each response is an ordinary one, so
     * the meters that bound a response (signed documents, storage, messaging
     * credits) bound a run too. Every gate reads this constant, and the client
     * mirrors it in `planFeatureFor()` (client/lib/plan/feature-gates.js).
     *
     * TODO(post-demo re-seal): add a dedicated `batch_fill` key to the tiers in
     * api/config/plans.php (a fingerprinted input, so it ships with a re-seal
     * deploy) and the plan-matrix.js fallback, then point this constant and
     * PLAN_FEATURE_FOR.batch_fill at it. Until then an account feature flag for
     * `bulk_send` unlocks batch fill too.
     */
    public const BATCH_FILL_FEATURE = 'bulk_send';

    /**
     * The plan feature payments in forms are sold on: the redirect URL's, so
     * Lite and up, with no trial carve-out (the business's own Cardcom terminal
     * takes the money, Formy spends nothing per payment). Every gate reads
     * this constant through PaymentsAvailability, and the client mirrors it in
     * `planFeatureFor()` (client/lib/plan/feature-gates.js).
     *
     * Decided for all of M1, the customer launch included: an account feature
     * flag for `redirect_url` lifts the plan gate for payments too. A dedicated
     * `form_payments` key in api/config/plans.php (a fingerprinted input) and
     * the plan-matrix.js fallback ride along with the next re-seal that happens
     * anyway; nothing schedules one for this. See
     * docs/cardcom-payments-runbook.md.
     */
    public const FORM_PAYMENTS_FEATURE = 'redirect_url';

    /**
     * Refused with batch fill's own code and feature, so the upgrade prompt
     * and the 403 payload name batch fill, never bulk send.
     */
    public static function assertCanUseBatchFill(Workspace $workspace): void
    {
        if (self::workspaceHasFeature($workspace, self::BATCH_FILL_FEATURE)) {
            return;
        }

        throw new \App\Exceptions\PlanLimitException(
            limitCode: 'batch_fill',
            feature: 'batch_fill',
            targetPlan: self::minimumTierForFeature(self::BATCH_FILL_FEATURE),
        );
    }

    /**
     * How many seats the tier's price already covers. Members beyond it are
     * billed as `extra_user` line items rather than refused, so a team never
     * hits a wall mid-onboarding. `null` means the bundle is uncapped.
     */
    public static function includedSeats(Workspace $workspace): ?int
    {
        $seats = self::workspaceLimit($workspace, 'included_seats');

        return $seats === null ? null : max(1, (int) $seats);
    }

    /**
     * Included seats for a tier key, for the seat-sync job which works from a
     * subscription rather than from a workspace.
     */
    public static function includedSeatsForTier(?string $tier): ?int
    {
        $seats = self::limit(self::normalizeTier($tier), 'included_seats');

        return $seats === null ? null : max(1, (int) $seats);
    }

    /**
     * Number of seats billed as metered `extra_user` lines for this owner on
     * the given tier: active members minus the seats the base price already
     * bundles.
     *
     * This is the single source of truth for seat billing. It exists because
     * the subscription-sync job and the plan-swap path each derived it
     * independently and drifted apart the moment tiers started bundling more
     * than one seat (Basic 3, Pro 10) — the swap path kept subtracting a
     * hard-coded 1 and billed fully-staffed workspaces for seats they already
     * owned. Both callers must route through here.
     *
     * A null bundle is uncapped, so nobody is ever an extra seat; defaulting it
     * to 1 would bill an Unlimited customer for every member but the first,
     * contradicting the matrix this reads from.
     *
     * `$bundlesOwnerSeatOnly` covers `legacy_default`, which grandfathers to
     * Unlimited for *access* but whose price only ever bundled the owner's own
     * seat. It cannot be inferred from the tier alone, because
     * BillingHelper::tierForProductId() resolves that product to `enterprise`,
     * making it indistinguishable from a real Unlimited grant.
     */
    public static function billableExtraSeats(User $owner, ?string $tier, bool $bundlesOwnerSeatOnly = false): int
    {
        $includedSeats = $bundlesOwnerSeatOnly ? 1 : self::includedSeatsForTier($tier);

        if ($includedSeats === null) {
            return 0;
        }

        return max(0, (new UserHelper($owner))->getActiveMembersCount() - $includedSeats);
    }

    /**
     * AI generations consumed by this account in the current calendar month.
     */
    public static function aiGenerationsUsed(?User $user): int
    {
        return PlanUsageCounter::used(
            PlanUsageCounter::SCOPE_USER,
            $user?->id,
            PlanUsageCounter::METRIC_AI_GENERATIONS,
        );
    }

    /**
     * The account's monthly AI allowance. `null` is unlimited.
     *
     * Also null inside a workspace covered by an enterprise contract: there AI
     * is drawn from the organisation's pooled yearly quota
     * ({@see \App\Service\Enterprise\EnterpriseAiQuota}), never from a
     * member's personal allowance.
     */
    public static function aiGenerationsAllowance(?User $user, ?Workspace $workspace = null): ?int
    {
        if ($user === null) {
            return 0;
        }

        if (self::workspaceUnderContract($workspace)) {
            return null;
        }

        $limit = self::limit(self::tierForUser($user), 'ai_generations_per_month');

        return $limit === null ? null : (int) $limit;
    }

    /**
     * The largest number of questions a form on this user's tier may hold, or
     * null when the tier does not cap it.
     *
     * Resolved from the user rather than a workspace to match how the AI
     * surfaces are metered: the generator has a prompt and an author, and no
     * form yet to belong to a workspace.
     *
     * Read by the generation prompts so an AI-built form fits the plan it was
     * built on. Without it the generator happily produces forty questions for
     * an author whose tier permits thirty, and the limit is discovered at save
     * time - or, in the case that prompted this, several conversational turns
     * later, when the author has to spend one asking for the form to be cut
     * back down.
     */
    public static function fieldsPerFormAllowance(?User $user, ?Workspace $workspace = null): ?int
    {
        if ($user === null) {
            return null;
        }

        $limit = self::limit(self::tierForActor($user, $workspace), 'fields_per_form');

        return $limit === null ? null : (int) $limit;
    }

    /**
     * Charge one AI generation against the monthly allowance, or refuse.
     *
     * Until now AI had no counter at all — only a four-per-minute throttle,
     * which caps the *rate* of spend and not its total. A single account could
     * therefore buy an unbounded amount of OpenAI capacity for one month of
     * subscription.
     *
     * The charge is claimed *before* it is checked, and given back if the claim
     * overshot. Reading the counter and then incrementing it would leave a gap
     * in which every request of a concurrent burst sees the same under-limit
     * reading and passes, which is exactly the unbounded spend the counter
     * exists to stop. Claiming first inverts that: because the counter only
     * rises within a period, a request that reads an over-limit total is never
     * one that should have been let through, so usage cannot settle above the
     * cap. See `PlanUsageCounter::increment()` for why the converse — a burst
     * on the boundary refusing a claim that would have fit — is possible and
     * why that direction is the safe one to err in.
     *
     * No-ops when pricing is disabled (self-hosted) so the OSS builder keeps
     * working against the operator's own API key.
     */
    public static function assertCanGenerateAi(?User $user): void
    {
        if (!pricing_enabled()) {
            return;
        }

        self::assertCanUseAiGeneration($user);

        $limit = self::aiGenerationsAllowance($user);
        if ($limit === null) {
            return;
        }

        $used = PlanUsageCounter::increment(
            PlanUsageCounter::SCOPE_USER,
            $user?->id,
            PlanUsageCounter::METRIC_AI_GENERATIONS,
        );

        if ($used > $limit) {
            PlanUsageCounter::refund(
                PlanUsageCounter::SCOPE_USER,
                $user?->id,
                PlanUsageCounter::METRIC_AI_GENERATIONS,
            );

            throw new \App\Exceptions\PlanLimitException(
                limitCode: 'ai_generations',
                feature: 'ai_generations_per_month',
                limit: $limit,
                current: $limit,
                targetPlan: self::minimumTierForLimit('ai_generations_per_month', $limit + 1, self::tierForUser($user)),
            );
        }
    }

    /**
     * Give back a generation the customer paid for and did not receive.
     *
     * The allowance is charged when a request is accepted, which is right: it
     * is what stops a burst of concurrent requests from overshooting the cap.
     * But an accepted request can still fail — the model errors, the job times
     * out — and charging for that is charging for nothing. The conversational
     * assistant made this worth fixing rather than tolerating: a failed turn
     * used to cost a message *and* deliver an error, in a feature where the
     * whole complaint is that messages run out.
     *
     * No-ops when the metric was never charged (unlimited tier, self-hosted, no
     * user), because `refund()` only ever decrements a counter that exists.
     *
     * `$chargedAt` is when the request was accepted, which is when the charge
     * was written. A job can outlive a month boundary — up to three minutes of
     * it — and refunding against the wrong month would either miss the charge
     * or credit a month that never paid.
     */
    public static function refundAiGeneration(?User $user, ?\DateTimeInterface $chargedAt = null): void
    {
        if (!pricing_enabled() || $user === null) {
            return;
        }

        if (self::aiGenerationsAllowance($user) === null) {
            return;
        }

        PlanUsageCounter::refund(
            PlanUsageCounter::SCOPE_USER,
            $user->id,
            PlanUsageCounter::METRIC_AI_GENERATIONS,
            period: $chargedAt ? PlanUsageCounter::periodFor($chargedAt) : null,
        );
    }

    /**
     * Messaging credits consumed by this workspace in the current month.
     */
    public static function messagingCreditsUsed(Workspace $workspace): int
    {
        return PlanUsageCounter::used(
            PlanUsageCounter::SCOPE_WORKSPACE,
            $workspace->id,
            PlanUsageCounter::METRIC_MESSAGING_CREDITS,
        );
    }

    /**
     * The workspace's monthly WhatsApp/SMS allowance. `null` is unlimited.
     */
    public static function messagingCreditsAllowance(Workspace $workspace): ?int
    {
        $limit = self::workspaceLimit($workspace, 'messaging_credits_per_month');

        return $limit === null ? null : max(0, (int) $limit);
    }

    /**
     * Reserve one messaging credit, returning false when the workspace has
     * none left or the tier has no phone delivery at all.
     *
     * Deliberately non-throwing. Every caller is on a delivery path where the
     * email copy has already gone out or is about to: exhausting credits must
     * downgrade the channel, never fail the signing round. The reservation is
     * taken before the provider is called and given back if the send fails, so
     * a customer is never charged for a message Twilio rejected.
     *
     * The credit is claimed first and released if the claim overshot, for the
     * same reason as `assertCanGenerateAi()`: checking and then incrementing
     * lets a concurrent burst all read the same under-limit value and every one
     * of them send, which is real money at Twilio's end.
     */
    public static function reserveMessagingCredit(?Workspace $workspace): bool
    {
        return self::reserveMessagingCreditWithReceipt($workspace)->allowed;
    }

    /**
     * @param  array{channel?: ?string, purpose?: ?string, segments?: ?int}  $meta  what the message is, for an
     *                                                                              enterprise contract's ledger
     */
    public static function reserveMessagingCreditWithReceipt(?Workspace $workspace, array $meta = []): MessagingCreditReceipt
    {
        if (!pricing_enabled()) {
            return MessagingCreditReceipt::pricingDisabled($workspace?->id);
        }

        if (!$workspace) {
            return MessagingCreditReceipt::denied(null);
        }

        if (!self::workspaceHasFeature($workspace, 'phone_delivery')
            || self::contractExcludesMessagingFeature($workspace, (string) ($meta['channel'] ?? ''))) {
            return MessagingCreditReceipt::denied($workspace->id);
        }

        // An enterprise contract's yearly pool, shared by all its workspaces,
        // stands in for the plan's monthly allowance.
        $contract = app(EnterpriseMessagingQuota::class)->reserve($workspace, $meta);
        if ($contract !== null) {
            return $contract;
        }

        $limit = self::messagingCreditsAllowance($workspace);
        if ($limit === null) {
            return MessagingCreditReceipt::unlimited($workspace->id);
        }

        if ($limit === 0) {
            return MessagingCreditReceipt::denied($workspace->id);
        }

        $period = PlanUsageCounter::currentPeriod();
        $used = PlanUsageCounter::increment(
            PlanUsageCounter::SCOPE_WORKSPACE,
            $workspace->id,
            PlanUsageCounter::METRIC_MESSAGING_CREDITS,
            period: $period,
        );

        if ($used > $limit) {
            PlanUsageCounter::refund(
                PlanUsageCounter::SCOPE_WORKSPACE,
                $workspace->id,
                PlanUsageCounter::METRIC_MESSAGING_CREDITS,
                period: $period,
            );

            return MessagingCreditReceipt::denied($workspace->id);
        }

        return MessagingCreditReceipt::charged($workspace->id, $period);
    }

    /**
     * Hand back a credit reserved for a send that never left the building.
     */
    public static function refundMessagingCredit(?Workspace $workspace, ?MessagingCreditReceipt $receipt = null): void
    {
        if ($receipt?->status === MessagingCreditReceipt::CONTRACT) {
            app(EnterpriseMessagingQuota::class)->refund((string) $receipt->ledgerKey);

            return;
        }

        if (!pricing_enabled() || !$workspace) {
            return;
        }

        if (self::messagingCreditsAllowance($workspace) === null) {
            return;
        }

        PlanUsageCounter::refund(
            PlanUsageCounter::SCOPE_WORKSPACE,
            $workspace->id,
            PlanUsageCounter::METRIC_MESSAGING_CREDITS,
        );
    }

    /**
     * Multi-signer signing flows.
     *
     * Owner-side gate, for configuring a chain in the builder. Sold on
     * Unlimited, and additionally grantable to a single account through the
     * `signing_flows` account feature flag — `workspaceHasFeature()` resolves
     * both, so this needs no knowledge of the flag layer.
     */
    public static function assertCanUseSigningFlows(Workspace $workspace): void
    {
        self::assertFeature($workspace, 'signing_flows', 'signing_flows');
    }

    /**
     * Non-throwing counterpart of {@see assertCanUseSigningFlows()}.
     *
     * Required because a chain is initiated from the public submission path,
     * and {@see \App\Exceptions\PlanLimitException} must never surface to a
     * respondent — they are not the customer and cannot act on an upgrade
     * prompt. The public path degrades silently instead: the submission is
     * saved exactly as it is today and simply no chain starts.
     */
    public static function canUseSigningFlows(Workspace $workspace): bool
    {
        return self::workspaceHasFeature($workspace, 'signing_flows');
    }

    /**
     * How many steps this workspace may configure. Null means uncapped.
     *
     * Declared on every tier rather than only the ones that sell the feature,
     * mirroring `ai_prompt_chars`. Without that, an account granted the flag
     * on a lower tier would pass the feature gate and then be capped at zero
     * steps — a grant that silently grants nothing.
     */
    public static function maxSigningSteps(Workspace $workspace): ?int
    {
        $limit = self::workspaceLimit($workspace, 'max_signing_steps');

        return $limit === null ? null : (int) $limit;
    }

    /**
     * Assert a proposed chain length fits the workspace's tier.
     */
    public static function assertCanConfigureSigningSteps(Workspace $workspace, int $proposedCount): void
    {
        self::assertCanUseSigningFlows($workspace);

        $limit = self::maxSigningSteps($workspace);
        if ($limit === null || $proposedCount <= $limit) {
            return;
        }

        throw new \App\Exceptions\PlanLimitException(
            limitCode: 'signing_steps',
            feature: 'signing_flows',
            limit: $limit,
            current: $proposedCount,
            targetPlan: self::minimumTierForLimit('max_signing_steps', $proposedCount, self::tierForWorkspace($workspace)),
        );
    }

    /**
     * Assert the actor can create another workspace. The User-scoped
     * `workspaces` limit caps total memberships (1 on Free, uncapped on
     * Pro/Enterprise/self-hosted).
     */
    public static function assertCanCreateWorkspace(User $user): void
    {
        $limit = self::limit(self::tierForUser($user), 'workspaces');
        if ($limit === null) {
            return;
        }
        // An organisation's admin creates workspaces for the organisation: the
        // new workspace joins its contract (`WorkspaceController::store`).
        if (app(EnterpriseContracts::class)->autoLinkCustomersFor($user) !== []) {
            return;
        }
        // Workspaces an enterprise contract covers are the organisation's, so
        // membership in them never uses up a member's own allowance.
        $current = (int) $user->workspaces()
            ->whereNotIn('workspaces.id', \App\Models\Enterprise\EnterpriseCustomerWorkspace::query()
                ->select('workspace_id')
                ->whereNull('unlinked_at'))
            ->count();
        if ($current >= (int) $limit) {
            throw new \App\Exceptions\PlanLimitException(
                limitCode: 'workspaces',
                feature: 'workspaces',
                limit: (int) $limit,
                current: $current,
                targetPlan: self::minimumTierForLimit('workspaces', $current + 1, self::tierForUser($user)),
            );
        }
    }

    /**
     * The questions a form's definition counts against `fields_per_form`.
     * `nf-*` structural blocks are free. A repeatable group counts as itself
     * plus every child field the owner configured, so nesting ten questions
     * inside one block is not a way around a tier's field cap. Entries a
     * *respondent* adds while filling never count: the quota prices what the
     * owner designed, not how much someone typed into it.
     */
    public static function fieldCount(?iterable $properties): int
    {
        $count = 0;
        foreach ($properties ?? [] as $property) {
            if (!is_array($property)) {
                continue;
            }
            $type = (string) ($property['type'] ?? '');
            if ($type !== '' && \Illuminate\Support\Str::startsWith($type, 'nf-')) {
                continue;
            }
            $count += \App\Service\Forms\RepeaterSchema::planFieldCount($property);
        }

        return $count;
    }

    /**
     * Assert the user-facing field count of a form does not exceed the
     * workspace's `fields_per_form` cap. `nf-*` structural blocks are not
     * counted toward the user limit so multi-page forms stay composable on
     * Free. Surfaces a 403 plan-limit so the editor opens the upgrade modal
     * instead of an inline validation error. `$context` travels with the
     * refusal, so a client can tell a refused publish from a refused edit.
     */
    public static function assertFieldCount(Workspace $workspace, iterable $properties, array $context = []): void
    {
        $limit = self::workspaceLimit($workspace, 'fields_per_form');
        if ($limit === null) {
            return;
        }
        $count = self::fieldCount($properties);
        if ($count > (int) $limit) {
            throw new \App\Exceptions\PlanLimitException(
                limitCode: 'fields_per_form',
                feature: 'fields_per_form',
                limit: (int) $limit,
                current: $count,
                targetPlan: self::minimumTierForLimit('fields_per_form', $count, self::tierForWorkspace($workspace)),
                context: $context,
            );
        }
    }

    /**
     * Assert an AI-generation prompt fits within the user's tier cap.
     * The shipping tiers share the deployment ceiling, so a longer prompt
     * must be shortened rather than sold a plan with the same limit.
     */
    public static function assertAiPromptLength(User $user, string $prompt, ?Workspace $workspace = null): void
    {
        $tier = self::tierForActor($user, $workspace);
        $limit = self::limit($tier, 'ai_prompt_chars');
        if ($limit === null) {
            return;
        }
        $length = mb_strlen($prompt);
        if ($length > (int) $limit) {
            throw new \App\Exceptions\PlanLimitException(
                limitCode: 'ai_prompt_chars',
                feature: 'ai_prompt_chars',
                limit: (int) $limit,
                current: $length,
                targetPlan: self::minimumTierForLimit('ai_prompt_chars', $length, $tier),
            );
        }
    }

    /**
     * How many files this account may attach to one AI request.
     *
     * Null when pricing is disabled, which is how the self-hosted build stays
     * open — the deployment ceiling in `AiAttachmentTypes::MAX_FILES_CEILING`
     * still applies there.
     */
    public static function aiAttachmentsAllowance(?User $user, ?Workspace $workspace = null): ?int
    {
        if (!pricing_enabled()) {
            return null;
        }

        $limit = self::limit(self::tierForActor($user, $workspace), 'ai_attachments_per_request');

        return $limit === null ? null : (int) $limit;
    }

    /**
     * Assert a request's attachments fit the user's tier.
     *
     * Unlike the prompt-length cap, this one is genuinely sellable: the limits
     * differ by tier, so `minimumTierForLimit()` can name a plan that would
     * actually accept the files the author picked.
     */
    public static function assertAiAttachmentCount(User $user, int $count, ?Workspace $workspace = null): void
    {
        $limit = self::aiAttachmentsAllowance($user, $workspace);

        if ($limit === null || $count <= $limit) {
            return;
        }

        throw new \App\Exceptions\PlanLimitException(
            limitCode: 'ai_attachments_per_request',
            feature: 'ai_attachments_per_request',
            limit: $limit,
            current: $count,
            targetPlan: self::minimumTierForLimit('ai_attachments_per_request', $count, self::tierForActor($user, $workspace)),
        );
    }

    /**
     * Assert the actor is entitled to AI generation (the create-flow form
     * builder and the in-editor field builder). Every shipping tier includes
     * AI generation; usage is metered separately. The per-tier prompt-length
     * cap is enforced separately by
     * `assertAiPromptLength()`. No-ops when pricing is disabled (self-hosted)
     * so the OSS builder stays open.
     */
    public static function assertCanUseAiGeneration(?User $user, ?Workspace $workspace = null): void
    {
        if (!pricing_enabled()) {
            return;
        }
        if ($user !== null && self::feature(self::tierForActor($user, $workspace), 'ai_generation')) {
            return;
        }
        throw new \App\Exceptions\PlanLimitException(
            limitCode: 'ai_generation',
            feature: 'ai_generation',
            targetPlan: $user === null ? null : self::minimumTierForFeature('ai_generation'),
            message: $user === null ? trans('messages.workspace.unauthenticated') : null,
        );
    }

    /**
     * Shared feature-gate helper for boolean Pro entitlements. Kept private
     * so callers go through the named assertions above and the limit code
     * stays single-sourced per feature.
     */
    private static function assertFeature(Workspace $workspace, string $featureKey, string $limitCode): void
    {
        if (self::workspaceHasFeature($workspace, $featureKey)) {
            return;
        }
        throw new \App\Exceptions\PlanLimitException(
            limitCode: $limitCode,
            feature: $featureKey,
            targetPlan: self::minimumTierForFeature($featureKey),
        );
    }

    /**
     * Build a `plan_limit_warning` payload for success responses where the
     * action was completed in a degraded form (e.g. created as draft instead
     * of public). Matches the shape of `PlanLimitException::toArray()` so the
     * frontend classifier handles both branches identically.
     */
    public static function buildLimitWarning(
        string $limitCode,
        string $feature,
        ?int $limit = null,
        ?int $current = null,
        ?string $targetPlan = null,
        array $context = [],
    ): array {
        $resolvedTargetPlan = $targetPlan;
        if ($resolvedTargetPlan === null) {
            $resolvedTargetPlan = $current === null
                ? self::minimumTierForFeature($feature)
                : self::minimumTierForLimit($feature, $current + 1);
        }
        return (new \App\Exceptions\PlanLimitException(
            limitCode: $limitCode,
            feature: $feature,
            limit: $limit,
            current: $current,
            targetPlan: $resolvedTargetPlan,
            context: $context,
        ))->toArray();
    }

    /**
     * Map of FormCleaner cleaning keys → scenario `code` recognized by the
     * frontend upgrade modal. Keys missing from this map are not surfaced as
    * upsells. This includes legacy any-paid settings and field-level options,
    * so every silently stripped paid feature has a user-facing explanation.
     *
     * Each entry is `[code, feature]` — `code` resolves the i18n scenario,
     * `feature` is the matching key in `config('plans.tiers.pro.features')`.
     */
    private const STRIP_SCENARIO_MAP = [
        'no_branding' => ['remove_branding', 'remove_branding'],
        'editable_submissions' => ['editable_submissions', 'editable_submissions'],
        'custom_code' => ['custom_code', 'custom_code'],
        'custom_css' => ['custom_css', 'custom_css'],
        'enable_partial_submissions' => ['partial_submissions', 'partial_submissions'],
        'enable_ip_tracking' => ['ip_tracking', 'ip_tracking'],
        'seo_meta' => ['seo_meta', 'seo_meta'],
        'analytics' => ['analytics', 'analytics'],
        'redirect_url' => ['redirect_url', 'redirect_url'],
        'database_fields_update' => ['database_fields_update', 'database_fields_update'],
        'secret_input' => ['secret_input', 'secret_input'],
        'file_upload' => ['file_upload', 'file_upload'],
        'generates_uuid' => ['generated_ids', 'generated_ids'],
        'generates_auto_increment_id' => ['generated_ids', 'generated_ids'],
        'auto_increment_prefix' => ['generated_ids', 'generated_ids'],
        'auto_increment_min_digits' => ['generated_ids', 'generated_ids'],
        'signature_stamp' => ['signature_stamp', 'file_upload'],
    ];

    /**
     * Authoritative list of Pro-only form payload flags subject to silent
     * strip when the target workspace lacks the feature. Each entry is:
     *   feature_key => [payload_key, stripped_value, is_string]
     * `is_string=true` treats any non-empty value as "set" (custom_code/css);
     * `is_string=false` runs the boolean-ish normalizer.
     *
     * @var array<string, array{0:string,1:mixed,2:bool}>
     */
    private const PRO_FORM_FLAG_RULES = [
        'remove_branding' => ['no_branding', false, false],
        'partial_submissions' => ['enable_partial_submissions', false, false],
        'ip_tracking' => ['enable_ip_tracking', false, false],
        'editable_submissions' => ['editable_submissions', false, false],
        'custom_code' => ['custom_code', null, true],
        'custom_css' => ['custom_css', null, true],
    ];

    /** @var array<string, array{0:string,1:mixed}> */
    private const ANY_PAID_FORM_FLAG_RULES = [
        'seo_meta' => ['seo_meta', []],
        'redirect_url' => ['redirect_url', null],
        'database_fields_update' => ['database_fields_update', null],
    ];

    /** @var array<string, array{0:string,1:mixed,2:string}> */
    private const ANY_PAID_FIELD_FLAG_RULES = [
        'secret_input' => ['secret_input', false, 'secret_input'],
        'file_upload' => ['file_upload', false, 'file_upload'],
        'generated_ids_uuid' => ['generates_uuid', false, 'generated_ids'],
        'generated_ids_sequence' => ['generates_auto_increment_id', false, 'generated_ids'],
        // How a running number reads goes with the running number itself.
        'generated_ids_prefix' => ['auto_increment_prefix', null, 'generated_ids'],
        'generated_ids_min_digits' => ['auto_increment_min_digits', null, 'generated_ids'],
    ];

    /**
     * Plan feature that gates upstream V2 select-option images, and the
     * display mode we fall back to when a workspace lacks it.
     */
    private const OPTION_IMAGE_FEATURE = 'file_upload';

    private const OPTION_DISPLAY_MODE_DEFAULT = 'text_only';

    /**
     * A company stamp under a signature ("חתימה וחותמת") is an image the
     * signer uploads, so it takes the plan feature that allows uploading a
     * signature image.
     */
    private const SIGNATURE_STAMP_FEATURE = 'file_upload';

    /**
     * Mutate `$data` in place, stripping Pro-only form flags the target
     * workspace cannot use, and return a `[{code, feature}]` list of the
     * coercions that actually dropped a user-provided value (suitable for
     * `buildStripWarnings`). Toggles that were already at their stripped
     * value produce no warning.
     *
     * Used by `UserFormRequest::prepareForValidation` (write-time gate) and
     * by `FormController::duplicate`/`updateWorkspace` (post-clone / move
     * gates), so all three paths share one source of truth.
     *
     * @return array<int, array{code:string, feature:string}>
     */
    public static function coerceProFormFlags(array &$data, Workspace $workspace): array
    {
        $warnings = [];
        foreach (self::PRO_FORM_FLAG_RULES as $feature => [$key, $stripped, $isString]) {
            if (self::workspaceHasFeature($workspace, $feature)) {
                continue;
            }
            $incoming = $data[$key] ?? null;
            if ($isString) {
                $effectivelySet = is_string($incoming) ? trim($incoming) !== '' : !empty($incoming);
            } else {
                $normalized = is_string($incoming)
                    ? in_array(strtolower($incoming), ['1', 'true', 'on', 'yes'], true)
                    : (is_numeric($incoming) ? ((int) $incoming) === 1 : (bool) $incoming);
                $effectivelySet = $incoming !== null && $incoming !== '' && $normalized;
            }
            $data[$key] = $stripped;
            if ($effectivelySet) {
                $warnings[] = ['code' => $feature, 'feature' => $feature];
            }
        }

        foreach (self::ANY_PAID_FORM_FLAG_RULES as $feature => [$key, $stripped]) {
            if (self::workspaceHasFeature($workspace, $feature) || !array_key_exists($key, $data)) {
                continue;
            }
            if (self::hasMeaningfulPlanValue($data[$key])) {
                $warnings[] = ['code' => $feature, 'feature' => $feature];
            }
            $data[$key] = $stripped;
        }

        if (isset($data['properties']) && is_array($data['properties'])) {
            foreach ($data['properties'] as &$property) {
                if (!is_array($property)) {
                    continue;
                }
                foreach (self::ANY_PAID_FIELD_FLAG_RULES as [$key, $stripped, $feature]) {
                    if (self::workspaceHasFeature($workspace, $feature) || !array_key_exists($key, $property)) {
                        continue;
                    }
                    if (self::hasMeaningfulPlanValue($property[$key])) {
                        $warnings[] = ['code' => $feature, 'feature' => $feature];
                    }
                    $property[$key] = $stripped;
                }
                if (self::stripSelectOptionImages($property, $workspace)) {
                    $warnings[] = ['code' => self::OPTION_IMAGE_FEATURE, 'feature' => self::OPTION_IMAGE_FEATURE];
                }
                if (self::stripSignatureStamp($property, $workspace)) {
                    $warnings[] = ['code' => 'signature_stamp', 'feature' => self::SIGNATURE_STAMP_FEATURE];
                }
            }
            unset($property);
        }

        return $warnings;
    }

    /**
     * Plan gate for the stamp setting on a signature field.
     *
     * Mutates `$property` in place, dropping the setting on a plan without
     * the feature. Returns true when the author had actually turned it on,
     * so the caller can say why it is gone. "off" is the default and never
     * a loss.
     */
    private static function stripSignatureStamp(array &$property, Workspace $workspace): bool
    {
        if (!array_key_exists('signature_stamp', $property)
            || self::workspaceHasFeature($workspace, self::SIGNATURE_STAMP_FEATURE)) {
            return false;
        }

        $dropped = in_array($property['signature_stamp'], ['optional', 'required'], true);
        unset($property['signature_stamp']);

        return $dropped;
    }

    /**
     * Plan gate for upstream V2 "select option images".
     *
     * Unlike the flat rules above, this feature spans three payload keys —
     * `option_display_mode`, `option_image_size`, and a per-option `image`
     * URL nested under `select`/`multi_select` — so it cannot be expressed as
     * a `[key, stripped, feature]` tuple. It is gated on `file_upload`, the
     * existing key for "this designer may attach files", which is off on Free
     * and on from Lite upward.
     *
     * Gating matters beyond feature parity: asset uploads are not currently
     * charged against `workspace_storage_bytes`, so leaving option images
     * ungated would let a Free workspace (30 MB quota) attach unlimited
     * images. Restricting the control to paid tiers contains that.
     *
     * Mutates `$property` in place. Returns true when a user-supplied value
     * was actually dropped, so the caller can raise a strip warning.
     */
    private static function stripSelectOptionImages(array &$property, Workspace $workspace): bool
    {
        if (self::workspaceHasFeature($workspace, self::OPTION_IMAGE_FEATURE)) {
            return false;
        }

        $dropped = false;

        foreach (['option_display_mode', 'option_image_size'] as $key) {
            if (!array_key_exists($key, $property)) {
                continue;
            }
            // `text_only` is the default, so demoting it is not a real loss.
            if ($key === 'option_display_mode' && $property[$key] === self::OPTION_DISPLAY_MODE_DEFAULT) {
                unset($property[$key]);
                continue;
            }
            if (self::hasMeaningfulPlanValue($property[$key])) {
                $dropped = true;
            }
            unset($property[$key]);
        }

        $type = $property['type'] ?? null;
        if (in_array($type, ['select', 'multi_select'], true)
            && isset($property[$type]['options'])
            && is_array($property[$type]['options'])
        ) {
            $property[$type]['options'] = array_map(function ($option) use (&$dropped) {
                if (!is_array($option) || !array_key_exists('image', $option)) {
                    return $option;
                }
                if (self::hasMeaningfulPlanValue($option['image'])) {
                    $dropped = true;
                }
                unset($option['image']);

                return $option;
            }, $property[$type]['options']);
        }

        return $dropped;
    }

    private static function hasMeaningfulPlanValue(mixed $value): bool
    {
        if (is_array($value)) {
            foreach ($value as $item) {
                if (self::hasMeaningfulPlanValue($item)) {
                    return true;
                }
            }
            return false;
        }
        if (is_string($value)) {
            return trim($value) !== '';
        }
        return !empty($value);
    }

    /**
     * Variant of `coerceProFormFlags` that operates directly on an Eloquent
     * `Form` instance and persists the coerced state. Returns the same
     * `[{code, feature}]` warning list. Caller is responsible for `save()`.
     *
     * @return array<int, array{code:string, feature:string}>
     */
    public static function coerceProFormFlagsOnModel(\App\Models\Forms\Form $form, Workspace $workspace): array
    {
        $payload = [];
        foreach (self::PRO_FORM_FLAG_RULES as [$key]) {
            $payload[$key] = $form->{$key} ?? null;
        }
        foreach (self::ANY_PAID_FORM_FLAG_RULES as [$key]) {
            $payload[$key] = $form->{$key} ?? null;
        }
        $payload['properties'] = $form->properties ?? [];
        $warnings = self::coerceProFormFlags($payload, $workspace);
        foreach (array_keys(self::PRO_FORM_FLAG_RULES + self::ANY_PAID_FORM_FLAG_RULES) as $feature) {
            $key = (self::PRO_FORM_FLAG_RULES[$feature] ?? self::ANY_PAID_FORM_FLAG_RULES[$feature])[0];
            $form->{$key} = $payload[$key];
        }
        if (array_key_exists('properties', $payload)) {
            $form->properties = $payload['properties'];
        }
        return $warnings;
    }

    /**
     * Build a structured `plan_strip_warnings` array from a list of
     * `{code, feature}` coercion records (produced by `UserFormRequest`) or
     * from a raw `FormCleaner::$cleanings` report. Each entry mirrors
     * `buildLimitWarning` so the FE can reuse the existing scenario resolver
     * to surface a unified upsell modal.
     *
     * @param array $coercionsOrCleanings Either a list of `['code' => ..., 'feature' => ...]`
     *                                    entries (preferred — emitted by the request gating),
     *                                    or an associative `FormCleaner::$cleanings` array
     *                                    (legacy fallback) with form-level keys under `form`.
     * @return array<int, array> Empty when no recognized Pro features were stripped.
     */
    /**
     * Record on the form which capabilities a save just removed.
     *
     * Written quietly and without touching `updated_at`: this is the server
     * noting what it did, not the author editing, and `updated_at` is what the
     * past-answer suggestion cache is keyed on. Only ever runs on a save that
     * actually destroyed something, so the extra write is as rare as the loss.
     *
     * Merged with what is already there because two saves can each take a
     * different thing, and the author has been told about neither.
     */
    public static function rememberStrippedFeatures(Form $form, array $warnings): void
    {
        $codes = array_values(array_filter(array_map(
            fn ($warning) => is_array($warning) ? ($warning['code'] ?? null) : null,
            $warnings
        )));

        if ($codes === []) {
            return;
        }

        $existing = is_array($form->plan_stripped_features) ? $form->plan_stripped_features : [];
        $merged = array_values(array_unique([...$existing, ...$codes]));
        sort($merged);

        if ($merged === $existing) {
            return;
        }

        $form->plan_stripped_features = $merged;

        $timestamps = $form->timestamps;
        $form->timestamps = false;

        try {
            $form->saveQuietly();
        } finally {
            $form->timestamps = $timestamps;
        }
    }

    /**
     * Those recorded capabilities the workspace still cannot carry.
     *
     * Filtered on read rather than cleared on upgrade: buying the plan back is
     * the one moment nobody wants to be told what they had lost, and doing it
     * here means no write, no migration of old rows, and no way for the notice
     * to outlive the problem it describes.
     */
    public static function outstandingStrippedFeatures(Form $form): array
    {
        $codes = is_array($form->plan_stripped_features) ? $form->plan_stripped_features : [];

        // Before the workspace, deliberately. `FormResource` renders this for
        // every row of a form list, and the column is null on almost all of
        // them — reading the relation first would lazy-load a workspace per
        // form to answer a question with no codes in it.
        if ($codes === []) {
            return [];
        }

        $workspace = $form->workspace;

        if ($workspace === null) {
            return [];
        }

        return array_values(array_filter(
            $codes,
            fn ($code) => is_string($code) && !self::workspaceHasFeature($workspace, $code)
        ));
    }

    public static function buildStripWarnings(array $coercionsOrCleanings): array
    {
        $records = [];
        // Detect coercion-list shape: numeric keys + each entry is array with 'code'.
        $isCoercionList = array_is_list($coercionsOrCleanings)
            && (empty($coercionsOrCleanings) || (is_array($coercionsOrCleanings[0] ?? null) && isset($coercionsOrCleanings[0]['code'])));

        if ($isCoercionList) {
            foreach ($coercionsOrCleanings as $entry) {
                if (!is_array($entry) || empty($entry['code'])) {
                    continue;
                }
                $records[] = [
                    'code' => $entry['code'],
                    'feature' => $entry['feature'] ?? $entry['code'],
                ];
            }
        } else {
            foreach ($coercionsOrCleanings as $cleaningKeys) {
                if (!is_array($cleaningKeys)) {
                    continue;
                }
                foreach ($cleaningKeys as $key) {
                    $mapped = self::STRIP_SCENARIO_MAP[$key] ?? null;
                    if ($mapped === null) {
                        continue;
                    }
                    [$code, $feature] = $mapped;
                    $records[] = ['code' => $code, 'feature' => $feature];
                }
            }
        }

        $warnings = [];
        $seen = [];
        foreach ($records as $r) {
            $code = $r['code'];
            if (isset($seen[$code])) {
                continue;
            }
            $seen[$code] = true;
            $warnings[] = self::buildLimitWarning($code, $r['feature']);
        }

        return $warnings;
    }
}
