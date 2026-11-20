<?php

namespace App\Service\Plans;

use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Workspace;
use App\Service\Forms\FormLogicConditionChecker;
use App\Service\Forms\FormPageReachability;
use Illuminate\Support\Facades\Cache;

/**
 * Whether a public form can be completed at all while its account has no
 * signed documents left, asked when the form loads, so that a respondent is
 * not left to fill in the whole form only to be refused at the end.
 *
 * Advisory only. Enforcement stays exact at submit, in
 * {@see PlanPolicy::assertCanSubmitSigned()}. This decides one thing: whether
 * to show the neutral "unavailable" state up front, and only for a form where
 * every completion necessarily consumes a document. Anything less certain
 * (an optional signature, one that logic can hide, a page that can be skipped,
 * a signing flow with a start rule) answers false and is left to the submit
 * check, which refuses only the responses that actually sign.
 */
final class SignedQuotaGate
{
    /**
     * How long a load-time used count may be reused. The count is a pooled,
     * windowed query, and a form that is shared widely is loaded far more
     * often than it is signed. An upgrade raises the allowance, which is read
     * fresh, and a reset moves the window the key belongs to, so neither waits
     * for this to expire.
     */
    public const USED_CACHE_SECONDS = 60;

    /** Field logic that can take a required signature off the respondent's path. */
    private const RELAXING_ACTIONS = ['hide-block', 'make-it-optional', 'disable-block'];

    /** Page-break logic that can route a respondent around a page. */
    private const ROUTING_ACTIONS = [FormPageReachability::ACTION, 'hide-block'];

    public static function refusesEveryCompletion(Form $form): bool
    {
        $workspace = $form->workspace;
        if (! $workspace instanceof Workspace || ! self::everyCompletionSigns($form)) {
            return false;
        }

        $allowance = PlanPolicy::signedSubmissionsAllowance($workspace);
        if ($allowance === null) {
            return false;
        }

        // The same arithmetic as assertCanSubmitSigned() for one document.
        return self::cachedUsed($workspace) + 1 > $allowance;
    }

    /**
     * True only when no completion of this form can avoid consuming a signed
     * document: a signing flow that always routes, or a signature the
     * respondent must give whatever they answer.
     */
    public static function everyCompletionSigns(Form $form): bool
    {
        return self::signingFlowAlwaysRoutes($form) || self::hasUnavoidableSignature($form);
    }

    /**
     * Mirrors SigningFlowService::meteredDocumentCount() for a response that
     * did not sign itself: a usable flow, no finished start rule (an
     * unfinished one routes everything, as it does at submit), and a metered
     * step to route to.
     */
    private static function signingFlowAlwaysRoutes(Form $form): bool
    {
        if (! $form->signing_flow_enabled
            || ! $form->workspace instanceof Workspace
            || ! PlanPolicy::canUseSigningFlows($form->workspace)) {
            return false;
        }

        $conditions = ($form->signing_flow_settings ?? [])['start_conditions'] ?? null;
        if (is_array($conditions) && FormLogicConditionChecker::hasCompleteConditions($conditions)) {
            return false;
        }

        // An optional step can be left blank, so it routes only sometimes.
        return $form->signingSteps()
            ->where('routing_order', '>=', 1)
            ->get()
            ->contains(fn (FormSigningStep $step) => $step->isMetered() && ! $step->isOptional());
    }

    /**
     * A required, visible, enabled signature that no rule can relax, on a form
     * whose pages are always all walked. Signatures cannot sit inside a
     * repeater, so the top level is the whole story.
     */
    private static function hasUnavoidableSignature(Form $form): bool
    {
        $properties = array_values(array_filter((array) $form->properties, 'is_array'));

        foreach ($properties as $property) {
            if (($property['type'] ?? null) === 'nf-page-break' && self::hasAction($property, self::ROUTING_ACTIONS)) {
                return false;
            }
        }

        foreach ($properties as $property) {
            if (($property['type'] ?? null) !== 'signature') {
                continue;
            }

            if (($property['required'] ?? false) === true
                && ! ($property['hidden'] ?? false)
                && ! ($property['disabled'] ?? false)
                && ! self::hasAction($property, self::RELAXING_ACTIONS)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Any rule carrying one of these actions counts, finished or not: being
     * wrong here only costs the early notice, while being wrong the other way
     * would turn away a respondent the form would have accepted.
     */
    private static function hasAction(array $property, array $actions): bool
    {
        $configured = $property['logic']['actions'] ?? null;

        return is_array($configured) && array_intersect($actions, $configured) !== [];
    }

    private static function cachedUsed(Workspace $workspace): int
    {
        $owner = PlanPolicy::quotaOwner($workspace);
        $windowStart = PlanPolicy::signedSubmissionsWindowStart($workspace);
        $key = sprintf(
            'signed-quota-gate:used:%s:%s',
            $owner !== null ? 'user-'.$owner->id : 'workspace-'.$workspace->id,
            $windowStart?->getTimestamp() ?? 'lifetime',
        );

        return (int) Cache::remember(
            $key,
            self::USED_CACHE_SECONDS,
            fn (): int => PlanPolicy::signedSubmissionsUsed($workspace),
        );
    }
}
