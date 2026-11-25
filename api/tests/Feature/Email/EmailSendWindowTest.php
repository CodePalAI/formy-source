<?php

use App\Service\Email\EmailSendWindow;
use Illuminate\Support\Carbon;

/**
 * The send window is the part of the email system most likely to be quietly
 * wrong, because a bug in it is only visible one day a week and looks like
 * nothing at all the rest of the time.
 *
 * Dates below are real. 2025-01-03 was a Friday, 2025-01-04 a Saturday, and
 * Jerusalem sunset in early January is around 16:50 — which is precisely why
 * a fixed "Friday 18:00" cut-off would be wrong for half the year.
 */
beforeEach(function () {
    config()->set('email.send_window.categories', ['lifecycle', 'marketing']);
    config()->set('email.send_window.quiet_start', 21);
    config()->set('email.send_window.quiet_end', 8);
    config()->set('email.send_window.shabbat', true);
    config()->set('email.send_window.holidays', true);
    config()->set('email.send_window.timezone', 'Asia/Jerusalem');
});

function at(string $time): Carbon
{
    return Carbon::parse($time, 'Asia/Jerusalem');
}

it('never holds back transactional mail', function () {
    $window = app(EmailSendWindow::class);

    // Saturday lunchtime, inside Shabbat, and 03:00 on a Sunday. Both blocked
    // for lifecycle mail; neither may block a password reset.
    expect($window->blockReason('transactional', at('2025-01-04 12:00')))->toBeNull();
    expect($window->blockReason('transactional', at('2025-01-05 03:00')))->toBeNull();
});

it('holds back lifecycle and marketing mail', function (string $category) {
    expect(app(EmailSendWindow::class)->applies($category))->toBeTrue();
})->with(['lifecycle', 'marketing']);

it('opens on an ordinary weekday afternoon', function () {
    // Wednesday, 14:00.
    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at('2025-01-08 14:00')))->toBeNull();
});

it('closes overnight', function (string $time) {
    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at($time)))->toBe('quiet_hours');
})->with([
    'just after the window shuts' => '2025-01-08 21:00',
    'the middle of the night' => '2025-01-08 03:00',
    'just before it opens' => '2025-01-08 07:59',
]);

it('opens again at eight in the morning', function () {
    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at('2025-01-08 08:00')))->toBeNull();
});

it('handles the midnight wrap rather than inverting it', function () {
    $window = app(EmailSendWindow::class);

    // The bug this guards against sends *only* at night. 20:00 must be open
    // and 22:00 must be closed; getting the comparison backwards swaps them.
    expect($window->blockReason('lifecycle', at('2025-01-08 20:00')))->toBeNull();
    expect($window->blockReason('lifecycle', at('2025-01-08 22:00')))->toBe('quiet_hours');
});

it('does not close overnight when quiet hours are switched off', function () {
    config()->set('email.send_window.quiet_start', null);

    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at('2025-01-08 03:00')))->toBeNull();
});

it('is open on a Friday morning', function () {
    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at('2025-01-03 10:00')))->toBeNull();
});

it('closes from Friday candle-lighting', function () {
    // Sunset in Jerusalem on 2025-01-03 is about 16:50, so candle-lighting is
    // about 16:32. 17:30 is unambiguously inside Shabbat.
    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at('2025-01-03 17:30')))->toBe('shabbat');
});

it('is still closed all day Saturday', function () {
    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at('2025-01-04 11:00')))->toBe('shabbat');
});

it('tracks sunset through the year instead of using a fixed hour', function () {
    $window = app(EmailSendWindow::class);

    // A July Friday at 18:00 is still before sunset (about 19:47) and so still
    // open; the same clock time in January is well inside Shabbat. A fixed
    // cut-off cannot be right for both.
    expect($window->blockReason('lifecycle', at('2025-07-04 18:00')))->toBeNull();
    expect($window->blockReason('lifecycle', at('2025-01-03 18:00')))->toBe('shabbat');
});

it('reopens after Saturday nightfall, subject to quiet hours', function () {
    $window = app(EmailSendWindow::class);

    // 2025-07-05 sunset about 19:47, so nightfall about 20:29. 20:45 is after
    // Shabbat but before 21:00, so it is genuinely open.
    expect($window->blockReason('lifecycle', at('2025-07-05 20:45')))->toBeNull();
});

it('is still blocked right after Shabbat when quiet hours have already started', function () {
    // Winter: nightfall about 17:32, which is inside neither Shabbat nor quiet
    // hours — 18:00 on a January Saturday night is open.
    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at('2025-01-04 18:00')))->toBeNull();

    // But 21:30 the same night is quiet hours, not Shabbat. The reason matters:
    // it is what tells an admin reading the log which rule deferred the send.
    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at('2025-01-04 21:30')))->toBe('quiet_hours');
});

it('rolls a Saturday-morning send forward to Saturday night, not into the void', function () {
    $next = app(EmailSendWindow::class)->nextOpening('lifecycle', at('2025-07-05 09:00'));

    expect($next->greaterThan(at('2025-07-05 09:00')))->toBeTrue();
    // Shabbat ends about 20:29 and quiet hours begin at 21:00, so the first
    // opening is that same evening rather than Sunday morning.
    expect($next->format('Y-m-d'))->toBe('2025-07-05');
    expect($next->hour)->toBeGreaterThanOrEqual(20);
});

it('rolls a winter Friday-evening send forward past Shabbat', function () {
    $window = app(EmailSendWindow::class);
    $next = $window->nextOpening('lifecycle', at('2025-01-03 18:00'));

    // Whatever it picks, it must be a moment that is actually open — that is
    // the only property that matters, and asserting it directly is stronger
    // than asserting a particular timestamp.
    expect($window->blockReason('lifecycle', $next))->toBeNull();
    expect($next->greaterThan(at('2025-01-03 18:00')))->toBeTrue();
});

it('always returns an open moment, whenever it starts', function (string $time) {
    $window = app(EmailSendWindow::class);
    $next = $window->nextOpening('lifecycle', at($time));

    expect($window->blockReason('lifecycle', $next))->toBeNull();
})->with([
    'friday night' => '2025-01-03 20:00',
    'saturday dawn' => '2025-01-04 05:00',
    'saturday midday' => '2025-01-04 12:00',
    'sunday 3am' => '2025-01-05 03:00',
    'a summer friday evening' => '2025-07-04 20:00',
    'yom kippur' => '2025-10-02 12:00',
    'first day of pesach' => '2025-04-13 12:00',
]);

it('returns the moment itself when it is already open', function () {
    $now = at('2025-01-08 14:00');

    expect(app(EmailSendWindow::class)->nextOpening('lifecycle', $now)->timestamp)
        ->toBe($now->timestamp);
});

it('blocks the biblical festivals', function (string $date, string $label) {
    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at($date . ' 12:00')))
        ->toBe('holiday');
})->with([
    // Verified against the civil calendar: these are the real dates.
    ['2025-10-02', 'Yom Kippur 5786'],
    ['2025-04-13', 'first day of Pesach 5785'],
    ['2025-06-02', 'Shavuot 5785'],
    ['2025-09-23', 'Rosh Hashanah 5786'],
    ['2025-10-07', 'first day of Sukkot 5786'],
]);

it('reports Shabbat first when a festival falls on one', function () {
    // The seventh day of Pesach 5785 was Saturday 2025-04-19. Blocked either
    // way; the reason is whichever rule is checked first, and the assertion
    // that matters is that it is closed at all.
    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at('2025-04-19 12:00')))
        ->toBe('shabbat');
});

it('treats chol hamoed and the minor festivals as working days', function (string $date, string $label) {
    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at($date . ' 12:00')))
        ->toBeNull();
})->with([
    ['2025-04-16', 'chol hamoed Pesach 5785'],
    ['2025-12-17', 'Chanukah 5786'],
    ['2025-03-14', 'Purim 5785'],
]);

it('closes on the evening a festival begins', function () {
    // Erev Yom Kippur 5786 is 2025-10-01; sunset is about 18:35, so 19:00
    // already belongs to the fast.
    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at('2025-10-01 19:00')))
        ->toBe('holiday');
});

it('does not close on a festival when the rule is switched off', function () {
    config()->set('email.send_window.holidays', false);

    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at('2025-10-02 12:00')))->toBeNull();
});

it('does not close on Shabbat when the rule is switched off', function () {
    config()->set('email.send_window.shabbat', false);

    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at('2025-01-04 12:00')))->toBeNull();
});

it('honours a longer candle-lighting margin for a Jerusalem audience', function () {
    // A summer Friday. Sunset in Jerusalem is ~19:47, so 18 minutes puts
    // candle-lighting at 19:29 and 40 minutes at 19:07.
    $friday = Carbon::parse('2026-06-19 19:15:00', 'Asia/Jerusalem');

    config()->set('email.send_window.candle_lighting_minutes', 18);
    expect(app(EmailSendWindow::class)->blockReason('marketing', $friday))->toBeNull();

    config()->set('email.send_window.candle_lighting_minutes', 40);
    expect(app(EmailSendWindow::class)->blockReason('marketing', $friday))->not->toBeNull();
});

it('falls back to the default when the margin is nonsense', function () {
    $friday = Carbon::parse('2026-06-19 19:35:00', 'Asia/Jerusalem');

    // 0 would mean "send right up to sunset"; 9000 would swallow all of Friday.
    foreach ([0, -5, 9000] as $bad) {
        config()->set('email.send_window.candle_lighting_minutes', $bad);
        expect(app(EmailSendWindow::class)->blockReason('marketing', $friday))->not->toBeNull();
    }
});

/**
 * Per-journey overrides. `enabled: false` has to be its own key: a null start
 * is indistinguishable from an absent one under `??`, so without the flag an
 * automation could never opt out of the global window.
 */
it('lets one automation opt out of quiet hours entirely', function () {
    $window = app(EmailSendWindow::class);

    expect($window->blockReason('lifecycle', at('2025-01-08 03:00')))->toBe('quiet_hours');
    expect($window->blockReason('lifecycle', at('2025-01-08 03:00'), ['enabled' => false]))->toBeNull();
});

it('still blocks Shabbat for an automation that opted out of quiet hours', function () {
    // Opting out of quiet hours is a per-journey preference; Shabbat is not.
    expect(app(EmailSendWindow::class)->blockReason('lifecycle', at('2025-01-04 10:00'), ['enabled' => false]))
        ->toBe('shabbat');
});

it('applies a narrower window than the global one', function () {
    $window = app(EmailSendWindow::class);
    $overrides = ['enabled' => true, 'start' => 23, 'end' => 6];

    // 22:00 is quiet globally but open under this journey's own window.
    expect($window->blockReason('lifecycle', at('2025-01-08 22:00')))->toBe('quiet_hours');
    expect($window->blockReason('lifecycle', at('2025-01-08 22:00'), $overrides))->toBeNull();
    expect($window->blockReason('lifecycle', at('2025-01-08 23:30'), $overrides))->toBe('quiet_hours');
});
