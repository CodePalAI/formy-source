<?php

use App\Models\Forms\Form;
use App\Models\User;
use Illuminate\Support\Facades\Route;

/**
 * Phase 5d — trash (soft-deleted forms) surface.
 *
 * Locked contract:
 *   - GET  /open/workspaces/{workspace}/forms/trashed (open.workspaces.forms.trashed)
 *   - POST /open/forms/{slug}/restore                  (open.forms.restore)
 *   - DELETE /open/forms/{slug}/force                  (open.forms.force-delete)
 *
 * List is scoped to the current actor's creator_id (not admin-global). Restore
 * + force-delete go through `FormPolicy@restore|forceDelete` which rejects
 * non-owners via `canPerformWriteOperation`.
 */
beforeEach(function () {
    // Trash list + restore + force-delete routes are present on both the MVP
    // and full route surfaces. We pin the local actor provider so the seeded
    // `local@formy.test` user is the one resolved on every request.
    config([
        'formy.actor_provider' => 'local',
        'formy.local_actor.email' => 'local@formy.test',
    ]);
});

function trashActor(): User
{
    $email = config('formy.local_actor.email', 'local@formy.test');
    $user = User::firstWhere('email', $email) ?? User::factory()->create(['email' => $email]);
    \Laravel\Sanctum\Sanctum::actingAs($user);
    return $user;
}

it('registers the three trash routes on the mvp surface', function () {
    expect(Route::has('open.workspaces.forms.trashed'))->toBeTrue();
    expect(Route::has('open.forms.restore'))->toBeTrue();
    expect(Route::has('open.forms.force-delete'))->toBeTrue();

    $list = Route::getRoutes()->getByName('open.workspaces.forms.trashed');
    expect($list->methods())->toContain('GET');
    expect($list->gatherMiddleware())->toContain('resolve.actor');

    $restore = Route::getRoutes()->getByName('open.forms.restore');
    expect($restore->methods())->toContain('POST');

    $force = Route::getRoutes()->getByName('open.forms.force-delete');
    expect($force->methods())->toContain('DELETE');
});

it('lists only soft-deleted forms scoped to the current creator', function () {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);

    // Mixture of states.
    $alive = $this->createForm($user, $workspace, ['title' => 'חי']);
    $trashed = $this->createForm($user, $workspace, ['title' => 'מחוק']);
    $trashed->delete();

    // Another user in the same workspace, trashed form — must NOT leak.
    $other = User::factory()->create();
    $workspace->users()->syncWithoutDetaching([$other->id => ['role' => 'user']]);
    $otherForm = $this->createForm($other, $workspace, ['title' => 'של אחר']);
    $otherForm->delete();

    $response = $this->getJson(route('open.workspaces.forms.trashed', ['workspace' => $workspace->id]))
        ->assertSuccessful();

    $titles = collect($response->json('data'))->pluck('title')->all();
    expect($titles)->toContain('מחוק');
    expect($titles)->not->toContain('חי');
    expect($titles)->not->toContain('של אחר');
});

it('restores a soft-deleted form owned by the actor', function () {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'לשחזור']);
    $form->delete();
    expect($form->fresh()->deleted_at)->not->toBeNull();

    $response = $this->postJson(route('open.forms.restore', ['slug' => $form->slug]), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful();

    // Resource may be wrapped in `data` or returned flat — assert the title
    // appears in either shape.
    $payload = $response->json();
    $title = $payload['data']['title'] ?? $payload['title'] ?? null;
    expect($title)->toBe('לשחזור');

    expect($form->fresh()->deleted_at)->toBeNull();
});

it('permanently deletes a soft-deleted form owned by the actor', function () {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'למחיקה לצמיתות']);
    $form->delete();

    $this->deleteJson(route('open.forms.force-delete', ['slug' => $form->slug]), ['expected_revision' => $form->definition_revision])
        ->assertNoContent();

    expect(Form::withTrashed()->find($form->id))->toBeNull();
});

it('refuses to restore a form the actor does not own', function () {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);

    // Form owned by a different user in a different workspace — actor has
    // no `ownsForm` access so `canPerformWriteOperation` rejects.
    $other = User::factory()->create();
    $otherWorkspace = $this->createUserWorkspace($other);
    $form = $this->createForm($other, $otherWorkspace, ['title' => 'לא שלי']);
    $form->delete();

    $this->postJson(route('open.forms.restore', ['slug' => $form->slug]))
        ->assertForbidden();

    expect($form->fresh()->deleted_at)->not->toBeNull();
});

it('refuses to force-delete a form the actor does not own', function () {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);

    $other = User::factory()->create();
    $otherWorkspace = $this->createUserWorkspace($other);
    $form = $this->createForm($other, $otherWorkspace, ['title' => 'כח']);
    $form->delete();

    $this->deleteJson(route('open.forms.force-delete', ['slug' => $form->slug]))
        ->assertForbidden();

    expect(Form::withTrashed()->find($form->id))->not->toBeNull();
});

it('exposes deleted_at and derived temporal fields on the trash list', function () {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'עם תאריך']);
    $form->delete();

    $response = $this->getJson(route('open.workspaces.forms.trashed', ['workspace' => $workspace->id]))
        ->assertSuccessful();

    $row = collect($response->json('data'))->firstWhere('title', 'עם תאריך');
    expect($row)->not->toBeNull();
    expect($row['deleted_at'])->not->toBeNull();
    expect($row)->toHaveKey('deleted_at_human');
    expect($row)->toHaveKey('days_in_trash');
    expect($row['days_in_trash'])->toBe(0);
});

it('filters the trash list by title search', function () {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);
    foreach (['חשבונית מס', 'טופס יצירת קשר', 'חשבונית זיכוי'] as $title) {
        $this->createForm($user, $workspace, ['title' => $title])->delete();
    }

    $response = $this->getJson(route('open.workspaces.forms.trashed', ['workspace' => $workspace->id, 'search' => 'חשבונית']))
        ->assertSuccessful();

    $titles = collect($response->json('data'))->pluck('title')->all();
    expect($titles)->toContain('חשבונית מס');
    expect($titles)->toContain('חשבונית זיכוי');
    expect($titles)->not->toContain('טופס יצירת קשר');
});

/**
 * The same search box also matches tags, which are `jsonb` on PostgreSQL.
 * Matching that column with LIKE without casting it to text is an undefined
 * operator there (SQLSTATE 42883), not a miss. See Form::tagsTextExpression().
 */
it('filters the trash list by tag search', function () {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'עם תגית', 'tags' => ['הנהלת חשבונות']])->delete();
    $this->createForm($user, $workspace, ['title' => 'בלי תגית', 'tags' => []])->delete();

    $response = $this->getJson(route('open.workspaces.forms.trashed', ['workspace' => $workspace->id, 'search' => 'הנהלת']))
        ->assertSuccessful();

    $titles = collect($response->json('data'))->pluck('title')->all();
    expect($titles)->toContain('עם תגית');
    expect($titles)->not->toContain('בלי תגית');
});

/**
 * PostgreSQL's `LIKE` is case-sensitive; SQLite's is not, so the searches above
 * pass on this suite's driver either way -- and they use Hebrew, which has no
 * case at all. An English title is what exposes the difference.
 * See Form::caseInsensitiveLikeOperator().
 */
it('matches trashed titles and tags regardless of case', function () {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'Contact Form'])->delete();
    $this->createForm($user, $workspace, ['title' => 'Tagged', 'tags' => ['Finance']])->delete();
    $this->createForm($user, $workspace, ['title' => 'Unrelated', 'tags' => []])->delete();

    $byTitle = $this->getJson(route('open.workspaces.forms.trashed', ['workspace' => $workspace->id, 'search' => 'contact']))
        ->assertSuccessful();
    expect(collect($byTitle->json('data'))->pluck('title')->all())->toBe(['Contact Form']);

    $byTag = $this->getJson(route('open.workspaces.forms.trashed', ['workspace' => $workspace->id, 'search' => 'finance']))
        ->assertSuccessful();
    expect(collect($byTag->json('data'))->pluck('title')->all())->toBe(['Tagged']);
});

/**
 * The wildcards in a user's own term must stay literal. This previously escaped
 * with a backslash and declared no ESCAPE clause, which meant two different
 * things on two drivers: PostgreSQL takes backslash as the default LIKE escape,
 * SQLite has no default at all, so `\%` matched a literal backslash there and
 * the `%` still ran wild. Both now use an explicit `|`.
 */
it('treats LIKE wildcards in a trash search term as literal text', function () {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['title' => 'Discount 50% off'])->delete();
    $this->createForm($user, $workspace, ['title' => 'Plain title'])->delete();

    $response = $this->getJson(route('open.workspaces.forms.trashed', ['workspace' => $workspace->id, 'search' => '50%']))
        ->assertSuccessful();

    // A term of "50%" must not degenerate into "matches everything".
    expect(collect($response->json('data'))->pluck('title')->all())->toBe(['Discount 50% off']);
});

it('sorts the trash list by name when requested', function () {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);
    foreach (['גמא', 'אלפא', 'בטא'] as $title) {
        $this->createForm($user, $workspace, ['title' => $title])->delete();
    }

    $response = $this->getJson(route('open.workspaces.forms.trashed', ['workspace' => $workspace->id, 'sort' => 'name']))
        ->assertSuccessful();

    $titles = collect($response->json('data'))->pluck('title')->all();
    expect($titles)->toBe(['אלפא', 'בטא', 'גמא']);
});

it('registers the bulk trash routes', function () {
    expect(Route::has('open.workspaces.forms.trashed.restore-bulk'))->toBeTrue();
    expect(Route::has('open.workspaces.forms.trashed.force-delete-bulk'))->toBeTrue();

    $restore = Route::getRoutes()->getByName('open.workspaces.forms.trashed.restore-bulk');
    expect($restore->methods())->toContain('POST');
    $force = Route::getRoutes()->getByName('open.workspaces.forms.trashed.force-delete-bulk');
    expect($force->methods())->toContain('POST');
});

it('bulk-restores the provided slugs and skips non-owned forms', function () {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);
    $a = $this->createForm($user, $workspace, ['title' => 'א']);
    $b = $this->createForm($user, $workspace, ['title' => 'ב']);
    $a->delete();
    $b->delete();

    // Foreign trashed form whose slug is also passed — must be skipped.
    $other = User::factory()->create();
    $otherWorkspace = $this->createUserWorkspace($other);
    $foreign = $this->createForm($other, $otherWorkspace, ['title' => 'זר']);
    $foreign->delete();

    $response = $this->postJson(
        route('open.workspaces.forms.trashed.restore-bulk', ['workspace' => $workspace->id]),
        ['slugs' => [$a->slug, $b->slug, $foreign->slug], 'expected_revisions' => [$a->id => $a->definition_revision, $b->id => $b->definition_revision]]
    )->assertSuccessful();

    expect($response->json('restored'))->toBe(2);
    expect($response->json('skipped'))->toBe(1);
    expect($a->fresh()->deleted_at)->toBeNull();
    expect($b->fresh()->deleted_at)->toBeNull();
    expect($foreign->fresh()->deleted_at)->not->toBeNull();
});

it('bulk-restores the entire trash with the all sentinel', function () {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);
    $a = $this->createForm($user, $workspace, ['title' => 'א']);
    $b = $this->createForm($user, $workspace, ['title' => 'ב']);
    $a->delete();
    $b->delete();

    $reviewed = $this->getJson(route('open.workspaces.forms.trashed', ['workspace' => $workspace->id, 'selection' => true]))
        ->assertOk()->json('expected_revisions');
    $response = $this->postJson(
        route('open.workspaces.forms.trashed.restore-bulk', ['workspace' => $workspace->id]),
        ['slugs' => 'all', 'expected_revisions' => $reviewed]
    )->assertSuccessful();

    expect($response->json('restored'))->toBe(2);
    expect($workspace->forms()->onlyTrashed()->count())->toBe(0);
});

it('empties the trash with the all sentinel on bulk force-delete', function () {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);
    $a = $this->createForm($user, $workspace, ['title' => 'א']);
    $b = $this->createForm($user, $workspace, ['title' => 'ב']);
    $a->delete();
    $b->delete();

    $reviewed = $this->getJson(route('open.workspaces.forms.trashed', ['workspace' => $workspace->id, 'selection' => true]))
        ->assertOk()->json('expected_revisions');
    $response = $this->postJson(
        route('open.workspaces.forms.trashed.force-delete-bulk', ['workspace' => $workspace->id]),
        ['slugs' => 'all', 'expected_revisions' => $reviewed]
    )->assertSuccessful();

    expect($response->json('deleted'))->toBe(2);
    expect(Form::withTrashed()->find($a->id))->toBeNull();
    expect(Form::withTrashed()->find($b->id))->toBeNull();
});

it('skips non-owned forms on bulk force-delete', function () {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);

    $other = User::factory()->create();
    $otherWorkspace = $this->createUserWorkspace($other);
    $foreign = $this->createForm($other, $otherWorkspace, ['title' => 'זר']);
    $foreign->delete();

    $response = $this->postJson(
        route('open.workspaces.forms.trashed.force-delete-bulk', ['workspace' => $workspace->id]),
        ['slugs' => [$foreign->slug], 'expected_revisions' => []]
    )->assertSuccessful();

    expect($response->json('deleted'))->toBe(0);
    expect(Form::withTrashed()->find($foreign->id))->not->toBeNull();
});

it('pages a bulk-trashed set without repeating or dropping a form', function (string $sort, string $direction) {
    $user = trashActor();
    $workspace = $this->createUserWorkspace($user);

    // One bulk trash: thirty forms, one `deleted_at` second, one title. Postgres
    // returns tied rows in a different order per page query, so only a unique
    // last key keeps page 2 from repeating page 1.
    $deletedAt = now()->subHour()->startOfSecond();
    $ids = collect(range(1, 30))->map(function () use ($user, $workspace, $deletedAt) {
        $form = $this->createForm($user, $workspace, ['title' => 'טופס חדש']);
        $form->delete();
        \Illuminate\Support\Facades\DB::table('forms')->where('id', $form->id)->update(['deleted_at' => $deletedAt]);

        return $form->id;
    });

    $pages = collect([1, 2])->flatMap(fn (int $page) => $this->getJson(route('open.workspaces.forms.trashed', [
        'workspace' => $workspace->id,
        'sort' => $sort,
        'page' => $page,
    ]))->assertSuccessful()->json('data'));
    $listed = $pages->pluck('id')->all();

    expect($listed)->toHaveCount(30)
        ->and($listed)->toBe($direction === 'desc' ? $ids->sortDesc()->values()->all() : $ids->sort()->values()->all());
})->with([
    'recent' => ['recent', 'desc'],
    'oldest' => ['oldest', 'asc'],
    'name' => ['name', 'asc'],
]);
