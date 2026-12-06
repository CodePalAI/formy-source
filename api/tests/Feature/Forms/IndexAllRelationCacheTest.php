<?php

use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;

/**
 * Phase 1 hardening regression — `FormController::indexAll()` (Zapier
 * `GET /open/forms`) used to iterate the dynamic `$user->workspaces`
 * accessor, which hydrates the relation onto the User instance and trips
 * `User::ownsWorkspace()`'s `relationLoaded('workspaces')` short-circuit
 * on subsequent policy checks. If anything earlier in the request had
 * loaded a *partial* set of workspaces, `ownsWorkspace` could return
 * stale results.
 *
 * The fix iterates via the query method (`$user->workspaces()->get()`),
 * which never populates the relation cache. These tests pin that
 * behavior so a future regression to `$user->workspaces` is caught.
 */
describe('open.forms.index-all relation-cache safety', function () {
    it('returns forms from every workspace the user owns', function () {
        $user = $this->createUser();
        $workspaceA = $this->createUserWorkspace($user);
        $workspaceB = $this->createUserWorkspace($user);

        $formA = $this->createForm($user, $workspaceA, ['title' => 'Form A']);
        $formB = $this->createForm($user, $workspaceB, ['title' => 'Form B']);

        Sanctum::actingAs($user, ['forms-read']);

        $this->getJson(route('open.forms.index-all'))
            ->assertSuccessful()
            ->assertJsonFragment(['id' => $formA->id])
            ->assertJsonFragment(['id' => $formB->id]);
    });

    it('does not leave the workspaces relation hydrated on the actor', function () {
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $this->createForm($user, $workspace);

        Sanctum::actingAs($user, ['forms-read']);

        $this->getJson(route('open.forms.index-all'))->assertSuccessful();

        // Re-fetch the user fresh and assert the controller did not leave a
        // pre-loaded relation behind that policy code could later trust.
        $reloaded = User::find($user->id);
        expect($reloaded->relationLoaded('workspaces'))->toBeFalse();
    });

    it('still authorizes against newly-created workspaces in the same request lifecycle', function () {
        // Simulates the failure mode the fix protects against: the actor
        // touches `$user->workspaces` (or any code path that does), then
        // gains access to a new workspace before the policy check runs.
        // With the buggy collection-iteration approach the new workspace
        // would be invisible because the cached collection is stale; with
        // the query-based traversal the controller sees the live set.
        $user = $this->createUser();
        $workspaceA = $this->createUserWorkspace($user);
        $this->createForm($user, $workspaceA, ['title' => 'A']);

        // Hydrate the cache deliberately, then mutate workspace membership.
        $user->load('workspaces');
        $workspaceB = $this->createUserWorkspace($user);
        $formB = $this->createForm($user, $workspaceB, ['title' => 'B']);

        Sanctum::actingAs($user, ['forms-read']);

        $this->getJson(route('open.forms.index-all'))
            ->assertSuccessful()
            ->assertJsonFragment(['id' => $formB->id]);
    });
});

/**
 * Sentry N+1 regression (issues FORMY-PHP-1N / 1P, `/open/forms`, 2026-08-10).
 *
 * The controller held the workspace but never handed it to the forms it had
 * just loaded, so every form lazy-loaded a private copy: one
 * `select * from workspaces` per form, one cached-attribute memo per form
 * (multiplying every `cache.get`), and — because FormResource's owner and
 * readonly fast paths require `workspace.users` to be loaded — two `exists`
 * queries per form on top. A 25-form page issued ~470 spans.
 *
 * These pin the shape rather than a magic number: query cost must be constant
 * in the number of forms.
 */
describe('open.forms.index-all query cost', function () {
    $recording = null;
    $boundApp = null;

    /** Run the endpoint with $formCount forms and return the queries issued. */
    $measure = function ($test, int $formCount) use (&$recording, &$boundApp): array {
        $user = $test->createUser();
        $workspace = $test->createUserWorkspace($user);
        for ($i = 0; $i < $formCount; $i++) {
            $test->createForm($user, $workspace, ['title' => "Form {$i}"]);
        }

        Sanctum::actingAs($user, ['forms-read']);

        // Bind at most one listener per application instance. Laravel offers no
        // way to detach one, so registering per call would both double-count
        // (every listener appends to the same buffer) and let a stale listener
        // keep writing into an earlier sample. The app instance itself is held
        // (not its object id, which the runtime may recycle once an app is
        // freed) so the comparison can never alias two different containers.
        $app = app();
        if ($boundApp !== $app) {
            $boundApp = $app;
            DB::listen(function ($q) use (&$recording) {
                if ($recording !== null) {
                    $recording[] = $q->sql;
                }
            });
        }

        $recording = [];
        $test->getJson(route('open.forms.index-all'))->assertSuccessful();

        $queries = $recording;
        $recording = null;

        // A silently-unbound listener would return an empty sample from every
        // call, making the comparisons below pass without measuring anything.
        expect($queries)->not->toBeEmpty();

        return $queries;
    };

    it('does not issue one workspace lookup per form', function () use ($measure) {
        $few = $measure($this, 2);
        $many = $measure($this, 8);

        $workspaceLookups = fn (array $qs) => count(array_filter(
            $qs,
            fn ($sql) => str_contains($sql, 'from "workspaces" where "workspaces"."id" =')
        ));

        // Constant, not proportional: 4x the forms must not mean 4x the lookups.
        expect($workspaceLookups($many))->toBe($workspaceLookups($few));
    });

    it('does not issue per-form ownership probes', function () use ($measure) {
        $few = $measure($this, 2);
        $many = $measure($this, 8);

        $existsProbes = fn (array $qs) => count(array_filter(
            $qs,
            fn ($sql) => str_contains($sql, 'select exists')
                && str_contains($sql, 'user_workspace')
        ));

        expect($existsProbes($many))->toBe($existsProbes($few));
    });

    it('keeps total query count constant as forms grow', function () use ($measure) {
        // Prime first: the endpoint issues a handful of once-per-process
        // lookups (e.g. the `morning_connections` table-existence probe, which
        // Laravel's schema builder memoises). Whichever sample runs first would
        // otherwise absorb them and look one query more expensive.
        $measure($this, 1);

        expect(count($measure($this, 8)))->toBe(count($measure($this, 2)));
    });

    it('reports accurate counters despite hydrating them in the list query', function () {
        // The counters are now answered from `withCount()` / `withTotalViews()`
        // aliases instead of per-form lookups. If either alias is dropped the
        // accessors fall back silently — the endpoint keeps 200-ing, it just
        // reports the wrong numbers — so pin the values, not just the cost.
        $user = $this->createUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, ['title' => 'Counted']);

        $form->views()->create([]);
        $form->views()->create([]);
        $form->views()->create([]);
        $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
        $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
        // Partials are never counted as submissions.
        $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_PARTIAL]);

        Sanctum::actingAs($user, ['forms-read']);

        $payload = collect($this->getJson(route('open.forms.index-all'))->assertSuccessful()->json())
            ->firstWhere('id', $form->id);

        expect($payload['views_count'])->toBe(3)
            ->and($payload['submissions_count'])->toBe(2);
    });

    it('does not leak workspace members into the payload', function () {
        // `users` is loaded only to satisfy FormResource's ownership fast path.
        // JsonResource's `parent::toArray()` serialises loaded relations, so
        // without the `makeHidden` guard every member's user record — email
        // included — would ship once per form.
        $owner = $this->createUser();
        $workspace = $this->createUserWorkspace($owner);
        $this->createForm($owner, $workspace);

        $colleague = $this->createUser(['email' => 'colleague@example.com']);
        $workspace->users()->attach($colleague->id, ['role' => User::ROLE_USER]);

        Sanctum::actingAs($owner, ['forms-read']);

        $response = $this->getJson(route('open.forms.index-all'))->assertSuccessful();

        $body = $response->getContent();
        expect($body)->not->toContain('colleague@example.com');

        foreach ($response->json() as $form) {
            expect($form['workspace'] ?? [])->not->toHaveKey('users');
        }
    });
});
