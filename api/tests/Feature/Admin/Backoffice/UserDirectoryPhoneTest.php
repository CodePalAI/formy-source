<?php

use App\Models\Messaging\AccountMessagingConsent;
use App\Models\Messaging\MessagingSuppression;
use App\Models\Messaging\WhatsappWelcomeSend;
use App\Models\User;
use App\Service\Auth\AccountPhone;
use App\Services\Messaging\AccountConsent;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Str;
use Tests\Helpers\WhatsappWelcomeFixtures as Welcome;

beforeEach(function () {
    Config::set('opnform.admin_emails', ['directory-admin@example.com']);
});

function phoneDirectoryAdmin(): User
{
    return User::factory()->create(['email' => 'directory-admin@example.com']);
}

it('finds an account by its number however it is typed', function (string $typed) {
    $account = Welcome::account(['email' => 'caller@example.com']);
    User::factory()->create(['email' => 'someone-else@example.com']);

    $response = $this->actingAs(phoneDirectoryAdmin(), 'api')
        ->getJson('/admin/users?q='.urlencode($typed))
        ->assertOk();

    expect(collect($response->json('data'))->pluck('id')->all())->toBe([$account->id]);
})->with(['052-234-5678', '+972 52 234 5678', '0522345678', "052\u{05BE}234\u{05BE}5678"]);

it('lists the number without the per-account WhatsApp lookups', function () {
    Welcome::account(['email' => 'listed@example.com']);

    $response = $this->actingAs(phoneDirectoryAdmin(), 'api')->getJson('/admin/users?q=listed@example.com')->assertOk();

    expect($response->json('data.0'))->toMatchArray([
        'phone' => '+972522345678',
        'phone_display' => '052-234-5678',
        'whatsapp' => null,
    ]);
});

it('shows one account\'s number, consent, opt-out and welcome', function () {
    $account = Welcome::account(['email' => 'inspected@example.com']);
    $account->forceFill(['meta' => [...($account->meta ?? []), 'phone_source' => 'phone_step']])->save();
    MessagingSuppression::create([
        'channel' => 'whatsapp',
        'recipient_hash' => RecipientConsent::fingerprint(PhoneNumber::parse('+972522345678')),
        'last_opt_out_at' => now(),
    ]);
    WhatsappWelcomeSend::create([
        'uuid' => (string) Str::uuid(), 'user_id' => $account->id,
        'recipient_hash' => RecipientConsent::fingerprint(PhoneNumber::parse('+972522345678')),
        'recipient_masked' => '•••78', 'intent' => 'general', 'status' => 'skipped', 'skip_reason' => 'opted_out',
    ]);

    $response = $this->actingAs(phoneDirectoryAdmin(), 'api')->getJson("/admin/users/{$account->id}")->assertOk();

    expect($response->json('data'))->toMatchArray([
        'phone' => '+972522345678',
        'phone_display' => '052-234-5678',
        'phone_source' => 'phone_step',
        'signup_intent' => 'general',
    ])->and($response->json('data.phone_added_at'))->not->toBeNull()
        ->and($response->json('data.whatsapp.consent'))->toMatchArray([
            'active' => true, 'notice_version' => 'welcome_v1', 'source' => 'register',
        ])
        ->and($response->json('data.whatsapp.opted_out'))->toBeTrue()
        ->and($response->json('data.whatsapp.welcome'))->toMatchArray(['status' => 'skipped', 'skip_reason' => 'opted_out']);
});

it('shows an account without a number or WhatsApp history plainly', function () {
    $account = User::factory()->create();

    $this->actingAs(phoneDirectoryAdmin(), 'api')->getJson("/admin/users/{$account->id}")
        ->assertOk()
        ->assertJsonPath('data.phone', null)
        ->assertJsonPath('data.whatsapp', null);
});

it('keeps the history of a number the account removed', function () {
    $account = Welcome::account(['email' => 'removed@example.com']);
    app(AccountPhone::class)->clear($account);

    $this->actingAs(phoneDirectoryAdmin(), 'api')->getJson("/admin/users/{$account->id}")
        ->assertOk()
        ->assertJsonPath('data.phone', null)
        ->assertJsonPath('data.whatsapp.consent.active', false)
        ->assertJsonPath('data.whatsapp.consent.revoked_reason', 'phone_removed')
        ->assertJsonPath('data.whatsapp.opted_out', false);
});

it('does not show an admin\'s test-send permission as their own consent', function () {
    $admin = phoneDirectoryAdmin();
    $admin->forceFill(['phone' => '+972532345678'])->save();
    app(AccountConsent::class)->record(
        $admin,
        PhoneNumber::parse('+972532345678'),
        'welcome_v1',
        AccountMessagingConsent::SOURCE_ADMIN_TEST,
    );
    expect(AccountMessagingConsent::where('user_id', $admin->id)->count())->toBe(1);

    $this->actingAs($admin, 'api')->getJson("/admin/users/{$admin->id}")
        ->assertOk()
        ->assertJsonPath('data.whatsapp.consent', null)
        ->assertJsonPath('data.whatsapp.opted_out', false);
});
