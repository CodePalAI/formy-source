<?php

use App\Models\Billing\ProGrantOffer;
use App\Models\User;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Mail;

/*
 * The pro-offer routes take only the token shape the model mints, as the
 * other emailed-link routes do. Nothing else names an offer, so anything else
 * is a 404 before the controller looks it up.
 */

it('routes every token the model mints', function () {
    foreach (range(1, 500) as $_) {
        expect(ProGrantOffer::generateToken())->toMatch('/^[A-Za-z0-9]{48}$/');
    }
});

it('still shows and accepts a real offer', function () {
    Mail::fake();
    Config::set('opnform.moderator_emails', ['mod@example.com']);
    $moderator = User::factory()->create(['email' => 'mod@example.com']);
    $user = User::factory()->create();

    $this->actingAs($moderator)->postJson('/moderator/grant-plan-subscription', [
        'user_id' => $user->id,
        'tier' => 'pro',
        'duration_amount' => 1,
        'duration_unit' => 'month',
    ])->assertSuccessful();
    $offer = ProGrantOffer::where('user_id', $user->id)->firstOrFail();
    expect($offer->token)->toMatch('/^[A-Za-z0-9]{48}$/');

    $this->getJson("/pro-offers/{$offer->token}")->assertOk()->assertJsonPath('offer.status', ProGrantOffer::STATUS_PENDING);
    $this->postJson("/pro-offers/{$offer->token}/accept")->assertSuccessful();
});

it('answers 404 for any other shape before the controller looks it up', function (string $token) {
    $controllerMessage = trans('messages.pro_offer.not_found');

    foreach ([['getJson', "/pro-offers/{$token}"], ['postJson', "/pro-offers/{$token}/accept"]] as [$method, $uri]) {
        $response = $this->{$method}($uri)->assertNotFound();
        expect($response->json('message'))->not->toBe($controllerMessage);
    }
})->with([
    'one short' => [str_repeat('a', 47)],
    'one long' => [str_repeat('a', 49)],
    'a dash' => [str_repeat('a', 47) . '-'],
    'an underscore' => [str_repeat('a', 47) . '_'],
    'an encoded dot' => [str_repeat('a', 46) . '%2E'],
]);
