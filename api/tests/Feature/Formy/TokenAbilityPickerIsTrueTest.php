<?php

/**
 * The token-creation picker offers a list of abilities. Two of them —
 * `workspace-users-read` and `workspace-users-write` — granted nothing at all:
 * no route, no policy, no gate consumed either. An owner could tick both,
 * believe they had granted access to their team list, and receive 404s
 * forever with no way to discover why.
 *
 * That is the same failure as the incident this work started from: the
 * interface offering something that is not real. These tests pin the picker
 * to the routing table in both directions, so an ability cannot be offered
 * without granting something, and cannot grant something without being
 * offered.
 */

use App\Enums\AccessTokenAbility;

/**
 * The abilities the client offers, parsed from the composable that renders
 * the picker. Reading the real file rather than restating it here is the
 * point: a copy would drift silently, which is the bug being pinned.
 */
function pickerAbilities(): array
{
    $path = base_path('../client/composables/query/useTokens.js');
    expect(file_exists($path))->toBeTrue("Token composable moved; update this test: {$path}");

    $source = file_get_contents($path);

    $start = strpos($source, 'const abilities = [');
    expect($start)->not->toBeFalse('Could not find the abilities array in useTokens.js');

    $end = strpos($source, "\n  ]", $start);
    expect($end)->not->toBeFalse('Could not find the end of the abilities array in useTokens.js');

    $literal = substr($source, $start, $end - $start);

    $abilities = [];
    foreach (explode('},', $literal) as $entry) {
        if (! preg_match("/name:\s*'([^']+)'/", $entry, $name)) {
            continue;
        }

        $abilities[$name[1]] = [
            'assignable' => ! str_contains($entry, 'assignable: false'),
            'description' => preg_match("/description:\s*'([^']*)'/u", $entry, $d) ? $d[1] : null,
        ];
    }

    expect($abilities)->not->toBeEmpty('Parsed no abilities out of useTokens.js');

    return $abilities;
}

/**
 * Every ability that actually gates at least one route, resolved from both
 * enforcement mechanisms: the fail-closed name map used by `auth.multi` on
 * /open routes, and Sanctum's own `ability:` route middleware on /external.
 */
function abilitiesThatGateSomething(): array
{
    $gating = [];

    // A mapped route may require one ability, or several under an `all` key
    // (the explicit AND case, e.g. `open.workspaces.forms.trashed`), so flatten
    // rather than assuming a string.
    foreach (config('sanctum-routes.abilities', []) as $requirement) {
        $flat = $requirement === null ? [] : (array) $requirement;
        array_walk_recursive($flat, function ($ability) use (&$gating) {
            if (is_string($ability)) {
                $gating[] = $ability;
            }
        });
    }

    foreach (app('router')->getRoutes() as $route) {
        foreach ($route->gatherMiddleware() as $middleware) {
            if (is_string($middleware) && str_starts_with($middleware, 'ability:')) {
                foreach (explode(',', substr($middleware, strlen('ability:'))) as $ability) {
                    $gating[] = trim($ability);
                }
            }
        }
    }

    return array_values(array_unique(array_filter($gating)));
}

it('never offers an ability that grants nothing', function () {
    $gating = abilitiesThatGateSomething();

    $hollow = [];
    foreach (pickerAbilities() as $name => $ability) {
        if ($ability['assignable'] && ! in_array($name, $gating, true)) {
            $hollow[] = $name;
        }
    }

    expect($hollow)->toBe([], 'Offered when creating a token but gates no route, so ticking it grants nothing: ' . implode(', ', $hollow));
});

it('offers every ability that does grant something', function () {
    $offered = array_keys(array_filter(pickerAbilities(), fn ($a) => $a['assignable']));

    $unreachable = [];
    foreach (abilitiesThatGateSomething() as $ability) {
        if (! in_array($ability, $offered, true)) {
            $unreachable[] = $ability;
        }
    }

    expect($unreachable)->toBe([], 'Gates real routes but cannot be granted through the interface, so the feature is reachable only by hand-crafting a token: ' . implode(', ', $unreachable));
});

it('withholds an ability only when it really grants nothing', function () {
    $gating = abilitiesThatGateSomething();

    $wronglyWithheld = [];
    foreach (pickerAbilities() as $name => $ability) {
        if (! $ability['assignable'] && in_array($name, $gating, true)) {
            $wronglyWithheld[] = $name;
        }
    }

    expect($wronglyWithheld)->toBe([], 'Marked unassignable but gates real routes, so the interface is hiding working access: ' . implode(', ', $wronglyWithheld));
});

it('explains what every offered ability actually does', function () {
    $undescribed = [];
    foreach (pickerAbilities() as $name => $ability) {
        if ($ability['assignable'] && ! $ability['description']) {
            $undescribed[] = $name;
        }
    }

    expect($undescribed)->toBe([], 'Offered with a label but no explanation, leaving a non-technical owner to guess: ' . implode(', ', $undescribed));
});

it('offers only abilities the API would actually accept', function () {
    $accepted = array_map(fn (AccessTokenAbility $a) => $a->value, AccessTokenAbility::cases());

    $rejected = [];
    foreach (pickerAbilities() as $name => $ability) {
        if (! in_array($name, $accepted, true)) {
            $rejected[] = $name;
        }
    }

    expect($rejected)->toBe([], 'Offered by the picker but not a real AccessTokenAbility, so creation would fail: ' . implode(', ', $rejected));
});

it('keeps withheld abilities listed so existing tokens still read in Hebrew', function () {
    // The withheld entries stay in the array precisely so `getAbility()` can
    // still label tokens that were created before they were withdrawn.
    // Deleting them would regress those tokens to raw English slugs.
    $picker = pickerAbilities();

    $withheld = array_keys(array_filter($picker, fn ($a) => ! $a['assignable']));

    expect($withheld)->not->toBe([], 'If no ability is withheld any more, delete this test along with the filtering.');

    $source = file_get_contents(base_path('../client/composables/query/useTokens.js'));

    foreach ($withheld as $name) {
        expect($source)->toContain($name);
    }
});

it('agrees with the route map about what a token cannot reach', function () {
    // The picker's descriptions promise exclusions ("does not include reading
    // submissions", "does not include deleting forms"). Those are only true
    // while the routes stay out of the ability map.
    $mapped = array_keys(config('sanctum-routes.abilities', []));

    $mustStaySessionOnly = [
        'open.forms.submissions.index',
        'open.forms.destroy',
        'open.workspaces.users.remove',
    ];

    // Assert these are real routes first. A typo would otherwise satisfy the
    // "not in the ability map" check for entirely the wrong reason, and the
    // test would guard nothing while looking green.
    $known = collect(app('router')->getRoutes())->pluck('action.as')->filter()->all();
    foreach ($mustStaySessionOnly as $route) {
        expect($known)->toContain($route);
    }

    $leaked = [];
    foreach ($mustStaySessionOnly as $route) {
        if (in_array($route, $mapped, true)) {
            $leaked[] = $route;
        }
    }

    expect($leaked)->toBe([], 'Now token-reachable, so the picker descriptions promising otherwise are lying: ' . implode(', ', $leaked));
});
