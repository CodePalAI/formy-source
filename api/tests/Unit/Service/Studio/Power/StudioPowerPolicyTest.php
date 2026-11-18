<?php

use App\Service\Studio\Power\PowerConfig;
use App\Service\Studio\Power\PowerInputs;
use App\Service\Studio\Power\StudioPowerMode;
use App\Service\Studio\Power\StudioPowerPolicy;
use Carbon\CarbonImmutable;

function powerConfig(array $overrides = []): PowerConfig
{
    return new PowerConfig(...array_merge([
        'fixedEngines' => 1,
        'fixedWorkers' => 4,
        'maxEngines' => 4,
        'maxWorkers' => 8,
        'enginePool' => 2,
        'jobsPerWorker' => 25,
        'timezone' => 'Asia/Jerusalem',
        'days' => [0, 1, 2, 3, 4],
        'open' => '07:15',
        'close' => '19:45',
        'coolDownMinutes' => 10,
        'sleepAfterMinutes' => 30,
    ], $overrides));
}

/** @return array{0: int, 1: int, 2: string} */
function powerDecide(StudioPowerMode $mode, string $utc, array $current, array $inputs = [], array $config = []): array
{
    $now = CarbonImmutable::parse($utc, 'UTC');
    $idle = $inputs['idle_minutes'] ?? null;
    unset($inputs['idle_minutes']);
    $decision = StudioPowerPolicy::decide(powerConfig($config), new PowerInputs(...array_merge([
        'mode' => $mode,
        'now' => $now,
        'engines' => $current[0],
        'workers' => $current[1],
        'lastActivity' => $idle === null ? null : $now->subMinutes($idle),
    ], $inputs)));

    return [$decision->engines, $decision->workers, $decision->reason];
}

// Saturday 24.10.2026 03:00 in Israel (UTC+3): no business hours, nobody about.
const POWER_NIGHT = '2026-10-24 00:00:00';
// Thursday 22.10.2026 12:00 in Israel (UTC+3).
const POWER_NOON = '2026-10-22 09:00:00';

describe('fixed', function () {
    it('keeps the deploy\'s counts, whatever the hour', function () {
        expect(powerDecide(StudioPowerMode::Fixed, POWER_NIGHT, [1, 4]))->toBe([1, 4, 'fixed'])
            ->and(powerDecide(StudioPowerMode::Fixed, POWER_NIGHT, [0, 0]))->toBe([1, 4, 'fixed'])
            ->and(powerDecide(StudioPowerMode::Fixed, POWER_NOON, [3, 8]))->toBe([1, 4, 'fixed']);
    });

    it('holds what runs above them while a document or an engine call is in hand', function () {
        expect(powerDecide(StudioPowerMode::Fixed, POWER_NIGHT, [3, 8], ['reserved' => 2]))->toBe([3, 8, 'fixed_holding'])
            ->and(powerDecide(StudioPowerMode::Fixed, POWER_NIGHT, [3, 8], ['inFlight' => 1]))->toBe([3, 8, 'fixed_holding'])
            ->and(powerDecide(StudioPowerMode::Fixed, POWER_NIGHT, [3, 2], ['reserved' => 1]))->toBe([3, 4, 'fixed_holding'])
            // Queued but not started: nothing is held, so the extra tasks go.
            ->and(powerDecide(StudioPowerMode::Fixed, POWER_NIGHT, [3, 8], ['backlog' => 40]))->toBe([1, 4, 'fixed']);
    });
});

describe('business hours', function () {
    it('opens Sunday to Thursday, 07:15 to 19:45 Israel time', function (string $utc, bool $open) {
        expect(powerConfig()->inBusinessHours(CarbonImmutable::parse($utc, 'UTC')))->toBe($open);
    })->with([
        'Thursday 07:14 (UTC+3)' => ['2026-10-22 04:14:59', false],
        'Thursday 07:15' => ['2026-10-22 04:15:00', true],
        'Thursday 19:44' => ['2026-10-22 16:44:59', true],
        'Thursday 19:45' => ['2026-10-22 16:45:00', false],
        'Friday noon' => ['2026-10-23 09:00:00', false],
        'Saturday noon' => ['2026-10-24 09:00:00', false],
        // Clocks go back at 02:00 on Sunday 25.10.2026: 07:15 is 05:15Z from then on.
        'Sunday 25.10 05:14Z, 07:14 IST' => ['2026-10-25 05:14:00', false],
        'Sunday 25.10 05:15Z, 07:15 IST' => ['2026-10-25 05:15:00', true],
        'Sunday 25.10 17:44Z, 19:44 IST' => ['2026-10-25 17:44:00', true],
        'Sunday 25.10 17:45Z, 19:45 IST' => ['2026-10-25 17:45:00', false],
        // And forward at 02:00 on Friday 26.3.2027: Sunday 28.3 opens at 04:15Z.
        'Thursday 25.3.2027 05:15Z, 07:15 IST' => ['2027-03-25 05:15:00', true],
        'Sunday 28.3.2027 04:14Z, 07:14 IDT' => ['2027-03-28 04:14:00', false],
        'Sunday 28.3.2027 04:15Z, 07:15 IDT' => ['2027-03-28 04:15:00', true],
    ]);

    it('keeps one engine and one worker up in auto, idle or not', function () {
        expect(powerDecide(StudioPowerMode::Auto, POWER_NOON, [0, 0]))->toBe([1, 1, 'baseline'])
            ->and(powerDecide(StudioPowerMode::Auto, POWER_NOON, [1, 1], ['idle_minutes' => 600]))->toBe([1, 1, 'baseline']);
    });

    it('keeps them up around the clock in always_on', function () {
        expect(powerDecide(StudioPowerMode::AlwaysOn, POWER_NIGHT, [0, 0]))->toBe([1, 1, 'baseline'])
            ->and(powerDecide(StudioPowerMode::AlwaysOn, POWER_NIGHT, [1, 1], ['idle_minutes' => 600]))->toBe([1, 1, 'baseline']);
    });
});

describe('sleeping', function () {
    it('sleeps outside business hours once nothing needed Studio for the sleep window', function () {
        expect(powerDecide(StudioPowerMode::Auto, POWER_NIGHT, [1, 1], ['idle_minutes' => 30]))->toBe([0, 0, 'sleeping'])
            ->and(powerDecide(StudioPowerMode::Auto, POWER_NIGHT, [1, 1]))->toBe([0, 0, 'sleeping'])
            ->and(powerDecide(StudioPowerMode::Auto, POWER_NIGHT, [0, 0]))->toBe([0, 0, 'asleep'])
            ->and(powerDecide(StudioPowerMode::Off, POWER_NOON, [1, 1], ['idle_minutes' => 31]))->toBe([0, 0, 'sleeping']);
    });

    it('stays up a while after anything needed it', function () {
        expect(powerDecide(StudioPowerMode::Auto, POWER_NIGHT, [1, 1], ['idle_minutes' => 29]))->toBe([1, 1, 'baseline'])
            ->and(powerDecide(StudioPowerMode::Auto, POWER_NIGHT, [0, 0], ['idle_minutes' => 0]))->toBe([1, 1, 'baseline'])
            ->and(powerDecide(StudioPowerMode::Off, POWER_NIGHT, [0, 0], ['idle_minutes' => 1]))->toBe([1, 1, 'baseline']);
    });

    it('never sleeps with a document queued, held, an engine call open or a run going', function (array $busy) {
        expect(powerDecide(StudioPowerMode::Auto, POWER_NIGHT, [1, 1], $busy + ['idle_minutes' => 600]))->toBe([1, 1, 'busy']);
    })->with([
        'queued' => [['backlog' => 1]],
        'held' => [['reserved' => 1]],
        'engine call' => [['inFlight' => 1]],
        'run going' => [['activeRuns' => 1]],
    ]);
});

describe('load', function () {
    it('scales out one worker per 25 queued documents, with engines enough for them', function () {
        expect(powerDecide(StudioPowerMode::Auto, POWER_NOON, [1, 1], ['backlog' => 100]))->toBe([2, 4, 'load'])
            ->and(powerDecide(StudioPowerMode::Auto, POWER_NIGHT, [0, 0], ['backlog' => 1]))->toBe([1, 1, 'load'])
            ->and(powerDecide(StudioPowerMode::Auto, POWER_NOON, [1, 1], ['backlog' => 100], ['enginePool' => 4]))->toBe([1, 4, 'load']);
    });

    it('stops at the caps', function () {
        expect(powerDecide(StudioPowerMode::AlwaysOn, POWER_NOON, [1, 1], ['backlog' => 5000]))->toBe([4, 8, 'load'])
            ->and(powerDecide(StudioPowerMode::Auto, POWER_NOON, [1, 1], ['backlog' => 5000], ['maxEngines' => 2]))->toBe([2, 4, 'load']);
    });

    it('never scales in while busy, and cools down before going back to the floor', function () {
        expect(powerDecide(StudioPowerMode::Auto, POWER_NOON, [3, 6], ['backlog' => 1]))->toBe([3, 6, 'busy'])
            ->and(powerDecide(StudioPowerMode::Auto, POWER_NOON, [3, 6], ['idle_minutes' => 9]))->toBe([3, 6, 'cooling_down'])
            ->and(powerDecide(StudioPowerMode::Auto, POWER_NOON, [3, 6], ['idle_minutes' => 10]))->toBe([1, 1, 'baseline'])
            ->and(powerDecide(StudioPowerMode::Auto, POWER_NIGHT, [3, 6], ['idle_minutes' => 20]))->toBe([1, 1, 'baseline'])
            ->and(powerDecide(StudioPowerMode::Auto, POWER_NIGHT, [3, 6], ['idle_minutes' => 45]))->toBe([0, 0, 'sleeping']);
    });

    it('adds the engines that workers left over from before need', function () {
        expect(powerDecide(StudioPowerMode::Auto, POWER_NOON, [3, 7], ['backlog' => 1]))->toBe([4, 7, 'load']);
    });

    it('sizes a wake for the documents queued', function () {
        $config = powerConfig();

        expect(StudioPowerPolicy::sizeFor($config, 0))->toBe([1, 1])
            ->and(StudioPowerPolicy::sizeFor($config, 25))->toBe([1, 1])
            ->and(StudioPowerPolicy::sizeFor($config, 26))->toBe([1, 2])
            ->and(StudioPowerPolicy::sizeFor($config, 120))->toBe([3, 5])
            ->and(StudioPowerPolicy::sizeFor($config, 100000))->toBe([4, 8])
            ->and(StudioPowerPolicy::sizeFor(powerConfig(['maxWorkers' => 20, 'enginePool' => 2]), 100000))->toBe([4, 8]);
    });
});
