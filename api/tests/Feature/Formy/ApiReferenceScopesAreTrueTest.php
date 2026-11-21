<?php

use App\Enums\AccessTokenAbility;
use App\Http\Middleware\AuthenticateWithJwtOrSanctum;
use Illuminate\Support\Facades\Route;
use Symfony\Component\Yaml\Yaml;

/**
 * The API reference tells integrators which scope each endpoint needs, and it
 * was wrong in every way a document can be wrong about a scope.
 *
 * It named `workspace-users-read` and `workspace-users-write` on seven
 * operations. No policy consumes either ability — granting them changes
 * nothing. It promised `forms-read` would "list forms and submissions" when
 * every submission route is deliberately off the token map. It left fourteen
 * operations silent about the scope they enforce, so the first call came back
 * 403 with nothing to say which box had gone unticked.
 *
 * The worst of it is the shape of the failure. An out-of-scope token gets
 * `404`, not `403` — deliberately, so a token cannot map the API by probing
 * it. That is the right call for security and a trap for a reader, because a
 * 404 reads as a wrong URL. Thirteen documented endpoints answer 404 to every
 * token that will ever exist, and the reference presented all of them as
 * ordinary bearer-auth operations. Someone would check the path, check it
 * again, re-read the docs, and never find the sentence that explains it,
 * because it was not written anywhere.
 *
 * `ApiReferencePathsResolveTest` proves each documented path routes somewhere.
 * This proves the reader is told what it takes to call it.
 */
function bearerOperations(): array
{
    $spec = Yaml::parseFile(base_path('../docs/api-reference/openapi.yaml'));
    $default = json_encode($spec['security'] ?? []);
    $operations = [];

    foreach ($spec['paths'] ?? [] as $path => $methods) {
        foreach ($methods ?? [] as $method => $operation) {
            if (! in_array(strtolower($method), ['get', 'post', 'put', 'patch', 'delete'], true)) {
                continue;
            }

            $security = isset($operation['security']) ? json_encode($operation['security']) : $default;

            if (! str_contains((string) $security, 'bearerAuth')) {
                continue;
            }

            $operations[] = [
                'method' => strtolower($method),
                'path' => $path,
                'description' => (string) ($operation['description'] ?? ''),
            ];
        }
    }

    return $operations;
}

/**
 * What a token actually needs, resolved the way the runtime resolves it.
 *
 * Two mechanisms, and the difference is invisible from the outside. The
 * `/api/external/*` routes carry Sanctum's own `ability:` middleware. The
 * `/open/*` routes authenticate through `auth.multi`, which looks the route
 * name up in `config/sanctum-routes.php` and 404s anything absent from it.
 *
 * Returns `null` when no route answers the documented path at all — that is
 * `ApiReferencePathsResolveTest`'s failure to report, not this one's.
 */
function tokenRequirementFor(string $method, string $publicPath): ?array
{
    $normalize = fn (string $uri) => preg_replace('/\{[^}]+\}/', '{p}', $uri);
    $wanted = $normalize(ltrim(preg_replace('#^/api(/|$)#', '/', $publicPath) ?? $publicPath, '/'));

    foreach (Route::getRoutes() as $route) {
        if ($normalize($route->uri()) !== $wanted) {
            continue;
        }

        if (! in_array(strtoupper($method), $route->methods(), true)) {
            continue;
        }

        $middleware = array_filter($route->gatherMiddleware(), 'is_string');

        $explicit = [];
        foreach ($middleware as $layer) {
            if (str_starts_with($layer, 'ability:')) {
                $explicit = array_merge($explicit, explode(',', substr($layer, 8)));
            }
        }

        if ($explicit !== []) {
            return ['mode' => 'all', 'abilities' => $explicit, 'reachable' => true];
        }

        if (in_array('auth.multi', $middleware, true)) {
            $map = config('sanctum-routes.abilities', []);
            $name = $route->getName();

            if (! $name || ! array_key_exists($name, $map)) {
                return ['mode' => 'all', 'abilities' => [], 'reachable' => false];
            }

            return AuthenticateWithJwtOrSanctum::normalizeAbilityRequirement($map[$name])
                + ['reachable' => true];
        }

        return ['mode' => 'all', 'abilities' => [], 'reachable' => true];
    }

    return null;
}

/** Every ability name the description mentions, however the sentence is phrased. */
function abilitiesNamedIn(string $description): array
{
    preg_match_all('/`([a-z][a-z-]+)`|(?<![\w-])([a-z]+-[a-z]+(?:-[a-z]+)?)(?![\w-])/', $description, $matches);

    $known = array_map(fn (AccessTokenAbility $case) => $case->value, AccessTokenAbility::cases());
    $found = array_filter(array_merge($matches[1], $matches[2]));

    return array_values(array_unique(array_intersect($found, $known)));
}

/** The marker the reference uses for "no token can call this". */
function marksSessionOnly(string $description): bool
{
    return str_contains($description, 'Not available to Personal Access Tokens');
}

it('states the scope every token-callable operation actually enforces', function () {
    $wrong = [];

    foreach (bearerOperations() as $operation) {
        $requirement = tokenRequirementFor($operation['method'], $operation['path']);

        if ($requirement === null || ! $requirement['reachable'] || $requirement['abilities'] === []) {
            continue;
        }

        $documented = abilitiesNamedIn($operation['description']);
        $enforced = $requirement['abilities'];

        sort($documented);
        sort($enforced);

        if ($documented !== $enforced) {
            $wrong[] = sprintf(
                '%s %s — documents [%s], enforces [%s]',
                strtoupper($operation['method']),
                $operation['path'],
                implode(', ', $documented) ?: 'nothing',
                implode(', ', $enforced)
            );
        }
    }

    expect($wrong)->toBe([], "The API reference misstates which scope these need:\n  " . implode("\n  ", $wrong));
});

it('warns on every documented operation no token can ever call', function () {
    // These 404 by design, and a 404 reads as a wrong URL. Without the warning
    // the reader has no way to tell the two apart.
    $unmarked = [];

    foreach (bearerOperations() as $operation) {
        $requirement = tokenRequirementFor($operation['method'], $operation['path']);

        if ($requirement === null || $requirement['reachable']) {
            continue;
        }

        if (! marksSessionOnly($operation['description'])) {
            $unmarked[] = strtoupper($operation['method']) . ' ' . $operation['path'];
        }
    }

    expect($unmarked)->toBe(
        [],
        "These are documented as bearer-auth operations but answer 404 to every token:\n  "
        . implode("\n  ", $unmarked)
    );
});

it('does not warn about operations a token can call perfectly well', function () {
    // The inverse mistake, and a worse one: a warning on a working endpoint
    // sends an integrator looking for a session-auth workaround they do not
    // need, which is a longer detour than the missing warning causes.
    $overWarned = [];

    foreach (bearerOperations() as $operation) {
        $requirement = tokenRequirementFor($operation['method'], $operation['path']);

        if ($requirement === null || ! $requirement['reachable']) {
            continue;
        }

        if (marksSessionOnly($operation['description'])) {
            $overWarned[] = strtoupper($operation['method']) . ' ' . $operation['path'];
        }
    }

    expect($overWarned)->toBe([], 'Warned as session-only but reachable with a token: ' . implode(', ', $overWarned));
});

it('never names an ability that gates nothing', function () {
    // `workspace-users-read` and `workspace-users-write` are offered when a
    // token is created and consumed by no policy. The reference named them on
    // seven operations, so the one ability a reader would confidently tick was
    // the one that could not help them.
    $map = config('sanctum-routes.abilities', []);
    $live = [];

    foreach ($map as $requirement) {
        foreach (AuthenticateWithJwtOrSanctum::normalizeAbilityRequirement($requirement)['abilities'] as $ability) {
            $live[$ability] = true;
        }
    }

    foreach (Route::getRoutes() as $route) {
        foreach (array_filter($route->gatherMiddleware(), 'is_string') as $layer) {
            if (str_starts_with($layer, 'ability:')) {
                foreach (explode(',', substr($layer, 8)) as $ability) {
                    $live[$ability] = true;
                }
            }
        }
    }

    $inert = array_values(array_diff(
        array_map(fn (AccessTokenAbility $case) => $case->value, AccessTokenAbility::cases()),
        array_keys($live)
    ));

    $misleading = [];

    foreach (bearerOperations() as $operation) {
        $named = array_intersect(abilitiesNamedIn($operation['description']), $inert);

        if ($named !== []) {
            $misleading[] = sprintf(
                '%s %s names [%s]',
                strtoupper($operation['method']),
                $operation['path'],
                implode(', ', $named)
            );
        }
    }

    expect($misleading)->toBe(
        [],
        "These operations require a scope that no endpoint checks:\n  " . implode("\n  ", $misleading)
    );
});

it('describes what every documented operation does, not only what it costs', function () {
    // `DELETE /open/forms/{id}/submissions/{submission_id}` had exactly one
    // sentence of documentation: "Requires `forms-write`." — which was also
    // untrue. Stripping the false claim left the operation with no description
    // at all, which is how the gap surfaced.
    $bare = [];

    foreach (bearerOperations() as $operation) {
        $prose = trim(preg_replace(
            '/\*\*Not available to Personal Access Tokens\.\*\*.*$|Requires\s+[^.]*\./s',
            '',
            $operation['description']
        ) ?? '');

        // Emptiness is the defect, not brevity: "Delete a form." is a complete
        // description and a character threshold would reject it.
        if (str_word_count($prose) < 2) {
            $bare[] = strtoupper($operation['method']) . ' ' . $operation['path'];
        }
    }

    expect($bare)->toBe([], 'Documented only by their scope requirement: ' . implode(', ', $bare));
});

it('keeps the API Keys page truthful about what each ability grants', function () {
    $page = file_get_contents(base_path('../docs/api-reference/api-keys.mdx'));

    $map = config('sanctum-routes.abilities', []);
    $granting = [];

    foreach ($map as $requirement) {
        foreach (AuthenticateWithJwtOrSanctum::normalizeAbilityRequirement($requirement)['abilities'] as $ability) {
            $granting[$ability] = true;
        }
    }

    // Every ability that actually gates something has a row explaining it.
    $unexplained = array_values(array_filter(
        array_keys($granting),
        fn ($ability) => ! str_contains($page, '`' . $ability . '`')
    ));

    expect($unexplained)->toBe(
        [],
        'The API Keys page never mentions these, which gate real endpoints: ' . implode(', ', $unexplained)
    );

    // The claim that sent people looking for a submissions API that a token
    // cannot reach. Submissions are off the map entirely.
    expect($page)->not->toContain('List forms and submissions');
    expect($page)->not->toContain('Create or modify forms and submissions');

    // And the page has to explain the 404, because nothing else can.
    expect($page)->toContain('404');
    expect($page)->toContain('What tokens cannot do');
});
