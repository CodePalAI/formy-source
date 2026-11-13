<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;

/**
 * The self-reported "how did you hear about us" answer, as an operator uses it.
 *
 * Collecting the answer is only half the feature. The bug that started this
 * work was a column that was written but never readable — so these tests pin
 * the two surfaces that make it actionable: the users-list filter that pulls up
 * a cohort, and the analytics breakdown that says how big each cohort is.
 */
beforeEach(function () {
    Cache::flush();
});

function selfSourceAdmin(): User
{
    Config::set('opnform.admin_emails', ['self-source-admin@example.com']);
    Config::set('opnform.moderator_emails', ['self-source-admin@example.com']);

    return User::factory()->create([
        'email' => 'self-source-admin@example.com',
        'hear_about_us' => null,
    ]);
}

/**
 * The factory seeds `hear_about_us`, which would put every incidental user in
 * some cohort and make these assertions meaningless.
 */
function userAnswering(?string $answer, string $email): User
{
    return User::factory()->create([
        'email' => $email,
        'hear_about_us' => $answer,
    ]);
}

/**
 * @return array<int, string>
 */
function filteredEmails(mixed $test, User $admin, string $value): array
{
    return collect($test->actingAs($admin)
        ->getJson('/admin/users?per_page=100&self_source=' . urlencode($value))
        ->assertSuccessful()
        ->json('data'))
        ->pluck('email')
        ->all();
}

it('filters the users list down to one stated source', function () {
    $admin = selfSourceAdmin();
    userAnswering('friend', 'friend@example.com');
    userAnswering('google_search', 'search@example.com');

    $emails = filteredEmails($this, $admin, 'friend');

    expect($emails)->toContain('friend@example.com')
        ->and($emails)->not->toContain('search@example.com')
        ->and($emails)->not->toContain($admin->email);
});

/**
 * The whole point of the `other` option is the note attached to it, so an
 * exact-match filter would return only the users who picked it and typed
 * nothing — the least interesting slice of the cohort.
 */
it('gathers every free-text answer under the "other" cohort', function () {
    $admin = selfSourceAdmin();
    userAnswering('other', 'bare@example.com');
    userAnswering('other: heard it on a podcast', 'noted@example.com');
    userAnswering('other:', 'empty-note@example.com');
    userAnswering('friend', 'friend@example.com');

    $emails = filteredEmails($this, $admin, 'other');

    expect($emails)->toContain('bare@example.com')
        ->and($emails)->toContain('noted@example.com')
        ->and($emails)->toContain('empty-note@example.com')
        ->and($emails)->not->toContain('friend@example.com');
});

it('does not let another answer leak into the "other" cohort by prefix', function () {
    $admin = selfSourceAdmin();
    userAnswering('otherwise-not-a-key', 'lookalike@example.com');
    userAnswering('other', 'real@example.com');

    $emails = filteredEmails($this, $admin, 'other');

    expect($emails)->toContain('real@example.com')
        ->and($emails)->not->toContain('lookalike@example.com');
});

it('isolates the users who were asked and never answered', function () {
    $admin = selfSourceAdmin();
    userAnswering(null, 'silent@example.com');
    userAnswering('', 'blank@example.com');
    userAnswering('friend', 'friend@example.com');

    $emails = filteredEmails($this, $admin, '(none)');

    expect($emails)->toContain('silent@example.com')
        ->and($emails)->toContain('blank@example.com')
        ->and($emails)->not->toContain('friend@example.com');
});

it('treats an absent or "all" filter as no filter at all', function (string $value) {
    $admin = selfSourceAdmin();
    userAnswering('friend', 'friend@example.com');
    userAnswering(null, 'silent@example.com');

    $emails = filteredEmails($this, $admin, $value);

    expect($emails)->toContain('friend@example.com')
        ->and($emails)->toContain('silent@example.com');
})->with(['all', '']);

/**
 * A `%` or `_` in a note is ordinary prose ("50% off email"), not a wildcard.
 * If it reached LIKE unescaped it would silently widen the cohort.
 */
it('does not treat wildcard characters in a stored note as a pattern', function () {
    $admin = selfSourceAdmin();
    userAnswering('other: a 50% off email', 'noted@example.com');

    expect(filteredEmails($this, $admin, 'other'))->toContain('noted@example.com');
});

it('rejects a stated-source filter longer than the column can hold', function () {
    $admin = selfSourceAdmin();

    $this->actingAs($admin)
        ->getJson('/admin/users?self_source=' . str_repeat('a', 256))
        ->assertStatus(422);
});

it('breaks the stated sources down and folds every free-text answer into one bucket', function () {
    $admin = selfSourceAdmin();
    userAnswering('friend', 'friend-1@example.com');
    userAnswering('friend', 'friend-2@example.com');
    userAnswering('other: podcast', 'other-1@example.com');
    userAnswering('other: a colleague of a colleague', 'other-2@example.com');
    userAnswering('other', 'other-3@example.com');
    userAnswering(null, 'silent@example.com');

    $breakdown = collect($this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=all')
        ->assertSuccessful()
        ->json('acquisition.self_reported'))
        ->pluck('count', 'key');

    // Ranked, so the three-strong `other` bucket has to outrank `friend` —
    // which it only does if the free-text answers were folded together.
    expect($breakdown->keys()->first())->toBe('other')
        ->and($breakdown->get('other'))->toBe(3)
        ->and($breakdown->get('friend'))->toBe(2)
        ->and($breakdown->has(''))->toBeFalse();
});

it('reports what share of accounts actually answered', function () {
    $admin = selfSourceAdmin();
    userAnswering('friend', 'friend@example.com');
    userAnswering(null, 'silent-1@example.com');
    userAnswering(null, 'silent-2@example.com');

    $coverage = $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=all')
        ->assertSuccessful()
        ->json('acquisition.self_reported_coverage');

    // The admin is a fourth account and answered nothing.
    expect($coverage['answered'])->toBe(1)
        ->and($coverage['total'])->toBe(4)
        // A fraction, matching the machine-capture `coverage.rate` the client
        // renders through the same formatPercent helper.
        ->and($coverage['rate'])->toBe(0.25);
});

it('reports no rate rather than a fabricated zero when nobody signed up in range', function () {
    $admin = selfSourceAdmin();
    $admin->forceFill(['created_at' => Carbon::now()->subDays(10)])->save();

    $coverage = $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=24h')
        ->assertSuccessful()
        ->json('acquisition.self_reported_coverage');

    expect($coverage['total'])->toBe(0)
        ->and($coverage['rate'])->toBeNull();
});
