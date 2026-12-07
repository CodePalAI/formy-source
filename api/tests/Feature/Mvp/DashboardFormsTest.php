<?php

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use Illuminate\Support\Facades\Route;
use Laravel\Sanctum\Sanctum;

beforeEach(function () {
    // The dashboard list/rename/visibility endpoints are now mirrored from
    // `routes/api-mvp.php` into `routes/api.php` so they exist in both MVP
    // and production (full) surfaces. These tests rely on the local actor
    // provider so the dev/test container's seeded `local@formy.test` actor
    // is resolved on every request without a JWT login flow.
    config([
        'formy.actor_provider' => 'local',
        'formy.local_actor.email' => 'local@formy.test',
    ]);
});

/**
 * The dev/test container forces FORMY_ACTOR_PROVIDER=local, which means the
 * `LocalActorProvider` always resolves the user whose email matches
 * `formy.local_actor.email` (defaults to `local@formy.test`). Acting "as" any
 * other user via Sanctum is therefore meaningless for routes that go through
 * `resolve.actor`. We instead provision a single deterministic actor user.
 */
function mvpActor(): User
{
    $email = config('formy.local_actor.email', 'local@formy.test');
    $user = User::firstWhere('email', $email) ?? User::factory()->create(['email' => $email]);
    Laravel\Sanctum\Sanctum::actingAs($user);
    return $user;
}

it('registers the mvp dashboard endpoints', function () {
    expect(Route::has('open.dashboard.forms.index'))->toBeTrue();
    expect(Route::has('open.dashboard.forms.visibility'))->toBeTrue();
    expect(Route::has('open.dashboard.forms.rename'))->toBeTrue();

    $rename = Route::getRoutes()->getByName('open.dashboard.forms.rename');
    expect($rename->gatherMiddleware())->toContain('throttle:formy.mvp.dashboard.write');
});

it('lists forms scoped to the current actor workspace with counts', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    $published = $this->createForm($user, $workspace, ['title' => 'טופס פורסם', 'visibility' => 'public']);
    $draft = $this->createForm($user, $workspace, ['title' => 'טופס טיוטה', 'visibility' => 'draft']);

    $response = $this->getJson(route('open.dashboard.forms.index'))
        ->assertSuccessful();

    expect($response->json('counts'))->toMatchArray([
        'all' => 2,
        'public' => 1,
        'draft' => 1,
    ]);

    $titles = collect($response->json('data'))->pluck('title')->all();
    expect($titles)->toContain('טופס פורסם')->toContain('טופס טיוטה');

    // Resource shape: published_at + is_single_step are exposed.
    $first = $response->json('data.0');
    expect($first)->toHaveKeys(['published_at', 'is_single_step', 'created_at']);
});

it('filters list by status tab without changing counts', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['title' => 'A', 'visibility' => 'public']);
    $this->createForm($user, $workspace, ['title' => 'B', 'visibility' => 'public']);
    $this->createForm($user, $workspace, ['title' => 'C', 'visibility' => 'draft']);

    $response = $this->getJson(route('open.dashboard.forms.index', ['status' => 'draft']))
        ->assertSuccessful();

    expect($response->json('data'))->toHaveCount(1);
    expect($response->json('data.0.visibility'))->toBe('draft');

    // Counts remain workspace-wide regardless of the status filter.
    expect($response->json('counts.all'))->toBe(3);
    expect($response->json('counts.public'))->toBe(2);
    expect($response->json('counts.draft'))->toBe(1);
});

it('filters by search on title (case-insensitive)', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['title' => 'הזמנה לאירוע']);
    $this->createForm($user, $workspace, ['title' => 'משוב לקוחות']);

    $response = $this->getJson(route('open.dashboard.forms.index', ['search' => 'אירוע']))
        ->assertSuccessful();

    expect($response->json('data'))->toHaveCount(1);
    expect($response->json('data.0.title'))->toBe('הזמנה לאירוע');
});

it('toggles visibility and stamps published_at only on first publish', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, ['visibility' => 'draft']);
    expect($form->published_at)->toBeNull();

    // First publish -> stamps published_at.
    $first = $this->patchJson(route('open.dashboard.forms.visibility', $form), [
        'expected_revision' => $form->definition_revision, 'visibility' => 'public',
    ])
        ->assertSuccessful()
        ->json();
    expect($first['visibility'])->toBe('public');
    expect($first['published_at'])->not->toBeNull();
    $firstStamp = $first['published_at'];

    // Unpublish -> visibility flips, published_at preserved.
    $form->refresh();
    $this->patchJson(route('open.dashboard.forms.visibility', $form), [
        'expected_revision' => $form->definition_revision, 'visibility' => 'draft',
    ])
        ->assertSuccessful()
        ->assertJsonPath('visibility', 'draft')
        ->assertJsonPath('published_at', $firstStamp);

    // Republish -> still original published_at.
    $form->refresh();
    $this->patchJson(route('open.dashboard.forms.visibility', $form), [
        'expected_revision' => $form->definition_revision, 'visibility' => 'public',
    ])
        ->assertSuccessful()
        ->assertJsonPath('published_at', $firstStamp);
});

it('publish toggle controls public open and submit lifecycle', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'visibility' => 'draft',
        // Force sync submission handling so assertions are deterministic.
        'editable_submissions' => true,
    ]);
    $formData = $this->generateFormSubmissionData($form);

    $this->getJson(route('forms.show', $form->slug))->assertStatus(404);
    $this->postJson(route('forms.answer', $form->slug), $formData)->assertStatus(403);

    $this->patchJson(route('open.dashboard.forms.visibility', $form), [
        'expected_revision' => $form->definition_revision, 'visibility' => 'public',
    ])
        ->assertSuccessful()
        ->assertJsonPath('visibility', 'public');

    $this->getJson(route('forms.show', $form->slug))->assertSuccessful();
    $this->postJson(route('forms.answer', $form->slug), $formData)->assertStatus(412);

    $formData = $this->generateFormSubmissionData($form->refresh());
    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful()
        ->assertJsonPath('type', 'success');

    $form->refresh();
    $this->patchJson(route('open.dashboard.forms.visibility', $form), [
        'expected_revision' => $form->definition_revision, 'visibility' => 'draft',
    ])
        ->assertSuccessful()
        ->assertJsonPath('visibility', 'draft');

    $this->getJson(route('forms.show', $form->slug))->assertStatus(404);
    $this->postJson(route('forms.answer', $form->slug), $formData)->assertStatus(403);
});

it('reflects a new public submission in dashboard submissions_count', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'visibility' => 'draft',
        // Force sync submission handling so assertions are deterministic.
        'editable_submissions' => true,
    ]);

    $this->patchJson(route('open.dashboard.forms.visibility', $form), [
        'expected_revision' => $form->definition_revision, 'visibility' => 'public',
    ])
        ->assertSuccessful()
        ->assertJsonPath('visibility', 'public');

    $beforeRow = collect(
        $this->getJson(route('open.dashboard.forms.index'))->assertSuccessful()->json('data')
    )->firstWhere('id', $form->id);
    expect($beforeRow)->not->toBeNull();
    expect($beforeRow['submissions_count'])->toBe(0);

    $formData = $this->generateFormSubmissionData($form->refresh());
    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful()
        ->assertJsonPath('type', 'success');

    $afterRow = collect(
        $this->getJson(route('open.dashboard.forms.index'))->assertSuccessful()->json('data')
    )->firstWhere('id', $form->id);
    expect($afterRow)->not->toBeNull();
    expect($afterRow['submissions_count'])->toBe(1);
});

it('rejects invalid visibility values', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->patchJson(route('open.dashboard.forms.visibility', $form), ['visibility' => 'closed'])
        ->assertStatus(422);
});

it('renames a form and rejects oversized titles', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'ישן']);

    $this->patchJson(route('open.dashboard.forms.rename', $form), [
        'expected_revision' => $form->definition_revision, 'title' => 'חדש',
    ])
        ->assertSuccessful()
        ->assertJsonPath('title', 'חדש');

    expect($form->fresh()->title)->toBe('חדש');

    $this->patchJson(route('open.dashboard.forms.rename', $form), ['title' => str_repeat('א', 121)])
        ->assertStatus(422);
});

it('denies access to forms in another workspace', function () {
    $owner = mvpActor();
    $ownerWorkspace = $this->createUserWorkspace($owner);
    $this->createForm($owner, $ownerWorkspace);

    $stranger = User::factory()->create();
    $strangerWorkspace = $this->createUserWorkspace($stranger);
    $strangerForm = $this->createForm($stranger, $strangerWorkspace);

    // Acting user (= $owner) must not be able to mutate stranger's form.
    $this->patchJson(route('open.dashboard.forms.rename', $strangerForm), ['title' => 'hijack'])
        ->assertForbidden();

    $this->patchJson(route('open.dashboard.forms.visibility', $strangerForm), ['visibility' => 'public'])
        ->assertForbidden();
});

it('detects single-step vs multi-step forms via properties', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    $single = $this->createForm($user, $workspace, [
        'properties' => [
            ['type' => 'text', 'name' => 'a'],
            ['type' => 'text', 'name' => 'b'],
        ],
    ]);

    $multi = $this->createForm($user, $workspace, [
        'properties' => [
            ['type' => 'text', 'name' => 'a'],
            ['type' => 'nf-page-break', 'name' => 'page-break-1'],
            ['type' => 'text', 'name' => 'b'],
        ],
    ]);

    expect($single->is_single_step)->toBeTrue();
    expect($multi->is_single_step)->toBeFalse();
});

it('orders the list by updated_at descending', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    $oldest = $this->createForm($user, $workspace, ['title' => 'oldest']);
    $middle = $this->createForm($user, $workspace, ['title' => 'middle']);
    $newest = $this->createForm($user, $workspace, ['title' => 'newest']);

    // Force deterministic updated_at ordering (factories may set identical timestamps).
    $oldest->forceFill(['updated_at' => now()->subHours(2)])->save();
    $middle->forceFill(['updated_at' => now()->subHour()])->save();
    $newest->forceFill(['updated_at' => now()])->save();

    $titles = collect(
        $this->getJson(route('open.dashboard.forms.index'))->assertSuccessful()->json('data')
    )->pluck('title')->all();

    expect($titles)->toEqual(['newest', 'middle', 'oldest']);
});

it('paginates results at 10 per page', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    foreach (range(1, 12) as $i) {
        $this->createForm($user, $workspace, ['title' => "form #{$i}"]);
    }

    $page1 = $this->getJson(route('open.dashboard.forms.index'))->assertSuccessful();
    expect($page1->json('data'))->toHaveCount(10);
    expect($page1->json('meta.per_page'))->toBe(10);
    expect($page1->json('meta.total'))->toBe(12);
    expect($page1->json('meta.last_page'))->toBe(2);

    $page2 = $this->getJson(route('open.dashboard.forms.index', ['page' => 2]))->assertSuccessful();
    expect($page2->json('data'))->toHaveCount(2);

    // Counts are echoed on every page so the toolbar stays accurate after navigating.
    expect($page2->json('counts.all'))->toBe(12);
});

it('counts only completed submissions for submissions_count', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // 3 completed + 2 partial — only completed should be reflected.
    foreach (range(1, 3) as $i) {
        $form->submissions()->create([
            'data' => [],
            'status' => FormSubmission::STATUS_COMPLETED,
        ]);
    }
    foreach (range(1, 2) as $i) {
        $form->submissions()->create([
            'data' => [],
            'status' => FormSubmission::STATUS_PARTIAL,
        ]);
    }

    $row = collect(
        $this->getJson(route('open.dashboard.forms.index'))->assertSuccessful()->json('data')
    )->firstWhere('id', $form->id);

    expect($row['submissions_count'])->toBe(3);
});

it('keeps tab counts unchanged when a search filter is active', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['title' => 'הזמנה לאירוע', 'visibility' => 'public']);
    $this->createForm($user, $workspace, ['title' => 'משוב לקוחות', 'visibility' => 'public']);
    $this->createForm($user, $workspace, ['title' => 'טיוטה אקראית', 'visibility' => 'draft']);

    $response = $this->getJson(route('open.dashboard.forms.index', ['search' => 'אירוע']))
        ->assertSuccessful();

    // Search narrows the rows...
    expect($response->json('data'))->toHaveCount(1);
    // ...but workspace-wide tab counts must stay stable.
    expect($response->json('counts'))->toMatchArray([
        'all' => 3,
        'public' => 2,
        'draft' => 1,
    ]);
});

it('treats SQL LIKE metacharacters in search as literals', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['title' => '50% הנחה']);
    $this->createForm($user, $workspace, ['title' => 'noise']);
    $this->createForm($user, $workspace, ['title' => 'more noise']);

    // Without escaping, '%' would match every row. Controller escapes %, _, \.
    $response = $this->getJson(route('open.dashboard.forms.index', ['search' => '50%']))
        ->assertSuccessful();

    expect($response->json('data'))->toHaveCount(1);
    expect($response->json('data.0.title'))->toBe('50% הנחה');
});

it('falls back to "all" when status query param is unknown', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['visibility' => 'public']);
    $this->createForm($user, $workspace, ['visibility' => 'draft']);

    $response = $this->getJson(route('open.dashboard.forms.index', ['status' => 'bogus']))
        ->assertSuccessful();

    // Bogus value must not silently filter to nothing.
    expect($response->json('data'))->toHaveCount(2);
});

it('rejects rename with empty/whitespace-only title', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'original']);

    $this->patchJson(route('open.dashboard.forms.rename', $form), ['title' => ''])
        ->assertStatus(422);

    expect($form->fresh()->title)->toBe('original');
});

it('requires a visibility field on the visibility endpoint', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->patchJson(route('open.dashboard.forms.visibility', $form), [])
        ->assertStatus(422);
});

it('exposes workspace-wide aggregate stats (forms / submissions / views)', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    $formA = $this->createForm($user, $workspace, ['title' => 'A', 'visibility' => 'public']);
    $formB = $this->createForm($user, $workspace, ['title' => 'B', 'visibility' => 'draft']);

    // 2 completed on A, 1 completed on B, plus a partial that must be excluded.
    foreach (range(1, 2) as $i) {
        $formA->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
    }
    $formB->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
    $formA->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_PARTIAL]);

    // 6 live view rows on A, plus a rolled-up day worth 4 on B. The summary
    // counts both, so the card must read 10 and not 0.
    foreach (range(1, 6) as $i) {
        $formA->views()->create([]);
    }
    \Illuminate\Support\Facades\DB::table('form_statistics')->insert([
        'form_id' => $formB->id,
        'data' => json_encode(['views' => 4, 'submissions' => 0]),
        'date' => now()->toDateString(),
    ]);

    $stats = $this->getJson(route('open.dashboard.forms.index'))
        ->assertSuccessful()
        ->json('stats');

    expect($stats['forms'])->toBe(2);
    expect($stats['submissions'])->toBe(3);
    expect($stats['views'])->toBe(10);
});

it('aggregate submission stats stay correct across pagination', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    // 12 forms (2 pages at 10/page); spread 5 completed submissions across two.
    $forms = collect(range(1, 12))->map(
        fn ($i) => $this->createForm($user, $workspace, ['title' => "Form {$i}"])
    );
    foreach (range(1, 3) as $i) {
        $forms[0]->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
    }
    foreach (range(1, 2) as $i) {
        $forms[11]->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
    }

    // Page 1 shows 10 rows but the aggregate spans ALL 12 forms.
    $response = $this->getJson(route('open.dashboard.forms.index'))->assertSuccessful();
    expect($response->json('data'))->toHaveCount(10);
    expect($response->json('stats.forms'))->toBe(12);
    expect($response->json('stats.submissions'))->toBe(5);
});

it('sorts by most responses when sort=submissions', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    $few = $this->createForm($user, $workspace, ['title' => 'Few responses']);
    $many = $this->createForm($user, $workspace, ['title' => 'Many responses']);

    $few->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
    foreach (range(1, 4) as $i) {
        $many->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
    }

    $data = $this->getJson(route('open.dashboard.forms.index', ['sort' => 'submissions']))
        ->assertSuccessful()
        ->json('data');

    // Highest submission count first.
    expect($data[0]['id'])->toBe($many->id);
    expect($data[1]['id'])->toBe($few->id);
});

it('falls back to recent (updated_at) ordering when sort is unknown', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    $older = $this->createForm($user, $workspace, ['title' => 'Older']);
    $newer = $this->createForm($user, $workspace, ['title' => 'Newer']);
    // Bump `older` to be the most-recently-updated by an unambiguous margin so
    // the assertion can't flake on same-second timestamp granularity.
    $older->updated_at = now()->addMinutes(5);
    $older->save();

    $data = $this->getJson(route('open.dashboard.forms.index', ['sort' => 'bogus']))
        ->assertSuccessful()
        ->json('data');

    expect($data[0]['id'])->toBe($older->id);
});

it('pages forms tied on submissions and update time in a stable order', function () {
    $user = mvpActor();
    $workspace = $this->createUserWorkspace($user);

    // A bulk action stamps every form it touches with one `updated_at` second,
    // and none of these has a response yet: every sort key ties, so only the id
    // can keep page 2 from repeating page 1 on Postgres.
    $updatedAt = now()->subHour()->startOfSecond();
    $ids = collect(range(1, 15))->map(fn () => $this->createForm($user, $workspace)->id);
    Form::whereKey($ids->all())->update(['updated_at' => $updatedAt]);

    $listed = collect([1, 2])->flatMap(fn (int $page) => $this->getJson(route('open.dashboard.forms.index', [
        'sort' => 'submissions',
        'page' => $page,
    ]))->assertSuccessful()->json('data'))->pluck('id')->all();

    expect($listed)->toBe($ids->sortDesc()->values()->all());
});
