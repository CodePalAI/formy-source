<?php

use App\Service\Plans\PlanPolicy;
use App\Services\Signing\SigningFlowService;

/*
|--------------------------------------------------------------------------
| Signing flows — available on every plan
|--------------------------------------------------------------------------
|
| Multi-signer signing flows ship to everyone, free tier included. What still
| differs by plan is how long a chain may be, and what every signature costs
| against the workspace's signed-submission quota — the metering, not the
| capability.
|
| These tests exist because the feature spent its first weeks gated, first
| behind Unlimited and then behind a per-account flag. Both gates are gone; a
| stray `false` in the plan matrix, or a flag registry entry growing back,
| would quietly hide the feature from the accounts it was opened for.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);
});

it('sells signing flows on every tier, including free', function () {
    foreach (['free', 'lite', 'basic', 'pro', 'enterprise'] as $tier) {
        expect(PlanPolicy::feature($tier, 'signing_flows'))->toBeTrue();
    }
});

it('lets a free workspace configure and run a chain', function () {
    $user = $this->actingAsUser($this->createUser());
    $workspace = $this->createUserWorkspace($user);

    expect(PlanPolicy::tierForWorkspace($workspace))->toBe('free')
        ->and(PlanPolicy::canUseSigningFlows($workspace))->toBeTrue();

    // The assertion helper is what the configuration endpoint calls, so a gate
    // that still threw would leave the builder visible and unusable.
    PlanPolicy::assertCanUseSigningFlows($workspace);

    $form = $this->createForm($user, $workspace);
    $form->update(['signing_flow_enabled' => true]);
    \App\Models\Forms\FormSigningStep::factory()->forForm($form)->create();

    expect(SigningFlowService::make()->shouldInitiate($form->fresh(), false))->toBeTrue();
});

it('keeps the feature open on a deployment with no billing configured', function () {
    // Without billing every workspace resolves to Unlimited. Nothing about
    // this feature depends on that either way now.
    config(['formy.pricing_enabled' => false]);

    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    expect(PlanPolicy::canUseSigningFlows($workspace))->toBeTrue();
});

it('tells the client the feature is available on every tier', function () {
    // The client hides the builder on this map. It disagreeing with the
    // server is how a capability ends up refused but visible, or allowed but
    // unreachable.
    foreach (['free', 'pro', 'enterprise'] as $tier) {
        $user = $tier === 'free' ? $this->createUser() : $this->createUserOnTier($tier);
        $workspace = $this->createUserWorkspace($user);

        expect(PlanPolicy::workspaceFeatures($workspace)['signing_flows'])->toBeTrue();
    }
});

it('is no longer something an account can be flagged into', function () {
    // The registry entry was the rollout switch. Leaving it in place after the
    // feature shipped to everyone would imply a control that decides nothing,
    // and invite somebody to "turn it off" for an account that would keep the
    // feature regardless.
    expect(array_keys((array) config('feature-flags.flags')))
        ->not->toContain('signing_flows');
});

/*
| What still depends on the plan: how long a chain may be.
*/

it('caps chain length on the tiers that cap it', function () {
    // Pro and Unlimited are uncapped, so the cap has to be exercised on the
    // highest tier that still declares one.
    $user = $this->createUserOnTier('basic');
    $workspace = $this->createUserWorkspace($user);

    $max = PlanPolicy::maxSigningSteps($workspace);

    expect($max)->toBeInt()->toBeGreaterThan(0);

    PlanPolicy::assertCanConfigureSigningSteps($workspace, $max);

    expect(fn () => PlanPolicy::assertCanConfigureSigningSteps($workspace, $max + 1))
        ->toThrow(\App\Exceptions\PlanLimitException::class);
});

it('gives a free workspace a usable chain budget rather than zero', function () {
    // A feature that is "available" and capped at no steps is not available.
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    $max = PlanPolicy::maxSigningSteps($workspace);

    expect($max === null || $max > 0)->toBeTrue();

    PlanPolicy::assertCanConfigureSigningSteps($workspace, 1);
});

it('leaves an unlimited workspace uncapped', function () {
    $user = $this->createProUser();
    $workspace = $this->createUserWorkspace($user);

    expect(PlanPolicy::maxSigningSteps($workspace))->toBeNull();

    PlanPolicy::assertCanConfigureSigningSteps($workspace, 50);
});
