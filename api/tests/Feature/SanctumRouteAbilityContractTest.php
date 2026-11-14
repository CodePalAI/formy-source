<?php

use App\Enums\AccessTokenAbility;
use App\Http\Middleware\AuthenticateWithJwtOrSanctum;
use Illuminate\Support\Facades\Route;
use Laravel\Sanctum\Sanctum;

/**
 * Stage 5.0 — PAT ability containment.
 *
 * `AuthenticateWithJwtOrSanctum` only ever branches on `config('sanctum-routes.abilities')`
 * for requests that authenticated through the Sanctum guard. This file pins the resulting
 * contract:
 *   - the config itself is well-formed (every requirement normalizes to a non-empty,
 *     all-real-`AccessTokenAbility` list, and every mapped route name is still registered);
 *   - a short, deliberately conservative list of high-risk routes stays OFF the map;
 *   - the runtime behavior matches the map (unmapped => 404, wrong ability => 403,
 *     correct ability => success), including explicit `any` (OR) and `all` (AND)
 *     multi-ability requirements, and a malformed/empty requirement fails closed;
 *   - cross-tenant policy checks still run underneath it, and JWT/browser-session
 *     requests are completely unaffected by any of this.
 */
describe('sanctum-routes ability map integrity', function () {
    it('normalizes every route requirement to a non-empty list of real AccessTokenAbility values', function () {
        $abilityMap = config('sanctum-routes.abilities');

        expect($abilityMap)->toBeArray()->not->toBeEmpty();

        $validAbilities = AccessTokenAbility::values();

        foreach ($abilityMap as $routeName => $required) {
            $requirement = AuthenticateWithJwtOrSanctum::normalizeAbilityRequirement($required);

            expect(in_array($requirement['mode'], ['any', 'all'], true))
                ->toBeTrue("Route [{$routeName}] has an invalid requirement mode [{$requirement['mode']}].");

            expect($requirement['abilities'])
                ->not->toBeEmpty("Route [{$routeName}] normalizes to an empty (fail-closed / unsatisfiable) ability list — check its config shape.");

            foreach ($requirement['abilities'] as $ability) {
                expect(in_array($ability, $validAbilities, true))
                    ->toBeTrue("Route [{$routeName}] maps to unknown ability [{$ability}].");
            }
        }
    });

    it('only maps route names that are still registered on the live route collection', function () {
        $abilityMap = config('sanctum-routes.abilities');

        foreach (array_keys($abilityMap) as $routeName) {
            expect(Route::has($routeName))
                ->toBeTrue("Config references route [{$routeName}] which no longer exists.");
        }
    });

    it('keeps explicitly high-risk routes off the PAT ability map', function () {
        $abilityMap = config('sanctum-routes.abilities');

        $mustStayUnmapped = [
            // Submissions — no dedicated scope exists yet, so even the read
            // (index) stays closed.
            'open.forms.submissions.index',
            'open.forms.submissions.update',
            'open.forms.submissions.export',
            'open.forms.submissions.destroy',
            // Permanent data loss.
            'open.forms.destroy',
            'open.forms.force-delete',
            'open.workspaces.delete',
            // Membership mutations + self-removal.
            'open.workspaces.users.add',
            'open.workspaces.users.remove',
            'open.workspaces.users.update-role',
            'open.workspaces.leave',
            'open.workspaces.invites.resend',
            'open.workspaces.invites.cancel',
        ];

        foreach ($mustStayUnmapped as $routeName) {
            expect($abilityMap)->not->toHaveKey($routeName);
        }
    });

    it('maps open.forms.show to an explicit any(forms-read, manage-integrations) requirement', function () {
        $requirement = AuthenticateWithJwtOrSanctum::normalizeAbilityRequirement(
            config('sanctum-routes.abilities')['open.forms.show']
        );

        expect($requirement)->toBe([
            'mode' => 'any',
            'abilities' => [
                AccessTokenAbility::FormsRead->value,
                AccessTokenAbility::ManageIntegrations->value,
            ],
        ]);
    });

    it('keeps open.workspaces.forms.trashed on an explicit all(workspaces-read, forms-read) requirement', function () {
        $requirement = AuthenticateWithJwtOrSanctum::normalizeAbilityRequirement(
            config('sanctum-routes.abilities')['open.workspaces.forms.trashed']
        );

        expect($requirement)->toBe([
            'mode' => 'all',
            'abilities' => [
                AccessTokenAbility::WorkspacesRead->value,
                AccessTokenAbility::FormsRead->value,
            ],
        ]);
    });
});

describe('normalizeAbilityRequirement() shape handling', function () {
    it('normalizes a bare string to a single-ability all() requirement', function () {
        expect(AuthenticateWithJwtOrSanctum::normalizeAbilityRequirement('forms-read'))
            ->toBe(['mode' => 'all', 'abilities' => ['forms-read']]);
    });

    it('normalizes a plain list of strings to an implicit all() requirement', function () {
        expect(AuthenticateWithJwtOrSanctum::normalizeAbilityRequirement(['forms-read', 'forms-write']))
            ->toBe(['mode' => 'all', 'abilities' => ['forms-read', 'forms-write']]);
    });

    it('normalizes explicit any()/all() wrappers to their respective modes', function () {
        expect(AuthenticateWithJwtOrSanctum::normalizeAbilityRequirement(['any' => ['forms-read', 'manage-integrations']]))
            ->toBe(['mode' => 'any', 'abilities' => ['forms-read', 'manage-integrations']]);

        expect(AuthenticateWithJwtOrSanctum::normalizeAbilityRequirement(['all' => ['forms-read', 'forms-write']]))
            ->toBe(['mode' => 'all', 'abilities' => ['forms-read', 'forms-write']]);
    });

    it('fails closed (empty ability list) for every malformed or empty requirement shape', function () {
        $malformed = [
            'empty string' => '',
            'empty array' => [],
            'empty any()' => ['any' => []],
            'empty all()' => ['all' => []],
            'both any() and all() present' => ['any' => ['forms-read'], 'all' => ['forms-write']],
            'unknown wrapper key' => ['sometimes' => ['forms-read']],
            'any() with a non-array value' => ['any' => 'forms-read'],
            'list containing a non-string ability' => ['forms-read', 123],
            'list containing an empty-string ability' => ['forms-read', ''],
            'associative (non-list) array of abilities' => ['a' => 'forms-read', 'b' => 'forms-write'],
            'a plain integer' => 42,
            'null' => null,
            'a boolean' => true,
        ];

        foreach ($malformed as $label => $requirement) {
            $result = AuthenticateWithJwtOrSanctum::normalizeAbilityRequirement($requirement);

            expect($result['abilities'])
                ->toBe([], "Requirement shape [{$label}] should fail closed (empty abilities) but got: " . json_encode($result));
        }
    });
});

describe('sanctum PAT route enforcement', function () {
    it('404s an unmapped route for a Sanctum PAT even with every ability', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);

        // The wildcard ability is Sanctum's "can do anything" token; even that
        // cannot reach a route absent from the map.
        Sanctum::actingAs($user, ['*']);

        $this->deleteJson(route('open.forms.destroy', $form))
            ->assertNotFound();
    });

    it('a read-only token cannot reach a high-risk unmapped route', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);

        Sanctum::actingAs($user, ['forms-read', 'forms-write']);

        $this->deleteJson(route('open.forms.destroy', $form))
            ->assertNotFound();

        $this->deleteJson(route('open.workspaces.delete', $workspace))
            ->assertNotFound();
    });

    it('403s a mapped route when the token is missing the required ability', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);

        Sanctum::actingAs($user, ['forms-read']);

        $this->putJson(route('open.forms.update', $form), ['title' => 'renamed'])
            ->assertForbidden();
    });

    it('succeeds on a mapped route when the token carries the required ability', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);

        Sanctum::actingAs($user, ['forms-write']);

        $this->putJson(route('open.forms.update', $form), (new \App\Http\Resources\FormResource($form))->toArray(request()), [
            'If-Match' => $form->definitionEtag(),
        ])
            ->assertSuccessful();
    });

    it('conceals cross-tenant resources under a correctly scoped token', function () {
        $owner = $this->createUser();
        $ownerWorkspace = $this->createUserWorkspace($owner);
        $form = $this->createForm($owner, $ownerWorkspace);

        $intruder = $this->createUser();
        // Correct ability, but the intruder does not own this form/workspace.
        Sanctum::actingAs($intruder, ['forms-write']);

        $this->putJson(route('open.forms.update', $form), (new \App\Http\Resources\FormResource($form))->toArray(request()))
            ->assertNotFound();
    });

    it('403s a correctly scoped token when its user has an insufficient same-tenant role', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->createForm($owner, $workspace);

        $readonly = $this->createUser();
        $workspace->users()->attach($readonly, ['role' => 'readonly']);
        Sanctum::actingAs($readonly, ['forms-write']);

        $this->putJson(
            route('open.forms.update', $form),
            (new \App\Http\Resources\FormResource($form))->toArray(request())
        )->assertForbidden();
    });

    it('gates manage-integrations routes on the manage-integrations ability', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);

        Sanctum::actingAs($user, ['forms-write']);
        $this->getJson(route('open.forms.integrations.index', $form))
            ->assertForbidden();

        Sanctum::actingAs($user, ['manage-integrations']);
        $this->getJson(route('open.forms.integrations.index', $form))
            ->assertSuccessful();
    });

    it('requires BOTH mapped abilities for a route gated by two policy checks', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $this->createForm($user, $workspace);

        // Only one of the two abilities `open.workspaces.forms.trashed` requires.
        Sanctum::actingAs($user, ['workspaces-read']);
        $this->getJson(route('open.workspaces.forms.trashed', $workspace))
            ->assertForbidden();

        Sanctum::actingAs($user, ['forms-read']);
        $this->getJson(route('open.workspaces.forms.trashed', $workspace))
            ->assertForbidden();

        // Both abilities present => success.
        Sanctum::actingAs($user, ['workspaces-read', 'forms-read']);
        $this->getJson(route('open.workspaces.forms.trashed', $workspace))
            ->assertSuccessful();
    });

    it('accepts EITHER mapped ability for open.forms.show (least-privilege integration workflow)', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);

        // A token minted purely to manage an integration (no forms-read) must
        // still be able to look up the form it integrates with.
        Sanctum::actingAs($user, ['manage-integrations']);
        $this->getJson(route('open.forms.show', $form))
            ->assertSuccessful();

        // The original forms-read path keeps working too.
        Sanctum::actingAs($user, ['forms-read']);
        $this->getJson(route('open.forms.show', $form))
            ->assertSuccessful();

        // Carrying neither of the two abilities still 403s.
        Sanctum::actingAs($user, ['forms-write']);
        $this->getJson(route('open.forms.show', $form))
            ->assertForbidden();
    });

    it('fails closed at runtime when a mapped route has a malformed ability requirement', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);

        // Simulate a config typo/bug on an otherwise-mapped, existing route:
        // an unrecognized wrapper key normalizes to an empty ability list,
        // which must deny — never silently allow — even a wildcard token.
        // NB: route names contain literal dots (`open.forms.show`), so we
        // must replace the whole `abilities` array rather than use
        // `config(['sanctum-routes.abilities.open.forms.show' => ...])`,
        // which Laravel would (mis)interpret as nested dot-notation keys.
        config([
            'sanctum-routes.abilities' => array_merge(
                config('sanctum-routes.abilities'),
                ['open.forms.show' => ['sometimes' => ['forms-read']]]
            ),
        ]);

        Sanctum::actingAs($user, ['*']);
        $this->getJson(route('open.forms.show', $form))
            ->assertForbidden();
    });

    it('leaves JWT/browser-session behavior completely unaffected by the ability map', function () {
        // JWT auth (session-backed in tests) never consults sanctum-routes.php,
        // so it can reach a route intentionally kept off the PAT map.
        $user = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);

        $this->getJson(route('open.forms.submissions.index', $form))
            ->assertSuccessful();

        $this->deleteJson(route('open.forms.destroy', $form), ['expected_revision' => $form->definition_revision])
            ->assertSuccessful();
    });

    it('keeps JWT cross-tenant policy denials as forbidden rather than applying PAT concealment', function () {
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->createForm($owner, $workspace);

        $intruder = $this->createUser();
        $this->actingAsUser($intruder);

        $this->getJson(route('open.forms.show', $form))
            ->assertForbidden();
    });
});
