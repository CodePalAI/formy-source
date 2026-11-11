<?php

namespace Tests\Feature\Admin;

use App\Mail\ProGrantEndedEmail;
use App\Mail\ProGrantExpiringSoonEmail;
use App\Mail\ProGrantOfferEmail;
use App\Models\Billing\ProGrantOffer;
use App\Models\User;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Carbon;

/**
 * The gift emails are the only thing most recipients will ever see of this
 * feature, and a Blade typo or an unresolved `:placeholder` in one of them is
 * invisible until it lands in a customer's inbox. Rendering them here is the
 * cheapest place to catch that.
 */
function renderableOffer(array $overrides = []): ProGrantOffer
{
    $user = User::factory()->create(['name' => 'רות לוי']);

    return ProGrantOffer::create(array_merge([
        'user_id' => $user->id,
        'tier' => PlanPolicy::TIER_BASIC,
        'number_of_days' => 30,
        'duration_amount' => 1,
        'duration_unit' => 'month',
        'token' => ProGrantOffer::generateToken(),
        'status' => ProGrantOffer::STATUS_PENDING,
        'offer_expires_at' => Carbon::now()->addDays(ProGrantOffer::OFFER_VALID_DAYS),
    ], $overrides));
}

it('renders the offer email with the plan, the length and a usable link', function () {
    $offer = renderableOffer();
    $url = 'https://formy.test/pro-offer/' . $offer->token;

    $html = (new ProGrantOfferEmail($offer->user, $offer, $url))->render();

    $plan = PlanPolicy::tierLabel(PlanPolicy::TIER_BASIC);
    expect($html)->toContain($plan);
    // The button and the plain-text fallback both have to carry the token, or
    // a client that strips buttons leaves the user with no way in.
    expect(substr_count($html, $offer->token))->toBeGreaterThanOrEqual(2);
    // First name only in the greeting.
    expect($html)->toContain('רות');
    expect($html)->not->toContain('לוי,');
    // Nothing may leak an unresolved placeholder or a missing translation key.
    expect($html)->not->toContain(':plan');
    expect($html)->not->toContain(':duration');
    expect($html)->not->toContain(':days');
    expect($html)->not->toContain(':date');
    expect($html)->not->toContain(':action');
    expect($html)->not->toContain('messages.mail.');
});

it('states the three-day deadline in the offer email', function () {
    $offer = renderableOffer();
    $html = (new ProGrantOfferEmail($offer->user, $offer, 'https://formy.test/x'))->render();

    expect($html)->toContain((string) ProGrantOffer::OFFER_VALID_DAYS);
    // The mail renders under `he` (see OpenFormMail::$locale), so the date has
    // to be formatted in that locale rather than the test runner's.
    expect($html)->toContain($offer->offer_expires_at->locale('he')->isoFormat('LL'));
});

it('names the granted plan in every duration unit', function (string $unit, int $amount) {
    $offer = renderableOffer(['duration_amount' => $amount, 'duration_unit' => $unit]);
    $mail = new ProGrantOfferEmail($offer->user, $offer, 'https://formy.test/x');
    $html = $mail->render();

    expect($mail->durationLabel)->not->toContain(':count');
    expect($html)->toContain($mail->durationLabel);
})->with([
    ['day', 15],
    ['week', 2],
    ['month', 2],
]);

it('renders the reminder and ended emails for the granted tier', function () {
    $user = User::factory()->create(['name' => 'דוד כהן']);
    $plan = PlanPolicy::tierLabel(PlanPolicy::TIER_ENTERPRISE);

    $reminder = (new ProGrantExpiringSoonEmail(
        $user,
        Carbon::now()->addDays(3),
        3,
        'https://formy.test/pricing',
        PlanPolicy::TIER_ENTERPRISE,
    ))->render();

    expect($reminder)->toContain($plan);
    expect($reminder)->not->toContain(':plan');
    expect($reminder)->not->toContain(':days');
    expect($reminder)->not->toContain('messages.mail.');

    $ended = (new ProGrantEndedEmail($user, 'https://formy.test/pricing', PlanPolicy::TIER_ENTERPRISE))->render();

    expect($ended)->toContain($plan);
    expect($ended)->not->toContain(':plan');
    expect($ended)->not->toContain('messages.mail.');
});
