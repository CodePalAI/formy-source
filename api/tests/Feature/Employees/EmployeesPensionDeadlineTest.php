<?php

use App\Service\Employees\PensionDeadline;
use Carbon\CarbonImmutable;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * Pension papers are due on the 28th of the month the hire starts, or of the
 * next month when they start after the 28th; without a start date, the next
 * 28th from today.
 */

function employeesDate(string $date): CarbonImmutable
{
    return CarbonImmutable::parse($date, 'Asia/Jerusalem');
}

it('falls on the 28th of the start month when the hire starts before it', function () {
    expect(PensionDeadline::for(employeesDate('2026-03-05'))->toDateString())->toBe('2026-03-28');
});

it('falls on the 28th itself when the hire starts on it', function () {
    expect(PensionDeadline::for(employeesDate('2026-03-28'))->toDateString())->toBe('2026-03-28');
});

it('moves to the next month when the hire starts after the 28th', function () {
    expect(PensionDeadline::for(employeesDate('2026-03-29'))->toDateString())->toBe('2026-04-28')
        ->and(PensionDeadline::for(employeesDate('2026-01-31'))->toDateString())->toBe('2026-02-28');
});

it('rolls over the year', function () {
    expect(PensionDeadline::for(employeesDate('2026-12-30'))->toDateString())->toBe('2027-01-28');
});

it('uses the next 28th from today without a start date', function () {
    expect(PensionDeadline::for(null, employeesDate('2026-05-10'))->toDateString())->toBe('2026-05-28')
        ->and(PensionDeadline::for(null, employeesDate('2026-05-28'))->toDateString())->toBe('2026-05-28')
        ->and(PensionDeadline::for(null, employeesDate('2026-05-29'))->toDateString())->toBe('2026-06-28');
});

it('counts whole days left, negative once overdue', function () {
    $due = employeesDate('2026-03-28');

    expect(PensionDeadline::daysLeft($due, employeesDate('2026-03-20 18:00')))->toBe(8)
        ->and(PensionDeadline::daysLeft($due, employeesDate('2026-03-28 23:00')))->toBe(0)
        ->and(PensionDeadline::daysLeft($due, employeesDate('2026-04-02 08:00')))->toBe(-5);
});

it('dates the pension item of a new file by the rule', function () {
    [$owner, $workspace] = F::workspace($this, false);
    $case = F::case($workspace, $owner, ['start_date' => '2026-07-30']);

    expect(F::item($case, 'pension')->due_date->toDateString())->toBe('2026-08-28');
});
