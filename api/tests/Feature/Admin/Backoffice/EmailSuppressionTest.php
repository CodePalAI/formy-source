<?php

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailSuppression;
use App\Models\User;
use Illuminate\Support\Facades\Config;

beforeEach(function () {
    Config::set('opnform.admin_emails', ['suppression-admin@example.com']);
    Config::set('opnform.moderator_emails', ['suppression-admin@example.com']);
});

function suppressionAdmin(): User
{
    return User::factory()->create(['email' => 'suppression-admin@example.com']);
}

it('refuses the suppression list to a non-admin and to an anonymous caller', function () {
    $this->getJson('/admin/email-suppressions')->assertUnauthorized();

    $this->actingAs(User::factory()->create())
        ->getJson('/admin/email-suppressions')
        ->assertForbidden();
});

it('lists suppressions newest first and says what each one stops', function () {
    EmailSuppression::factory()->create(['email' => 'old@example.com', 'created_at' => now()->subDay()]);
    EmailSuppression::factory()->hardBounce()->create(['email' => 'new@example.com', 'created_at' => now()]);

    $response = $this->actingAs(suppressionAdmin())->getJson('/admin/email-suppressions')->assertOk();

    expect($response->json('data.*.email'))->toBe(['new@example.com', 'old@example.com'])
        // Resolved server-side so the screen and the gate cannot disagree about
        // whether this row is why a password reset went missing.
        ->and($response->json('data.0.blocks'))->toContain(EmailMessage::CATEGORY_TRANSACTIONAL)
        ->and($response->json('data.1.blocks'))->not->toContain(EmailMessage::CATEGORY_TRANSACTIONAL);
});

it('filters suppressions by address and by reason', function () {
    EmailSuppression::factory()->create(['email' => 'wanted@example.com']);
    EmailSuppression::factory()->hardBounce()->create(['email' => 'other@example.com']);

    $admin = suppressionAdmin();

    expect($this->actingAs($admin)->getJson('/admin/email-suppressions?q=wanted')->json('data.*.email'))
        ->toBe(['wanted@example.com']);

    expect($this->actingAs($admin)
        ->getJson('/admin/email-suppressions?reason='.EmailSuppression::REASON_HARD_BOUNCE)
        ->json('data.*.email'))->toBe(['other@example.com']);
});

it('counts suppressions by reason for the tabs', function () {
    EmailSuppression::factory()->count(2)->create();
    EmailSuppression::factory()->hardBounce()->create();
    EmailSuppression::factory()->expired()->create();

    $response = $this->actingAs(suppressionAdmin())
        ->getJson('/admin/email-suppressions/summary')
        ->assertOk();

    expect($response->json('by_reason.unsubscribe'))->toBe(2)
        ->and($response->json('by_reason.hard_bounce'))->toBe(1)
        // Every reason is present even at zero, so the tabs do not appear and
        // disappear as the data changes.
        ->and($response->json('by_reason'))->toHaveKey('manual')
        ->and($response->json('by_reason.manual'))->toBe(0);
});

it('suppresses an address by hand and records who did it', function () {
    $admin = suppressionAdmin();

    $this->actingAs($admin)->postJson('/admin/email-suppressions', [
        'email' => 'Manual@Example.com',
        'scope' => EmailSuppression::SCOPE_ALL,
        'note' => 'ביקש טלפונית',
    ])->assertCreated();

    $suppression = EmailSuppression::query()->first();

    expect($suppression->email)->toBe('manual@example.com')
        ->and($suppression->reason)->toBe(EmailSuppression::REASON_MANUAL)
        ->and($suppression->created_by)->toBe($admin->id)
        ->and($suppression->note)->toBe('ביקש טלפונית');
});

it('rejects a scope it does not know how to enforce', function () {
    $this->actingAs(suppressionAdmin())
        ->postJson('/admin/email-suppressions', ['email' => 'a@example.com', 'scope' => 'everything'])
        ->assertJsonValidationErrors('scope');
});

it('removes a single suppression', function () {
    $suppression = EmailSuppression::factory()->create();

    $this->actingAs(suppressionAdmin())
        ->deleteJson('/admin/email-suppressions/'.$suppression->id)
        ->assertOk();

    expect(EmailSuppression::query()->count())->toBe(0);
});

it('lifts voluntary unsubscribes without overriding an independent complaint', function () {
    EmailSuppression::factory()->create(['email' => 'both@example.com']);
    EmailSuppression::factory()->complaint()->create([
        'email' => 'both@example.com',
        'scope' => EmailMessage::CATEGORY_MARKETING,
    ]);
    EmailSuppression::factory()->hardBounce()->create(['email' => 'other@example.com']);

    $this->actingAs(suppressionAdmin())
        ->postJson('/admin/email-suppressions/resubscribe', ['email' => 'both@example.com'])
        ->assertOk()
        ->assertJsonPath('removed', 1);

    expect(EmailSuppression::query()->orderBy('id')->pluck('email')->all())
        ->toBe(['both@example.com', 'other@example.com'])
        ->and(EmailSuppression::where('email', 'both@example.com')->first()->reason)
        ->toBe(EmailSuppression::REASON_COMPLAINT);
});
