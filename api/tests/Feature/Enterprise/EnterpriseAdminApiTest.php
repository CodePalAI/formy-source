<?php

use App\Models\AdminAuditLog;
use App\Models\AdminSecurityKey;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\Enterprise\EnterpriseCustomerWorkspace;
use App\Models\Enterprise\EnterpriseHoursEntry;
use App\Models\Enterprise\EnterpriseQuotaGrant;
use App\Models\Evidence\EvidenceStepUp;
use App\Models\User;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\Enterprise\EnterpriseAlerts;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Enterprise\EnterpriseHoursBank;
use App\Service\Enterprise\EnterpriseQuarterlyReports;
use App\Service\Enterprise\EnterpriseQuota;
use App\Services\Evidence\Core\Digest;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\ValidationException;
use Tests\Support\EnterpriseFixtures;

function enterpriseAdmin(): User
{
    config(['opnform.admin_emails' => ['enterprise-admin@example.test']]);

    return User::factory()->create(['email' => 'enterprise-admin@example.test', 'name' => 'Staff Admin']);
}

/**
 * A step-up the way the security-key ceremony leaves one: for this purpose
 * and this exact body.
 *
 * @param  array<string, mixed>  $body
 * @return array<string, mixed> the body with its step_up_id
 */
function enterpriseStepUp(User $admin, string $purpose, array $body): array
{
    $stepUp = EvidenceStepUp::query()->create([
        'user_id' => $admin->id,
        'purpose' => $purpose,
        'payload_digest' => Digest::ofValue($body),
        'verified_at' => now(),
        'expires_at' => now()->addMinutes(5),
        'ip_address' => '127.0.0.1',
        'user_agent' => 'test',
    ]);

    return $body + ['step_up_id' => $stepUp->id];
}

beforeEach(function () {
    config(['enterprise.require_step_up' => true]);
});

it('is admin-only', function () {
    $stranger = User::factory()->create();

    $this->getJson('/admin/enterprise/customers')->assertStatus(401);
    $this->actingAs($stranger)->getJson('/admin/enterprise/customers')->assertStatus(403);
    $this->actingAs($stranger)->postJson('/admin/enterprise/customers', ['slug' => 'x', 'name' => 'X'])->assertStatus(403);
});

it('creates a customer and drafts a contract with the quote defaults, audited', function () {
    $admin = enterpriseAdmin();

    $this->actingAs($admin)->postJson('/admin/enterprise/customers', [
        'slug' => 'btl',
        'name' => 'הביטוח הלאומי',
        'legal_name' => 'המוסד לביטוח לאומי',
    ])->assertCreated()->assertJsonPath('data.slug', 'btl')->assertJsonPath('data.status', 'prospect');

    $response = $this->actingAs($admin)->postJson('/admin/enterprise/customers/btl/contracts', [
        'quote_number' => '2026-001',
    ])->assertCreated();

    $response->assertJsonPath('data.status', 'draft')
        ->assertJsonPath('data.price_agorot', 840_000)
        ->assertJsonPath('data.total_agorot', 991_200)
        ->assertJsonPath('data.quotas.ai_units', 5000)
        ->assertJsonPath('data.quotas.messages', 0)
        ->assertJsonPath('data.quotas.support_hours', 12)
        ->assertJsonPath('data.features.sms', false)
        ->assertJsonPath('data.features.whatsapp', false)
        ->assertJsonPath('data.payment_terms', 'eom_30')
        ->assertJsonPath('data.readiness_version', 1)
        ->assertJsonPath('data.readiness_status.ready', false)
        ->assertJsonPath('data.ai_overage_policy', 'pause')
        ->assertJsonPath('data.ai_pack_price_agorot', 100_000)
        ->assertJsonPath('data.hour_rate_agorot', 35_000);

    expect(AdminAuditLog::query()->where('action', 'enterprise.customer.create')->exists())->toBeTrue()
        ->and(AdminAuditLog::query()->where('action', 'enterprise.contract.create')->exists())->toBeTrue();

    $this->actingAs($admin)->getJson('/admin/enterprise/customers')
        ->assertOk()
        ->assertJsonPath('data.0.slug', 'btl')
        ->assertJsonPath('data.0.contract.quote_number', '2026-001');
});

it('activates a legacy draft only with a money step-up for that contract', function () {
    $admin = enterpriseAdmin();
    $customer = EnterpriseFixtures::customer();
    $draft = app(EnterpriseContractLifecycle::class)->draft($customer, ['quote_number' => 'Q-1']);
    $draft->forceFill(['readiness_version' => null])->save();
    $other = app(EnterpriseContractLifecycle::class)->draft(EnterpriseFixtures::customer(), ['quote_number' => 'Q-2']);

    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$draft->id}/activate", [])
        ->assertStatus(403)->assertJsonPath('code', 'step_up_required');

    // A step-up for another contract is refused.
    $wrong = enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, ['target' => 'contract:' . $other->id]);
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$draft->id}/activate", $wrong)
        ->assertStatus(403);

    $body = enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, ['target' => 'contract:' . $draft->id]);
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$draft->id}/activate", $body)
        ->assertOk()
        ->assertJsonPath('data.status', 'active')
        ->assertJsonPath('data.phase', 'active');

    // Spent: the same step-up cannot be used twice.
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$other->id}/activate", $body)->assertStatus(403);

    expect($draft->refresh()->status)->toBe(EnterpriseContract::STATUS_ACTIVE)
        ->and($customer->refresh()->status)->toBe(EnterpriseCustomer::STATUS_ACTIVE)
        ->and(AdminAuditLog::query()->where('action', 'enterprise.contract.activate')->exists())->toBeTrue();
});

it('records a legacy draft PO from the activation dialog only when the term starts', function () {
    $admin = enterpriseAdmin();
    $customer = EnterpriseFixtures::customer();
    $active = EnterpriseFixtures::activeContract($customer);
    $draft = app(EnterpriseContractLifecycle::class)->draft($customer, [
        'quote_number' => 'Q-3', 'starts_at' => $active->starts_at, 'ends_at' => $active->ends_at,
    ]);
    $draft->forceFill(['readiness_version' => null])->save();

    // Overlaps the active term: refused, and the draft keeps no PO.
    $refused = enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, [
        'po_number' => '4500012345', 'target' => 'contract:' . $draft->id,
    ]);
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$draft->id}/activate", $refused)->assertStatus(422);
    expect($draft->refresh()->po_number)->toBeNull();

    // The dialog signs the PO trimmed, and TrimStrings trims the request the
    // same way, so stray spaces typed into the field neither break the
    // step-up nor reach the record.
    $fresh = app(EnterpriseContractLifecycle::class)->draft(EnterpriseFixtures::customer(), ['quote_number' => 'Q-4']);
    $fresh->forceFill(['readiness_version' => null])->save();
    $body = enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, [
        'po_number' => '4500012345', 'target' => 'contract:' . $fresh->id,
    ]);
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$fresh->id}/activate", ['po_number' => ' 4500012345 '] + $body)
        ->assertOk()
        ->assertJsonPath('data.status', 'active')
        ->assertJsonPath('data.po_number', '4500012345');

    expect(AdminAuditLog::query()->where('action', 'enterprise.contract.activate')->latest('id')->first()->meta['po_number'])
        ->toBe('4500012345');
});

it('lets staff edit billing references freely but needs a step-up to change what an active contract pays or gets', function () {
    $admin = enterpriseAdmin();
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer());

    $this->actingAs($admin)->patchJson("/admin/enterprise/contracts/{$contract->id}", [
        'po_number' => 'PO-7788',
        'invoice_number' => 'INV-1',
    ])->assertOk()->assertJsonPath('data.po_number', 'PO-7788');

    $quotas = ['ai_units' => 6000, 'messages' => 6000, 'responses_per_month' => 10000, 'hours' => 20];
    $this->actingAs($admin)->patchJson("/admin/enterprise/contracts/{$contract->id}", ['quotas' => $quotas])
        ->assertStatus(403);

    $body = enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, [
        'quotas' => $quotas,
        'target' => 'contract:' . $contract->id,
    ]);
    $this->actingAs($admin)->patchJson("/admin/enterprise/contracts/{$contract->id}", $body)
        ->assertOk()
        ->assertJsonPath('data.quotas.ai_units', 6000);

    $this->actingAs($admin)->getJson("/admin/enterprise/contracts/{$contract->id}/usage")
        ->assertOk()
        ->assertJsonPath('data.ai.limit', 6000);
});

it('links and unlinks workspaces, refusing one already under another customer', function () {
    $admin = enterpriseAdmin();
    $customer = EnterpriseFixtures::customer(['slug' => 'acme']);
    EnterpriseFixtures::activeContract($customer);
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);

    $this->actingAs($admin)->postJson('/admin/enterprise/customers/acme/workspaces', ['workspace_id' => $workspace->id])
        ->assertCreated();

    $rows = $this->actingAs($admin)->getJson('/admin/enterprise/customers/acme/workspaces')
        ->assertOk()
        ->assertJsonPath('data.0.workspace_id', $workspace->id)
        ->assertJsonPath('data.0.live', true)
        ->assertJsonPath('data.0.members.0.email', $owner->email)
        ->json('data');

    EnterpriseFixtures::customer(['slug' => 'rival']);
    $this->actingAs($admin)->postJson('/admin/enterprise/customers/rival/workspaces', ['workspace_id' => $workspace->id])
        ->assertStatus(422);

    $linkId = $rows[0]['id'];
    $this->actingAs($admin)->deleteJson("/admin/enterprise/customers/acme/workspaces/{$linkId}")->assertStatus(403);
    $body = enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_DESTRUCTIVE, ['target' => 'link:' . $linkId]);
    $this->actingAs($admin)->deleteJson("/admin/enterprise/customers/acme/workspaces/{$linkId}", $body)->assertOk();

    expect(EnterpriseCustomerWorkspace::query()->find($linkId)->unlinked_at)->not->toBeNull()
        ->and(AdminAuditLog::query()->where('action', 'enterprise.workspace.unlink')->exists())->toBeTrue();
});

it('adds an AI pack priced from the contract', function () {
    $admin = enterpriseAdmin();
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer());

    $body = enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, [
        'metric' => 'ai_units',
        'kind' => 'pack',
        'packs' => 2,
        'invoice_ref' => 'INV-PACK-1',
        'target' => 'contract:' . $contract->id,
    ]);

    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/grants", $body)
        ->assertCreated()
        ->assertJsonPath('data.units', 2000)
        ->assertJsonPath('data.price_agorot', 200_000)
        ->assertJsonPath('summary.ai.limit', 7000);

    $grant = EnterpriseQuotaGrant::query()->sole();
    expect($grant->kind)->toBe('pack')->and((int) $grant->created_by_id)->toBe($admin->id);

    // Packs are for AI only, and adjustments need a reason.
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/grants", [
        'metric' => 'messages', 'kind' => 'pack', 'packs' => 1,
    ])->assertStatus(422);
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/grants", [
        'metric' => 'messages', 'kind' => 'adjustment', 'units' => 500,
    ])->assertStatus(422)->assertJsonValidationErrors('reason');
});

it('pauses and resumes AI without a step-up, audited', function () {
    $admin = enterpriseAdmin();
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer());

    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/ai/pause", ['reason' => 'awaiting PO'])
        ->assertOk()
        ->assertJsonPath('data.ai.level', 'paused');
    expect($contract->refresh()->ai_paused_at)->not->toBeNull();

    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/ai/resume")
        ->assertOk()
        ->assertJsonPath('data.ai.level', 'ok');

    expect(AdminAuditLog::query()->whereIn('action', ['enterprise.ai.pause', 'enterprise.ai.resume'])->count())->toBe(2);
});

it('runs an hours request from estimate to done and deducts the actual time', function () {
    Mail::fake();
    $admin = enterpriseAdmin();
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer());

    $id = $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/hours", [
        'title' => 'ייצוא מותאם',
        'category' => 'feature',
        'estimate_hours' => 4,
    ])->assertCreated()->assertJsonPath('data.status', 'estimate')->json('data.id');

    $this->actingAs($admin)->postJson("/admin/enterprise/hours/{$id}/transition", ['status' => 'approved'])
        ->assertStatus(422);
    $this->actingAs($admin)->postJson("/admin/enterprise/hours/{$id}/transition", [
        'status' => 'approved',
        'approved_by_name' => 'דנה כהן',
        'approval_ref' => 'Written scope TEST',
        'approval_scope' => EnterpriseHoursEntry::findOrFail($id)->approvalScope(),
    ])->assertOk()->assertJsonPath('data.status', 'approved');

    $this->actingAs($admin)->postJson("/admin/enterprise/hours/{$id}/transition", ['status' => 'done', 'actual_hours' => 3.3])
        ->assertStatus(422);
    $this->actingAs($admin)->postJson("/admin/enterprise/hours/{$id}/transition", ['status' => 'done', 'actual_hours' => 3.5])
        ->assertOk()
        ->assertJsonPath('summary.used_hours', 3.5)
        ->assertJsonPath('summary.remaining_hours', 16.5);

    // A bug fix is never deducted.
    $bug = $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/hours", [
        'title' => 'תיקון', 'category' => 'bugfix',
    ])->json('data.id');
    expect(EnterpriseHoursEntry::query()->find($bug)->deduct_from)->toBe('none');

    $this->actingAs($admin)->deleteJson("/admin/enterprise/hours/{$bug}")->assertStatus(403);
    $body = enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_DESTRUCTIVE, ['target' => 'hours:' . $bug]);
    $this->actingAs($admin)->deleteJson("/admin/enterprise/hours/{$bug}", $body)->assertOk();

    $csv = $this->actingAs($admin)->get("/admin/enterprise/contracts/{$contract->id}/hours/export")->assertOk()->streamedContent();
    expect($csv)->toContain('ייצוא מותאם')->toContain('3.5');
});

it('shows an approved rate only for capped approvals without changing billed hours', function (int $version, ?int $cap, ?int $rate, int $amount) {
    $admin = enterpriseAdmin();
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer(), [
        'hour_rate_agorot' => 50000, 'quotas' => ['hours' => 0],
    ]);
    $entry = $contract->hoursEntries()->create([
        'title' => 'Historical rate display', 'category' => 'feature', 'deduct_from' => 'overage',
        'status' => 'done', 'accounting_version' => $version, 'actual_half_hours' => 4,
        'approved_half_hours' => $cap, 'approved_hour_rate_agorot' => 35000, 'completed_at' => now(),
    ]);
    $this->actingAs($admin)->getJson("/admin/enterprise/contracts/{$contract->id}/hours")->assertOk()
        ->assertJsonPath('data.0.approved_hour_rate_agorot', $rate)
        ->assertJsonPath('summary.overage_hours', 2)
        ->assertJsonPath('summary.overage_agorot', $amount);
    $csv = $this->actingAs($admin)->get("/admin/enterprise/contracts/{$contract->id}/hours/export")->assertOk()->streamedContent();
    $lines = preg_split('/\r?\n/', rtrim(substr($csv, 3)));
    $row = str_getcsv($lines[1], ',', '"', '\\');
    expect($row[11])->toBe($rate === null ? '' : (string) ($rate / 100))
        ->and($entry->fresh()->approved_hour_rate_agorot)->toBe(35000);
})->with([
    'legacy contract rate applies' => [1, null, null, 100000],
    'capped approval rate applies' => [2, 4, 35000, 70000],
]);

it('keeps the actual time on a done hours entry', function () {
    $admin = enterpriseAdmin();
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer());

    $id = $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/hours", [
        'title' => 'ייצוא מותאם', 'category' => 'feature', 'estimate_hours' => 3,
    ])->json('data.id');
    $this->actingAs($admin)->postJson("/admin/enterprise/hours/{$id}/transition", [
        'status' => 'approved', 'approved_by_name' => 'דנה כהן', 'approval_ref' => 'Written scope TEST',
        'approval_scope' => EnterpriseHoursEntry::findOrFail($id)->approvalScope(),
    ])->assertOk();
    $this->actingAs($admin)->postJson("/admin/enterprise/hours/{$id}/transition", ['status' => 'done'])
        ->assertStatus(422)
        ->assertJsonPath('errors.actual_hours.0', trans('enterprise.errors.actual_required'));
    $this->actingAs($admin)->postJson("/admin/enterprise/hours/{$id}/transition", ['status' => 'done', 'actual_hours' => 2.5])
        ->assertOk()
        ->assertJsonPath('summary.used_hours', 2.5);

    // Clearing the time would drop the hours from the bank while the entry still reads done.
    $this->actingAs($admin)->patchJson("/admin/enterprise/hours/{$id}", ['actual_hours' => null])
        ->assertStatus(422)
        ->assertJsonValidationErrors('actual_hours');
    expect(EnterpriseHoursEntry::query()->find($id)->actual_half_hours)->toBe(5);

    $this->actingAs($admin)->patchJson("/admin/enterprise/hours/{$id}", ['actual_hours' => 3])
        ->assertOk()
        ->assertJsonPath('summary.used_hours', 3);
});

it('refuses a new hours request on a cancelled contract, and lets the open ones finish', function () {
    $admin = enterpriseAdmin();
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer(['slug' => 'hours-cancel-test']));
    // Production answers in Hebrew whatever the caller asks (SetLocale).
    app()->setLocale('he');

    $open = $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/hours", [
        'title' => 'ייצוא מותאם', 'category' => 'feature', 'estimate_hours' => 2,
    ])->assertCreated()->json('data.id');

    app(EnterpriseContractLifecycle::class)->cancel($contract, 'הלקוח ביקש לסיים');

    $refused = trans('enterprise.errors.hours_contract_cancelled');
    expect($refused)->toStartWith('החוזה בוטל');
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/hours", [
        'title' => 'דוח חודשי', 'category' => 'feature', 'estimate_hours' => 1,
    ])->assertStatus(422)
        ->assertJsonPath('message', $refused)
        ->assertJsonPath('errors.contract.0', $refused);

    // The contract is the reason, so a request with fields missing hears that first.
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/hours", [])
        ->assertStatus(422)
        ->assertJsonPath('errors.contract.0', $refused)
        ->assertJsonMissingValidationErrors(['title', 'category']);

    // No caller inside the app can open one either.
    expect(fn () => app(EnterpriseHoursBank::class)->create($contract, ['title' => 'תמיכה', 'category' => 'support'], $admin))
        ->toThrow(ValidationException::class, $refused);

    expect(EnterpriseHoursEntry::query()->where('enterprise_contract_id', $contract->id)->count())->toBe(1)
        ->and(AdminAuditLog::query()->where('action', 'enterprise.hours.create')->count())->toBe(1);

    // The request opened before the cancellation still finishes, and its time is deducted.
    $this->actingAs($admin)->postJson("/admin/enterprise/hours/{$open}/transition", [
        'status' => 'approved', 'approved_by_name' => 'דנה כהן', 'approval_ref' => 'Written scope TEST',
        'approval_scope' => EnterpriseHoursEntry::findOrFail($open)->approvalScope(),
    ])->assertOk();
    $this->actingAs($admin)->postJson("/admin/enterprise/hours/{$open}/transition", ['status' => 'done', 'actual_hours' => 1.5])
        ->assertOk()
        ->assertJsonPath('data.status', 'done')
        ->assertJsonPath('summary.used_hours', 1.5);
});

it('shows the customer page by slug with its people, contract and recent activity', function () {
    $admin = enterpriseAdmin();
    $customer = EnterpriseFixtures::customer(['slug' => 'btl-test']);
    $contract = EnterpriseFixtures::activeContract($customer);
    $person = User::factory()->create();

    $this->actingAs($admin)->postJson('/admin/enterprise/customers/btl-test/users', ['email' => $person->email])
        ->assertCreated()
        ->assertJsonPath('data.role', 'customer_admin');
    $this->actingAs($admin)->postJson('/admin/enterprise/customers/btl-test/users', ['email' => 'nobody@example.test'])
        ->assertStatus(422);
    $this->actingAs($admin)->postJson('/admin/enterprise/customers/btl-test/contacts', [
        'name' => 'דנה כהן', 'email' => 'dana@example.test', 'is_primary' => true, 'receives_alerts' => true,
    ])->assertCreated();
    $this->actingAs($admin)->postJson('/admin/enterprise/customers/btl-test/notes', ['body' => 'הזמנת רכש בדרך'])
        ->assertCreated();

    $this->actingAs($admin)->getJson('/admin/enterprise/customers/btl-test')
        ->assertOk()
        ->assertJsonPath('data.current_contract.id', $contract->id)
        ->assertJsonPath('data.people.0.user.email', $person->email)
        ->assertJsonPath('data.contacts.0.name', 'דנה כהן');

    $this->actingAs($admin)->getJson("/admin/enterprise/customers/{$customer->id}/activity")
        ->assertOk()
        ->assertJsonFragment(['action' => 'enterprise.person.add']);

    $this->actingAs($admin)->getJson("/admin/enterprise/contracts/{$contract->id}/alerts")
        ->assertOk()
        ->assertJsonPath('recipients', [$person->email, 'dana@example.test']);

    $this->actingAs($admin)->getJson("/admin/enterprise/contracts/{$contract->id}/profitability")
        ->assertOk()
        ->assertJsonPath('data.revenue.base_agorot', (int) $contract->price_agorot);
});

it('tells the viewer up front whether their security key can approve a guarded write yet', function () {
    $this->freezeSecond();
    $admin = enterpriseAdmin();
    EnterpriseFixtures::customer(['slug' => 'btl-test']);
    $key = fn (string $id, array $extra = []) => AdminSecurityKey::query()->create($extra + [
        'user_id' => $admin->id, 'name' => $id, 'credential_id' => $id, 'credential' => ['test' => true], 'sign_count' => 0,
    ]);

    $this->actingAs($admin)->getJson('/admin/enterprise/customers/btl-test')
        ->assertOk()
        ->assertJsonPath('data.security_key', ['state' => 'none', 'not_before' => null]);

    $key('revoked', ['revoked_at' => now()]);
    $this->actingAs($admin)->getJson('/admin/enterprise/customers/btl-test')
        ->assertJsonPath('data.security_key.state', 'none');

    $key('fresh');
    $this->actingAs($admin)->getJson('/admin/enterprise/customers/btl-test')
        ->assertJsonPath('data.security_key', ['state' => 'cooling_off', 'not_before' => now()->addHours(24)->toJSON()]);

    $this->travel(24)->hours();
    $this->actingAs($admin)->getJson('/admin/enterprise/customers/btl-test')
        ->assertJsonPath('data.security_key', ['state' => 'ready', 'not_before' => null]);
});

it('charts the linked workspaces\' responses by month against the contract threshold', function () {
    $admin = enterpriseAdmin();
    $customer = EnterpriseFixtures::customer(['slug' => 'responses-test']);
    EnterpriseFixtures::activeContract($customer);
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    EnterpriseFixtures::link($customer, $workspace);
    $busy = $this->createForm($owner, $workspace, ['title' => 'טופס עמוס']);
    $quiet = $this->createForm($owner, $workspace, ['title' => 'טופס שקט']);
    $outside = $this->createForm($owner, $this->createUserWorkspace($owner));

    foreach ([$busy, $busy, $busy, $quiet, $outside] as $form) {
        $form->submissions()->create(['data' => ['name' => 'x'], 'status' => 'completed']);
    }
    $this->travelTo(now()->timezone('Asia/Jerusalem')->subMonthNoOverflow()->startOfMonth()->addDays(3), function () use ($busy) {
        $busy->submissions()->create(['data' => ['name' => 'x'], 'status' => 'completed']);
    });

    $response = $this->actingAs($admin)->getJson('/admin/enterprise/customers/responses-test/responses')
        ->assertOk()
        ->assertJsonPath('threshold', 10000)
        ->assertJsonPath('data.workspaces.0.workspace_id', $workspace->id)
        ->assertJsonPath('data.workspaces.0.count', 4)
        ->assertJsonPath('data.forms.0.form_id', $busy->id)
        ->assertJsonPath('data.forms.0.count', 3)
        ->assertJsonPath('data.forms.1.form_id', $quiet->id);

    $months = $response->json('data.months');
    expect($months)->toHaveCount(12)
        ->and(end($months)['count'])->toBe(4)
        ->and($months[10]['count'])->toBe(1);

    $this->actingAs(User::factory()->create())->getJson('/admin/enterprise/customers/responses-test/responses')->assertStatus(403);
});

it('keeps a null response watch unwatched across alerts summaries and the customer quarterly report', function () {
    Mail::fake();
    $this->travelTo(CarbonImmutable::parse('2026-03-15 12:00:00', 'UTC'));
    $admin = enterpriseAdmin();
    $customer = EnterpriseFixtures::customer(['slug' => 'unwatched-responses']);
    $contract = EnterpriseFixtures::activeContract(
        $customer,
        ['quotas' => ['responses_per_month' => null]],
        CarbonImmutable::parse('2026-01-01', 'UTC'),
        CarbonImmutable::parse('2027-01-01', 'UTC'),
    );
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    EnterpriseFixtures::link($customer, $workspace);
    $form = $this->createForm($owner, $workspace);
    foreach (range(1, 3) as $ignored) {
        $form->submissions()->create(['data' => [], 'status' => 'completed']);
    }
    expect($contract->quota('responses_per_month'))->toBeNull()
        ->and(app(EnterpriseAlerts::class)->evaluate($contract, withResponses: true))->toBe(0)
        ->and(DB::table('enterprise_alerts')->where('enterprise_contract_id', $contract->id)->where('metric', 'responses')->count())->toBe(0);
    Mail::assertNothingOutgoing();
    $this->actingAs($admin)->getJson('/admin/enterprise/customers/unwatched-responses')->assertOk()
        ->assertJsonPath('data.responses_threshold', null)
        ->assertJsonPath('data.responses_month', 3)
        ->assertJsonMissingPath('data.responses_percent');
    $history = $this->actingAs($admin)->getJson('/admin/enterprise/customers/unwatched-responses/responses')->assertOk()
        ->assertJsonPath('threshold', null)->json('data.months');
    expect(end($history))->toBe(['month' => '2026-03', 'count' => 3]);
    foreach ($history as $row) {
        expect($row)->not->toHaveKey('percent');
    }

    $this->travelTo(CarbonImmutable::parse('2026-04-02', 'UTC'));
    $reports = app(EnterpriseQuarterlyReports::class);
    $data = $reports->data($contract, $reports->quarter($contract, 1, 1));
    expect($data['responses']['threshold'])->toBeNull()
        ->and(array_sum(array_column($data['responses']['months'], 'count')))->toBe(3);
    foreach ($data['responses']['months'] as $month) {
        expect($month['over'])->toBeFalse()->and($month)->not->toHaveKey('percent');
    }
    $html = view('enterprise.quarterly-report', ['data' => $data, 'studioColumns' => []])->render();
    $heading = '<h2>'.e(trans('enterprise.report_doc.responses_title')).'</h2>';
    expect($html)->toContain($heading);
    $section = explode($heading, $html, 2)[1];
    expect($section)->not->toContain('0%')
        ->not->toContain(trans('enterprise.report_doc.responses_note', ['threshold' => 0]))
        ->not->toContain('nowrap over');
});

it('charts each pool through the contract year: used so far, the limit as packs land, and where the rate takes it', function () {
    $admin = enterpriseAdmin();
    $start = CarbonImmutable::parse('2026-11-01 00:00:00', 'UTC');
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer(), [], $start, $start->addYearNoOverflow());
    $quota = app(EnterpriseQuota::class);
    $charge = function (string $when, int $units, string $key) use ($contract, $quota) {
        $this->travelTo(CarbonImmutable::parse($when, 'UTC'), fn () => $quota->charge($contract, EnterpriseContract::METRIC_AI, $units, $key, [
            'operation' => EnterpriseAiQuota::OP_ADJUSTMENT,
        ]));
    };

    $charge('2026-11-01 08:00:00', 3, 'series:1');
    // The last minute of a contract day is still that day.
    $charge('2026-11-03 23:59:00', 5, 'series:2');
    $charge('2026-11-03 10:00:00', 4, 'series:refunded');
    $quota->refund('series:refunded', 'test');
    $this->travelTo(CarbonImmutable::parse('2026-11-04 09:00:00', 'UTC'), fn () => $quota->addGrant($contract, EnterpriseContract::METRIC_AI, 'pack', 1000));

    $this->travelTo(CarbonImmutable::parse('2026-11-11 12:00:00', 'UTC'));
    $data = $this->actingAs($admin)->getJson("/admin/enterprise/contracts/{$contract->id}/usage")
        ->assertOk()
        ->json('data');

    $ai = $data['series']['ai_units'];
    expect($ai['first_day'])->toBe('2026-11-01')
        ->and($ai['today'])->toBe(10)
        ->and($ai['used'])->toHaveCount(365)
        ->and(array_slice($ai['used'], 0, 4))->toBe([3, 3, 8, 8])
        ->and($ai['used'][10])->toBe(8)
        ->and($ai['used'][11])->toBeNull()
        ->and(array_slice($ai['limit'], 2, 2))->toBe([5000, 6000])
        ->and($ai['limit'][364])->toBe(6000)
        ->and($ai['projected'][9])->toBeNull()
        ->and($ai['projected'][10])->toBe(8)
        // 8 units in ten and a half days, carried to the year's end: the forecast's projection.
        ->and($ai['projected'][364])->toBe(278)
        ->and($data['forecast']['ai_units']['projected'])->toBe(278);

    $messages = $data['series']['messages'];
    expect(array_unique(array_slice($messages['used'], 0, 11)))->toBe([0])
        ->and($messages['used'][11])->toBeNull()
        ->and(array_unique($messages['limit']))->toBe([6000]);

    // A pool with no limit has no course to chart; once the term is over every day is actual.
    $contract->forceFill(['quotas' => ['messages' => null] + $contract->quotas])->save();
    $this->travelTo(CarbonImmutable::parse('2027-11-05 12:00:00', 'UTC'));
    $after = $this->actingAs($admin)->getJson("/admin/enterprise/contracts/{$contract->id}/usage")->assertOk()->json('data.series');
    expect($after['messages'])->toBeNull()
        ->and($after['ai_units']['today'])->toBeNull()
        ->and($after['ai_units']['used'][364])->toBe(8)
        ->and(array_unique($after['ai_units']['projected']))->toBe([null]);
});

it('keeps a past contract readable but closes its pools to packs and adjustments', function () {
    $admin = enterpriseAdmin();
    $customer = EnterpriseFixtures::customer(['slug' => 'history-test']);
    $ended = CarbonImmutable::now()->subDays(5)->startOfDay();
    $old = EnterpriseFixtures::activeContract($customer, [], $ended->subYearNoOverflow(), $ended);
    $contracts = app(EnterpriseContracts::class);

    // In grace with no successor, the final balance can still be topped up.
    expect($old->phase())->toBe(EnterpriseContract::PHASE_GRACE)
        ->and($contracts->poolIsOpen($old))->toBeTrue();

    $renewal = EnterpriseFixtures::activeContract($customer, ['quote_number' => 'TEST-RENEWAL'], $ended);
    $draft = app(EnterpriseContractLifecycle::class)->draft($customer, ['quote_number' => 'TEST-NEXT']);

    // Once the renewal has taken over, the old contract is history and the
    // renewal takes packs. The next draft's pools open when it is activated.
    $this->actingAs($admin)->getJson('/admin/enterprise/customers/history-test')
        ->assertOk()
        ->assertJsonPath('data.current_contract.id', $renewal->id)
        ->assertJsonPath('data.current_contract.pool_open', true)
        ->assertJsonPath('data.contracts.0.id', $draft->id)
        ->assertJsonPath('data.contracts.0.pool_open', false)
        ->assertJsonPath('data.contracts.1.id', $renewal->id)
        ->assertJsonPath('data.contracts.2.id', $old->id)
        ->assertJsonPath('data.contracts.2.pool_open', false);

    $pack = enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, [
        'metric' => 'ai_units', 'kind' => 'pack', 'packs' => 1, 'target' => 'contract:' . $old->id,
    ]);
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$old->id}/grants", $pack)
        ->assertStatus(422)
        ->assertJsonValidationErrors('kind');
    $adjustment = enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, [
        'metric' => 'messages', 'kind' => 'adjustment', 'units' => 500, 'reason' => 'goodwill', 'target' => 'contract:' . $old->id,
    ]);
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$old->id}/grants", $adjustment)
        ->assertStatus(422)
        ->assertJsonValidationErrors('kind');
    expect(EnterpriseQuotaGrant::query()->count())->toBe(0);

    // Its year stays readable, as a year that has ended.
    $quota = app(EnterpriseQuota::class);
    $quota->charge($old, EnterpriseContract::METRIC_AI, 7, 'history:old', ['operation' => 'studio.chat']);
    $past = $this->actingAs($admin)->getJson("/admin/enterprise/contracts/{$old->id}/usage")->assertOk()->json('data');
    expect($past['ai']['used'])->toBe(7)
        ->and($past['forecast']['ai_units']['ended'])->toBeTrue()
        ->and($past['forecast']['ai_units']['projected'])->toBe(7)
        ->and($past['forecast']['ai_units']['exhausts_at'])->toBeNull();
    $this->actingAs($admin)->getJson("/admin/enterprise/contracts/{$renewal->id}/usage")
        ->assertOk()
        ->assertJsonPath('data.forecast.ai_units.ended', false)
        ->assertJsonPath('data.ai.used', 0);

    // The renewal takes the pack.
    $pack = enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, [
        'metric' => 'ai_units', 'kind' => 'pack', 'packs' => 1, 'target' => 'contract:' . $renewal->id,
    ]);
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$renewal->id}/grants", $pack)
        ->assertCreated()
        ->assertJsonPath('summary.ai.limit', 6000);

    // Past its grace, a contract nobody renewed is history too.
    $lone = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer(), [], $ended->subDays(30)->subYearNoOverflow(), $ended->subDays(30));
    expect($lone->phase())->toBe(EnterpriseContract::PHASE_EXPORT_ONLY)
        ->and($contracts->poolIsOpen($lone))->toBeFalse();
});

it('renews a nullable legacy allowance only with explicit new quotas and leaves the live term unchanged', function () {
    $admin = enterpriseAdmin();
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer(), [
        'quotas' => ['ai_units' => null, 'messages' => null, 'hours' => null],
    ]);
    $before = (array) DB::table('enterprise_contracts')->where('id', $contract->id)->first();
    expect($before['readiness_version'])->toBeNull()->and($before['payment_terms'])->toBe('net_30');
    expect($contract->quotas)->not->toHaveKey('support_hours');
    $path = "/admin/enterprise/contracts/{$contract->id}/renew";
    $quotas = ['ai_units' => 5000, 'messages' => 0, 'hours' => 20, 'support_hours' => 12];
    $this->postJson($path, ['quotas' => $quotas])->assertUnauthorized();
    $this->actingAs(User::factory()->create())->postJson($path, ['quotas' => $quotas])->assertForbidden();
    $this->actingAs($admin)->postJson($path)->assertUnprocessable()->assertJsonValidationErrors('quotas.ai_units');
    $this->actingAs($admin)->postJson($path, ['quotas' => ['hours' => -1]])
        ->assertUnprocessable()->assertJsonValidationErrors('quotas.hours');
    $this->actingAs($admin)->postJson($path, ['quotas' => ['ai_units' => 5000, 'messages' => 0, 'hours' => 20]])
        ->assertUnprocessable()->assertJsonValidationErrors('quotas.support_hours');
    expect($contract->customer->contracts()->count())->toBe(1);

    $id = $this->actingAs($admin)->postJson($path, ['quotas' => $quotas])->assertCreated()
        ->assertJsonPath('data.status', 'draft')
        ->assertJsonPath('data.readiness_status.ready', false)
        ->assertJsonPath('data.readiness.checks', [])
        ->assertJsonPath('data.renewed_from_id', $contract->id)
        ->json('data.id');
    $next = EnterpriseContract::findOrFail($id);
    expect($next->quotas)->toMatchArray($quotas)
        ->and($next->activation_readiness)->toBeNull()
        ->and($next->starts_at->equalTo($contract->ends_at))->toBeTrue()
        ->and((array) DB::table('enterprise_contracts')->where('id', $contract->id)->first())->toBe($before);
    $audit = AdminAuditLog::query()->where('action', 'enterprise.contract.renew')->sole();
    expect($audit->actor_id)->toBe($admin->id)
        ->and($audit->meta['contract_id'])->toBe($contract->id)
        ->and($audit->meta['renewal_id'])->toBe($id)
        ->and($audit->meta['quota_overrides'])->toBe($quotas)
        ->and($audit->meta['resulting_quotas'])->toBe($next->quotas);

    $activate = "/admin/enterprise/contracts/{$id}/activate";
    $this->actingAs($admin)->postJson($activate)->assertForbidden()->assertJsonPath('code', 'step_up_required');
    $body = enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, ['target' => 'contract:'.$id]);
    $this->actingAs($admin)->postJson($activate, $body)->assertUnprocessable()->assertJsonValidationErrors('readiness');
    expect($next->fresh()->status)->toBe('draft')->and($next->fresh()->activation_readiness)->toBeNull();
    $this->actingAs($admin)->postJson($path)->assertCreated()->assertJsonPath('data.id', $id);
    $this->actingAs($admin)->postJson($path, ['quotas' => ['ai_units' => 9000]])
        ->assertUnprocessable()->assertJsonValidationErrors('quotas');
    expect($next->fresh()->quota('ai_units'))->toBe(5000)
        ->and((array) DB::table('enterprise_contracts')->where('id', $contract->id)->first())->toBe($before);
});

it('names every missing renewal allowance in the validation response', function () {
    $admin = enterpriseAdmin();
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer());
    $contract->forceFill(['quotas' => []])->save();
    app()->setLocale('he');
    $response = $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/renew")
        ->assertUnprocessable();
    $keys = ['ai_units', 'messages', 'hours', 'support_hours'];
    $errors = $response->json('errors');
    expect(array_keys($errors))->toEqualCanonicalizing(array_map(fn ($key) => 'quotas.'.$key, $keys));
    foreach ($keys as $key) {
        expect($errors['quotas.'.$key][0])
            ->toContain(trans('enterprise.readiness.items.quota_'.$key, [], 'he'))
            ->not->toContain(':quota');
    }
    expect($contract->customer->contracts()->count())->toBe(1);
});

it('rejects invalid renewal quota proposals before creating or changing a contract', function (array $quotas, string $field) {
    $admin = enterpriseAdmin();
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer());
    $before = (array) DB::table('enterprise_contracts')->where('id', $contract->id)->first();
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/renew", ['quotas' => $quotas])
        ->assertUnprocessable()->assertJsonValidationErrors($field);
    expect($contract->customer->contracts()->count())->toBe(1)
        ->and((array) DB::table('enterprise_contracts')->where('id', $contract->id)->first())->toBe($before)
        ->and(AdminAuditLog::query()->where('action', 'enterprise.contract.renew')->count())->toBe(0);
})->with([
    'negative' => [['hours' => -1], 'quotas.hours'],
    'fractional' => [['hours' => 1.5], 'quotas.hours'],
    'not numeric' => [['messages' => 'many'], 'quotas.messages'],
    'over maximum' => [['ai_units' => 100000001], 'quotas.ai_units'],
    'unknown key' => [['storage_bytes' => 1000], 'quotas'],
    'unresolved null' => [['ai_units' => null], 'quotas.ai_units'],
]);

it('merges partial renewal proposals into the new term and accepts the exact input ceiling', function () {
    $admin = enterpriseAdmin();
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer(), [
        'quotas' => ['ai_units' => null, 'messages' => 400, 'hours' => 25, 'support_hours' => 7, 'responses_per_month' => 321],
    ]);
    $before = (array) DB::table('enterprise_contracts')->where('id', $contract->id)->first();
    $id = $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/renew", [
        'quotas' => ['ai_units' => 100000000],
    ])->assertCreated()->assertJsonPath('data.readiness_status.ready', false)->json('data.id');
    expect(EnterpriseContract::findOrFail($id)->quotas)->toEqual([
        'ai_units' => 100000000, 'messages' => 400, 'responses_per_month' => 321, 'hours' => 25, 'support_hours' => 7,
    ])->and((array) DB::table('enterprise_contracts')->where('id', $contract->id)->first())->toBe($before);
    $audit = AdminAuditLog::query()->where('action', 'enterprise.contract.renew')->sole();
    expect($audit->meta['quota_overrides'])->toBe(['ai_units' => 100000000])
        ->and($audit->meta['resulting_quotas'])->toBe(EnterpriseContract::findOrFail($id)->quotas);
});

it('requires each missing bounded legacy quota explicitly instead of copying a default', function (string $missing) {
    $admin = enterpriseAdmin();
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer());
    $known = ['ai_units' => 5000, 'messages' => 0, 'hours' => 20, 'support_hours' => 12, 'responses_per_month' => null];
    $legacy = $known;
    unset($legacy[$missing]);
    $contract->forceFill(['quotas' => $legacy])->save();
    $before = (array) DB::table('enterprise_contracts')->where('id', $contract->id)->first();
    $path = "/admin/enterprise/contracts/{$contract->id}/renew";
    $this->actingAs($admin)->postJson($path)->assertUnprocessable()->assertJsonValidationErrors('quotas.'.$missing);
    expect($contract->customer->contracts()->count())->toBe(1);
    $id = $this->actingAs($admin)->postJson($path, ['quotas' => [$missing => $known[$missing]]])
        ->assertCreated()->json('data.id');
    expect(EnterpriseContract::findOrFail($id)->quotas)->toEqual($known)
        ->and((array) DB::table('enterprise_contracts')->where('id', $contract->id)->first())->toBe($before);
})->with(['ai_units', 'messages', 'hours', 'support_hours']);

it('does not invent a response-watch threshold absent from the legacy quota map', function () {
    $admin = enterpriseAdmin();
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer(), ['quotas' => ['support_hours' => 7]]);
    $legacy = $contract->quotas;
    unset($legacy['responses_per_month']);
    $contract->forceFill(['quotas' => $legacy])->save();
    $before = (array) DB::table('enterprise_contracts')->where('id', $contract->id)->first();
    $id = $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/renew")->assertCreated()->json('data.id');
    expect(EnterpriseContract::findOrFail($id)->quotas)->toHaveKey('responses_per_month')
        ->and(EnterpriseContract::findOrFail($id)->quota('responses_per_month'))->toBeNull()
        ->and((array) DB::table('enterprise_contracts')->where('id', $contract->id)->first())->toBe($before);
    $audit = AdminAuditLog::query()->where('action', 'enterprise.contract.renew')->sole();
    expect($audit->meta['quota_overrides'])->toBe([])
        ->and($audit->meta['resulting_quotas']['responses_per_month'])->toBeNull();
});

it('does not silently resolve nullable quotas omitted from a partial renewal proposal', function () {
    $admin = enterpriseAdmin();
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer(), [
        'quotas' => ['ai_units' => null, 'messages' => null],
    ]);
    $before = (array) DB::table('enterprise_contracts')->where('id', $contract->id)->first();
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/renew", [
        'quotas' => ['ai_units' => 5000],
    ])->assertUnprocessable()->assertJsonValidationErrors('quotas.messages');
    expect($contract->customer->contracts()->count())->toBe(1)
        ->and((array) DB::table('enterprise_contracts')->where('id', $contract->id)->first())->toBe($before);
});

it('keeps a legacy draft pool shut until activation so a pack lands in the year it was sold for', function () {
    $admin = enterpriseAdmin();
    $customer = EnterpriseFixtures::customer();
    $lifecycle = app(EnterpriseContractLifecycle::class);
    $draft = $lifecycle->draft($customer, ['quote_number' => 'TEST-DRAFT']);
    $draft->forceFill(['readiness_version' => null])->save();
    $pack = fn () => enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, [
        'metric' => 'ai_units', 'kind' => 'pack', 'packs' => 1, 'target' => 'contract:' . $draft->id,
    ]);

    // A draft has no contract year yet: the one a pack would be filed under
    // is only fixed by the date it is activated with.
    expect(app(EnterpriseContracts::class)->poolIsOpen($draft))->toBeFalse();
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$draft->id}/grants", $pack())
        ->assertStatus(422)
        ->assertJsonPath('errors.kind.0', trans('enterprise.errors.pool_not_started'));
    expect(EnterpriseQuotaGrant::query()->count())->toBe(0);

    $lifecycle->activate($draft, CarbonImmutable::now()->subDays(2)->startOfDay());
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$draft->id}/grants", $pack())
        ->assertCreated()
        ->assertJsonPath('summary.ai.limit', 6000);

    expect(EnterpriseQuotaGrant::query()->sole()->period_start->equalTo($draft->refresh()->starts_at))->toBeTrue();
});

it('refuses new dates that would strand a contract year\'s usage, and lets the end move', function () {
    $admin = enterpriseAdmin();
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer());
    $start = $contract->starts_at;
    $patch = fn (array $dates) => $this->actingAs($admin)->patchJson(
        "/admin/enterprise/contracts/{$contract->id}",
        enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, $dates + ['target' => 'contract:' . $contract->id]),
    );

    // Before anything is charged, the start can still move.
    $patch(['starts_at' => $start->subDays(3)->toIso8601String()])->assertOk();
    $start = $contract->refresh()->starts_at;

    app(EnterpriseQuota::class)->charge($contract, EnterpriseContract::METRIC_AI, 5, 'dates:charge', ['operation' => 'studio_chat']);

    // Once it is, moving the start would leave the charge in a year the
    // contract no longer has.
    $patch(['starts_at' => $start->addDays(2)->toIso8601String()])
        ->assertStatus(422)
        ->assertJsonPath('errors.starts_at.0', trans('enterprise.errors.year_has_usage', [
            'date' => $start->setTimezone('Asia/Jerusalem')->format('d/m/Y'),
        ]));
    expect($contract->refresh()->starts_at->equalTo($start))->toBeTrue();

    // The end can move: the year still starts on the same day.
    $patch(['ends_at' => $contract->ends_at->addMonthsNoOverflow(1)->toIso8601String()])->assertOk();
    $this->actingAs($admin)->getJson("/admin/enterprise/contracts/{$contract->id}/usage")
        ->assertOk()
        ->assertJsonPath('data.ai.used', 5);
});

it('cancels a contract for good: its term is locked, its billing stays open, and a new draft takes over', function () {
    $admin = enterpriseAdmin();
    $customer = EnterpriseFixtures::customer(['slug' => 'cancel-test']);
    $contract = EnterpriseFixtures::activeContract($customer);
    $target = ['target' => 'contract:' . $contract->id];
    $reason = ['reason' => 'הלקוח ביקש לסיים'];
    // Production answers in Hebrew whatever the caller asks (SetLocale), and
    // the note stays on the contract for staff who read it in Hebrew.
    app()->setLocale('he');

    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/cancel", $reason)
        ->assertStatus(403)->assertJsonPath('code', 'step_up_required');

    $body = enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_DESTRUCTIVE, $reason + $target);
    $this->actingAs($admin)->postJson("/admin/enterprise/contracts/{$contract->id}/cancel", $body)
        ->assertOk()
        ->assertJsonPath('data.status', EnterpriseContract::STATUS_CANCELLED)
        ->assertJsonPath('data.phase', 'closed')
        ->assertJsonPath('data.notes', 'בוטל: הלקוח ביקש לסיים');

    expect($contract->refresh()->cancelled_at)->not->toBeNull()
        ->and(AdminAuditLog::query()->where('action', 'enterprise.contract.cancel')->sole()->meta['reason'])
        ->toBe('הלקוח ביקש לסיים');

    // The term is what happened: no date, grace, export or renewal change,
    // even with an approved step-up.
    $ends = $contract->ends_at;
    foreach ([
        ['ends_at' => $ends->addMonthsNoOverflow(1)->toIso8601String()],
        ['grace_days' => 30],
        ['auto_renew' => true],
    ] as $change) {
        $this->actingAs($admin)->patchJson(
            "/admin/enterprise/contracts/{$contract->id}",
            enterpriseStepUp($admin, EvidenceStepUp::PURPOSE_ENTERPRISE_MONEY, $change + $target),
        )->assertStatus(422)->assertJsonPath('errors.status.0', trans('enterprise.errors.contract_cancelled_term'));
    }
    expect($contract->refresh()->ends_at->equalTo($ends))->toBeTrue()
        ->and($contract->grace_days)->not->toBe(30)
        ->and($contract->auto_renew)->toBeFalse();

    // The invoice may still be settled.
    $this->actingAs($admin)->patchJson("/admin/enterprise/contracts/{$contract->id}", [
        'po_number' => 'PO-9001', 'invoice_number' => 'INV-9001',
    ])->assertOk()->assertJsonPath('data.po_number', 'PO-9001');

    // A new contract starts as a draft and becomes the customer's current one.
    $draft = $this->actingAs($admin)->postJson('/admin/enterprise/customers/cancel-test/contracts', ['quote_number' => 'Q-NEXT'])
        ->assertCreated()
        ->assertJsonPath('data.status', EnterpriseContract::STATUS_DRAFT)
        ->json('data.id');
    $this->actingAs($admin)->getJson('/admin/enterprise/customers/cancel-test')
        ->assertOk()
        ->assertJsonPath('data.current_contract.id', $draft)
        ->assertJsonCount(2, 'data.contracts');
});
