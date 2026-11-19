<?php

namespace Tests\Feature\Email;

use App\Models\Email\EmailMessage;
use App\Service\Email\EmailContactCeiling;

beforeEach(function () {
    $this->freezeTime();

    config([
        'email.contact_ceiling.enabled' => true,
        'email.contact_ceiling.cooldown_hours' => 24,
        'email.contact_ceiling.max_per_week' => 3,
        'email.contact_ceiling.max_per_month' => 6,
    ]);
});

function ceiling(): EmailContactCeiling
{
    return app(EmailContactCeiling::class);
}

function governedMessage(\App\Models\User $user, \Carbon\Carbon $at, array $overrides = []): EmailMessage
{
    return EmailMessage::factory()->create([
        'user_id' => $user->id,
        'to_email' => $user->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'initiation' => EmailMessage::INITIATION_PROACTIVE,
        'status' => EmailMessage::STATUS_DELIVERED,
        'created_at' => $at,
        ...$overrides,
    ]);
}

it('lets the first governed email through', function () {
    $user = $this->createUser();

    expect(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE))->toBeNull();
});

it('holds a second governed email until the cooldown has genuinely elapsed', function () {
    $user = $this->createUser();
    $sentAt = now()->subHours(5);

    governedMessage($user, $sentAt);

    // Not "retry in an hour": the exact moment the earlier message leaves the
    // rolling window, so a parked run wakes when there is real room.
    expect(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE))
        ->not->toBeNull()
        ->and(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE)->toIso8601String())
        ->toBe($sentAt->copy()->addHours(24)->toIso8601String());
});

it('reopens once the cooldown window has passed', function () {
    $user = $this->createUser();

    governedMessage($user, now()->subHours(25));

    expect(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE))->toBeNull();
});

it('exempts requested mail and does not let it consume the budget', function () {
    $user = $this->createUser();

    governedMessage($user, now()->subHour(), [
        'category' => EmailMessage::CATEGORY_TRANSACTIONAL,
        'initiation' => EmailMessage::INITIATION_REQUESTED,
    ]);

    // Neither governed by the ceiling...
    expect(ceiling()->holdUntil($user, EmailMessage::CATEGORY_TRANSACTIONAL, EmailMessage::INITIATION_REQUESTED))->toBeNull()
        // ...nor counted against the person's lifecycle budget.
        ->and(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE))->toBeNull();
});

it('ignores mail that never reached a transport', function () {
    $user = $this->createUser();

    governedMessage($user, now()->subHour(), ['status' => EmailMessage::STATUS_SUPPRESSED]);
    governedMessage($user, now()->subHour(), ['status' => EmailMessage::STATUS_SHADOW]);

    // A suppression already silenced these. Counting them would silence the
    // person twice for the same reason.
    expect(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE))->toBeNull();
});

it('enforces the weekly budget beyond the daily cooldown', function () {
    $user = $this->createUser();
    $oldest = now()->subDays(5);

    governedMessage($user, $oldest);
    governedMessage($user, now()->subDays(4));
    governedMessage($user, now()->subDays(3));

    // The cooldown is long clear; the week is not. Room returns when the
    // oldest of the three ages out.
    expect(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE)?->toIso8601String())
        ->toBe($oldest->copy()->addHours(168)->toIso8601String());
});

it('enforces the monthly budget beyond the weekly one', function () {
    $user = $this->createUser();
    $oldest = now()->subDays(25);

    foreach ([25, 22, 19, 16, 13, 10] as $daysAgo) {
        governedMessage($user, now()->subDays($daysAgo));
    }

    expect(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE)?->toIso8601String())
        ->toBe($oldest->copy()->addHours(720)->toIso8601String());
});

it('treats a zero limit as switching one window off rather than silencing everyone', function () {
    $user = $this->createUser();

    governedMessage($user, now()->subHour());

    config(['email.contact_ceiling.cooldown_hours' => 0]);

    expect(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE))->toBeNull();
});

it('says nothing at all when the ceiling is disabled', function () {
    $user = $this->createUser();

    foreach (range(1, 10) as $hoursAgo) {
        governedMessage($user, now()->subHours($hoursAgo));
    }

    config(['email.contact_ceiling.enabled' => false]);

    expect(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE))->toBeNull();
});

it('counts only this person’s governed mail', function () {
    $user = $this->createUser();
    $other = $this->createUser();

    governedMessage($other, now()->subHour());

    expect(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE))->toBeNull()
        ->and(ceiling()->contactsSince($user, now()->subMonth()))->toBe(0)
        ->and(ceiling()->contactsSince($other, now()->subMonth()))->toBe(1);
});

/**
 * The line between mail we chose to send and mail the recipient earned.
 *
 * These are the cases that decide whether the ceiling protects an inbox or
 * quietly breaks the product: a congratulations note owes nothing to a volume
 * budget, and must not spend one either.
 *
 * The line used to be drawn by joining a message to its automation's trigger,
 * which could only ever answer for automation-sent mail — and that is precisely
 * why every direct `notify()` in the product escaped the budget entirely. The
 * message now states its own initiation, so a controller calling `notify()` is
 * governed on exactly the same terms as a thirty-day drip.
 */
it('never holds mail the recipient asked for or just earned', function () {
    $user = $this->createUser();

    // Well over every budget.
    foreach (range(1, 10) as $hoursAgo) {
        governedMessage($user, now()->subHours($hoursAgo));
    }

    expect(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_REACTIVE))->toBeNull()
        ->and(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_REQUESTED))->toBeNull()
        // ...while a nudge we chose to send in the same breath is still held.
        ->and(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE))->not->toBeNull();
});

it('does not let earned mail spend the budget a later nudge needs', function () {
    $user = $this->createUser();

    governedMessage($user, now()->subHour(), ['initiation' => EmailMessage::INITIATION_REACTIVE]);
    governedMessage($user, now()->subHours(2), ['initiation' => EmailMessage::INITIATION_REACTIVE]);
    governedMessage($user, now()->subHours(3), ['initiation' => EmailMessage::INITIATION_REQUESTED]);

    expect(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE))->toBeNull()
        ->and(ceiling()->contactsSince($user, now()->subMonth()))->toBe(0);
});

it('governs a proactive email even when it is transactional', function () {
    $user = $this->createUser();

    governedMessage($user, now()->subHour());

    // The case the single-axis design could not express. A verification
    // reminder has to reach somebody who opted out of marketing — so it is
    // transactional — and it is still us deciding to interrupt them, so it
    // spends budget like anything else we chose to send.
    expect(ceiling()->holdUntil(
        $user,
        EmailMessage::CATEGORY_TRANSACTIONAL,
        EmailMessage::INITIATION_PROACTIVE,
    ))->not->toBeNull();
});

it('leaves a named message out of the budget when asked', function () {
    $user = $this->createUser();

    $own = governedMessage($user, now()->subMinute());

    // What the transport gate needs. By the time it runs, the ledger row for
    // the message it is judging already exists; asked without the exclusion, a
    // cooldown whose limit is one would find that row and cancel every
    // proactive email in the product.
    expect(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE))
        ->not->toBeNull()
        ->and(ceiling()->holdUntil(
            $user,
            EmailMessage::CATEGORY_LIFECYCLE,
            EmailMessage::INITIATION_PROACTIVE,
            null,
            $own->id,
        ))->toBeNull();
});

it('counts a broadcast, which has no journey behind it', function () {
    $user = $this->createUser();

    governedMessage($user, now()->subHour());

    expect(ceiling()->contactsSince($user, now()->subMonth()))->toBe(1)
        ->and(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE))
        ->not->toBeNull();
});

it('treats an unstated initiation as outside the budget rather than inside it', function () {
    $user = $this->createUser();

    governedMessage($user, now()->subHour());

    // Nothing to hold: the ceiling only governs mail that says it is proactive.
    // The conservative answer for this axis lives at the writers — an unmapped
    // class defaults to proactive — rather than here, where guessing would mean
    // holding a password reset because its initiation was absent.
    expect(ceiling()->holdUntil($user, EmailMessage::CATEGORY_LIFECYCLE, null))->toBeNull();
});
