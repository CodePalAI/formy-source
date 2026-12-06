<?php

use App\Http\Controllers\Forms\FormController;
use App\Models\Forms\Form;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;

/**
 * The dev/test container forces FORMY_ACTOR_PROVIDER=local, but `phpunit.xml`
 * pins it to `auth` so the upstream JWT/Sanctum-based feature tests keep
 * working. These dashboard-grid tests were written against the local actor
 * flow (matching `tests/Feature/Mvp/DashboardFormsTest.php`); we therefore
 * have to flip the actor provider back to `local` for this file. Without this
 * override, `Sanctum::actingAs($user)` attaches a Mockery PersonalAccessToken
 * with no abilities, so `FormPolicy@viewAny` (which requires `forms-read`)
 * denies the request and every endpoint returns `403`.
 */
beforeEach(function () {
    config([
        'formy.actor_provider' => 'local',
        'formy.local_actor.email' => 'local@formy.test',
    ]);
});

/**
 * Phase 4 — Hebrew OpnForm-parity dashboard (`/home`) data-wiring feature test.
 *
 * Exercises the upstream `FormController@index` endpoint
 * (`GET /open/workspaces/{workspace}/forms`) after the Phase 4 extension that
 * adds `?search=` + `?status=` query params and workspace-wide tab `counts`
 * alongside the paginated payload. Counts are deliberately NOT filtered by
 * `search` so the new dashboard toolbar can show true workspace totals while
 * the user is typing into the search box.
 *
 * The MVP dashboard endpoint (`/open/dashboard/forms`) has its own dedicated
 * coverage in `tests/Feature/Mvp/DashboardFormsTest.php`; this file pins the
 * non-MVP upstream seam that the new `/home` page actually calls.
 *
 * Authentication: we use the deterministic local actor (matching the pattern
 * in `tests/Feature/Mvp/DashboardFormsTest.php`) so the test runs under the
 * MVP route surface where `POST /login` is intentionally not registered.
 */

/**
 * The dev/test container forces FORMY_ACTOR_PROVIDER=local, which means the
 * `LocalActorProvider` always resolves the user whose email matches
 * `formy.local_actor.email` (defaults to `local@formy.test`). Acting "as" any
 * other user via Sanctum is therefore meaningless for routes that go through
 * `resolve.actor`. We provision a single deterministic actor user.
 */
function dashboardListActor(): User
{
    $email = config('formy.local_actor.email', 'local@formy.test');
    $user = User::firstWhere('email', $email) ?? User::factory()->create(['email' => $email]);
    Sanctum::actingAs($user);
    return $user;
}

it('exposes the search + status + counts contract', function () {
    expect(FormController::VISIBILITY_TABS)->toEqualCanonicalizing(['all', 'public', 'draft']);
});

it('returns workspace-wide counts alongside the paginated page', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['title' => 'Alpha', 'visibility' => 'public']);
    $this->createForm($user, $workspace, ['title' => 'Bravo', 'visibility' => 'public']);
    $this->createForm($user, $workspace, ['title' => 'Charlie', 'visibility' => 'draft']);

    $response = $this->getJson(route('open.workspaces.forms.index', $workspace->id))
        ->assertSuccessful();

    expect($response->json('counts'))->toMatchArray([
        'all' => 3,
        'public' => 2,
        'draft' => 1,
    ]);
    expect($response->json('data'))->toHaveCount(3);
});

it('filters by status tab without changing the workspace-wide counts', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['title' => 'A', 'visibility' => 'public']);
    $this->createForm($user, $workspace, ['title' => 'B', 'visibility' => 'public']);
    $this->createForm($user, $workspace, ['title' => 'C', 'visibility' => 'draft']);

    $response = $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'status' => 'draft',
    ]))->assertSuccessful();

    // Filtered data: only drafts visible.
    expect($response->json('data'))->toHaveCount(1);
    expect($response->json('data.0.visibility'))->toBe('draft');

    // Counts stay workspace-wide, unaffected by the tab filter.
    expect($response->json('counts'))->toMatchArray([
        'all' => 3,
        'public' => 2,
        'draft' => 1,
    ]);
});

it('filters by title search (LIKE substring)', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['title' => 'הזמנה לאירוע']);
    $this->createForm($user, $workspace, ['title' => 'משוב לקוחות']);
    $this->createForm($user, $workspace, ['title' => 'חופשה בנכס']);

    $response = $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'search' => 'אירוע',
    ]))->assertSuccessful();

    expect($response->json('data'))->toHaveCount(1);
    expect($response->json('data.0.title'))->toBe('הזמנה לאירוע');
});

/**
 * Hebrew is caseless, so the search above passes identically under `LIKE` and
 * `ILIKE` and proves nothing about case. This one uses an English title, which
 * is where the difference is felt.
 *
 * On SQLite -- the suite's driver -- `LIKE` already folds ASCII case, so this
 * passes even with the bug present. It documents the expectation; the guard
 * that actually catches a PostgreSQL regression is the compiled-SQL test below.
 */
it('matches a title regardless of case', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['title' => 'Contact Form']);

    $response = $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'search' => 'contact',
    ]))->assertSuccessful();

    expect($response->json('data'))->toHaveCount(1);
    expect($response->json('data.0.title'))->toBe('Contact Form');
});

it('leaves counts workspace-wide even when search shrinks the visible page', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['title' => 'matches', 'visibility' => 'public']);
    $this->createForm($user, $workspace, ['title' => 'other', 'visibility' => 'public']);
    $this->createForm($user, $workspace, ['title' => 'draftish', 'visibility' => 'draft']);

    $response = $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'search' => 'matches',
    ]))->assertSuccessful();

    expect($response->json('data'))->toHaveCount(1);
    expect($response->json('counts.all'))->toBe(3);
    expect($response->json('counts.public'))->toBe(2);
    expect($response->json('counts.draft'))->toBe(1);
});

it('treats search and status as independent filters applied together', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['title' => 'alpha published', 'visibility' => 'public']);
    $this->createForm($user, $workspace, ['title' => 'alpha draft', 'visibility' => 'draft']);
    $this->createForm($user, $workspace, ['title' => 'beta draft', 'visibility' => 'draft']);

    $response = $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'search' => 'alpha',
        'status' => 'draft',
    ]))->assertSuccessful();

    expect($response->json('data'))->toHaveCount(1);
    expect($response->json('data.0.title'))->toBe('alpha draft');
});

it('escapes SQL LIKE wildcards in the search term', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    // Names containing the literal `%`/`_` characters; a naïve implementation
    // would treat them as wildcards and match the other form too.
    $this->createForm($user, $workspace, ['title' => '50% off coupon']);
    $this->createForm($user, $workspace, ['title' => 'underscore_form']);
    $this->createForm($user, $workspace, ['title' => 'regular title']);

    // `%` literal: must match exactly the "50% off coupon" form, not
    // everything (the unescaped `%` would collapse `%%%` into a match-all).
    $percent = $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'search' => '50%',
    ]))->assertSuccessful();
    expect($percent->json('data'))->toHaveCount(1);
    expect($percent->json('data.0.title'))->toBe('50% off coupon');

    // `_` literal: must NOT match "regular title" (unescaped `_` matches any
    // single character).
    $underscore = $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'search' => 'underscore_form',
    ]))->assertSuccessful();
    expect($underscore->json('data'))->toHaveCount(1);
    expect($underscore->json('data.0.title'))->toBe('underscore_form');
});

it('trims and ignores whitespace-only search terms', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['title' => 'alpha']);
    $this->createForm($user, $workspace, ['title' => 'beta']);

    // Whitespace-only search should behave as "no filter", returning every form.
    $response = $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'search' => '   ',
    ]))->assertSuccessful();

    expect($response->json('data'))->toHaveCount(2);
});

it('rejects an unknown status value with a 422', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace);

    $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'status' => 'bogus',
    ]))->assertStatus(422);
});

it('keeps the existing lightweight FormListResource fields alongside counts', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace);

    $response = $this->getJson(route('open.workspaces.forms.index', $workspace->id))
        ->assertSuccessful();

    // Shape regression: counts meta is additive, data/meta untouched.
    $response->assertJsonStructure([
        'data' => [
            '*' => [
                'id', 'slug', 'title', 'visibility', 'published_at',
                'is_single_step', 'workspace_id', 'share_url',
                'submissions_count', 'views_count',
            ],
        ],
        'counts' => ['all', 'public', 'draft'],
        'meta' => ['current_page', 'last_page', 'per_page', 'total'],
    ]);

    // Heavy `properties` field must still be excluded (lightweight contract).
    $response->assertJsonMissingPath('data.0.properties');
});

it('paginates with a default page size of 10 and surfaces counts on every page', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    for ($i = 1; $i <= 12; $i++) {
        $this->createForm($user, $workspace, [
            'title' => sprintf('Form %02d', $i),
            'visibility' => 'public',
        ]);
    }

    $page1 = $this->getJson(route('open.workspaces.forms.index', $workspace->id))
        ->assertSuccessful();
    expect($page1->json('data'))->toHaveCount(10);
    expect($page1->json('counts.all'))->toBe(12);
    expect($page1->json('meta.last_page'))->toBe(2);

    $page2 = $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'page' => 2,
    ]))->assertSuccessful();
    expect($page2->json('data'))->toHaveCount(2);
    // Counts are re-computed per response so load-more stays fresh.
    expect($page2->json('counts.all'))->toBe(12);
});

it('exposes workspace-wide aggregate stats (forms / submissions / views)', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    $formA = $this->createForm($user, $workspace, ['title' => 'A', 'visibility' => 'public']);
    $formB = $this->createForm($user, $workspace, ['title' => 'B', 'visibility' => 'draft']);

    // 2 completed on A + 1 completed on B; a partial must be excluded.
    foreach (range(1, 2) as $i) {
        $formA->submissions()->create(['data' => [], 'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED]);
    }
    $formB->submissions()->create(['data' => [], 'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED]);
    $formA->submissions()->create(['data' => [], 'status' => \App\Models\Forms\FormSubmission::STATUS_PARTIAL]);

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

    $stats = $this->getJson(route('open.workspaces.forms.index', $workspace->id))
        ->assertSuccessful()
        ->json('stats');

    expect($stats['forms'])->toBe(2);
    expect($stats['submissions'])->toBe(3);
    expect($stats['views'])->toBe(10);
});

/**
 * `stats.views` is the sum of two independent sources: the `form_views` event
 * log and the pre-aggregated `form_statistics.data->views` JSON column. The
 * assertion above only pins the key's type, so this test pins the arithmetic —
 * including the driver-specific JSON extraction in
 * `Form::statisticsViewsExpression($driver)`, which the type-only assertion cannot
 * catch if it silently returns 0.
 */
it('sums workspace views across both the view log and the statistics table', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    $formA = $this->createForm($user, $workspace, ['title' => 'A']);
    $formB = $this->createForm($user, $workspace, ['title' => 'B']);

    // 3 logged views on A, 2 on B.
    foreach (range(1, 3) as $i) {
        $formA->views()->create([]);
    }
    foreach (range(1, 2) as $i) {
        $formB->views()->create([]);
    }

    // Pre-aggregated statistics rows: 10 on A (across two days) + 7 on B.
    $formA->statistics()->create(['date' => '2026-01-01', 'data' => ['views' => 4, 'submissions' => 1]]);
    $formA->statistics()->create(['date' => '2026-01-02', 'data' => ['views' => 6, 'submissions' => 0]]);
    $formB->statistics()->create(['date' => '2026-01-01', 'data' => ['views' => 7, 'submissions' => 2]]);

    $stats = $this->getJson(route('open.workspaces.forms.index', $workspace->id))
        ->assertSuccessful()
        ->json('stats');

    // (3 + 2) logged + (4 + 6 + 7) pre-aggregated
    expect($stats['views'])->toBe(22);
});

it('excludes other workspaces and trashed forms from aggregate stats', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    $keep = $this->createForm($user, $workspace, ['title' => 'Keep']);
    $keep->views()->create([]);
    $keep->statistics()->create(['date' => '2026-01-01', 'data' => ['views' => 5]]);
    $keep->submissions()->create(['data' => [], 'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED]);

    // Soft-deleted form in the same workspace must not contribute.
    $trashed = $this->createForm($user, $workspace, ['title' => 'Trashed']);
    $trashed->views()->create([]);
    $trashed->statistics()->create(['date' => '2026-01-01', 'data' => ['views' => 100]]);
    $trashed->submissions()->create(['data' => [], 'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED]);
    $trashed->delete();

    // A form in a different workspace must not contribute either.
    $otherWorkspace = $this->createUserWorkspace($user);
    $foreign = $this->createForm($user, $otherWorkspace, ['title' => 'Foreign']);
    $foreign->views()->create([]);
    $foreign->statistics()->create(['date' => '2026-01-01', 'data' => ['views' => 999]]);
    $foreign->submissions()->create(['data' => [], 'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED]);

    $stats = $this->getJson(route('open.workspaces.forms.index', $workspace->id))
        ->assertSuccessful()
        ->json('stats');

    expect($stats['forms'])->toBe(1);
    expect($stats['submissions'])->toBe(1);
    expect($stats['views'])->toBe(6);
});

/**
 * `withTotalViews()` exists purely so list endpoints avoid two extra queries
 * per row via `Form::getViewsCountAttribute()`. That fast path is keyed on the
 * `total_views_count` attribute, so if the scope ever stops aliasing its
 * expression the accessor silently degrades to an N+1 while still returning
 * the right number — invisible to any assertion on the response body. Pin the
 * alias itself, and pin that the accessor issues no further queries.
 */
it('aliases total_views_count so the views_count accessor issues no extra queries', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, ['title' => 'A']);
    $form->views()->create([]);
    $form->views()->create([]);
    $form->statistics()->create(['date' => '2026-01-01', 'data' => ['views' => 3]]);

    $row = $workspace->forms()->select('id')->withTotalViews()->first();

    expect($row->getAttributes())->toHaveKey('total_views_count');

    DB::enableQueryLog();
    DB::flushQueryLog();
    $viewsCount = $row->views_count;
    $queries = DB::getQueryLog();
    DB::disableQueryLog();

    expect($viewsCount)->toBe(5);
    expect($queries)->toBeEmpty();
});

it('aggregate submission stats stay correct across pagination', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    $forms = collect(range(1, 12))->map(
        fn ($i) => $this->createForm($user, $workspace, ['title' => "Form {$i}"])
    );
    foreach (range(1, 3) as $i) {
        $forms[0]->submissions()->create(['data' => [], 'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED]);
    }
    foreach (range(1, 2) as $i) {
        $forms[11]->submissions()->create(['data' => [], 'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED]);
    }

    // Page 1 shows 10 rows, but the aggregate spans ALL 12 forms.
    $response = $this->getJson(route('open.workspaces.forms.index', $workspace->id))->assertSuccessful();
    expect($response->json('data'))->toHaveCount(10);
    expect($response->json('stats.forms'))->toBe(12);
    expect($response->json('stats.submissions'))->toBe(5);
});

it('loads seven-day trends with one grouped query', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $sixDaysAgo = $form->submissions()->make([
        'data' => [],
        'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED,
    ]);
    $sixDaysAgo->forceFill(['created_at' => now()->subDays(6)->setTime(12, 0)])->saveQuietly();
    $form->submissions()->create([
        'data' => [],
        'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED,
    ]);
    $form->submissions()->create([
        'data' => [],
        'status' => \App\Models\Forms\FormSubmission::STATUS_PARTIAL,
    ]);

    $queries = [];
    \Illuminate\Support\Facades\DB::listen(function ($query) use (&$queries) {
        $queries[] = strtolower($query->sql);
    });

    $response = $this->getJson(route('open.workspaces.forms.index', $workspace->id))
        ->assertSuccessful();

    expect($response->json('data.0.trend'))->toBe([1, 0, 0, 0, 0, 0, 1]);
    expect(collect($queries)->filter(
        fn ($query) => str_contains($query, 'date(created_at) as submission_date')
    ))->toHaveCount(1);
});

it('sorts by most responses when sort=submissions', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    $few = $this->createForm($user, $workspace, ['title' => 'Few responses']);
    $many = $this->createForm($user, $workspace, ['title' => 'Many responses']);

    $few->submissions()->create(['data' => [], 'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED]);
    foreach (range(1, 4) as $i) {
        $many->submissions()->create(['data' => [], 'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED]);
    }

    $data = $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'sort' => 'submissions',
    ]))->assertSuccessful()->json('data');

    expect($data[0]['id'])->toBe($many->id);
    expect($data[1]['id'])->toBe($few->id);
});

it('rejects an unknown sort value with a 422', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace);

    $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'sort' => 'bogus',
    ]))->assertStatus(422);
});

it('honours a bounded per_page on the dashboard list', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    foreach (range(1, 12) as $index) {
        $this->createForm($user, $workspace, ['title' => 'טופס ' . $index]);
    }

    // Default page size stays at 10 so existing clients are unaffected.
    $this->getJson(route('open.workspaces.forms.index', $workspace->id))
        ->assertSuccessful()
        ->assertJsonCount(10, 'data');

    $this->getJson(route('open.workspaces.forms.index', $workspace->id) . '?per_page=12')
        ->assertSuccessful()
        ->assertJsonCount(12, 'data')
        ->assertJsonPath('meta.per_page', 12);

    // Clamped at both ends: never unbounded, never zero.
    $this->getJson(route('open.workspaces.forms.index', $workspace->id) . '?per_page=5000')
        ->assertSuccessful()
        ->assertJsonPath('meta.per_page', 100);

    $this->getJson(route('open.workspaces.forms.index', $workspace->id) . '?per_page=0')
        ->assertSuccessful()
        ->assertJsonPath('meta.per_page', 1);
});


/**
 * Regression: the tag filter (and the trashed-forms search) match `tags` with
 * `LIKE`, and `tags` is `jsonb` on PostgreSQL.
 *
 * PostgreSQL has no `jsonb ~~ text` operator, so an uncast `tags LIKE ?` is not
 * a slow query or an empty result, it is `SQLSTATE[42883]`: a 500 on the main
 * dashboard endpoint. It reached production precisely because this suite runs
 * on SQLite, where the same column is plain TEXT and the comparison succeeds.
 *
 * A feature test therefore cannot catch it on any driver but the real one.
 * These compile the query through each driver's grammar instead, which needs no
 * database server, and assert the column is cast before it is matched.
 */
it('casts the tags column to text before matching it, on every driver', function () {
    foreach (['pgsql', 'mysql', 'sqlite'] as $driver) {
        $sql = DB::connection($driver)->table('forms')
            ->whereRaw(
                Form::tagsTextExpression($driver) . " LIKE ? ESCAPE '|'",
                ['%"x"%']
            )
            ->toSql();

        expect($sql)->not->toContain('tags LIKE');
        expect($sql)->toContain('CAST(tags AS');
    }
});

/**
 * The cast keyword is not portable: MySQL rejects `CAST(x AS TEXT)` outright,
 * so getting the driver split backwards would trade a PostgreSQL 500 for a
 * MySQL one. Pin the dialect per driver, not merely "some cast is present".
 */
it('uses each driver spelling of the text cast', function () {
    expect(Form::tagsTextExpression('pgsql'))->toBe('CAST(tags AS TEXT)');
    expect(Form::tagsTextExpression('sqlite'))->toBe('CAST(tags AS TEXT)');
    expect(Form::tagsTextExpression('mysql'))->toBe('CAST(tags AS CHAR)');
});

/**
 * Called with no argument the helper must resolve the real driver off the
 * model's connection. Reading the connection *name* instead would silently
 * take the wrong branch whenever the two are spelled differently.
 */
it('resolves the driver itself when none is given', function () {
    expect(Form::tagsTextExpression())
        ->toBe(Form::tagsTextExpression(DB::connection()->getDriverName()));
});

/**
 * The counterpart to the cast guard: the *operator* is not portable either.
 *
 * PostgreSQL's `LIKE` is case-sensitive, so a user searching "contact" for a
 * form titled "Contact Form" got an empty dashboard. This suite runs on SQLite,
 * whose `LIKE` already folds ASCII case, so every feature test passed while
 * production silently missed matches -- the same blind spot that hid the cast.
 *
 * Assert the compiled SQL per driver, which needs no database server.
 */
it('folds case in the title search on every driver', function () {
    foreach (['pgsql' => 'ilike', 'mysql' => 'like', 'sqlite' => 'like'] as $driver => $expected) {
        $operator = Form::caseInsensitiveLikeOperator($driver);

        $sql = strtolower(
            DB::connection($driver)->table('forms')
                ->whereRaw("title $operator ? ESCAPE '|'", ['%contact%'])
                ->toSql()
        );

        expect($sql)->toContain("title $expected ?");
    }
});

/**
 * Pin the spelling per driver rather than merely "some operator is present":
 * getting the split backwards would trade missed matches on PostgreSQL for a
 * hard syntax error on MySQL and SQLite, neither of which knows `ILIKE`.
 */
it('uses each driver spelling of the case-insensitive LIKE', function () {
    expect(Form::caseInsensitiveLikeOperator('pgsql'))->toBe('ILIKE');
    expect(Form::caseInsensitiveLikeOperator('sqlite'))->toBe('LIKE');
    expect(Form::caseInsensitiveLikeOperator('mysql'))->toBe('LIKE');
});

/**
 * As with the cast helper, calling it bare must resolve the real driver off the
 * model's connection -- `config('database.default')` is a connection name, not
 * a driver.
 */
it('resolves the driver itself for the LIKE operator when none is given', function () {
    expect(Form::caseInsensitiveLikeOperator())
        ->toBe(Form::caseInsensitiveLikeOperator(DB::connection()->getDriverName()));
});

/**
 * The tag filter matches case too. SQLite's `LIKE` folds ASCII case, so this
 * has always been the behaviour locally and in this suite, while PostgreSQL
 * made the same filter case-sensitive in production -- the two drivers simply
 * disagreed. This pins the agreed behaviour so the divergence cannot return.
 */
it('matches a tag regardless of case', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['title' => 'Upper', 'tags' => ['HR']]);
    $this->createForm($user, $workspace, ['title' => 'Unrelated', 'tags' => ['finance']]);

    $response = $this->getJson(route('open.workspaces.forms.index', [
        'workspace' => $workspace->id,
        'tag' => 'hr',
    ]))->assertSuccessful();

    expect($response->json('data'))->toHaveCount(1);
    expect($response->json('data.0.title'))->toBe('Upper');
});

it('filters the dashboard list by tag', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    createForm($user, $workspace, ['title' => 'Tagged', 'tags' => ['hr', 'onboarding']]);
    createForm($user, $workspace, ['title' => 'Untagged', 'tags' => []]);

    $this->getJson(route('open.workspaces.forms.index', $workspace->id) . '?tag=hr')
        ->assertSuccessful()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.title', 'Tagged');
});

/**
 * The filter matches the *quoted* token, so a tag must not be matched by a
 * prefix of a longer one: `?tag=hr` must not return a form tagged `hrms`.
 */
it('matches a whole tag rather than a prefix of another', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    createForm($user, $workspace, ['title' => 'Longer', 'tags' => ['hrms']]);

    $this->getJson(route('open.workspaces.forms.index', $workspace->id) . '?tag=hr')
        ->assertSuccessful()
        ->assertJsonCount(0, 'data');
});

/**
 * Formy is Hebrew-first, so a non-ASCII tag is the common case rather than an
 * edge case. `json_encode` escapes non-ASCII to \uXXXX by default; PostgreSQL
 * `jsonb` then normalises those escapes away on write, while SQLite and MySQL
 * `json` keep them verbatim. Because the filter is a LIKE against the
 * serialised column, that divergence makes the same tag match on one driver and
 * silently return nothing on another.
 */
it('filters by a Hebrew tag', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);

    createForm($user, $workspace, ['title' => 'מתויג', 'tags' => ['הנהלת חשבונות']]);
    createForm($user, $workspace, ['title' => 'ללא', 'tags' => ['hr']]);

    $this->getJson(route('open.workspaces.forms.index', $workspace->id) . '?tag=' . urlencode('הנהלת חשבונות'))
        ->assertSuccessful()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.title', 'מתויג');
});

it('stores tags as literal UTF-8 rather than unicode escapes', function () {
    $user = dashboardListActor();
    $workspace = $this->createUserWorkspace($user);
    $form = createForm($user, $workspace, ['title' => 'x', 'tags' => ['הנהלת', 'a/b']]);

    $raw = DB::table('forms')->where('id', $form->id)->value('tags');

    expect($raw)->toContain('הנהלת');
    expect($raw)->not->toContain('\u05d4');
    // Slashes too: an escaped `a\/b` would not match a `%"a/b"%` filter.
    expect($raw)->toContain('a/b');

    // The round-trip still decodes back to the original array.
    expect($form->fresh()->tags)->toBe(['הנהלת', 'a/b']);
});
