<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Auth\AuthenticationException;
use Laravel\Sanctum\Exceptions\MissingAbilityException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class AuthenticateWithJwtOrSanctum
{
    /**
     * Handle an incoming request by authenticating via JWT or Sanctum.
     */
    public function handle(Request $request, Closure $next)
    {
        // Local actor mode: routes that explicitly opt into resolve.actor may bypass
        // JWT/Sanctum checks and rely on actor resolution middleware.
        if ($this->shouldBypassForResolvedActor($request)) {
            return $next($request);
        }

        // 1. Attempt authentication via the default 'api' guard (JWT)
        if (Auth::guard('api')->check()) {
            Auth::shouldUse('api');
            return $next($request);
        }

        // 2. Fallback to Sanctum guard
        if (Auth::guard('sanctum')->check()) {
            $user = Auth::guard('sanctum')->user();

            Auth::setUser($user);

            // Fail-closed: a route must be explicitly mapped to a required
            // ability (or set of abilities) in config/sanctum-routes.php.
            // Anything absent from the map is treated as if it doesn't
            // exist, so a token can't even detect the route.
            $routeName = $request->route()?->getName();
            $abilityMap = config('sanctum-routes.abilities', []);

            if (! $routeName || ! array_key_exists($routeName, $abilityMap)) {
                throw new NotFoundHttpException();
            }

            $requirement = static::normalizeAbilityRequirement($abilityMap[$routeName]);

            // A malformed or empty requirement can never be satisfied — it is
            // a config bug, not an implicit allow. Fail closed rather than
            // silently granting access.
            if ($requirement['abilities'] === []) {
                throw new MissingAbilityException([]);
            }

            if ($requirement['mode'] === 'any') {
                $satisfied = false;
                foreach ($requirement['abilities'] as $ability) {
                    if ($user->tokenCan($ability)) {
                        $satisfied = true;
                        break;
                    }
                }

                if (! $satisfied) {
                    // Consistent 403 via Sanctum's own exception, matching
                    // Sanctum's own `CheckForAnyAbility` middleware behavior.
                    throw new MissingAbilityException($requirement['abilities']);
                }
            } else {
                foreach ($requirement['abilities'] as $ability) {
                    if (! $user->tokenCan($ability)) {
                        // Consistent 403 via Sanctum's own exception, matching
                        // the `ability`/`abilities` route middleware used on
                        // the direct `auth:sanctum` routes.
                        throw new MissingAbilityException($ability);
                    }
                }
            }

            return $next($request);
        }

        // 3. Neither guard could authenticate
        throw new AuthenticationException();
    }

    private function shouldBypassForResolvedActor(Request $request): bool
    {
        if (config('formy.actor_provider') !== 'local') {
            return false;
        }

        $route = $request->route();
        if (!$route) {
            return false;
        }

        return in_array('resolve.actor', $route->gatherMiddleware(), true);
    }

    /**
     * Normalize a `config('sanctum-routes.abilities')` entry into an explicit
     * `{mode, abilities}` shape.
     *
     * Supported shapes (all other shapes fail closed — see below):
     *   - `'forms-read'`                              -> all(forms-read)
     *   - `['workspaces-read', 'forms-read']`          -> all(workspaces-read, forms-read)
     *   - `['all' => ['workspaces-read', 'forms-read']]` -> all(...) (explicit form of the above)
     *   - `['any' => ['forms-read', 'manage-integrations']]` -> any(...)
     *
     * Public + static so `SanctumRouteAbilityContractTest` can validate the
     * whole config through the exact same normalization the middleware uses,
     * instead of re-implementing (and potentially drifting from) this logic.
     *
     * Fails closed: anything that doesn't cleanly match one of the shapes
     * above (empty arrays, non-string entries, an `any`/`all` key paired with
     * a non-list value, both keys present, unknown keys, wrong types, etc.)
     * normalizes to `['mode' => 'all', 'abilities' => []]`, which the caller
     * must treat as unsatisfiable rather than vacuously true.
     *
     * @return array{mode: string, abilities: array<int, string>}
     */
    public static function normalizeAbilityRequirement(mixed $requirement): array
    {
        if (is_string($requirement)) {
            return $requirement === ''
                ? ['mode' => 'all', 'abilities' => []]
                : ['mode' => 'all', 'abilities' => [$requirement]];
        }

        if (! is_array($requirement)) {
            return ['mode' => 'all', 'abilities' => []];
        }

        $keys = array_keys($requirement);

        // Explicit ['any' => [...]] / ['all' => [...]] shape.
        if ($keys === ['any'] || $keys === ['all']) {
            $mode = $keys[0];

            return ['mode' => $mode, 'abilities' => static::abilityList($requirement[$mode])];
        }

        // Anything else that still looks like an any/all wrapper (both keys
        // present, unknown keys, etc.) is malformed — fail closed.
        if (array_key_exists('any', $requirement) || array_key_exists('all', $requirement)) {
            return ['mode' => 'all', 'abilities' => []];
        }

        // Plain list of ability strings => implicit AND (backward compatible
        // with the original single-array-of-abilities shape).
        return ['mode' => 'all', 'abilities' => static::abilityList($requirement)];
    }

    /**
     * Validate that `$value` is a non-empty list of non-empty ability
     * strings; otherwise return an empty array so the caller fails closed.
     */
    private static function abilityList(mixed $value): array
    {
        if (! is_array($value) || $value === [] || ! array_is_list($value)) {
            return [];
        }

        foreach ($value as $ability) {
            if (! is_string($ability) || $ability === '') {
                return [];
            }
        }

        return $value;
    }
}
