<?php

use App\Service\Plans\PlanPolicy;

/*
|--------------------------------------------------------------------------
| Response summary is free; analytics is not
|--------------------------------------------------------------------------
|
| These two used to be one feature, and the consequence was that a Free user
| could collect responses and then not read them: `/forms/{slug}/show/summary`
| answered 403 and the UI showed a blurred screenshot of the user's own data.
| That is the comparison we lose to Google Forms, which shows per-question
| results to everyone for nothing.
|
| So they are split. `response_summary` — aggregation of the owner's own
| answers — is free on every tier. `analytics` — views, completion, drop-off,
| traffic, i.e. numbers about the *form* rather than the answers — stays paid.
|
| The split is only real if it holds on the server: the client gate is
| cosmetic, and the endpoint is what a Free workspace actually hits.
|
*/

it('grants the response summary on every tier, including free', function (string $tier) {
    expect(config("plans.tiers.$tier.features.response_summary"))->toBeTrue();
})->with(['free', 'lite', 'basic', 'pro', 'enterprise']);

it('keeps analytics paid, so the split is a split and not a giveaway', function () {
    expect(config('plans.tiers.free.features.analytics'))->toBeFalse()
        ->and(config('plans.tiers.lite.features.analytics'))->toBeFalse()
        ->and(config('plans.tiers.basic.features.analytics'))->toBeTrue();
});

it('lets a free workspace read its own response summary', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    // The gate the endpoint actually calls. The config value is asserted
    // above; this pins the thing a Free user hits, which is what regressed.
    $blocked = false;

    try {
        PlanPolicy::assertCanViewResponseSummary($workspace);
    } catch (\App\Exceptions\PlanLimitException) {
        $blocked = true;
    }

    expect($blocked)->toBeFalse();
});

it('still refuses analytics to that same free workspace', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    expect(PlanPolicy::workspaceHasFeature($workspace, 'analytics'))->toBeFalse();

    PlanPolicy::assertCanViewAnalytics($workspace);
})->throws(\App\Exceptions\PlanLimitException::class);

it('reports free as the minimum tier for the summary, so no upgrade is ever suggested', function () {
    expect(PlanPolicy::minimumTierForFeature('response_summary'))->toBe('free');
});
