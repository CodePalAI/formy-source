<?php

use App\Models\Forms\Form;
use Illuminate\Support\Facades\DB;

/**
 * Contract for `Form::scopeWithTotalViews()`.
 *
 * The bug this suite exists for: the scope built its aggregate as a raw
 * `Expression` and passed it to `addSelect(['total_views_count' => ...])`.
 * Laravel only honours that string key when the value is *queryable*
 * (Builder / Relation / Closure) — a raw Expression falls through to
 * `$this->columns[] = $column` and the alias is silently discarded. The
 * aggregate was still computed for every row, but came back unnamed
 * (`?column?` on Postgres), so:
 *
 *   1. the dashboard summary read `sum('total_views_count')` as 0, and
 *   2. the `views_count` accessor's preloaded fast path never matched, so
 *      every row fell back to its own cached per-model query.
 *
 * Both are asserted here. Nothing in the suite covered this scope before.
 */

/** Mirrors the daily rollup rows FormStatisticJob writes. */
function seedViewRollup(Form $form, int $views): void
{
    DB::table('form_statistics')->insert([
        'form_id' => $form->id,
        'data' => json_encode(['views' => $views, 'submissions' => 0]),
        'date' => now()->toDateString(),
    ]);
}

/** A form with `$direct` rows in form_views and `$rollup` in the daily rollup. */
function formWithViews($test, $user, $workspace, int $direct, int $rollup, string $title): Form
{
    $form = $test->createForm($user, $workspace, ['title' => $title]);

    for ($i = 0; $i < $direct; $i++) {
        $form->views()->create([]);
    }

    if ($rollup > 0) {
        seedViewRollup($form, $rollup);
    }

    return $form;
}

it('aliases the aggregate so the dashboard total is the real view count', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    // 7 + 5 = 12, and 3 + 0 = 3. Workspace total: 15.
    formWithViews($this, $user, $workspace, 7, 5, 'Busy form');
    formWithViews($this, $user, $workspace, 3, 0, 'Quiet form');

    // Exactly the shape FormController and MvpDashboardFormController use to
    // build the dashboard summary strip.
    $statsRows = $workspace->forms()
        ->select('id')
        ->withTotalViews()
        ->get();

    expect(array_keys($statsRows->first()->getAttributes()))
        ->toContain('total_views_count');

    expect((int) $statsRows->sum('total_views_count'))->toBe(15);
});

it('counts views from both the live table and the daily rollup', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    $onlyDirect = formWithViews($this, $user, $workspace, 4, 0, 'Only direct');
    $onlyRollup = formWithViews($this, $user, $workspace, 0, 9, 'Only rollup');
    $neither = $this->createForm($user, $workspace, ['title' => 'No views']);

    $byId = Form::query()
        ->whereIn('id', [$onlyDirect->id, $onlyRollup->id, $neither->id])
        ->withTotalViews()
        ->get()
        ->keyBy('id');

    expect((int) $byId[$onlyDirect->id]->total_views_count)->toBe(4);
    expect((int) $byId[$onlyRollup->id]->total_views_count)->toBe(9);
    // COALESCE, not NULL — a form nobody has opened must read 0.
    expect((int) $byId[$neither->id]->total_views_count)->toBe(0);
});

it('serves views_count from the preloaded aggregate instead of a per-row query', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    formWithViews($this, $user, $workspace, 7, 5, 'Preloaded');

    $form = $workspace->forms()->withTotalViews()->first();

    // The accessor's fast path reads $attributes['total_views_count']. While the
    // alias was being dropped it never matched, and each row silently issued its
    // own queries (and served them from a 15-minute cache, so a refreshed list
    // still showed stale numbers). Nothing may be queried here.
    $queries = 0;
    DB::listen(function () use (&$queries) {
        $queries++;
    });

    expect((int) $form->views_count)->toBe(12);
    expect($queries)->toBe(0);
});

it('keeps the form columns when applied to a query that has not selected yet', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    formWithViews($this, $user, $workspace, 2, 0, 'Bare query');

    // Adding a bare expression to a builder whose `columns` is still null would
    // restrict the selection to just that expression and drop every form column.
    $form = Form::query()->withTotalViews()->first();

    expect($form->title)->toBe('Bare query');
    expect($form->slug)->not->toBeNull();
    expect((int) $form->total_views_count)->toBe(2);
});
