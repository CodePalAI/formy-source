<?php

use App\Models\Enterprise\EnterpriseHoursEntry;
use App\Service\Enterprise\EnterpriseHoursBank;
use App\Service\Enterprise\EnterpriseQuarterlyReports;
use App\Service\Enterprise\EnterpriseUsage;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use PhpOffice\PhpSpreadsheet\IOFactory;
use Tests\Support\EnterpriseFixtures;

function hoursContract(): \App\Models\Enterprise\EnterpriseContract
{
    return EnterpriseFixtures::activeContract(EnterpriseFixtures::customer(), [
        'quotas' => ['hours' => 20, 'support_hours' => 12, 'ai_units' => 5000, 'messages' => 0],
    ]);
}

function approvedHours($contract, string $category, float $hours, ?string $allocation = null): EnterpriseHoursEntry
{
    $bank = app(EnterpriseHoursBank::class);
    $entry = $bank->create($contract, [
        'title' => $category, 'category' => $category, 'estimate_hours' => $hours, 'deduct_from' => $allocation,
    ], null);

    return $bank->transition($entry, 'approved', ['approved_by_name' => 'Authorized contact', 'approval_ref' => 'Written scope approval TEST']);
}

it('reserves included support separately then charges only separately approved bank and overage work', function () {
    $contract = hoursContract();
    $bank = app(EnterpriseHoursBank::class);
    $included = approvedHours($contract, 'support', 12);
    expect($bank->summary($contract))->toMatchArray(['support_committed_hours' => 12, 'used_hours' => 0, 'committed_hours' => 0]);
    $bank->transition($included, 'done', ['actual_hours' => 12]);
    $excess = approvedHours($contract, 'support', 20, 'bank');
    $bank->transition($excess, 'done', ['actual_hours' => 20]);
    $paid = approvedHours($contract, 'support', 1.5, 'overage');
    $bank->transition($paid, 'done', ['actual_hours' => 1.5]);
    $summary = $bank->summary($contract);
    expect($summary)->toMatchArray([
        'support_hours' => 12, 'support_used_hours' => 12, 'support_remaining_hours' => 0,
        'used_hours' => 20, 'overage_hours' => 1.5, 'overage_agorot' => 52500, 'free_hours' => 0,
    ])->and($summary['by_category']['support'])->toMatchArray(['included_hours' => 12, 'bank_hours' => 20, 'overage_hours' => 1.5])
        ->and(app(EnterpriseUsage::class)->summary($contract))->not->toHaveKey('hours');
    $contract->forceFill(['hour_rate_agorot' => 50000])->save();
    expect($bank->summary($contract)['overage_agorot'])->toBe(52500)
        ->and($paid->approved_hour_rate_agorot)->toBe(35000);
});

it('does not spill support or the bank into paid work or double reserve from stale contract instances', function () {
    $contract = hoursContract();
    $stale = $contract->fresh();
    $bank = app(EnterpriseHoursBank::class);
    approvedHours($contract, 'support', 11.5);
    expect(fn () => approvedHours($stale, 'support', 1))->toThrow(ValidationException::class);
    expect(fn () => approvedHours($stale, 'support', 1, 'bank'))->toThrow(ValidationException::class);
    approvedHours($contract, 'feature', 20);
    expect(fn () => approvedHours($stale, 'feature', 0.5))->toThrow(ValidationException::class);
    expect($bank->summary($contract)['overage_agorot'])->toBe(0);
});

it('requires written approval and freezes approved details and cap until approval is renewed', function () {
    $contract = hoursContract();
    $bank = app(EnterpriseHoursBank::class);
    $entry = $bank->create($contract, ['title' => 'Scope A', 'category' => 'feature', 'estimate_hours' => 2], null);
    expect(fn () => $bank->transition($entry, 'approved', ['approved_by_name' => 'A name only']))->toThrow(ValidationException::class);
    $entry = $bank->transition($entry, 'approved', ['approval_ref' => 'Written scope A']);
    expect($entry->approvedHours())->toBe(2.0);
    foreach ([['estimate_hours' => 3], ['title' => 'Scope B'], ['deduct_from' => 'overage'], ['approval_ref' => 'Changed']] as $change) {
        expect(fn () => $bank->update($entry, $change))->toThrow(ValidationException::class);
    }
    expect(fn () => $bank->transition($entry, 'done', ['actual_hours' => 2.5]))->toThrow(ValidationException::class);
    $entry = $bank->transition($entry, 'estimate');
    $entry = $bank->update($entry, ['title' => 'Scope B', 'estimate_hours' => 3]);
    expect($entry->approved_at)->toBeNull()->and($entry->approval_ref)->toBeNull();
    expect(fn () => $bank->transition($entry, 'done', ['actual_hours' => 3]))->toThrow(ValidationException::class);
    $entry = $bank->transition($entry, 'approved', ['approval_ref' => 'New written scope B']);
    $entry = $bank->transition($entry, 'done', ['actual_hours' => 3]);
    expect($entry->history)->toHaveCount(6)
        ->and($entry->history[1]['state']['title'])->toBe('Scope A')
        ->and($entry->history[4]['state']['approval_ref'])->toBe('New written scope B');
    expect(fn () => $bank->update($entry, ['actual_hours' => 3.5]))->toThrow(ValidationException::class);
    expect(fn () => $bank->deleteDraft($entry))->toThrow(ValidationException::class);
});

it('refuses an approval based on a stale scope or hourly rate', function () {
    $contract = hoursContract();
    $bank = app(EnterpriseHoursBank::class);
    $entry = $bank->create($contract, ['title' => 'Original scope', 'category' => 'feature', 'estimate_hours' => 1], null);
    $scope = $entry->approvalScope();
    $entry = $bank->update($entry, ['estimate_hours' => 2]);
    expect(fn () => $bank->transition($entry, 'approved', ['approval_ref' => 'Written original scope', 'approval_scope' => $scope]))
        ->toThrow(ValidationException::class);
    $scope = $entry->approvalScope();
    $contract->forceFill(['hour_rate_agorot' => 50000])->save();
    expect(fn () => $bank->transition($entry, 'approved', ['approval_ref' => 'Written prior rate', 'approval_scope' => $scope]))
        ->toThrow(ValidationException::class);
});

it('does not release performed work or let a completion correction spend newly reserved hours', function () {
    $contract = hoursContract();
    $bank = app(EnterpriseHoursBank::class);
    $entry = approvedHours($contract, 'feature', 20);
    $entry = $bank->transition($entry, 'in_progress');
    $entry = $bank->update($entry, ['actual_hours' => 1]);
    expect(fn () => $bank->transition($entry, 'estimate'))->toThrow(ValidationException::class);
    expect(fn () => $bank->transition($entry, 'cancelled'))->toThrow(ValidationException::class);
    expect(fn () => $bank->update($entry, ['actual_hours' => null]))->toThrow(ValidationException::class);
    $entry = $bank->transition($entry, 'done', ['actual_hours' => 1]);
    approvedHours($contract, 'feature', 19);
    expect(fn () => $bank->update($entry, ['actual_hours' => 1.5]))->toThrow(ValidationException::class);
});

it('keeps historical support and initial work free without spending the new support allowance', function () {
    $contract = hoursContract();
    $legacy = $contract->hoursEntries()->create([
        'title' => 'Old support', 'category' => 'support', 'deduct_from' => 'bank',
        'status' => 'done', 'actual_half_hours' => 30, 'completed_at' => now(),
    ]);
    $bank = app(EnterpriseHoursBank::class);
    foreach (['onboarding', 'training', 'bugfix'] as $category) {
        $entry = approvedHours($contract, $category, 1);
        $bank->transition($entry, 'done', ['actual_hours' => 1]);
        expect(fn () => $bank->create($contract, ['title' => $category, 'category' => $category, 'deduct_from' => 'bank'], null))->toThrow(ValidationException::class);
    }
    expect($bank->summary($contract))->toMatchArray(['free_hours' => 18, 'support_used_hours' => 0, 'used_hours' => 0, 'overage_agorot' => 0]);
    expect(fn () => $bank->update($legacy, ['category' => 'feature']))->toThrow(ValidationException::class);
    $additional = approvedHours($contract, 'additional_training', 2);
    $bank->transition($additional, 'done', ['actual_hours' => 2]);
    expect($bank->summary($contract)['used_hours'])->toEqual(2);
});

it('keeps new approved rates and explicit allocations when contract terms change', function () {
    $contract = hoursContract();
    $bank = app(EnterpriseHoursBank::class);
    $bank->transition(approvedHours($contract, 'feature', 20), 'done', ['actual_hours' => 20]);
    $bank->transition(approvedHours($contract, 'feature', 2, 'overage'), 'done', ['actual_hours' => 2]);
    expect($bank->summary($contract))->toMatchArray(['used_hours' => 20, 'overage_hours' => 2, 'overage_agorot' => 70000]);
    $contract->forceFill(['quotas' => array_replace($contract->quotas, ['hours' => 5]), 'hour_rate_agorot' => 50000])->save();
    expect($bank->summary($contract))->toMatchArray(['used_hours' => 20, 'remaining_hours' => 0, 'overage_hours' => 2, 'overage_agorot' => 70000]);
});

it('keeps in-flight legacy approvals uncapped with the original bank overflow', function (string $status, ?int $estimate) {
    $contract = hoursContract();
    $entry = $contract->hoursEntries()->create([
        'title' => 'Grandfathered work', 'category' => 'feature', 'deduct_from' => 'bank',
        'accounting_version' => 1, 'approved_half_hours' => null,
        'status' => $status, 'estimate_half_hours' => $estimate,
        'approved_at' => now()->subDay(), 'legacy_overage_half_hours' => 0,
    ]);
    $bank = app(EnterpriseHoursBank::class);
    if ($status === 'in_progress') {
        $entry = $bank->update($entry, ['actual_hours' => 21]);
    }
    $entry = $bank->transition($entry, 'done', ['actual_hours' => 22]);
    expect($entry->usesLegacyApproval())->toBeTrue()
        ->and($bank->summary($contract))->toMatchArray([
            'used_hours' => 20, 'remaining_hours' => 0, 'overage_hours' => 2, 'overage_agorot' => 70000,
        ]);
    $bank->update($entry, ['actual_hours' => 23]);
    expect($bank->summary($contract))->toMatchArray(['used_hours' => 20, 'overage_hours' => 3, 'overage_agorot' => 105000]);
})->with([
    ['approved', 2], ['approved', null], ['in_progress', 2], ['in_progress', null],
]);

it('backfills historical rates and overage without reclassifying free support', function () {
    $contract = hoursContract();
    $late = $contract->hoursEntries()->create([
        'title' => 'Created first, completed later', 'category' => 'feature', 'deduct_from' => 'bank',
        'status' => 'done', 'actual_half_hours' => 14, 'completed_at' => now(),
    ]);
    $early = $contract->hoursEntries()->create([
        'title' => 'Completed first', 'category' => 'feature', 'deduct_from' => 'bank',
        'status' => 'done', 'actual_half_hours' => 30, 'completed_at' => now()->subDay(),
    ]);
    $support = $contract->hoursEntries()->create([
        'title' => 'Historical free support', 'category' => 'support', 'deduct_from' => 'bank',
        'status' => 'done', 'actual_half_hours' => 40, 'completed_at' => now()->subDays(2),
    ]);
    $migration = require database_path('migrations/2026_10_25_110000_add_enterprise_hours_authorization.php');
    $migration->down();
    $migration->up();
    expect($late->fresh()->legacy_overage_half_hours)->toBe(4)
        ->and($early->fresh()->legacy_overage_half_hours)->toBe(0)
        ->and($late->fresh()->approved_hour_rate_agorot)->toBe(35000)
        ->and($support->fresh()->category)->toBe('support')
        ->and($support->fresh()->deduct_from)->toBe('bank')
        ->and($support->fresh()->isDeductible())->toBeFalse()
        ->and(app(EnterpriseHoursBank::class)->summary($contract))->toMatchArray([
            'used_hours' => 20, 'overage_hours' => 2, 'overage_agorot' => 70000, 'free_hours' => 20,
        ]);
});

it('assigns legacy overflow to the same categories in live and quarterly summaries', function () {
    $this->travelTo(CarbonImmutable::parse('2026-03-20'));
    $contract = EnterpriseFixtures::activeContract(
        EnterpriseFixtures::customer(),
        [],
        CarbonImmutable::parse('2026-01-01'),
        CarbonImmutable::parse('2027-01-01'),
    );
    foreach ([
        ['feature', '2026-03-10', '2026-03-15'],
        ['integration', '2026-02-10', '2026-02-15'],
    ] as [$category, $created, $completed]) {
        $contract->hoursEntries()->create([
            'title' => $category, 'category' => $category, 'deduct_from' => 'bank',
            'status' => 'done', 'accounting_version' => 1, 'actual_half_hours' => 24,
            'created_at' => $created, 'completed_at' => $completed,
        ]);
    }
    $live = app(EnterpriseHoursBank::class)->summary($contract);
    $reports = app(EnterpriseQuarterlyReports::class);
    $quarter = $reports->data($contract, $reports->quarter($contract, 1, 1))['hours'];
    expect($live['by_category'])->toBe($quarter['by_category'])
        ->and($live['by_category']['feature'])->toMatchArray(['bank_hours' => 8, 'overage_hours' => 4])
        ->and($live['by_category']['integration'])->toMatchArray(['bank_hours' => 12, 'overage_hours' => 0])
        ->and($live['overage_agorot'])->toBe(140000)
        ->and($quarter['overage_agorot'])->toBe(140000);
});

it('retains quarter end approvals and figures after later revisions and reports the support allowance consistently', function () {
    $this->travelTo(CarbonImmutable::parse('2026-01-01'));
    $contract = EnterpriseFixtures::activeContract(EnterpriseFixtures::customer(), [
        'quotas' => ['hours' => 20, 'support_hours' => 12, 'ai_units' => 5000, 'messages' => 0],
    ], now(), now()->addYear());
    $bank = app(EnterpriseHoursBank::class);
    $support = approvedHours($contract, 'support', 2);
    $support = $bank->transition($support, 'done', ['actual_hours' => 1]);
    $scope = approvedHours($contract, 'feature', 3);
    $this->travelTo(CarbonImmutable::parse('2026-04-02'));
    $scope = $bank->transition($scope, 'estimate');
    $bank->update($scope, ['title' => 'New scope', 'estimate_hours' => 5]);
    $bank->update($support, ['actual_hours' => 2]);
    $reports = app(EnterpriseQuarterlyReports::class);
    $data = $reports->data($contract, $reports->quarter($contract, 1, 1));
    expect($data['hours'])->toMatchArray(['support_used_hours' => 1, 'support_remaining_hours' => 11, 'committed_hours' => 3]);
    expect($data['hours']['items'][1])->toMatchArray(['title' => 'feature', 'estimate' => 3, 'approved_hours' => 3]);
    expect($bank->summary($contract))->toMatchArray(['support_used_hours' => 2, 'committed_hours' => 0]);

    config(['enterprise.disk' => 'hours-report-test', 'pdf.driver' => 'null']);
    Storage::fake('hours-report-test');
    $report = $reports->generate($contract, 1, 1);
    $html = view('enterprise.quarterly-report', ['data' => $data, 'studioColumns' => []])->render();
    expect($html)->toContain(trans('enterprise.report_doc.support_used'))
        ->toContain(trans('enterprise.report_doc.hours_categories'));
    $book = IOFactory::load(Storage::disk('hours-report-test')->path($report->xlsx_path));
    $rows = $book->getSheet(0)->toArray();
    $values = array_column($rows, 1, 0);
    expect($values[trans('enterprise.report_doc.support_used', [], 'he')])->toEqual(1)
        ->and($values[trans('enterprise.report_doc.support_remaining', [], 'he')])->toEqual(11);
    $byCategory = $book->getSheetByName(trans('enterprise.report_doc.hours_categories', [], 'he'))->toArray();
    expect($byCategory[1])->toEqual([trans('enterprise.hours_categories.support', [], 'he'), 1, 0, 0, 0]);
    $book->disconnectWorksheets();
});
