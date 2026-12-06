<?php

/*
|--------------------------------------------------------------------------
| Pricing ladder coherence
|--------------------------------------------------------------------------
|
| Guards the commercial invariants behind the 2026-08 ladder
| (docs/competitive/pricing-proposal-2026-08.md). These are economics, not
| behaviour, so nothing else in the suite would notice them breaking: the
| numbers live in config and every functional test happens to use a
| single-member workspace on one tier.
|
| The proposal originally recorded its coherence check as "verified" having
| only evaluated the annual column. At monthly cadence the ladder was in fact
| inverted — a three-person team paid ₪85 on Lite against ₪89 for Business, so
| the cheaper move was to stay put and buy seats, which is precisely what the
| seat add-on is priced to prevent. This file exists so that class of mistake
| fails a test instead of reaching a price page.
|
*/

/** Monthly cost of running a team of `$size` on `$tier`, seats included. */
function tierCostFor(string $tier, int $size, string $cadence): float
{
    $price = (float) config("plans.tiers.$tier.price.$cadence");
    $included = (int) config("plans.tiers.$tier.limits.included_seats");
    $seat = (float) config("plans.extra_seat_price.$cadence");

    return $price + max(0, $size - $included) * $seat;
}

dataset('cadences', ['monthly', 'yearly']);

it('never lets buying seats undercut the upgrade they substitute for', function (string $cadence) {
    // Once a team needs as many seats as the next tier *bundles*, staying put
    // and buying up to that size has to cost more than simply upgrading.
    $pairs = [['lite', 'basic'], ['lite', 'pro'], ['basic', 'pro']];

    foreach ($pairs as [$lower, $higher]) {
        $bundled = (int) config("plans.tiers.$higher.limits.included_seats");

        // Checked past the crossover too: the gap must not close as a team grows.
        foreach (range($bundled, $bundled + 15) as $size) {
            $stay = tierCostFor($lower, $size, $cadence);
            $upgrade = tierCostFor($higher, $size, $cadence);

            expect($stay)->toBeGreaterThan(
                $upgrade,
                "$cadence: a team of $size on $lower costs ₪$stay, which does not beat ₪$upgrade on $higher"
            );
        }
    }
})->with('cadences');

it('moves the cheapest tier up the ladder as a team grows, never back down', function (string $cadence) {
    $order = ['lite', 'basic', 'pro'];
    $previous = 0;

    foreach (range(1, 30) as $size) {
        $costs = collect($order)->mapWithKeys(fn ($tier) => [$tier => tierCostFor($tier, $size, $cadence)]);
        $cheapest = array_search($costs->min(), $costs->all(), true);
        $position = array_search($cheapest, $order, true);

        // A bigger team must never make a *smaller* plan the rational choice.
        expect($position)->toBeGreaterThanOrEqual(
            $previous,
            "$cadence: a team of $size is cheapest on $cheapest, below the tier a smaller team already needed"
        );
        $previous = $position;
    }
})->with('cadences');

it('keeps the per-seat cost falling as the ladder climbs', function () {
    // The ladder only reads as fair if a bigger bundle is better value per head.
    $perSeat = collect(['lite', 'basic', 'pro'])->map(fn ($tier) => config("plans.tiers.$tier.price.yearly")
        / config("plans.tiers.$tier.limits.included_seats"));

    expect($perSeat[0])->toBeGreaterThan($perSeat[1])
        ->and($perSeat[1])->toBeGreaterThan($perSeat[2]);

    // The figures quoted in the proposal, to the precision it quotes them.
    expect(round($perSeat[0], 1))->toBe(29.0)
        ->and(round($perSeat[1], 1))->toBe(24.7)
        ->and(round($perSeat[2], 1))->toBe(14.9);
});

it('bills annually at a discount that is real but never overstated', function () {
    foreach (['lite', 'basic', 'pro'] as $tier) {
        $monthly = (float) config("plans.tiers.$tier.price.monthly");
        $yearly = (float) config("plans.tiers.$tier.price.yearly");

        expect($yearly)->toBeLessThan($monthly);

        // Marketing promises "up to 17%"; every tier has to be able to back it.
        $discount = ($monthly * 12 - $yearly * 12) / ($monthly * 12) * 100;
        expect($discount)->toBeGreaterThanOrEqual(16.0)
            ->and($discount)->toBeLessThanOrEqual(17.2);
    }
});

it('holds the per-signed-document rates the proposal competes on', function () {
    // Annual cost divided by the pooled annual allowance. These are the exact
    // figures §3 uses to claim parity with easy2sign and a win over 2SIGN,
    // Tofsy and iSign, so they are not free to drift.
    $expected = ['lite' => 1.16, 'basic' => 0.49, 'pro' => 0.30];

    foreach ($expected as $tier => $rate) {
        $annual = (float) config("plans.tiers.$tier.price.yearly") * 12;
        $allowance = (int) config("plans.tiers.$tier.limits.signed_submissions_limit") * 12;

        expect(round($annual / $allowance, 2))->toBe($rate, "per-document rate drifted on $tier");
    }
});

it('keeps the seat bundle growing with the ladder', function () {
    $seats = collect(['free', 'lite', 'basic', 'pro'])
        ->map(fn ($tier) => (int) config("plans.tiers.$tier.limits.included_seats"));

    expect($seats->all())->toBe([1, 1, 3, 10]);
});

it('publishes the seat price to the client', function () {
    // The client falls back to a hardcoded matrix when this key is absent, so
    // dropping it here would not break the page — it would quietly pin the UI
    // to build-time prices and strip any env override of the charged amount.
    $matrix = \App\Service\Plans\PlanPolicy::publicMatrix();

    expect($matrix)->toHaveKey('extra_seat_price')
        ->and($matrix['extra_seat_price']['monthly'])->toBe(config('plans.extra_seat_price.monthly'))
        ->and($matrix['extra_seat_price']['yearly'])->toBe(config('plans.extra_seat_price.yearly'));

    // The prices the page prints have to travel with it.
    foreach (['lite', 'basic', 'pro'] as $tier) {
        expect($matrix['tiers'][$tier]['price']['monthly'])->toBe(config("plans.tiers.$tier.price.monthly"))
            ->and($matrix['tiers'][$tier]['price']['yearly'])->toBe(config("plans.tiers.$tier.price.yearly"))
            ->and($matrix['tiers'][$tier]['limits']['included_seats'])->toBe(config("plans.tiers.$tier.limits.included_seats"));
    }
});
