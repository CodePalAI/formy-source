<?php

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailPreference;
use App\Models\Email\EmailSuppression;
use App\Models\User;
use App\Service\Email\EmailConsentService;
use Illuminate\Support\Facades\URL;

/**
 * The preferences page's contract, in one sentence: it tells the truth about
 * what we will send, and every control on it does what it says.
 *
 * Both halves matter and they fail differently. A page that lies produces a
 * spam complaint; a control that silently does nothing produces the same
 * complaint a week later, after the reader has watched us ignore them.
 *
 * Everything here goes through the signed link rather than a session, because
 * that is how a real reader arrives — in a mail client, months after the send,
 * carrying no cookies.
 */
function preferencesUrl(string $email): string
{
    return app(EmailConsentService::class)->preferencesUrl($email);
}

it('answers for the address named in the signature', function () {
    $user = User::factory()->create(['email' => 'reader@example.com']);

    $response = $this->getJson(preferencesUrl($user->email));

    $response->assertOk()
        ->assertJsonPath('email', 'reader@example.com')
        ->assertJsonPath('identified', true)
        ->assertJsonPath('stopped_all', false)
        ->assertJsonPath('blocked', false);

    // No stored decision is not the same as no answer. Somebody who has never
    // touched this page is subscribed, and the page has to say so rather than
    // showing two switches in an indeterminate state.
    expect(collect($response->json('topics'))->pluck('subscribed')->all())
        ->toBe([true, true]);
});

it('refuses a link whose signature does not cover the address it asks about', function () {
    $url = preferencesUrl('reader@example.com');

    // The one attack this endpoint has to survive: a recipient editing someone
    // else's address into their own valid link.
    $tampered = str_replace('reader%40example.com', 'someone-else%40example.com', $url);

    $this->getJson($tampered)->assertForbidden();
});

it('refuses a link that has been tampered with', function () {
    $this->getJson(preferencesUrl('reader@example.com').'&extra=1')->assertForbidden();
});

it('records a per-topic choice and reports it back', function () {
    $user = User::factory()->create(['email' => 'reader@example.com']);

    $this->postJson(preferencesUrl($user->email), [
        'topic' => EmailMessage::CATEGORY_MARKETING,
        'subscribed' => false,
    ])
        ->assertOk()
        ->assertJsonPath('topics.1.key', EmailMessage::CATEGORY_MARKETING)
        ->assertJsonPath('topics.1.subscribed', false)
        // The choice is about one topic, so the other must not move with it.
        ->assertJsonPath('topics.0.subscribed', true);

    expect(EmailPreference::query()
        ->where('user_id', $user->id)
        ->where('topic', EmailMessage::CATEGORY_MARKETING)
        ->value('subscribed'))->toBeFalse();
});

it('will not pretend to store a per-topic choice for an address with no account', function () {
    $response = $this->postJson(preferencesUrl('stranger@example.com'), [
        'topic' => EmailMessage::CATEGORY_MARKETING,
        'subscribed' => false,
    ]);

    // Refused rather than accepted-and-forgotten. Accepting it would show a
    // switch that resets on the next reload, which reads as the product
    // overriding a decision the reader just made.
    $response->assertStatus(422);

    expect(EmailPreference::query()->count())->toBe(0);
});

it('stops everything optional for an address with no account', function () {
    $this->postJson(preferencesUrl('stranger@example.com'), ['stop_all' => true])
        ->assertOk()
        ->assertJsonPath('identified', false)
        ->assertJsonPath('stopped_all', true)
        ->assertJsonPath('topics.0.subscribed', false)
        ->assertJsonPath('topics.1.subscribed', false);

    $suppression = EmailSuppression::query()->where('email', 'stranger@example.com')->sole();

    expect($suppression->scope)->toBe(EmailSuppression::SCOPE_OPTIONAL)
        ->and($suppression->reason)->toBe(EmailSuppression::REASON_UNSUBSCRIBE);
});

it('lets the same address start again', function () {
    $email = 'stranger@example.com';

    $this->postJson(preferencesUrl($email), ['stop_all' => true])->assertOk();

    // The case this exists for. Resuming used to be expressed as a per-topic
    // write, which is exactly what the endpoint refuses for an address with no
    // account — so the readers most able to stop us were the least able to
    // start us again.
    $this->postJson(preferencesUrl($email), ['stop_all' => false])
        ->assertOk()
        ->assertJsonPath('stopped_all', false)
        ->assertJsonPath('topics.0.subscribed', true);

    expect(EmailSuppression::query()->where('email', $email)->count())->toBe(0);
});

it('restores the choices somebody had before they stopped everything', function () {
    $user = User::factory()->create(['email' => 'reader@example.com']);

    $this->postJson(preferencesUrl($user->email), [
        'topic' => EmailMessage::CATEGORY_MARKETING,
        'subscribed' => false,
    ])->assertOk();

    $this->postJson(preferencesUrl($user->email), ['stop_all' => true])->assertOk();

    // Resuming is not "opt me into everything". Somebody who had already said
    // no to marketing said it once; making them say it again treats the pause
    // as a reset.
    $this->postJson(preferencesUrl($user->email), ['stop_all' => false])
        ->assertOk()
        ->assertJsonPath('topics.0.subscribed', true)
        ->assertJsonPath('topics.1.subscribed', false);
});

it('lifts the blanket stop when a topic is switched back on', function () {
    $user = User::factory()->create(['email' => 'reader@example.com']);

    $this->postJson(preferencesUrl($user->email), ['stop_all' => true])->assertOk();

    $this->postJson(preferencesUrl($user->email), [
        'topic' => EmailMessage::CATEGORY_LIFECYCLE,
        'subscribed' => true,
    ])
        ->assertOk()
        ->assertJsonPath('stopped_all', false)
        ->assertJsonPath('topics.0.subscribed', true);

    // Without this the switch would read "on" while the consent gate kept
    // blocking — the page describing a state the product does not honour.
    expect(EmailSuppression::query()->where('email', $user->email)->count())->toBe(0);
});

it('says so when the address is blocked for a reason the reader cannot undo', function () {
    EmailSuppression::factory()->create([
        'email' => 'bounced@example.com',
        'scope' => EmailSuppression::SCOPE_ALL,
        'reason' => EmailSuppression::REASON_HARD_BOUNCE,
    ]);

    $this->getJson(preferencesUrl('bounced@example.com'))
        ->assertOk()
        // Not folded into stopped_all: the Resume button removes unsubscribe
        // rows and only those, so offering it here would be a control that
        // cannot do what it says.
        ->assertJsonPath('blocked', true)
        ->assertJsonPath('stopped_all', false);
});

it('ignores a suppression that has already expired', function () {
    EmailSuppression::factory()->create([
        'email' => 'reader@example.com',
        'scope' => EmailSuppression::SCOPE_OPTIONAL,
        'reason' => EmailSuppression::REASON_UNSUBSCRIBE,
        'expires_at' => now()->subDay(),
    ]);

    $this->getJson(preferencesUrl('reader@example.com'))
        ->assertOk()
        ->assertJsonPath('stopped_all', false)
        ->assertJsonPath('topics.0.subscribed', true);
});

it('sends a browser following the footer link to the page, keeping the signature intact', function () {
    config(['app.front_url' => 'https://app.example.com']);

    $url = preferencesUrl('reader@example.com');
    $query = parse_url($url, PHP_URL_QUERY);

    $response = $this->get($url, ['Accept' => 'text/html']);

    // The page calls back to this same URI for its data, so the query has to
    // survive the redirect character for character — the signature is computed
    // over all of it, and dropping one parameter makes the page unable to load
    // the settings it was just opened to show.
    $response->assertRedirect('https://app.example.com/settings/notifications?'.$query);
});

it('serves the reader their own settings from a session, with no signature at all', function () {
    $user = User::factory()->create(['email' => 'reader@example.com']);

    $this->actingAs($user)
        ->getJson('/email/my-preferences')
        ->assertOk()
        ->assertJsonPath('email', 'reader@example.com')
        ->assertJsonPath('identified', true);
});

it('refuses the session endpoint to a signed-out reader', function () {
    $this->getJson('/email/my-preferences')->assertUnauthorized();
});

it('will not let a signed-in reader change somebody else by adding an address', function () {
    $user = User::factory()->create(['email' => 'reader@example.com']);
    $other = User::factory()->create(['email' => 'victim@example.com']);

    // The session endpoint is not signed, so if it read the address from the
    // query a logged-in user could edit anyone's settings.
    $this->actingAs($user)
        ->postJson('/email/my-preferences?email='.$other->email, [
            'topic' => EmailMessage::CATEGORY_MARKETING,
            'subscribed' => false,
        ])
        ->assertOk()
        ->assertJsonPath('email', 'reader@example.com');

    expect(EmailPreference::query()->where('user_id', $other->id)->count())->toBe(0);
});

it('rejects a topic it does not offer', function () {
    $user = User::factory()->create(['email' => 'reader@example.com']);

    $this->postJson(preferencesUrl($user->email), [
        'topic' => EmailMessage::CATEGORY_TRANSACTIONAL,
        'subscribed' => false,
    ])->assertStatus(422);
});

it('puts a working preferences link in every rendered email', function () {
    $url = app(EmailConsentService::class)->preferencesUrlFor('reader@example.com');

    // Sixteen shipped templates render this. It used to be built by string
    // concatenation onto a route that existed on neither side, so the gentlest
    // thing we offered anybody was a 404.
    expect($url)->not->toBeNull();
    expect(parse_url($url, PHP_URL_PATH))->toBe('/email/preferences');

    expect(URL::hasValidSignature(
        Illuminate\Http\Request::create($url)
    ))->toBeTrue();

    $this->getJson($url)->assertOk()->assertJsonPath('email', 'reader@example.com');
});
