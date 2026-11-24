<?php

use App\Models\AdminAuditLog;
use App\Models\Enterprise\EnterpriseContact;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\Enterprise\EnterpriseCustomerUser;
use App\Models\Enterprise\EnterpriseCustomerWorkspace;
use App\Models\User;
use App\Service\Plans\PlanPolicy;
use Carbon\CarbonImmutable;
use Tests\Support\EnterpriseFixtures;

/**
 * Provisioning an enterprise customer from the console: the quote's terms
 * drafted, the workspaces and admins linked, and the term started when the
 * PO arrives. The BTL runbook (docs/enterprise-contracts-runbook.md) is
 * these three commands.
 */
function provisionBtl(array $options = []): int
{
    return test()->artisan('formy:enterprise:create', $options + [
        'slug' => 'btl',
        'name' => 'הביטוח הלאומי',
        '--legal-name' => 'המוסד לביטוח לאומי',
        '--quote' => '2026-001',
        '--price' => '8400',
        '--contact-name' => 'דנה כהן',
        '--contact-email' => 'dana@example.test',
    ])->run();
}

it('drafts the BTL quote: price with VAT, the quotas, the pack, the hour rate and the contact', function () {
    $staff = User::factory()->create(['email' => 'staff-member@example.test']);

    expect(provisionBtl(['--by' => 'staff-member@example.test']))->toBe(0);

    $customer = EnterpriseCustomer::query()->where('slug', 'btl')->sole();
    $contract = $customer->contracts()->sole();

    expect($customer->name)->toBe('הביטוח הלאומי')
        ->and($customer->legal_name)->toBe('המוסד לביטוח לאומי')
        ->and($customer->status)->toBe(EnterpriseCustomer::STATUS_PROSPECT)
        ->and($contract->status)->toBe(EnterpriseContract::STATUS_DRAFT)
        ->and($contract->quote_number)->toBe('2026-001')
        ->and($contract->price_agorot)->toBe(840_000)
        ->and($contract->totalAgorot())->toBe(991_200)
        ->and($contract->quota(EnterpriseContract::METRIC_AI))->toBe(5000)
        ->and($contract->quota(EnterpriseContract::METRIC_MESSAGES))->toBe(0)
        ->and($contract->quota('responses_per_month'))->toBe(10_000)
        ->and($contract->quota('hours'))->toBe(20)
        ->and($contract->quota('support_hours'))->toBe(12)
        ->and($contract->payment_terms)->toBe('eom_30')
        ->and($contract->readiness_version)->toBe(1)
        ->and($contract->ai_overage_policy)->toBe(EnterpriseContract::OVERAGE_PAUSE)
        ->and($contract->ai_pack_units)->toBe(1000)
        ->and($contract->ai_pack_price_agorot)->toBe(100_000)
        ->and($contract->hour_rate_agorot)->toBe(35_000)
        ->and($contract->renewal_notice_days)->toBe(60)
        ->and($contract->auto_renew)->toBeFalse()
        ->and($contract->hasFeature('document_studio'))->toBeTrue()
        ->and($contract->hasFeature('sms'))->toBeFalse()
        ->and($contract->hasFeature('whatsapp'))->toBeFalse();

    $contact = EnterpriseContact::query()->where('enterprise_customer_id', $customer->id)->sole();
    expect($contact->name)->toBe('דנה כהן')
        ->and($contact->is_primary)->toBeTrue()
        ->and($contact->receives_alerts)->toBeTrue()
        ->and($contact->receives_reports)->toBeTrue();

    $audits = AdminAuditLog::query()->where('actor_id', $staff->id)->pluck('action')->all();
    expect($audits)->toContain('enterprise.customer.create', 'enterprise.contract.create');
});

it('changes nothing when run again for a customer that already has a contract', function () {
    provisionBtl();
    expect(provisionBtl(['--price' => '99999', '--ai-units' => '1']))->toBe(0);

    $contract = EnterpriseCustomer::query()->where('slug', 'btl')->sole()->contracts()->sole();
    expect($contract->price_agorot)->toBe(840_000)
        ->and($contract->quota(EnterpriseContract::METRIC_AI))->toBe(5000);
});

it('takes another quote\'s terms from its options', function () {
    $this->artisan('formy:enterprise:create', [
        'slug' => 'acme-gov',
        'name' => 'משרד בדיקה',
        '--price' => '24000.50',
        '--ai-units' => '12000',
        '--messages' => '0',
        '--hours' => '40',
        '--overage' => 'allow',
        '--pack-units' => '2000',
        '--pack-price' => '1800',
        '--hour-rate' => '400',
        '--features' => 'document_studio,activity_log',
    ])->assertSuccessful();

    $contract = EnterpriseCustomer::query()->where('slug', 'acme-gov')->sole()->contracts()->sole();
    expect($contract->price_agorot)->toBe(2_400_050)
        ->and($contract->quota(EnterpriseContract::METRIC_AI))->toBe(12_000)
        ->and($contract->quota(EnterpriseContract::METRIC_MESSAGES))->toBe(0)
        ->and($contract->quota('hours'))->toBe(40)
        ->and($contract->ai_overage_policy)->toBe(EnterpriseContract::OVERAGE_ALLOW)
        ->and($contract->ai_pack_units)->toBe(2000)
        ->and($contract->ai_pack_price_agorot)->toBe(180_000)
        ->and($contract->hour_rate_agorot)->toBe(40_000)
        ->and($contract->hasFeature('document_studio'))->toBeTrue()
        ->and($contract->hasFeature('sms'))->toBeFalse()
        ->and($contract->hasFeature('whatsapp'))->toBeFalse();
});

it('refuses a quote with no price, an unknown feature or a bad policy, and writes nothing', function (array $options) {
    $this->artisan('formy:enterprise:create', $options + ['slug' => 'broken', 'name' => 'שבור'])->assertFailed();

    expect(EnterpriseCustomer::query()->where('slug', 'broken')->exists())->toBeFalse();
})->with([
    'no price' => [[]],
    'unknown feature' => [['--price' => '1000', '--features' => 'document_studio,teleport']],
    'bad policy' => [['--price' => '1000', '--overage' => 'sometimes']],
    'bad quota' => [['--price' => '1000', '--ai-units' => 'lots']],
    'bad slug' => [['slug' => 'Not A Slug', '--price' => '1000']],
]);

it('links workspaces by id and by owner, names customer admins, and refuses a workspace another customer has', function () {
    provisionBtl();
    $owner = $this->createUser(['email' => 'owner@example.test']);
    $first = $this->createUserWorkspace($owner);
    $second = $this->createUserWorkspace($owner);
    $loose = $this->createUserWorkspace($this->createUser());
    $it = $this->createUser(['email' => 'it@example.test']);

    $this->artisan('formy:enterprise:link', [
        'customer' => 'btl',
        'workspaces' => [(string) $loose->id],
        '--owner' => ['owner@example.test'],
        '--admin' => ['owner@example.test', 'it@example.test'],
    ])->assertSuccessful();

    $customer = EnterpriseCustomer::query()->where('slug', 'btl')->sole();
    expect($customer->liveWorkspaceIds())->toEqualCanonicalizing([$first->id, $second->id, $loose->id])
        ->and(EnterpriseCustomerWorkspace::query()->where('workspace_id', $first->id)->value('source'))->toBe(EnterpriseCustomerWorkspace::SOURCE_CLI);

    $admins = EnterpriseCustomerUser::query()->where('enterprise_customer_id', $customer->id)->get();
    expect($admins->pluck('user_id')->all())->toEqualCanonicalizing([$owner->id, $it->id])
        ->and($admins->every(fn ($person) => $person->role === EnterpriseCustomerUser::ROLE_ADMIN && $person->receives_alerts))->toBeTrue();

    // Linking again is a no-op; another customer cannot take the workspace.
    $this->artisan('formy:enterprise:link', ['customer' => 'btl', 'workspaces' => [(string) $first->id]])->assertSuccessful();
    $other = EnterpriseFixtures::customer(['slug' => 'other-org']);
    $this->artisan('formy:enterprise:link', ['customer' => 'other-org', 'workspaces' => [(string) $first->id]])->assertFailed();
    expect(EnterpriseCustomerWorkspace::query()->where('workspace_id', $first->id)->whereNull('unlinked_at')->value('enterprise_customer_id'))->toBe($customer->id)
        ->and($other->liveWorkspaceIds())->toBe([]);

    // Unlinking takes it out, and only it.
    $this->artisan('formy:enterprise:link', ['customer' => 'btl', 'workspaces' => [(string) $loose->id], '--unlink' => true])->assertSuccessful();
    expect($customer->fresh()->liveWorkspaceIds())->toEqualCanonicalizing([$first->id, $second->id]);
});

it('refuses unknown customers, workspaces and people', function () {
    provisionBtl();

    $this->artisan('formy:enterprise:link', ['customer' => 'nobody', 'workspaces' => ['1']])->assertFailed();
    $this->artisan('formy:enterprise:link', ['customer' => 'btl', 'workspaces' => ['999999']])->assertFailed();
    $this->artisan('formy:enterprise:link', ['customer' => 'btl', '--admin' => ['ghost@example.test']])->assertFailed();
    $this->artisan('formy:enterprise:link', ['customer' => 'btl'])->assertFailed();
});

it('preserves legacy draft activation when the PO arrives and then entitles its workspaces', function () {
    provisionBtl();
    EnterpriseCustomer::query()->where('slug', 'btl')->sole()->contracts()->sole()
        ->forceFill(['readiness_version' => null])->save();
    $owner = $this->createUserOnTier('free');
    $workspace = $this->createUserWorkspace($owner);
    $this->artisan('formy:enterprise:link', ['customer' => 'btl', 'workspaces' => [(string) $workspace->id]])->assertSuccessful();

    expect(PlanPolicy::contractTier($workspace))->toBeNull();

    $this->artisan('formy:enterprise:activate', ['customer' => 'btl', '--po' => '4500012345'])->assertSuccessful();

    // Today, as the backoffice's activation defaults to: the day starts at midnight UTC.
    $customer = EnterpriseCustomer::query()->where('slug', 'btl')->sole();
    $contract = $customer->contracts()->sole();
    $start = CarbonImmutable::now('UTC')->startOfDay();
    expect($contract->status)->toBe(EnterpriseContract::STATUS_ACTIVE)
        ->and($contract->po_number)->toBe('4500012345')
        ->and($contract->starts_at->equalTo($start))->toBeTrue()
        ->and($contract->ends_at->equalTo($start->addMonthsNoOverflow(12)))->toBeTrue()
        ->and($contract->phase())->toBe(EnterpriseContract::PHASE_ACTIVE)
        ->and($customer->status)->toBe(EnterpriseCustomer::STATUS_ACTIVE)
        ->and(PlanPolicy::contractTier($workspace->fresh()))->toBe('enterprise');

    // There is no second draft to start.
    $this->artisan('formy:enterprise:activate', ['customer' => 'btl'])->assertFailed();
});

it('starts a legacy term on the day it is given, whatever the zone it runs in', function () {
    provisionBtl();
    EnterpriseCustomer::query()->where('slug', 'btl')->sole()->contracts()->sole()
        ->forceFill(['readiness_version' => null])->save();
    date_default_timezone_set('Asia/Jerusalem');

    try {
        $this->artisan('formy:enterprise:activate', ['customer' => 'btl', '--starts' => '2026-11-01'])->assertSuccessful();
    } finally {
        date_default_timezone_set('UTC');
    }

    $contract = EnterpriseCustomer::query()->where('slug', 'btl')->sole()->contracts()->sole();
    expect($contract->starts_at->utc()->toDateTimeString())->toBe('2026-11-01 00:00:00')
        ->and($contract->ends_at->utc()->toDateTimeString())->toBe('2027-11-01 00:00:00');
});

it('refuses an activation date it cannot read', function (string $starts) {
    provisionBtl();

    $this->artisan('formy:enterprise:activate', ['customer' => 'btl', '--starts' => $starts])->assertFailed();
    expect(EnterpriseCustomer::query()->where('slug', 'btl')->sole()->contracts()->sole()->status)->toBe(EnterpriseContract::STATUS_DRAFT);
})->with(['1/11/2026', '2026-02-30', 'tomorrow']);
