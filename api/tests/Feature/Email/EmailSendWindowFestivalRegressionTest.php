<?php

use App\Service\Email\EmailSendWindow;
use Illuminate\Support\Carbon;

beforeEach(function () {
    config([
        'email.send_window.categories' => ['lifecycle', 'marketing'],
        'email.send_window.timezone' => 'Asia/Jerusalem',
        'email.send_window.quiet_start' => 21,
        'email.send_window.quiet_end' => 8,
        'email.send_window.shabbat' => true,
        'email.send_window.holidays' => true,
        'email.send_window.candle_lighting_minutes' => 18,
    ]);
});

function festivalRegressionSunset(string $date): Carbon
{
    $noon = Carbon::parse($date.' 12:00:00', 'Asia/Jerusalem');
    $sun = date_sun_info($noon->timestamp, 31.7683, 35.2137);

    return Carbon::createFromTimestamp($sun['sunset'], 'Asia/Jerusalem');
}

it('keeps Yom Kippur closed from final-day candle-lighting until nightfall with normal quiet hours', function () {
    $sunset = festivalRegressionSunset('2025-10-02');
    $window = app(EmailSendWindow::class);

    for ($minutes = -18; $minutes < 42; $minutes++) {
        expect($window->blockReason('lifecycle', $sunset->copy()->addMinutes($minutes)))->toBe('holiday');
    }

    $nightfall = $sunset->copy()->addMinutes(42);
    expect($window->blockReason('lifecycle', $nightfall->copy()->subSecond()))->toBe('holiday')
        ->and($window->blockReason('lifecycle', $nightfall))->toBeNull()
        ->and($window->blockReason('marketing', $nightfall))->toBeNull();

    $next = $window->nextOpening('lifecycle', $sunset->copy()->subMinutes(18));
    expect($next->greaterThanOrEqualTo($nightfall))->toBeTrue()
        ->and($window->blockReason('lifecycle', $next))->toBeNull();
});

it('starts a festival at the prior evenings configured candle-lighting boundary', function (int $margin) {
    config(['email.send_window.candle_lighting_minutes' => $margin]);
    $entry = festivalRegressionSunset('2025-10-01')->subMinutes($margin);
    $window = app(EmailSendWindow::class);

    expect($window->blockReason('lifecycle', $entry->copy()->subSecond()))->toBeNull()
        ->and($window->blockReason('lifecycle', $entry))->toBe('holiday')
        ->and($window->blockReason('lifecycle', $entry->copy()->utc()))->toBe('holiday');
})->with([18, 40]);

it('ends Israeli festival days only at nightfall rather than candle-lighting', function (string $date) {
    $sunset = festivalRegressionSunset($date);
    $window = app(EmailSendWindow::class);

    expect($window->blockReason('marketing', $sunset->copy()->subMinutes(18)))->toBe('holiday')
        ->and($window->blockReason('marketing', $sunset->copy()->addMinutes(42)->subSecond()))->toBe('holiday')
        ->and($window->blockReason('marketing', $sunset->copy()->addMinutes(42)))->toBeNull();
})->with([
    'Pesach first day' => '2025-04-13',
    'Shavuot' => '2025-06-02',
    'Rosh Hashanah second day' => '2025-09-24',
    'Sukkot first day' => '2025-10-07',
    'Shemini Atzeret' => '2025-10-14',
]);

it('does not open between consecutive festival days', function () {
    $window = app(EmailSendWindow::class);
    $firstSunset = festivalRegressionSunset('2025-09-23');
    $lastNightfall = festivalRegressionSunset('2025-09-24')->addMinutes(42);

    expect($window->blockReason('lifecycle', $firstSunset->copy()->subMinutes(18)))->toBe('holiday')
        ->and($window->blockReason('lifecycle', $firstSunset->copy()->addMinutes(42)))->toBe('holiday')
        ->and($window->nextOpening('lifecycle', $firstSunset)->greaterThanOrEqualTo($lastNightfall))->toBeTrue();
});

it('retains Shabbat boundaries and UTC conversion around Jerusalem DST changes', function (string $friday, string $saturday) {
    $entry = festivalRegressionSunset($friday)->subMinutes(18);
    $exit = festivalRegressionSunset($saturday)->addMinutes(42);
    $window = app(EmailSendWindow::class);

    expect($window->blockReason('lifecycle', $entry->copy()->subSecond()->utc()))->toBeNull()
        ->and($window->blockReason('lifecycle', $entry->copy()->utc()))->toBe('shabbat')
        ->and($window->blockReason('lifecycle', $exit->copy()->subSecond()->utc()))->toBe('shabbat')
        ->and($window->blockReason('lifecycle', $exit->copy()->utc()))->toBeNull();
})->with([
    'spring forward weekend' => ['2025-03-28', '2025-03-29'],
    'fall back weekend' => ['2025-10-24', '2025-10-25'],
]);

it('never applies festival boundaries to protected mail', function (string $category) {
    $sunset = festivalRegressionSunset('2025-10-02');
    $window = app(EmailSendWindow::class);

    expect($window->blockReason($category, $sunset->copy()->subMinutes(18)))->toBeNull()
        ->and($window->blockReason($category, $sunset->copy()->addMinutes(41)))->toBeNull();
})->with(['transactional', 'operational']);
