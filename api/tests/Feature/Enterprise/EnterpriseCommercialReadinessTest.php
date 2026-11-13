<?php

use App\Models\Enterprise\EnterpriseContact;
use App\Models\Enterprise\EnterpriseAlert;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseContractDocument;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\Enterprise\EnterpriseNote;
use App\Models\User;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use App\Service\Enterprise\EnterpriseContractReadiness;
use App\Service\Enterprise\EnterpriseCosts;
use App\Service\Enterprise\EnterpriseAlerts;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Validation\ValidationException;

function commercialReadinessDraft(): array
{
    config(['enterprise.require_step_up' => false, 'opnform.admin_emails' => ['readiness-staff@example.test']]);
    $staff = User::factory()->create(['email' => 'readiness-staff@example.test']);
    $customer = EnterpriseCustomer::query()->create([
        'slug' => 'readiness-test',
        'name' => 'Readiness test',
        'legal_name' => 'Readiness test organisation',
        'billing_email' => 'billing@example.test',
        'owner_user_id' => User::factory()->create()->id,
    ]);
    EnterpriseContact::query()->create([
        'enterprise_customer_id' => $customer->id,
        'name' => 'Authorized contact',
        'email' => 'contact@example.test',
    ]);
    $contract = app(EnterpriseContractLifecycle::class)->draft($customer, [
        'quote_number' => 'TEST-QUOTE', 'po_number' => 'TEST-PO',
    ]);

    return [$contract, $staff];
}

function commercialReadinessDocument(EnterpriseContract $contract, string $kind, ?string $title = null): EnterpriseContractDocument
{
    return $contract->documents()->create([
        'enterprise_customer_id' => $contract->enterprise_customer_id,
        'kind' => $kind, 'title' => $title ?? "Test $kind evidence", 'disk' => 'local',
        'path' => "test-readiness/$kind.pdf", 'sha256' => str_repeat('a', 64),
    ]);
}

function commercialReadinessInput(EnterpriseContract $contract, bool $sensitive = false): array
{
    $note = EnterpriseNote::query()->create([
        'enterprise_customer_id' => $contract->enterprise_customer_id,
        'body' => 'Test-only attestation: authorized approver, explicit scope/storage/processing/training bounds and applicability decisions.',
    ]);
    $checks = [];
    foreach (EnterpriseContractReadiness::CHECKS as $key) {
        if (! $sensitive && in_array($key, ['data_security_annex', 'client_data_approval'], true)) {
            continue;
        }
        $kind = ['purchase_order' => 'po', 'signed_quote' => 'quote', 'scope' => 'approval', 'data_security_annex' => 'approval'][$key] ?? null;
        $checks[$key] = [
            'status' => 'approved',
            'document_id' => $kind === null ? null : commercialReadinessDocument(
                $contract,
                $kind,
                $key === 'scope' ? 'Test-only signed numeric scope annex' : null,
            )->id,
            'note_id' => $kind === null ? $note->id : null,
            'reason' => 'Test-only explicit approval by the authorized party; see the attached bounds.',
        ];
    }

    return ['data_use' => $sensitive ? 'sensitive_submissions' : 'non_personal', 'checks' => $checks];
}

function commercialReadinessDeferralInput(EnterpriseContract $contract, User $staff): array
{
    $input = commercialReadinessInput($contract);
    $reason = 'Test-only staff decision: defer financial review while internal hourly cost remains unknown; this is not financial approval.';
    $note = EnterpriseNote::query()->create([
        'enterprise_customer_id' => $contract->enterprise_customer_id,
        'author_id' => $staff->id,
        'body' => $reason,
    ]);
    $input['checks']['commercial'] = [
        'status' => 'deferred', 'document_id' => null, 'note_id' => $note->id, 'reason' => $reason,
    ];

    return $input;
}

function commercialLegacyRenewal(): array
{
    Mail::fake();
    Queue::fake();
    [$parent, $staff] = commercialReadinessDraft();
    $legacyQuotas = array_replace($parent->quotas, ['ai_units' => null, 'messages' => null, 'hours' => null]);
    unset($legacyQuotas['support_hours']);
    $parent->forceFill([
        'readiness_version' => null, 'readiness' => null, 'payment_terms' => 'net_30',
        'invoice_number' => 'TEST-LEGACY-INVOICE',
        'quotas' => $legacyQuotas,
    ])->save();
    $end = CarbonImmutable::instance(now())->startOfDay()->addDays(14);
    $parent = app(EnterpriseContractLifecycle::class)->activate($parent, $end->subYearNoOverflow(), $end);
    $before = (array) DB::table('enterprise_contracts')->where('id', $parent->id)->first();
    $id = test()->actingAs($staff)->postJson("/admin/enterprise/contracts/{$parent->id}/renew", [
        'quotas' => ['ai_units' => 5000, 'messages' => 0, 'hours' => 20, 'support_hours' => 12],
    ])->assertCreated()->json('data.id');

    return [$parent, EnterpriseContract::findOrFail($id), $staff, $before];
}

it('uses the confirmed quote defaults without activating or inventing approvals', function () {
    [$contract] = commercialReadinessDraft();

    expect($contract->price_agorot)->toBe(840_000)
        ->and($contract->totalAgorot())->toBe(991_200)
        ->and($contract->payment_terms)->toBe('eom_30')
        ->and($contract->quota('hours'))->toBe(20)
        ->and($contract->quota('support_hours'))->toBe(12)
        ->and($contract->quota('ai_units'))->toBe(5000)
        ->and($contract->quota('messages'))->toBe(0)
        ->and($contract->hasFeature('sms'))->toBeFalse()
        ->and($contract->hasFeature('whatsapp'))->toBeFalse()
        ->and($contract->hour_rate_agorot)->toBe(35_000)
        ->and($contract->ai_pack_units)->toBe(1000)
        ->and($contract->ai_pack_price_agorot)->toBe(100_000)
        ->and($contract->grace_days)->toBe(14)
        ->and($contract->export_days)->toBe(30)
        ->and($contract->auto_renew)->toBeFalse()
        ->and($contract->readiness_version)->toBe(1)
        ->and($contract->readiness)->toBe(['data_use' => 'pending', 'checks' => []])
        ->and($contract->activation_readiness)->toBeNull()
        ->and(app(EnterpriseContractReadiness::class)->summary($contract)['ready'])->toBeFalse()
        ->and(app(EnterpriseContractReadiness::class)->summary($contract)['financial_review_deferred'])->toBeFalse();
});

it('keeps existing contracts and net30 billing records ungated and unchanged', function () {
    [$draft] = commercialReadinessDraft();
    $legacy = EnterpriseContract::query()->create([
        'enterprise_customer_id' => $draft->enterprise_customer_id,
        'payment_terms' => 'net_30', 'status' => 'draft',
    ]);
    $lifecycle = app(EnterpriseContractLifecycle::class);
    $lifecycle->activate($legacy);
    $lifecycle->update($legacy, ['notes' => 'Legacy billing note']);

    expect($legacy->fresh()->payment_terms)->toBe('net_30')
        ->and($legacy->fresh()->readiness_version)->toBeNull()
        ->and($legacy->fresh()->status)->toBe('active')
        ->and(app(EnterpriseContractReadiness::class)->summary($legacy)['required'])->toBeFalse();
});

it('keeps a null response watch distinct from zero in the readiness digest', function () {
    config(['enterprise.costs.internal_hour_ils' => 0]);
    [$contract, $staff] = commercialReadinessDraft();
    $lifecycle = app(EnterpriseContractLifecycle::class);
    $contract = $lifecycle->update($contract, ['quotas' => ['responses_per_month' => null]], $staff);
    $contract = $lifecycle->update($contract, ['readiness' => commercialReadinessInput($contract)], $staff);
    expect($contract->quotas['responses_per_month'])->toBeNull()
        ->and(app(EnterpriseContractReadiness::class)->summary($contract)['ready'])->toBeTrue();
    $digest = $contract->readiness['checks']['processing']['context_digest'];
    $contract = $lifecycle->update($contract, ['quotas' => ['responses_per_month' => 0]], $staff);
    expect($contract->quotas['responses_per_month'])->toBe(0)
        ->and($contract->readiness['checks']['processing']['context_digest'])->toBe($digest)
        ->and(app(EnterpriseContractReadiness::class)->summary($contract)['checks']['processing']['complete'])->toBeFalse();
});

it('does not replace omitted quotas with unlimited commitments on new drafts or edits', function () {
    [$contract] = commercialReadinessDraft();
    $lifecycle = app(EnterpriseContractLifecycle::class);
    $contract = $lifecycle->update($contract, ['quotas' => ['hours' => 21]]);
    expect($contract->quota('support_hours'))->toBe(12)->and($contract->quota('messages'))->toBe(0);

    expect(fn () => $lifecycle->update($contract, ['quotas' => ['messages' => null]]))
        ->toThrow(ValidationException::class);
    expect($contract->fresh()->quota('messages'))->toBe(0);
});

it('refuses activation with a PO alone and does not persist a failed activation PO', function () {
    [$contract, $staff] = commercialReadinessDraft();
    $contract->update(['po_number' => null]);

    $this->actingAs($staff)->postJson("/admin/enterprise/contracts/{$contract->id}/activate", ['po_number' => 'REFUSED-PO'])
        ->assertUnprocessable()->assertJsonValidationErrors('readiness');
    expect($contract->fresh()->po_number)->toBeNull()
        ->and($contract->fresh()->status)->toBe('draft')
        ->and($contract->fresh()->activated_at)->toBeNull();
});

it('allows auditable blank and non-personal use without a sensitive-data annex', function () {
    config(['enterprise.costs.internal_hour_ils' => 120]);
    [$contract, $staff] = commercialReadinessDraft();
    $lifecycle = app(EnterpriseContractLifecycle::class);
    $contract = $lifecycle->update($contract, ['readiness' => commercialReadinessInput($contract)], $staff);

    expect(app(EnterpriseContractReadiness::class)->summary($contract)['ready'])->toBeTrue();
    $activated = $lifecycle->activate($contract, now()->startOfDay(), null, $staff);

    expect($activated->status)->toBe('active')
        ->and($activated->activation_readiness['version'])->toBe(1)
        ->and($activated->activation_readiness['recorded_by_id'])->toBe($staff->id)
        ->and($activated->activation_readiness['readiness']['checks']['commercial']['recorded_by_id'])->toBe($staff->id)
        ->and($activated->activation_readiness['infra_basis'])->toBe('assumption')
        ->and($activated->activation_readiness['readiness']['checks'])->not->toHaveKey('data_security_annex')
        ->and($activated->ends_at->equalTo($activated->starts_at->addMonthsNoOverflow(12)))->toBeTrue();
});

it('requires both signed data-security terms and client approvals for sensitive submissions', function () {
    config(['enterprise.costs.internal_hour_ils' => 0]);
    [$contract, $staff] = commercialReadinessDraft();
    $input = commercialReadinessInput($contract);
    $input['data_use'] = 'sensitive_submissions';
    $lifecycle = app(EnterpriseContractLifecycle::class);
    $contract = $lifecycle->update($contract, ['readiness' => $input], $staff);
    $summary = app(EnterpriseContractReadiness::class)->summary($contract);
    expect($summary['missing'])->toContain('data_security_annex', 'client_data_approval');
    expect(fn () => $lifecycle->activate($contract, null, null, $staff))->toThrow(ValidationException::class);

    $contract = $lifecycle->update($contract, ['readiness' => commercialReadinessInput($contract, true)], $staff);
    expect($lifecycle->activate($contract, null, null, $staff)->status)->toBe('active');
});

it('requires actual cost input even when every commercial checklist item was approved', function () {
    config(['enterprise.costs.internal_hour_ils' => null]);
    [$contract, $staff] = commercialReadinessDraft();
    $contract = app(EnterpriseContractLifecycle::class)->update($contract, ['readiness' => commercialReadinessInput($contract)], $staff);
    expect(app(EnterpriseContractReadiness::class)->summary($contract)['missing'])->toContain('internal_hour_ils');
    expect(fn () => app(EnterpriseContractLifecycle::class)->activate($contract, null, null, $staff))->toThrow(ValidationException::class);
});

it('keeps unknown legal, procurement and security decisions explicitly pending', function (string $key) {
    config(['enterprise.costs.internal_hour_ils' => 0]);
    [$contract, $staff] = commercialReadinessDraft();
    $input = commercialReadinessInput($contract);
    unset($input['checks'][$key]);
    $contract = app(EnterpriseContractLifecycle::class)->update($contract, ['readiness' => $input], $staff);
    expect(app(EnterpriseContractReadiness::class)->summary($contract)['missing'])->toContain($key);
})->with(['legal', 'procurement', 'security']);

it('requires evidence and a recorded reason for not-applicable decisions', function () {
    [$contract, $staff] = commercialReadinessDraft();
    expect(fn () => app(EnterpriseContractLifecycle::class)->update($contract, [
        'readiness' => ['checks' => ['legal' => ['status' => 'not_applicable']]],
    ], $staff))->toThrow(ValidationException::class);
});

it('refuses evidence from a different customer or the wrong document kind', function () {
    [$contract, $staff] = commercialReadinessDraft();
    $document = commercialReadinessDocument($contract, 'invoice');
    $input = ['checks' => ['signed_quote' => [
        'status' => 'approved', 'document_id' => $document->id, 'reason' => 'Test decision',
    ]]];
    $lifecycle = app(EnterpriseContractLifecycle::class);
    expect(fn () => $lifecycle->update($contract, ['readiness' => $input], $staff))->toThrow(ValidationException::class);

    $document->update(['kind' => 'quote', 'enterprise_contract_id' => null]);
    expect(fn () => $lifecycle->update($contract, ['readiness' => $input], $staff))->toThrow(ValidationException::class);
});

it('invalidates attestation when evidence, approved terms, account data or cost inputs change', function (string $change, string $missing) {
    config(['enterprise.costs.internal_hour_ils' => 120]);
    [$contract, $staff] = commercialReadinessDraft();
    $contract = app(EnterpriseContractLifecycle::class)->update($contract, ['readiness' => commercialReadinessInput($contract)], $staff);
    if ($change === 'note') {
        EnterpriseNote::query()->whereKey($contract->readiness['checks']['storage']['note_id'])->update(['body' => 'Changed bounds']);
    } elseif ($change === 'terms') {
        $contract->price_agorot = 900_000;
    } elseif ($change === 'account') {
        $contract->customer()->update(['billing_email' => 'changed@example.test']);
    } else {
        config(['enterprise.costs.internal_hour_ils' => 130]);
    }
    expect(app(EnterpriseContractReadiness::class)->summary($contract)['missing'])->toContain($missing);
})->with([
    ['note', 'storage'], ['terms', 'signed_quote'], ['account', 'account_data'], ['cost', 'commercial'],
]);

it('does not accept forged readiness version or audit identities through the admin API', function () {
    [$contract, $staff] = commercialReadinessDraft();
    $this->actingAs($staff)->patchJson("/admin/enterprise/contracts/{$contract->id}", ['readiness_version' => 0])
        ->assertUnprocessable()->assertJsonValidationErrors('readiness_version');
    $this->actingAs($staff)->patchJson("/admin/enterprise/contracts/{$contract->id}", [
        'readiness' => ['checks' => ['legal' => ['status' => 'approved', 'recorded_by_id' => $staff->id]]],
    ])->assertUnprocessable();
    expect($contract->fresh()->readiness_version)->toBe(1);
});

it('requires a real authorized staff actor and does not copy approvals into renewals', function () {
    config(['enterprise.costs.internal_hour_ils' => 0]);
    [$contract, $staff] = commercialReadinessDraft();
    $lifecycle = app(EnterpriseContractLifecycle::class);
    $input = commercialReadinessInput($contract);
    expect(fn () => $lifecycle->update($contract, ['readiness' => $input]))->toThrow(ValidationException::class);
    $contract = $lifecycle->update($contract, ['readiness' => $input], $staff);
    expect(fn () => $lifecycle->activate($contract))->toThrow(ValidationException::class);
    $contract = $lifecycle->activate($contract, null, null, $staff);
    $next = $lifecycle->renew($contract);
    expect($next->readiness_version)->toBe(1)->and($next->readiness['checks'])->toBe([])
        ->and($next->activation_readiness)->toBeNull()->and($next->status)->toBe('draft');
});

it('applies every required readiness decision to a renewal draft', function (string $missing) {
    config(['enterprise.costs.internal_hour_ils' => 0]);
    [$parent, $next, $staff, $before] = commercialLegacyRenewal();
    $lifecycle = app(EnterpriseContractLifecycle::class);
    $next = $lifecycle->update($next, ['quote_number' => 'TEST-RENEWAL', 'po_number' => 'TEST-RENEWAL-PO'], $staff);
    $complete = commercialReadinessInput($next, true);
    $incomplete = $complete;
    $incomplete['checks'][$missing]['status'] = 'pending';
    if ($missing === 'scope') {
        foreach (['storage', 'processing', 'training'] as $dependent) {
            $incomplete['checks'][$dependent]['status'] = 'pending';
        }
    }
    $next = $lifecycle->update($next, ['readiness' => $incomplete], $staff);
    expect(app(EnterpriseContractReadiness::class)->summary($next)['missing'])->toContain($missing);
    expect(fn () => $lifecycle->activate($next, null, null, $staff))->toThrow(ValidationException::class);
    expect($next->fresh()->status)->toBe('draft')->and($next->fresh()->activation_readiness)->toBeNull();
    $next = $lifecycle->update($next->fresh(), ['readiness' => $complete], $staff);
    expect(app(EnterpriseContractReadiness::class)->summary($next)['ready'])->toBeTrue()
        ->and((array) DB::table('enterprise_contracts')->where('id', $parent->id)->first())->toBe($before);
})->with(EnterpriseContractReadiness::CHECKS);

it('suppresses parent renewal reminders only after the linked renewal passes activation', function () {
    config(['enterprise.costs.internal_hour_ils' => null, 'formy.pricing_enabled' => true]);
    $this->travelTo(CarbonImmutable::parse('2026-12-18 00:00:00', 'UTC'));
    [$parent, $next, $staff, $before] = commercialLegacyRenewal();
    $lifecycle = app(EnterpriseContractLifecycle::class);
    $alerts = app(EnterpriseAlerts::class);
    expect($next->renewed_from_id)->toBe($parent->id)
        ->and($next->quote_number)->toBeNull()->and($next->po_number)->toBeNull()
        ->and($next->invoice_number)->toBeNull()->and($next->activation_readiness)->toBeNull()
        ->and($alerts->evaluate($parent))->toBe(1);
    $reminders = EnterpriseAlert::query()->where('enterprise_contract_id', $parent->id)
        ->where('metric', 'renewal')->count();
    $this->actingAs($staff)->postJson("/admin/enterprise/contracts/{$next->id}/activate")
        ->assertUnprocessable()->assertJsonValidationErrors('readiness');

    $next = $lifecycle->update($next->fresh(), ['quote_number' => 'TEST-RENEWAL', 'po_number' => 'TEST-RENEWAL-PO'], $staff);
    $next = $lifecycle->update($next, ['readiness' => commercialReadinessDeferralInput($next, $staff)], $staff);
    expect(app(EnterpriseContractReadiness::class)->summary($next)['ready'])->toBeTrue();
    expect(fn () => $lifecycle->activate($next))->toThrow(ValidationException::class);
    expect(fn () => $lifecycle->activate($next, $parent->starts_at, $parent->ends_at, $staff))
        ->toThrow(ValidationException::class, trans('enterprise.errors.contract_overlap'));
    $this->actingAs($staff)->postJson("/admin/enterprise/contracts/{$next->id}/activate")->assertOk()
        ->assertJsonPath('data.status', 'active')
        ->assertJsonPath('data.activation_readiness.financial_review_deferred', true);
    $activeBefore = (array) DB::table('enterprise_contracts')->where('id', $next->id)->first();
    $this->actingAs($staff)->postJson("/admin/enterprise/contracts/{$parent->id}/renew", ['quotas' => ['ai_units' => 6000]])
        ->assertUnprocessable()->assertJsonValidationErrors('quotas');
    expect((array) DB::table('enterprise_contracts')->where('id', $next->id)->first())->toBe($activeBefore);

    $this->travelTo($parent->ends_at);
    expect($alerts->evaluate($parent->fresh()))->toBe(0)
        ->and(EnterpriseAlert::query()->where('enterprise_contract_id', $parent->id)->where('metric', 'renewal')->count())->toBe($reminders)
        ->and(EnterpriseAlert::query()->where('enterprise_contract_id', $parent->id)->where('metric', 'renewal')->where('threshold', 0)->exists())->toBeFalse()
        ->and((array) DB::table('enterprise_contracts')->where('id', $parent->id)->first())->toBe($before);
});

it('marks console-created contracts and refuses console activation without readiness', function () {
    $this->artisan('formy:enterprise:create', ['slug' => 'readiness-cli', 'name' => 'CLI test', '--price' => '8400'])
        ->assertSuccessful();
    $contract = EnterpriseCustomer::query()->where('slug', 'readiness-cli')->sole()->contracts()->sole();
    expect($contract->readiness_version)->toBe(1)->and($contract->payment_terms)->toBe('eom_30')
        ->and($contract->quota('support_hours'))->toBe(12);
    $this->artisan('formy:enterprise:activate', ['customer' => 'readiness-cli', '--po' => 'TEST-PO'])->assertFailed();
    expect($contract->fresh()->status)->toBe('draft')->and($contract->fresh()->po_number)->toBeNull();
});

it('activates a ready new contract through the console with a named authorized actor', function () {
    config(['enterprise.costs.internal_hour_ils' => 0]);
    [$contract, $staff] = commercialReadinessDraft();
    app(EnterpriseContractLifecycle::class)->update($contract, ['readiness' => commercialReadinessInput($contract)], $staff);

    $this->artisan('formy:enterprise:activate', [
        'customer' => $contract->customer->slug, '--by' => $staff->email,
    ])->assertSuccessful();
    expect($contract->fresh()->status)->toBe('active')
        ->and($contract->fresh()->activation_readiness['recorded_by_id'])->toBe($staff->id);
});

it('retains activation evidence during routine billing edits but gates sensitive-use expansion', function () {
    config(['enterprise.costs.internal_hour_ils' => 0]);
    [$contract, $staff] = commercialReadinessDraft();
    $lifecycle = app(EnterpriseContractLifecycle::class);
    $contract = $lifecycle->update($contract, ['readiness' => commercialReadinessInput($contract)], $staff);
    $contract = $lifecycle->activate($contract, null, null, $staff);
    $snapshot = $contract->activation_readiness;
    $contract = $lifecycle->update($contract, ['invoice_number' => 'TEST-INVOICE']);
    expect($contract->activation_readiness)->toBe($snapshot);
    expect(fn () => $lifecycle->update($contract, ['readiness' => ['data_use' => 'sensitive_submissions']], $staff))
        ->toThrow(ValidationException::class);
    expect($contract->fresh()->readiness['data_use'])->toBe('non_personal');
});

it('allows explicitly deferred financial review for non-personal activation without inventing labor cost or approval', function () {
    config(['enterprise.costs.internal_hour_ils' => null]);
    [$contract, $staff] = commercialReadinessDraft();
    $input = commercialReadinessDeferralInput($contract, $staff);
    $this->actingAs($staff)->patchJson("/admin/enterprise/contracts/{$contract->id}", ['readiness' => $input])
        ->assertOk()
        ->assertJsonPath('data.readiness_status.ready', true)
        ->assertJsonPath('data.readiness_status.financial_review_deferred', true)
        ->assertJsonPath('data.readiness_status.checks.commercial.status', 'deferred')
        ->assertJsonPath('data.readiness_status.checks.commercial.approved', false);

    $this->postJson("/admin/enterprise/contracts/{$contract->id}/activate")
        ->assertOk()->assertJsonPath('data.status', 'active');
    $contract->refresh();
    expect($contract->activation_readiness['financial_review_deferred'])->toBeTrue()
        ->and($contract->activation_readiness['cost_inputs']['internal_hour_ils'])->toBeNull()
        ->and($contract->readiness['checks']['commercial']['recorded_by_id'])->toBe($staff->id)
        ->and($contract->readiness['checks']['commercial']['recorded_at'])->not->toBeEmpty()
        ->and($contract->readiness['data_use'])->toBe('non_personal')
        ->and($contract->readiness['checks'])->not->toHaveKey('data_security_annex')
        ->and($contract->hasFeature('sms'))->toBeFalse()
        ->and($contract->hasFeature('whatsapp'))->toBeFalse()
        ->and($contract->quota('messages'))->toBe(0);
    $profit = app(EnterpriseCosts::class)->profitability($contract);
    expect($profit['financial_review_deferred'])->toBeTrue()
        ->and($profit['incomplete'])->toBeTrue()
        ->and($profit['missing_inputs'])->toContain('internal_hour_ils')
        ->and($profit['costs']['hours_agorot'])->toBeNull()
        ->and($profit['costs']['total_agorot'])->toBeNull()
        ->and($profit['margin_agorot'])->toBeNull()
        ->and($profit['margin_percent'])->toBeNull();
});

it('requires both an existing evidence source and a staff reason for financial deferral', function (string $missing) {
    config(['enterprise.costs.internal_hour_ils' => null]);
    [$contract, $staff] = commercialReadinessDraft();
    $input = commercialReadinessDeferralInput($contract, $staff);
    unset($input['checks']['commercial'][$missing]);
    $this->actingAs($staff)->patchJson("/admin/enterprise/contracts/{$contract->id}", ['readiness' => $input])
        ->assertUnprocessable()->assertJsonValidationErrors('readiness.checks.commercial');
    expect($contract->fresh()->readiness['checks'])->toBe([]);
})->with(['note_id', 'reason']);

it('does not permit deferring any other readiness requirement', function (string $key) {
    [$contract, $staff] = commercialReadinessDraft();
    $this->actingAs($staff)->patchJson("/admin/enterprise/contracts/{$contract->id}", [
        'readiness' => ['checks' => [$key => ['status' => 'deferred', 'reason' => 'Cannot defer this requirement']]],
    ])->assertUnprocessable()->assertJsonValidationErrors("readiness.checks.$key");
})->with(array_values(array_diff(EnterpriseContractReadiness::CHECKS, ['commercial'])));

it('does not let financial deferral waive another missing operational decision or financial input', function (string $missing) {
    config(['enterprise.costs.internal_hour_ils' => null]);
    [$contract, $staff] = commercialReadinessDraft();
    $input = commercialReadinessDeferralInput($contract, $staff);
    if ($missing === 'infra_ils_per_year') {
        config(['enterprise.costs.infra_ils_per_year' => null]);
    } elseif ($missing === 'data_security_annex') {
        $input['data_use'] = 'sensitive_submissions';
    } elseif ($missing === 'data_use') {
        $input['data_use'] = 'pending';
    } else {
        unset($input['checks'][$missing]);
    }
    $contract = app(EnterpriseContractLifecycle::class)->update($contract, ['readiness' => $input], $staff);
    $summary = app(EnterpriseContractReadiness::class)->summary($contract);
    expect($summary['financial_review_deferred'])->toBeTrue()
        ->and($summary['ready'])->toBeFalse()
        ->and($summary['missing'])->toContain($missing);
    expect(fn () => app(EnterpriseContractLifecycle::class)->activate($contract, null, null, $staff))
        ->toThrow(ValidationException::class);
})->with([
    'purchase_order', 'signed_quote', 'scope', 'storage', 'processing', 'training',
    'account_data', 'legal', 'procurement', 'security', 'infra_ils_per_year', 'data_security_annex', 'data_use',
]);

it('invalidates a financial deferral when its evidence changes', function () {
    config(['enterprise.costs.internal_hour_ils' => null]);
    [$contract, $staff] = commercialReadinessDraft();
    $input = commercialReadinessDeferralInput($contract, $staff);
    $contract = app(EnterpriseContractLifecycle::class)->update($contract, ['readiness' => $input], $staff);
    EnterpriseNote::query()->whereKey($input['checks']['commercial']['note_id'])->update(['body' => 'Changed decision']);
    $summary = app(EnterpriseContractReadiness::class)->summary($contract);
    expect($summary['financial_review_deferred'])->toBeFalse()
        ->and($summary['missing'])->toContain('commercial', 'internal_hour_ils')
        ->and(app(EnterpriseCosts::class)->profitability($contract)['financial_review_deferred'])->toBeFalse();
});

it('requires a signed numeric scope document rather than a standalone note even with financial review deferred', function () {
    config(['enterprise.costs.internal_hour_ils' => null]);
    [$contract, $staff] = commercialReadinessDraft();
    $input = commercialReadinessDeferralInput($contract, $staff);
    $input['checks']['scope']['document_id'] = null;
    $input['checks']['scope']['note_id'] = $input['checks']['storage']['note_id'];
    $this->actingAs($staff)->patchJson("/admin/enterprise/contracts/{$contract->id}", ['readiness' => $input])
        ->assertUnprocessable()->assertJsonValidationErrors('readiness.checks.scope');
    expect($contract->fresh()->readiness['checks'])->toBe([])
        ->and($contract->fresh()->status)->toBe('draft');
});

it('accepts a staff-attested signed numeric scope annex as an approval or other contract document', function (string $kind) {
    config(['enterprise.costs.internal_hour_ils' => null]);
    [$contract, $staff] = commercialReadinessDraft();
    $input = commercialReadinessDeferralInput($contract, $staff);
    $document = EnterpriseContractDocument::query()->findOrFail($input['checks']['scope']['document_id']);
    $document->update(['kind' => $kind]);
    $input['checks']['scope']['reason'] = 'Test-only staff attestation: the signed annex records the actual agreed numeric scope; quantities are not inferred.';
    $contract = app(EnterpriseContractLifecycle::class)->update($contract, ['readiness' => $input], $staff);
    foreach (['storage', 'processing', 'training'] as $key) {
        expect($contract->readiness['checks'][$key]['scope_annex_document_id'])->toBe($document->id)
            ->and($contract->readiness['checks'][$key]['scope_annex_digest'])->toBe($document->sha256);
    }
    expect($contract->readiness['checks']['scope']['note_id'])->toBeNull()
        ->and($contract->readiness['checks']['scope']['recorded_by_id'])->toBe($staff->id)
        ->and(app(EnterpriseContractReadiness::class)->summary($contract)['ready'])->toBeTrue();
    expect(app(EnterpriseContractLifecycle::class)->activate($contract, null, null, $staff)->status)->toBe('active');
})->with(['approval', 'other']);

it('requires storage processing and training decisions to be reconfirmed if the scope annex changes', function () {
    config(['enterprise.costs.internal_hour_ils' => null]);
    [$contract, $staff] = commercialReadinessDraft();
    $input = commercialReadinessDeferralInput($contract, $staff);
    $lifecycle = app(EnterpriseContractLifecycle::class);
    $contract = $lifecycle->update($contract, ['readiness' => $input], $staff);
    $replacement = commercialReadinessDocument($contract, 'approval', 'Test-only replacement signed numeric scope');
    $replacement->update(['sha256' => str_repeat('b', 64)]);
    $scope = $input['checks']['scope'];
    $scope['document_id'] = $replacement->id;
    $contract = $lifecycle->update($contract, ['readiness' => ['checks' => ['scope' => $scope]]], $staff);
    $summary = app(EnterpriseContractReadiness::class)->summary($contract);
    expect($summary['missing'])->toContain('storage', 'processing', 'training')
        ->and($summary['checks']['scope']['complete'])->toBeTrue();
    expect(fn () => $lifecycle->activate($contract, null, null, $staff))->toThrow(ValidationException::class);
});

it('requires annex and client approval for restricted customer documents even without any submissions', function () {
    config(['enterprise.costs.internal_hour_ils' => null]);
    [$contract, $staff] = commercialReadinessDraft();
    $input = commercialReadinessDeferralInput($contract, $staff);
    // This retained identifier now covers confidential documents as well as personal/sensitive submissions.
    $input['data_use'] = 'sensitive_submissions';
    $lifecycle = app(EnterpriseContractLifecycle::class);
    $contract = $lifecycle->update($contract, ['readiness' => $input], $staff);
    expect(app(EnterpriseContractReadiness::class)->summary($contract)['missing'])
        ->toContain('data_security_annex', 'client_data_approval');
    expect(fn () => $lifecycle->activate($contract, null, null, $staff))->toThrow(ValidationException::class);

    $approved = commercialReadinessInput($contract, true);
    $approved['checks']['commercial'] = $input['checks']['commercial'];
    $approved['checks']['client_data_approval']['reason'] = 'Test-only client approval for the defined confidential document scope.';
    $contract = $lifecycle->update($contract, ['readiness' => $approved], $staff);
    expect($lifecycle->activate($contract, null, null, $staff)->status)->toBe('active');
});
