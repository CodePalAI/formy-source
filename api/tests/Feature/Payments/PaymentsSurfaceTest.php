<?php

use App\Models\AdminAuditLog;
use App\Models\Payments\PaymentConnection;
use Illuminate\Support\Facades\Cache;

/*
|--------------------------------------------------------------------------
| What the client learns about payments
|--------------------------------------------------------------------------
|
| The workspace payload carries the per-workspace answer (state, stored
| terminals, the staff-only test terminal); the public feature flags carry
| only the install-wide launch and the partner link, which is published only
| as a real https URL. The partner link click is counted first-party.
|
*/

beforeEach(function () {
    Cache::flush();
    config([
        'payments.cardcom.enabled' => true,
        'payments.cardcom.customers_enabled' => false,
        'payments.cardcom.workspace_allowlist' => [],
        'payments.cardcom.partner_url' => '',
        'payments.cardcom.partner_benefit_confirmed' => false,
    ]);
});

function paymentsWorkspaceRow(object $test, int $workspaceId): array
{
    return collect($test->getJson(route('open.workspaces.index'))->assertOk()->json())
        ->firstWhere('id', $workspaceId);
}

it('tells every member where payments stand for the workspace', function () {
    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);

    expect(paymentsWorkspaceRow($this, $workspace->id)['payments_state'])->toBe('off');

    config(['payments.cardcom.customers_enabled' => true]);
    app()->forgetScopedInstances();
    expect(paymentsWorkspaceRow($this, $workspace->id)['payments_state'])->toBe('available');

    $member = $this->createUser();
    $workspace->users()->attach($member->id, ['role' => 'user']);
    $this->actingAs($member);
    expect(paymentsWorkspaceRow($this, $workspace->id)['payments_state'])->toBe('available');
});

it('asks a Free workspace to upgrade once payments launch', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    config(['payments.cardcom.customers_enabled' => true]);

    expect(paymentsWorkspaceRow($this, $workspace->id)['payments_state'])->toBe('plan_required');
});

it('keeps the settings tab for stored terminals whatever the switches say, for admins only', function () {
    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);
    PaymentConnection::factory()->create(['workspace_id' => $workspace->id]);
    config(['payments.cardcom.enabled' => false]);

    $row = paymentsWorkspaceRow($this, $workspace->id);
    expect($row['has_payment_connections'])->toBeTrue()
        ->and($row['payments_state'])->toBe('off');

    $member = $this->createUser();
    $workspace->users()->attach($member->id, ['role' => 'user']);
    $this->actingAs($member);
    app()->forgetScopedInstances();
    expect(paymentsWorkspaceRow($this, $workspace->id)['has_payment_connections'])->toBeFalse();
});

it('forgets a terminal once it is disconnected', function () {
    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);
    PaymentConnection::factory()->revoked()->create(['workspace_id' => $workspace->id]);

    expect(paymentsWorkspaceRow($this, $workspace->id)['has_payment_connections'])->toBeFalse();
});

it('does not offer the shared test terminal to a customer', function () {
    $customer = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($customer);

    expect(paymentsWorkspaceRow($this, $workspace->id)['can_use_payment_test_terminal'])->toBeFalse();
});

it('offers the shared test terminal to staff', function () {
    $staff = $this->actingAsAdmin();
    $workspace = $this->createUserWorkspace($staff);

    expect(paymentsWorkspaceRow($this, $workspace->id)['can_use_payment_test_terminal'])->toBeTrue();
});

it('publishes the launch, not the staff pilot, in the public flags', function () {
    config(['payments.cardcom.workspace_allowlist' => [1, 2, 3]]);
    $this->getJson('/content/feature-flags')
        ->assertJsonPath('payments.cardcom', false)
        ->assertJsonPath('payments.enabled', false);

    config(['payments.cardcom.customers_enabled' => true]);
    $this->getJson('/content/feature-flags')->assertJsonPath('payments.cardcom', true);

    config(['payments.cardcom.enabled' => false]);
    $this->getJson('/content/feature-flags')->assertJsonPath('payments.cardcom', false);
});

it('publishes the partner link only as an https URL', function (string $configured, ?string $published) {
    config(['payments.cardcom.partner_url' => $configured]);

    $this->getJson('/content/feature-flags')->assertJsonPath('payments.cardcom_partner_url', $published);
})->with([
    'not set' => ['', null],
    'https' => ['https://www.cardcom.solutions/partner/?ref=formy', 'https://www.cardcom.solutions/partner/?ref=formy'],
    'plain http' => ['http://www.cardcom.solutions/partner', null],
    'a script' => ['javascript:alert(1)', null],
    'not a URL' => ['cardcom partner', null],
]);

it('shows the benefit line only once Cardcom confirmed it', function () {
    $this->getJson('/content/feature-flags')->assertJsonPath('payments.cardcom_partner_benefit', false);

    config(['payments.cardcom.partner_benefit_confirmed' => true]);
    $this->getJson('/content/feature-flags')->assertJsonPath('payments.cardcom_partner_benefit', true);
});

it('counts a partner link click from a signed-in owner, as an integration event', function () {
    config(['audit.categories.integration' => true]);
    $user = $this->actingAsTierUser('lite');

    $this->postJson('/audit/events', [
        'event' => 'integration.cardcom_partner_link_opened',
        'url' => 'https://formy.test/home',
        'properties' => ['surface' => 'settings'],
    ])->assertStatus(202);

    $row = AdminAuditLog::query()->where('action', 'integration.cardcom_partner_link_opened')->sole();
    expect($row->category)->toBe(AdminAuditLog::CATEGORY_INTEGRATION)
        ->and($row->actor_id)->toBe($user->id)
        ->and($row->meta['properties'] ?? null)->toBe(['surface' => 'settings']);
});
