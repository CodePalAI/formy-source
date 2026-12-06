<?php

namespace App\Service\Plans;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;

/**
 * The signed-document allowance as every surface states it: how much is left,
 * when it resets, how urgent that is, and which plan lifts it next.
 *
 * One builder, so the publish responses, the share page, the editor and the
 * emails cannot tell an owner different stories about one balance. Nothing
 * here refuses anything: enforcement stays in
 * {@see PlanPolicy::assertCanSubmitSigned()}, which counts exactly and is the
 * only check that decides whether a document is accepted.
 */
final class SignedAllowance
{
    public const STATE_OK = 'ok';

    public const STATE_LOW = 'low';

    public const STATE_EXHAUSTED = 'exhausted';

    /** Plans a customer can buy alone. Unlimited is contact-only. */
    public const SELLABLE_TIERS = [PlanPolicy::TIER_LITE, PlanPolicy::TIER_BASIC, PlanPolicy::TIER_PRO];

    /** Used when no alert threshold below 100% is configured. */
    private const DEFAULT_LOW_PERCENT = 80;

    /**
     * The account's balance for this workspace's billing account, or null when
     * there is nothing to run out: an Unlimited plan, or billing switched off
     * (which resolves every workspace to Unlimited).
     *
     * `target_plan` is the cheapest plan that holds one document more than the
     * whole current allowance, so a low balance and an exhausted one point at
     * the same next step. It is `enterprise` from Pro, which is sold by talking
     * to us rather than at checkout.
     *
     * @return array{limit: int, used: int, remaining: int, percent: int, window: string, resets_at: string|null, trial: array{ends_at: string, free_limit: int}|null, state: string, target_plan: string|null}|null
     */
    public static function forWorkspace(Workspace $workspace): ?array
    {
        $limit = PlanPolicy::signedSubmissionsAllowance($workspace);
        if ($limit === null || $limit <= 0) {
            return null;
        }

        $used = PlanPolicy::signedSubmissionsUsed($workspace);
        $shown = PlanPolicy::signedSubmissionsShownWindow($workspace);

        return [
            'limit' => $limit,
            'used' => $used,
            'remaining' => max(0, $limit - $used),
            'percent' => (int) min(100, floor(($used / $limit) * 100)),
            'window' => PlanPolicy::signedSubmissionsWindow($workspace),
            'resets_at' => $shown['resets_at']?->toIso8601String(),
            // While the signature-form trial supplies the plan: when it ends
            // and what Free allows after, so the copy speaks of the trial
            // rather than of a billing period.
            'trial' => PlanPolicy::signedSubmissionsTrialPayload($shown['trial']),
            'state' => self::state($used, $limit),
            'target_plan' => PlanPolicy::minimumTierForSignedSubmissions($workspace, max($used, $limit) + 1),
        ];
    }

    /**
     * `exhausted` at nothing left, `low` once the first balance alert would
     * fire, `ok` before that. The emails and the app change tone at the same
     * point, so an owner is never warned by one and reassured by the other.
     */
    public static function state(int $used, int $limit): string
    {
        if ($used >= $limit) {
            return self::STATE_EXHAUSTED;
        }

        return $used * 100 >= $limit * self::lowPercent() ? self::STATE_LOW : self::STATE_OK;
    }

    /**
     * The first balance alert, as a share of the allowance: the lowest of
     * `plans.quota_alert_thresholds` below 100.
     */
    public static function lowPercent(): int
    {
        $thresholds = collect((array) config('plans.quota_alert_thresholds', [100, self::DEFAULT_LOW_PERCENT]))
            ->map(fn ($value): int => (int) $value)
            ->filter(fn (int $value): bool => $value > 0 && $value < 100);

        return $thresholds->isEmpty() ? self::DEFAULT_LOW_PERCENT : (int) $thresholds->min();
    }

    /**
     * Whether respondents can be asked to sign this form at all: a signature
     * field anywhere, or a signing flow. Both are what the meter counts.
     */
    public static function collectsSignatures(Form $form): bool
    {
        return self::definitionCollectsSignatures($form->properties, $form->signing_flow_enabled);
    }

    public static function definitionCollectsSignatures(mixed $properties, mixed $signingFlowEnabled): bool
    {
        if ((bool) $signingFlowEnabled) {
            return true;
        }

        foreach ((array) $properties as $property) {
            if (is_array($property) && ($property['type'] ?? null) === 'signature') {
                return true;
            }
        }

        return false;
    }

    /**
     * Did a write make a form that collects signatures live? Either it went
     * public (or was created public) collecting signatures, or a public form
     * started collecting them. `$before` is the form as it was read before the
     * write, or null for a form the write created.
     */
    public static function opensSignatureForm(?Form $before, Form $after): bool
    {
        if ($after->visibility !== 'public' || $after->deleted_at !== null || ! self::collectsSignatures($after)) {
            return false;
        }

        if ($before === null || $before->visibility !== 'public') {
            return true;
        }

        return ! self::collectsSignatures($before);
    }

    /**
     * Where an email's upgrade button takes the quota owner.
     *
     * A plan anyone can buy opens checkout for someone with nothing to change,
     * and the in-app plan change (`/redirect/upgrade`) for a paying subscriber,
     * because checkout refuses a second subscription. Unlimited is sold by a
     * conversation, so it opens the callback form. Attribution travels with
     * every link so a purchase can be traced back to the email that caused it.
     *
     * @return array{url: string, kind: string} kind: checkout|change|contact|pricing
     */
    public static function upgradeLink(User $owner, Workspace $workspace, ?string $target, string $gate): array
    {
        $attribution = ['source_surface' => 'email', 'gate' => $gate];

        if ($target === PlanPolicy::TIER_ENTERPRISE) {
            return [
                'url' => front_url('/pricing?'.http_build_query($attribution).'#org-quote'),
                'kind' => 'contact',
            ];
        }

        if (! in_array($target, self::SELLABLE_TIERS, true)) {
            return ['url' => front_url('/pricing'), 'kind' => 'pricing'];
        }

        if ($owner->hasActivePaidDefaultSubscription()) {
            return [
                'url' => front_url('/redirect/upgrade?'.http_build_query(
                    ['plan' => $target, 'workspace' => $workspace->id] + $attribution,
                )),
                'kind' => 'change',
            ];
        }

        return [
            'url' => front_url('/redirect/checkout?'.http_build_query(['plan' => $target] + $attribution)),
            'kind' => 'checkout',
        ];
    }
}
