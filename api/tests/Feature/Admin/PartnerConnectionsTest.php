<?php

namespace Tests\Feature\Admin;

use App\Models\Billing\ProGrantOffer;
use App\Models\Partners\PartnerConnection;
use App\Models\Partners\PartnerEvent;
use App\Models\Partners\PartnerTrial;
use App\Models\User;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

function partnerConnectionsAdmin(): User
{
    Config::set('opnform.admin_emails', ['partner-admin@example.com']);
    Config::set('opnform.moderator_emails', ['partner-admin@example.com']);

    return User::factory()->create(['email' => 'partner-admin@example.com']);
}

it('protects partner connection endpoints from non admins', function () {
    $user = User::factory()->create();

    $this->actingAs($user)->getJson('/admin/partner-connections')->assertForbidden();
    $this->actingAs($user)->getJson('/admin/analytics/partner-funnel')->assertForbidden();
});

it('lists and filters partner connections', function () {
    $admin = partnerConnectionsAdmin();
    $owner = User::factory()->create(['email' => 'owner@example.test']);
    $workspace = createUserWorkspace($owner);

    PartnerConnection::query()->create([
        'partner' => 'fireberry',
        'external_org_id' => 'org-1',
        'external_org_name' => 'Fire Org',
        'workspace_id' => $workspace->id,
        'owner_user_id' => $owner->id,
        'status' => 'verified',
        'first_seen_at' => now(),
    ]);
    PartnerConnection::query()->create([
        'partner' => 'cashcow',
        'external_org_id' => 'store-1',
        'status' => 'provisional',
        'first_seen_at' => now(),
    ]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/partner-connections?partner=fireberry&q=owner@example.test')
        ->assertSuccessful()
        ->json('data');

    expect($payload)->toHaveCount(1)
        ->and($payload[0]['partner'])->toBe('fireberry')
        ->and($payload[0]['owner']['email'])->toBe('owner@example.test');
});

it('never exposes the fireberry background token in detail', function () {
    $admin = partnerConnectionsAdmin();
    $connection = PartnerConnection::query()->create([
        'partner' => 'fireberry',
        'external_org_id' => 'org-token',
        'status' => 'token_connected',
        'first_seen_at' => now(),
    ]);

    DB::table('fireberry_credentials')->insert([
        'partner_connection_id' => $connection->id,
        'token' => 'secret-token-value',
        'token_fingerprint' => 'fingerprint-to-hide',
        'status' => 'valid',
        'created_at' => now(),
        'updated_at' => now(),
    ]);

    $payload = $this->actingAs($admin)
        ->getJson("/admin/partner-connections/{$connection->id}")
        ->assertSuccessful()
        ->json();

    expect(json_encode($payload))->not->toContain('secret-token-value')
        ->and(json_encode($payload))->not->toContain('fingerprint-to-hide')
        ->and($payload['data']['background_sync']['status'])->toBe('valid');
});

it('filters users and workspaces by partner', function () {
    $admin = partnerConnectionsAdmin();
    $fireberryOwner = User::factory()->create(['email' => 'fireberry-owner@example.test']);
    $plain = User::factory()->create(['email' => 'plain@example.test']);
    $workspace = createUserWorkspace($fireberryOwner);
    createUserWorkspace($plain);

    PartnerConnection::query()->create([
        'partner' => 'fireberry',
        'external_org_id' => 'org-users',
        'workspace_id' => $workspace->id,
        'owner_user_id' => $fireberryOwner->id,
        'status' => 'verified',
        'first_seen_at' => now(),
    ]);

    $users = $this->actingAs($admin)->getJson('/admin/users?partner=fireberry')->assertSuccessful()->json('data');
    $workspaces = $this->actingAs($admin)->getJson('/admin/workspaces?partner=fireberry')->assertSuccessful()->json('data');

    expect(collect($users)->pluck('email')->all())->toContain('fireberry-owner@example.test')
        ->and(collect($users)->pluck('email')->all())->not->toContain('plain@example.test')
        ->and($users[0]['partners'][0]['partner'])->toBe('fireberry')
        ->and($workspaces[0]['partners'][0]['partner'])->toBe('fireberry');
});

it('labels partner trial grants on subscriptions', function () {
    $admin = partnerConnectionsAdmin();
    $owner = User::factory()->create(['email' => 'trial-owner@example.test']);
    $subscription = $owner->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'manual_partner_trial_'.Str::random(8),
        'status' => 'active',
        'ends_at' => now()->addDays(14),
    ]);
    ProGrantOffer::query()->create([
        'user_id' => $owner->id,
        'source' => ProGrantOffer::SOURCE_PARTNER_TRIAL,
        'tier' => 'basic',
        'number_of_days' => 14,
        'token' => Str::random(64),
        'status' => ProGrantOffer::STATUS_ACCEPTED,
        'offer_expires_at' => now()->addDays(3),
        'accepted_at' => now(),
        'access_ends_at' => now()->addDays(14),
        'subscription_id' => $subscription->id,
    ]);

    $payload = $this->actingAs($admin)->getJson('/admin/subscriptions')->assertSuccessful()->json('data');

    expect(collect($payload)->firstWhere('id', $subscription->id)['source'])->toBe('partner_trial');
});

it('reports partner funnel counts and medians', function () {
    $admin = partnerConnectionsAdmin();
    $first = PartnerConnection::query()->create([
        'partner' => 'fireberry',
        'external_org_id' => 'org-funnel-1',
        'status' => 'token_connected',
        'first_seen_at' => now()->subDays(2),
        'verified_at' => now()->subDays(2)->addHour(),
        'first_send_at' => now()->subDays(2)->addHours(2),
        'first_completion_at' => now()->subDays(2)->addHours(3),
        'first_write_back_at' => now()->subDays(2)->addHours(4),
    ]);
    PartnerConnection::query()->create([
        'partner' => 'fireberry',
        'external_org_id' => 'org-funnel-2',
        'status' => 'provisional',
        'first_seen_at' => now()->subDay(),
    ]);
    PartnerEvent::query()->create([
        'partner_connection_id' => $first->id,
        'partner' => 'fireberry',
        'external_org_id' => 'org-funnel-1',
        'event' => PartnerEvent::EVENT_FIRST_PREVIEW,
        'value_ms' => 1000,
        'created_at' => now()->subDay(),
    ]);
    PartnerEvent::query()->create([
        'partner_connection_id' => $first->id,
        'partner' => 'fireberry',
        'external_org_id' => 'org-funnel-1',
        'event' => PartnerEvent::EVENT_FIRST_PREVIEW,
        'value_ms' => 3000,
        'created_at' => now()->subDay(),
    ]);

    $payload = $this->actingAs($admin)->getJson('/admin/analytics/partner-funnel?range=7d&partner=fireberry&refresh=1')
        ->assertSuccessful()
        ->json();

    expect($payload['steps'][0]['count'])->toBe(2)
        ->and($payload['steps'][4]['count'])->toBe(1)
        ->and($payload['time_to_value_median_hours'])->toBe(4)
        ->and($payload['time_to_first_preview_ms']['p50'])->toBe(2000);
});
