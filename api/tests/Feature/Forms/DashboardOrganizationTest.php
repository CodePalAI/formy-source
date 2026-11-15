<?php

use App\Models\Folder;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use Laravel\Sanctum\Sanctum;

/**
 * Dashboard redesign — backend coverage for the new organisation + insight
 * surfaces wired into `/home`:
 *   - favourites (pin toggle + favourite filter + pinned-first ordering)
 *   - folders (CRUD + `folder_id` filter + workspace scoping)
 *   - tag filter
 *   - bulk actions (trash / publish / draft / pin / move / tag)
 *   - the per-card 7-day submission sparkline (`trend`)
 *   - the workspace recent-activity feed
 *
 * Runs under the deterministic local actor like the sibling
 * `DashboardListFilterTest`, so `resolve.actor` resolves a real owner.
 */
beforeEach(function () {
    config([
        'formy.actor_provider' => 'local',
        'formy.local_actor.email' => 'local@formy.test',
    ]);
});

function dashboardOrgActor(): User
{
    $email = config('formy.local_actor.email', 'local@formy.test');
    $user = User::firstWhere('email', $email) ?? User::factory()->create(['email' => $email]);
    Sanctum::actingAs($user);

    return $user;
}

function completedSubmission($form, ?\Carbon\Carbon $when = null): FormSubmission
{
    $sub = $form->submissions()->make([
        'data' => ['x' => 'y'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    if ($when !== null) {
        $sub->forceFill(['created_at' => $when]);
    }
    $sub->saveQuietly();

    return $sub;
}

it('keeps workspace trends and tags complete under filters and pagination', function () {
    $user = dashboardOrgActor();
    $workspace = $this->createUserWorkspace($user);
    $folder = Folder::create(['workspace_id' => $workspace->id, 'name' => 'Feedback']);
    $alpha = $this->createForm($user, $workspace, [
        'title' => 'Alpha',
        'visibility' => 'public',
        'folder_id' => $folder->id,
        'pinned_at' => now(),
        'tags' => ['feedback', 'shared'],
    ]);
    $bravo = $this->createForm($user, $workspace, [
        'title' => 'Bravo', 'visibility' => 'draft', 'tags' => ['leads', 'shared'],
    ]);
    completedSubmission($alpha, now()->subDays(6)->startOfDay()->setTime(12, 0));
    completedSubmission($alpha, now()->subDays(3));
    completedSubmission($bravo);
    completedSubmission($bravo);
    completedSubmission($alpha, now()->subDays(7));
    completedSubmission($alpha, now()->addDays(1));
    $alpha->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_PARTIAL]);

    $trashed = $this->createForm($user, $workspace, ['tags' => ['trashed']]);
    completedSubmission($trashed);
    $trashed->delete();
    $otherWorkspace = $this->createUserWorkspace($user);
    $foreign = $this->createForm($user, $otherWorkspace, ['tags' => ['foreign']]);
    completedSubmission($foreign);

    $dates = array_map(fn ($offset) => now()->subDays(6 - $offset)->toDateString(), range(0, 6));
    foreach ([
        ['per_page' => 1],
        ['per_page' => 1, 'page' => 2],
        ['search' => 'Alpha'],
        ['search' => 'no matching form'],
        ['status' => 'draft'],
        ['folder_id' => $folder->id],
        ['tag' => 'feedback'],
        ['favorite' => 1],
    ] as $filters) {
        $response = $this->getJson(route('open.workspaces.forms.index', [
            'workspace' => $workspace->id, ...$filters,
        ]))->assertSuccessful();

        expect($response->json('stats.trend'))->toBe([1, 0, 0, 1, 0, 0, 2]);
        expect($response->json('stats.trend_dates'))->toBe($dates);
        expect($response->json('stats.forms'))->toBe(2);
        expect($response->json('tags'))->toEqualCanonicalizing(['feedback', 'shared', 'leads']);
        expect($response->json('data'))->toHaveCount(($filters['search'] ?? '') === 'no matching form' ? 0 : 1);
        foreach ($response->json('data') as $form) {
            expect($form['trend'])->toBe($form['id'] === $alpha->id
                ? [1, 0, 0, 1, 0, 0, 0]
                : [0, 0, 0, 0, 0, 0, 2]);
        }
    }
});

it('returns an explicit empty seven-day series and tags for a new workspace', function () {
    $user = dashboardOrgActor();
    $workspace = $this->createUserWorkspace($user);
    $response = $this->getJson(route('open.workspaces.forms.index', $workspace->id))
        ->assertSuccessful();

    expect($response->json('stats.trend'))->toBe(array_fill(0, 7, 0));
    expect($response->json('stats.trend_dates'))->toHaveCount(7);
    expect($response->json('tags'))->toBe([]);
});

it('breaks response-count ties deterministically across pages', function () {
    $user = dashboardOrgActor();
    $workspace = $this->createUserWorkspace($user);
    $first = $this->createForm($user, $workspace);
    $second = $this->createForm($user, $workspace);

    foreach ([1 => $second->id, 2 => $first->id] as $page => $expected) {
        $this->getJson(route('open.workspaces.forms.index', [
            'workspace' => $workspace->id, 'per_page' => 1, 'page' => $page, 'sort' => 'submissions',
        ]))->assertSuccessful()->assertJsonPath('data.0.id', $expected);
    }
});

// --- Favourites ----------------------------------------------------------

it('toggles a form pin and surfaces pinned forms first', function () {
    $user = dashboardOrgActor();
    $workspace = $this->createUserWorkspace($user);

    $a = $this->createForm($user, $workspace, ['title' => 'Alpha']);
    $b = $this->createForm($user, $workspace, ['title' => 'Bravo']);

    // Pin Bravo.
    $this->patchJson(route('open.forms.pin', $b->id))
        ->assertSuccessful()
        ->assertJsonPath('id', $b->id);

    expect($b->fresh()->pinned_at)->not->toBeNull();

    // Pinned form leads the list regardless of the recent-update ordering.
    $list = $this->getJson(route('open.workspaces.forms.index', $workspace->id))
        ->assertSuccessful();
    expect($list->json('data.0.id'))->toBe($b->id);

    // Toggle off.
    $this->patchJson(route('open.forms.pin', $b->id))->assertSuccessful();
    expect($b->fresh()->pinned_at)->toBeNull();
});

it('filters to favourites only', function () {
    $user = dashboardOrgActor();
    $workspace = $this->createUserWorkspace($user);

    $a = $this->createForm($user, $workspace, ['title' => 'Alpha']);
    $b = $this->createForm($user, $workspace, ['title' => 'Bravo']);
    $this->patchJson(route('open.forms.pin', $a->id))->assertSuccessful();

    $res = $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'favorite' => 1,
    ]))->assertSuccessful();

    expect($res->json('data'))->toHaveCount(1);
    expect($res->json('data.0.id'))->toBe($a->id);
});

// --- Folders -------------------------------------------------------------

it('creates, lists, updates and deletes folders', function () {
    $user = dashboardOrgActor();
    $workspace = $this->createUserWorkspace($user);

    $created = $this->postJson(route('open.workspaces.folders.store', $workspace->id), [
        'name' => 'Onboarding',
        'color' => 'amber',
    ])->assertCreated();
    $folderId = $created->json('id');
    expect($created->json('name'))->toBe('Onboarding');
    expect($created->json('color'))->toBe('amber');

    $this->getJson(route('open.workspaces.folders.index', $workspace->id))
        ->assertSuccessful()
        ->assertJsonPath('0.id', $folderId);

    $this->putJson(route('open.workspaces.folders.update', [$workspace->id, $folderId]), [
        'name' => 'Renamed',
    ])->assertSuccessful()->assertJsonPath('name', 'Renamed');

    $this->deleteJson(route('open.workspaces.folders.destroy', [$workspace->id, $folderId]))
        ->assertSuccessful();

    expect(Folder::find($folderId))->toBeNull();
});

it('filters the list by folder and nulls folder_id when a folder is deleted', function () {
    $user = dashboardOrgActor();
    $workspace = $this->createUserWorkspace($user);
    $folder = $workspace->folders()->create(['name' => 'Group', 'color' => 'brand', 'position' => 1]);

    $inside = $this->createForm($user, $workspace, ['title' => 'Inside', 'folder_id' => $folder->id]);
    $this->createForm($user, $workspace, ['title' => 'Outside']);

    $res = $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'folder_id' => $folder->id,
    ]))->assertSuccessful();
    expect($res->json('data'))->toHaveCount(1);
    expect($res->json('data.0.id'))->toBe($inside->id);

    // Folders ship in the list payload with a live count.
    expect($res->json('folders.0.forms_count'))->toBe(1);

    $folder->delete();
    expect($inside->fresh()->folder_id)->toBeNull();
});

it('rejects reading another workspace folder', function () {
    $user = dashboardOrgActor();
    $mine = $this->createUserWorkspace($user);
    $other = $this->createUserWorkspace($this->createUser());
    $foreign = $other->folders()->create(['name' => 'Foreign', 'color' => 'brand', 'position' => 1]);

    $this->putJson(route('open.workspaces.folders.update', [$mine->id, $foreign->id]), [
        'name' => 'Hijack',
    ])->assertNotFound();
});

// --- Tag filter ----------------------------------------------------------

it('filters the list by tag', function () {
    $user = dashboardOrgActor();
    $workspace = $this->createUserWorkspace($user);

    $tagged = $this->createForm($user, $workspace, ['title' => 'Tagged', 'tags' => ['hr', 'q3']]);
    $this->createForm($user, $workspace, ['title' => 'Untagged', 'tags' => ['ops']]);

    $res = $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'tag' => 'hr',
    ]))->assertSuccessful();

    expect($res->json('data'))->toHaveCount(1);
    expect($res->json('data.0.id'))->toBe($tagged->id);
});

// --- Bulk actions --------------------------------------------------------

it('bulk trashes only forms in the workspace', function () {
    $user = dashboardOrgActor();
    $workspace = $this->createUserWorkspace($user);
    $a = $this->createForm($user, $workspace, ['title' => 'A']);
    $b = $this->createForm($user, $workspace, ['title' => 'B']);

    $foreignWs = $this->createUserWorkspace($this->createUser());
    $foreign = $this->createForm($foreignWs->users()->first(), $foreignWs, ['title' => 'Foreign']);

    $res = $this->postJson(route('open.forms.bulk', $workspace->id), [
        'action' => 'trash',
        'ids' => [$a->id, $b->id, $foreign->id],
        'expected_revisions' => [$a->id => $a->definition_revision, $b->id => $b->definition_revision],
    ])->assertSuccessful();

    expect($res->json('updated'))->toBe(2);
    expect($a->fresh()->trashed())->toBeTrue();
    expect($b->fresh()->trashed())->toBeTrue();
    expect($foreign->fresh()->trashed())->toBeFalse();
});

it('bulk moves forms into a folder and tags them', function () {
    $user = dashboardOrgActor();
    $workspace = $this->createUserWorkspace($user);
    $folder = $workspace->folders()->create(['name' => 'Box', 'color' => 'brand', 'position' => 1]);
    $a = $this->createForm($user, $workspace, ['title' => 'A']);
    $b = $this->createForm($user, $workspace, ['title' => 'B']);

    $this->postJson(route('open.forms.bulk', $workspace->id), [
        'action' => 'move',
        'ids' => [$a->id, $b->id],
        'folder_id' => $folder->id,
    ])->assertSuccessful()->assertJsonPath('updated', 2);

    expect($a->fresh()->folder_id)->toBe($folder->id);

    $this->postJson(route('open.forms.bulk', $workspace->id), [
        'action' => 'tag',
        'ids' => [$a->id],
        'expected_revisions' => [$a->id => $a->definition_revision],
        'tag' => 'priority',
    ])->assertSuccessful();

    expect($a->fresh()->tags)->toContain('priority');
});

it('bulk draft unpublishes forms', function () {
    $user = dashboardOrgActor();
    $workspace = $this->createUserWorkspace($user);
    $a = $this->createForm($user, $workspace, ['title' => 'A', 'visibility' => 'public']);

    $this->postJson(route('open.forms.bulk', $workspace->id), [
        'action' => 'draft',
        'ids' => [$a->id],
        'expected_revisions' => [$a->id => $a->definition_revision],
    ])->assertSuccessful();

    expect($a->fresh()->visibility)->toBe('draft');
});

it('preserves native partial bulk unpublish counts and skips only stale frozen items', function () {
    $user = dashboardOrgActor();
    $workspace = $this->createUserWorkspace($user);
    $current = $this->createForm($user, $workspace, ['visibility' => 'public', 'published_at' => now()->subWeek()]);
    $stale = $this->createForm($user, $workspace, ['visibility' => 'public']);
    $draft = $this->createForm($user, $workspace, ['visibility' => 'draft']);
    $draftBefore = $draft->fresh()->getAttributes();
    $stale->update(['title' => 'A newer edit']);

    $this->postJson(route('open.forms.bulk', $workspace->id), [
        'action' => 'draft',
        'ids' => [$current->id, $stale->id, $draft->id],
        'expected_revisions' => [$current->id => 1, $stale->id => 1, $draft->id => 1],
    ])->assertOk()
        ->assertJsonPath('updated', 2)
        ->assertJsonPath('failed', [$stale->id])
        ->assertJsonPath('failures.0.code', 'form_revision_conflict')
        ->assertJsonPath('revisions.'.$current->id.'.definition_revision', 2)
        ->assertJsonPath('revisions.'.$draft->id.'.definition_revision', 1)
        ->assertJsonMissingPath('revisions.'.$stale->id);
    expect($current->fresh()->visibility)->toBe('draft')
        ->and($current->fresh()->published_at->equalTo($current->published_at))->toBeTrue()
        ->and($stale->fresh()->visibility)->toBe('public')
        ->and($stale->fresh()->definition_revision)->toBe(2)
        ->and($draft->fresh()->getAttributes())->toBe($draftBefore);
});

it('rejects an unknown bulk action', function () {
    $user = dashboardOrgActor();
    $workspace = $this->createUserWorkspace($user);
    $a = $this->createForm($user, $workspace, ['title' => 'A']);

    $this->postJson(route('open.forms.bulk', $workspace->id), [
        'action' => 'nuke',
        'ids' => [$a->id],
    ])->assertStatus(422);
});

// --- Trend sparkline + activity feed ------------------------------------

it('attaches a 7-day trend series to each form', function () {
    $user = dashboardOrgActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'Trendy']);

    completedSubmission($form, now());
    completedSubmission($form, now());
    completedSubmission($form, now()->subDays(2));

    $res = $this->getJson(route('open.workspaces.forms.index', $workspace->id))
        ->assertSuccessful();

    $trend = $res->json('data.0.trend');
    expect($trend)->toBeArray()->toHaveCount(7);
    expect($trend[6])->toBe(2); // today (last bucket)
    expect($trend[4])->toBe(1); // two days ago
});

it('returns the workspace recent-activity feed newest first, metadata only', function () {
    $user = dashboardOrgActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'Feedback']);

    completedSubmission($form, now()->subMinutes(5));
    completedSubmission($form, now());

    $res = $this->getJson(route('open.workspaces.activity', $workspace->id))
        ->assertSuccessful();

    expect($res->json('data'))->toHaveCount(2);
    expect($res->json('data.0.form_title'))->toBe('Feedback');
    expect($res->json('data.0.type'))->toBe('submission');
    // No raw answer payload leaks into the feed.
    expect($res->json('data.0'))->not->toHaveKey('data');
});
