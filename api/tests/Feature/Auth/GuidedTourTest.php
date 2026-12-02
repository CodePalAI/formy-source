<?php

use App\Models\User;

/**
 * Guided tours (dashboard, form builder, form results, bulk send, contacts).
 *
 * Completion lives on the user rather than in localStorage, so a tour follows
 * the person across devices. Every tour shares one endpoint driven by the
 * allowlist in `UserController::TOUR_COLUMNS`.
 */

dataset('tours', [
    'dashboard' => ['dashboard', 'dashboard_tour_completed_at'],
    'form builder' => ['form-builder', 'form_builder_tour_completed_at'],
    'submissions' => ['submissions', 'submissions_tour_completed_at'],
    'bulk send' => ['bulk-send', 'bulk_send_tour_completed_at'],
    'contacts' => ['contacts', 'contacts_tour_completed_at'],
]);

it('exposes a null tour timestamp to a brand new user', function (string $tour, string $column) {
    $user = $this->actingAsUser();

    $this->getJson(route('user.current'))
        ->assertSuccessful()
        ->assertJsonPath($column, null);

    expect($user->fresh()->{$column})->toBeNull();
})->with('tours');

it('marks a tour as completed for the current user', function (string $tour, string $column) {
    $user = $this->actingAsUser();

    $this->postJson(route('user.tours.complete', ['tour' => $tour]))
        ->assertSuccessful()
        ->assertJsonPath('id', $user->id);

    expect($user->fresh()->{$column})->not->toBeNull();
})->with('tours');

it('keeps the original completion timestamp when a tour is replayed', function (string $tour, string $column) {
    $user = $this->actingAsUser();
    $completedAt = now()->subDays(3);
    $user->forceFill([$column => $completedAt])->save();

    $this->postJson(route('user.tours.complete', ['tour' => $tour]))->assertSuccessful();

    expect($user->fresh()->{$column}->timestamp)->toBe($completedAt->timestamp);
})->with('tours');

it('rejects tour completion for a guest', function (string $tour) {
    $this->postJson(route('user.tours.complete', ['tour' => $tour]))->assertUnauthorized();
})->with('tours');

it('completes each tour independently', function () {
    // Finishing one tour must not suppress the others — they teach different
    // surfaces at different moments in the same first session.
    $user = $this->actingAsUser();

    $this->postJson(route('user.tours.complete', ['tour' => 'dashboard']))->assertSuccessful();

    $user = $user->fresh();
    expect($user->dashboard_tour_completed_at)->not->toBeNull()
        ->and($user->form_builder_tour_completed_at)->toBeNull()
        ->and($user->submissions_tour_completed_at)->toBeNull()
        ->and($user->bulk_send_tour_completed_at)->toBeNull()
        ->and($user->contacts_tour_completed_at)->toBeNull();
});

it('keys the bulk send tour off its kebab-case route segment', function () {
    // The client derives the column from the tour key by swapping hyphens for
    // underscores, so `bulk-send` and `bulk_send_tour_completed_at` have to
    // stay in step on both sides of the wire.
    $user = $this->actingAsUser();

    $this->postJson(route('user.tours.complete', ['tour' => 'bulk-send']))->assertSuccessful();

    expect($user->fresh()->bulk_send_tour_completed_at)->not->toBeNull();

    $this->getJson(route('user.current'))
        ->assertSuccessful()
        ->assertJsonPath('bulk_send_tour_completed_at', fn ($value) => $value !== null);
});

it('rejects an unknown tour key', function () {
    // The route allowlist is what keeps `{tour}` from ever reaching the column
    // map with something arbitrary.
    $this->actingAsUser();

    $this->postJson('/user/tours/not-a-tour/complete')->assertNotFound();
});

it('never leaks another user tour state', function () {
    $other = User::factory()->create([
        'dashboard_tour_completed_at' => now(),
        'form_builder_tour_completed_at' => now(),
        'submissions_tour_completed_at' => now(),
        'bulk_send_tour_completed_at' => now(),
        'contacts_tour_completed_at' => now(),
    ]);
    $this->actingAsUser();

    // The columns are hidden on the model, so they can only ever surface
    // through UserResource's owner-only personal-data block.
    $payload = (new App\Http\Resources\UserResource($other))->toArray(request());

    expect($payload)->not->toHaveKey('dashboard_tour_completed_at')
        ->and($payload)->not->toHaveKey('form_builder_tour_completed_at')
        ->and($payload)->not->toHaveKey('submissions_tour_completed_at')
        ->and($payload)->not->toHaveKey('bulk_send_tour_completed_at')
        ->and($payload)->not->toHaveKey('contacts_tour_completed_at');
});

it('leaves the tour for the account holder when staff finish it while impersonating', function (string $tour, string $column) {
    $user = User::factory()->create();
    $token = auth('api')->claims(['admin_impersonating' => true, 'impersonator_id' => 999])->login($user);

    $this->withToken($token)
        ->postJson(route('user.tours.complete', ['tour' => $tour]))
        ->assertSuccessful()
        ->assertJsonPath($column, null);

    expect($user->fresh()->{$column})->toBeNull();
})->with('tours');
