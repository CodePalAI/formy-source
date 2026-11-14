<?php

use App\Service\Forms\Computed\ComputedDisplay;
use App\Service\Forms\Computed\DurationFormatter;

/**
 * Pins the PHP duration formatter to the exact same fixture the client's
 * Vitest suite asserts against. A change to either implementation that is not
 * mirrored in the other fails here.
 *
 * @see client/test/fixtures/computed-parity.json
 * @see client/test/unit/format-duration.test.ts
 */
function computedParityFixture(): array
{
    // Resolved relative to this file rather than via base_path(): Pest unit
    // tests do not boot the Laravel application.
    $path = __DIR__ . '/../../../../../../client/test/fixtures/computed-parity.json';

    if (!is_file($path)) {
        throw new RuntimeException(
            "Duration parity fixture not found at {$path}. It is the shared contract between "
            . 'DurationFormatter.php and client/lib/forms/computed/formatDuration.js and must not be removed.'
        );
    }

    return json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);
}

function durationParityCases(): array
{
    return collect(computedParityFixture()['cases'])
        ->mapWithKeys(fn (array $case) => [$case['name'] => [$case]])
        ->all();
}

function computedDisplayParityCases(): array
{
    return collect(computedParityFixture()['display_cases'])
        ->mapWithKeys(fn (array $case) => [$case['name'] => [$case]])
        ->all();
}

describe('DurationFormatter parity', function () {
    it('matches the shared client fixture', function (array $case) {
        $options = [
            'format' => $case['options']['format'] ?? null,
            'style' => $case['options']['style'] ?? null,
            'locale' => $case['options']['locale'] ?? null,
            'hideZeroUnits' => $case['options']['hideZeroUnits'] ?? true,
        ];

        expect(DurationFormatter::format($case['seconds'], $options))->toBe($case['expected']);
    })->with(durationParityCases());

    it('never emits a seconds component, because the picker is minute granular', function () {
        foreach (DurationFormatter::FORMATS as $format) {
            $output = DurationFormatter::format(3661, ['format' => $format, 'locale' => 'he']);
            expect($output)->not->toMatch('/second/');
        }
    });

    it('never returns an empty string for a finite input', function () {
        foreach (DurationFormatter::FORMATS as $format) {
            foreach (DurationFormatter::STYLES as $style) {
                foreach ([0, 1, 59, 60, 3600, 86400, -1] as $seconds) {
                    foreach (['he', 'en'] as $locale) {
                        $output = DurationFormatter::format($seconds, [
                            'format' => $format,
                            'style' => $style,
                            'locale' => $locale,
                        ]);
                        expect($output)->not->toBe('')->not->toBeNull();
                    }
                }
            }
        }
    });

    it('marks only the numeric read-outs as left-to-right', function () {
        expect(DurationFormatter::isLtrFormat('clock'))->toBeTrue();
        expect(DurationFormatter::isLtrFormat('decimal_hours'))->toBeTrue();
        expect(DurationFormatter::isLtrFormat('hours_minutes'))->toBeFalse();
        expect(DurationFormatter::isLtrFormat('days_hours'))->toBeFalse();
        expect(DurationFormatter::isLtrFormat('minutes'))->toBeFalse();
    });

    it('rounds to the nearest minute rather than truncating', function () {
        expect(DurationFormatter::format(29, ['locale' => 'en']))->toBe('0 minutes');
        expect(DurationFormatter::format(31, ['locale' => 'en']))->toBe('1 minute');
        expect(DurationFormatter::format(3629, ['locale' => 'en']))->toBe('1 hour');
        expect(DurationFormatter::format(3631, ['locale' => 'en']))->toBe('1 hour and 1 minute');
    });
});

describe('ComputedDisplay parity', function () {
    it('matches the shared client fixture', function (array $case) {
        expect(ComputedDisplay::text($case['property'], $case['value'], $case['locale']))
            ->toBe($case['expected']);
    })->with(computedDisplayParityCases());

    it('only treats an explicitly time-difference computed field as a duration', function () {
        expect(ComputedDisplay::isTimeDifferenceField(['type' => 'computed', 'mode' => 'time_difference']))->toBeTrue();
        expect(ComputedDisplay::isTimeDifferenceField(['type' => 'computed', 'mode' => 'number']))->toBeFalse();
        expect(ComputedDisplay::isTimeDifferenceField(['type' => 'computed']))->toBeFalse();
        expect(ComputedDisplay::isTimeDifferenceField(['type' => 'number', 'mode' => 'time_difference']))->toBeFalse();
        expect(ComputedDisplay::isTimeDifferenceField(null))->toBeFalse();
    });
});
