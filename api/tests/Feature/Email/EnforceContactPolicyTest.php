<?php

use App\Models\Email\EmailMessage;
use App\Models\User;
use App\Service\Email\ContactPolicy;
use Illuminate\Support\Facades\Mail;

/**
 * The gate that catches everything the planner never saw.
 *
 * The incident these tests were written from: an account received four emails
 * inside an hour while a ceiling of one governed email a day was switched on
 * and working exactly as written. Nothing was misconfigured. The ceiling was
 * simply asked by one caller — the automation engine — and every direct
 * `notify()` and `Mail::send()` in the product went around it.
 *
 * So the cases below are mostly about the ways a backstop can be worse than no
 * backstop: cancelling the very message it is judging, letting one receipt pay
 * for three retries, or spending a person's budget on a password reset.
 */
beforeEach(function () {
    $this->freezeTime();

    config([
        'mail.default' => 'array',
        'mail.mailers.array' => ['transport' => 'array'],
        'email.ledger.enabled' => true,
        'email.consent.enabled' => false,
        'email.contact_ceiling.enabled' => true,
        'email.contact_ceiling.cooldown_hours' => 24,
        'email.contact_ceiling.max_per_week' => 3,
        'email.contact_ceiling.max_per_month' => 6,
        // Off, so the clock never decides a case about the budget.
        'email.send_window.categories' => [],
    ]);
});

/** A proactive email this person has already had, recorded the way a real send records it. */
function priorProactive(User $user, ?\Carbon\Carbon $at = null): EmailMessage
{
    return EmailMessage::factory()->create([
        'user_id' => $user->id,
        'to_email' => $user->email,
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'initiation' => EmailMessage::INITIATION_PROACTIVE,
        'status' => EmailMessage::STATUS_DELIVERED,
        'created_at' => $at ?? now()->subHour(),
    ]);
}

/**
 * Send the way an ungoverned caller sends: straight at the transport, with a
 * declared category and initiation and no reservation of any kind.
 */
function sendUngoverned(User $user, string $category, string $initiation, ?string $receipt = null): void
{
    Mail::raw('body', function ($message) use ($user, $category, $initiation, $receipt) {
        $message->to($user->email)->subject('Ungoverned');
        $message->getHeaders()->addTextHeader(config('email.headers.category'), $category);
        $message->getHeaders()->addTextHeader(config('email.headers.initiation'), $initiation);

        if ($receipt !== null) {
            $message->getHeaders()->addTextHeader(config('email.headers.policy_check'), $receipt);
        }
    });
}

function transportMessages(): \Illuminate\Support\Collection
{
    return collect(app('mailer')->getSymfonyTransport()->messages());
}

it('lets an over-budget email through while it is only observing', function () {
    config(['email.contact_policy.mode' => 'log']);

    $user = User::factory()->create();
    priorProactive($user);

    sendUngoverned($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE);

    // The whole promise of log mode. A gate that can cancel any email in the
    // product does not get switched straight to enforcing on the strength of a
    // test suite; it runs, it says what it would have stopped, and it is
    // promoted once that list is boring.
    expect(transportMessages())->toHaveCount(1);
});

it('does not spend a slot while it is only observing', function () {
    config(['email.contact_policy.mode' => 'log']);

    $user = User::factory()->create();

    sendUngoverned($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE);

    // The failure this guards against is subtle enough to ship unnoticed: a
    // gate in log mode that reserved would hold back the *next* planner-sent
    // email, which is a behaviour change in the one mode whose entire promise
    // is that it changes nothing.
    expect(app(ContactPolicy::class)->reserve(
        $user,
        EmailMessage::CATEGORY_LIFECYCLE,
        EmailMessage::INITIATION_PROACTIVE,
        // Excluding the row the send above just opened, which is a real
        // contact and correctly counted.
        ignoreMessageId: EmailMessage::query()->latest('id')->first()?->id,
    )->allowed)->toBeTrue();
});

it('cancels an over-budget email once it is enforcing', function () {
    config(['email.contact_policy.mode' => 'enforce']);

    $user = User::factory()->create();
    priorProactive($user);

    sendUngoverned($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE);

    expect(transportMessages())->toHaveCount(0);
});

it('records a cancellation as cancelled rather than suppressed', function () {
    config(['email.contact_policy.mode' => 'enforce']);

    $user = User::factory()->create();
    priorProactive($user);

    sendUngoverned($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE);

    $held = EmailMessage::query()->latest('id')->first();

    // The distinction is the whole value of the row. Suppressed means they
    // asked us to stop and the answer is permanent; cancelled means we chose
    // not to send right now. An operator reading the account has to be able to
    // tell "over budget until Thursday" from "unsubscribed in March", and a
    // gate that wrote the wrong one would make every such account unreadable.
    expect($held->status)->toBe(EmailMessage::STATUS_CANCELLED);
});

it('does not cancel the very message it is judging', function () {
    config(['email.contact_policy.mode' => 'enforce']);

    $user = User::factory()->create();

    // No prior contact at all: this person's budget is untouched.
    sendUngoverned($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE);

    // By the time this gate runs, the ledger row for the message it is judging
    // has already been written. Asked without excluding that row, a cooldown
    // whose limit is one finds it, concludes the budget is spent, and cancels
    // every proactive email in the product — a backstop that silently switches
    // off lifecycle email entirely.
    expect(transportMessages())->toHaveCount(1);
});

it('leaves mail the person asked for alone', function () {
    config(['email.contact_policy.mode' => 'enforce']);

    $user = User::factory()->create();

    foreach (range(1, 6) as $hoursAgo) {
        priorProactive($user, now()->subHours($hoursAgo));
    }

    // Far past every budget, and entirely beside the point: somebody who just
    // clicked "reset my password" is waiting for this, and a volume budget that
    // locked them out of their account would be protecting the inbox by
    // breaking the product.
    sendUngoverned($user, EmailMessage::CATEGORY_TRANSACTIONAL, EmailMessage::INITIATION_REQUESTED);

    expect(transportMessages())->toHaveCount(1);
});

it('does not let requested mail spend the budget either', function () {
    config(['email.contact_policy.mode' => 'enforce']);

    $user = User::factory()->create();

    sendUngoverned($user, EmailMessage::CATEGORY_TRANSACTIONAL, EmailMessage::INITIATION_REQUESTED);

    // Exempt from the budget has to mean exempt in both directions. A reset
    // link that took the day's slot would silence a person's lifecycle email
    // because they forgot their password.
    expect(app(ContactPolicy::class)->reserve(
        $user,
        EmailMessage::CATEGORY_LIFECYCLE,
        EmailMessage::INITIATION_PROACTIVE,
    )->allowed)->toBeTrue();
});

it('honours a reservation the planner already took', function () {
    config(['email.contact_policy.mode' => 'enforce']);

    $user = User::factory()->create();

    // Exactly what the automation engine does a moment before it sends.
    $reservation = app(ContactPolicy::class)->reserve(
        $user,
        EmailMessage::CATEGORY_LIFECYCLE,
        EmailMessage::INITIATION_PROACTIVE,
    );

    expect($reservation->allowed)->toBeTrue()
        ->and($reservation->token)->not->toBeNull();

    sendUngoverned(
        $user,
        EmailMessage::CATEGORY_LIFECYCLE,
        EmailMessage::INITIATION_PROACTIVE,
        $reservation->token,
    );

    // Without the receipt this send would be refused by the slot it itself
    // took a line earlier — the planner's own claim read back as somebody
    // else's.
    expect(transportMessages())->toHaveCount(1);
});

it('will not let one reservation pay for three retries', function () {
    config(['email.contact_policy.mode' => 'enforce']);

    $user = User::factory()->create();

    $reservation = app(ContactPolicy::class)->reserve(
        $user,
        EmailMessage::CATEGORY_LIFECYCLE,
        EmailMessage::INITIATION_PROACTIVE,
    );

    sendUngoverned($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE, $reservation->token);
    sendUngoverned($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE, $reservation->token);

    // This is why the receipt is stored rather than signed. A signed token
    // verifies for as long as it is valid, so a queued mail job that retried
    // three times would present the same proof three times and turn one
    // authorised email into three delivered ones — which is the shape of the
    // original incident, not a new one.
    expect(transportMessages())->toHaveCount(1);
});

it('never leaves its own headers on the message', function () {
    config(['email.contact_policy.mode' => 'log']);

    $user = User::factory()->create();

    $reservation = app(ContactPolicy::class)->reserve(
        $user,
        EmailMessage::CATEGORY_LIFECYCLE,
        EmailMessage::INITIATION_PROACTIVE,
    );

    sendUngoverned($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE, $reservation->token);

    $sent = transportMessages()->first();

    // These are addressed to us and to nobody else. Left on, they put an
    // internal single-use token and our own routing vocabulary into the
    // recipient's "show original".
    expect($sent)->not->toBeNull()
        ->and($sent->getOriginalMessage()->getHeaders()->has(config('email.headers.policy_check')))->toBeFalse()
        ->and($sent->getOriginalMessage()->getHeaders()->has(config('email.headers.initiation')))->toBeFalse();
});

it('sends anyway when the policy itself breaks', function () {
    config(['email.contact_policy.mode' => 'enforce']);

    $user = User::factory()->create();
    priorProactive($user);

    $this->mock(ContactPolicy::class, function ($mock) {
        $mock->shouldReceive('governs')->andThrow(new RuntimeException('database is down'));
    });

    sendUngoverned($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE);

    // Fail open, for the same reason the consent gate does. A policy lookup
    // that errors is a database problem, and turning that into a product-wide
    // mail outage would be a far larger fault than the one email it avoids.
    expect(transportMessages())->toHaveCount(1);
});

it('says nothing at all when switched off', function () {
    config(['email.contact_policy.mode' => 'off']);

    $user = User::factory()->create();

    foreach (range(1, 6) as $hoursAgo) {
        priorProactive($user, now()->subHours($hoursAgo));
    }

    sendUngoverned($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE);

    expect(transportMessages())->toHaveCount(1);
});

it('is actually reached, because the gate before it says nothing when it allows', function () {
    config([
        'email.contact_policy.mode' => 'enforce',
        // The condition that hid the bug: consent switched on and with no
        // objection to make, which is the state of almost every real send.
        'email.consent.enabled' => true,
    ]);

    $user = User::factory()->create();
    priorProactive($user);

    sendUngoverned($user, EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::INITIATION_PROACTIVE);

    // `MessageSending` is dispatched with `until()`, which stops at the first
    // listener returning anything but null. The consent gate returned `true`
    // on its allow path, so this gate — registered directly after it, and the
    // whole backstop for how much mail we send people — was never reached on a
    // single email in the product. It was registered, constructed, covered by
    // its own tests, and silently never asked.
    //
    // Every other test in this file passes with either listener ordering,
    // because they switch consent off. This one is the reason the ordering is
    // safe to rely on.
    expect(transportMessages())->toHaveCount(0);
});
