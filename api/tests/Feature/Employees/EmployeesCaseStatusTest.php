<?php

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Service\Employees\CaseStatus;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * The file's status is derived from its items, rule by rule in order
 * (spec §2.2): draft, returned, completed, review, sent, then
 * in progress / waiting.
 */

function employeesStatusCase(array $case = []): EmployeeCase
{
    return (new EmployeeCase())->forceFill($case + ['sent_at' => now(), 'first_opened_at' => null]);
}

function employeesStatusItems(array $states, array $optional = []): \Illuminate\Support\Collection
{
    return collect($states)->map(fn (string $state, int $i) => (new EmployeeCaseItem())->forceFill([
        'state' => $state,
        'required' => ! in_array($i, $optional, true),
    ]));
}

it('is a draft until the file is sent, whatever the items say', function () {
    $items = employeesStatusItems(['approved', 'approved']);

    expect(CaseStatus::derive(employeesStatusCase(['sent_at' => null]), $items))->toBe(EmployeeCase::STATUS_DRAFT);
});

it('is returned when a required item was rejected, ahead of everything else', function () {
    $items = employeesStatusItems(['rejected', 'approved', 'missing', 'review']);

    expect(CaseStatus::derive(employeesStatusCase(['first_opened_at' => now()]), $items))->toBe(EmployeeCase::STATUS_RETURNED);
});

it('ignores a rejected item that is no longer required', function () {
    $items = employeesStatusItems(['rejected', 'approved', 'submitted'], [0]);

    expect(CaseStatus::derive(employeesStatusCase(), $items))->toBe(EmployeeCase::STATUS_COMPLETED);
});

it('is completed when every required item is approved or handed in without review', function () {
    $items = employeesStatusItems(['approved', 'submitted', 'missing'], [2]);

    expect(CaseStatus::derive(employeesStatusCase(), $items))->toBe(EmployeeCase::STATUS_COMPLETED);
});

it('is in review when nothing is missing but something awaits a reviewer', function () {
    $items = employeesStatusItems(['approved', 'review', 'submitted']);

    expect(CaseStatus::derive(employeesStatusCase(), $items))->toBe(EmployeeCase::STATUS_REVIEW);
});

it('is sent while the hire has neither opened the link nor handed anything in', function () {
    $items = employeesStatusItems(['missing', 'missing']);

    expect(CaseStatus::derive(employeesStatusCase(), $items))->toBe(EmployeeCase::STATUS_SENT);
});

it('is in progress once the hire opened the link but handed nothing in', function () {
    $items = employeesStatusItems(['missing', 'missing']);

    expect(CaseStatus::derive(employeesStatusCase(['first_opened_at' => now()]), $items))->toBe(EmployeeCase::STATUS_IN_PROGRESS);
});

it('is waiting once something was handed in and something is still missing', function () {
    $items = employeesStatusItems(['review', 'missing']);

    expect(CaseStatus::derive(employeesStatusCase(), $items))->toBe(EmployeeCase::STATUS_WAITING)
        ->and(CaseStatus::derive(employeesStatusCase(['first_opened_at' => now()]), $items))->toBe(EmployeeCase::STATUS_WAITING);
});

it('stores a changed status with its time and a system event', function () {
    [$owner, $workspace] = F::workspace($this, false);
    $case = F::case($workspace, $owner);
    expect($case->status)->toBe(EmployeeCase::STATUS_DRAFT);

    $case->forceFill(['sent_at' => now()])->save();
    expect(CaseStatus::refresh($case))->toBe(EmployeeCase::STATUS_SENT);

    $case->items()->update(['state' => EmployeeCaseItem::STATE_APPROVED]);
    expect(CaseStatus::refresh($case->refresh()))->toBe(EmployeeCase::STATUS_COMPLETED)
        ->and($case->refresh()->completed_at)->not->toBeNull()
        ->and($case->status_changed_at)->not->toBeNull();

    $event = $case->events()->where('action', 'case.status_changed')->latest('id')->first();
    expect($event->actor_type)->toBe('system')
        ->and($event->meta)->toMatchArray(['from' => 'sent', 'to' => 'completed']);
});
