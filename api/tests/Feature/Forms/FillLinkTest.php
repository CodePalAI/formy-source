<?php

use App\Models\Forms\FillLink;
use App\Service\Forms\FillLinks\FillLinkCompleted;
use App\Service\Forms\FillLinks\FillLinkService;
use Illuminate\Support\Facades\Event;

/*
|--------------------------------------------------------------------------
| Personal fill links
|--------------------------------------------------------------------------
|
| One form, sent to one person, already holding what the sender knows. The
| link carries only a token; the values live on the server, encrypted, and
| reach the form by POST. Known and locked answers are the sender's, so the
| server writes them over whatever a browser sends.
|
*/

beforeEach(function () {
    config(['app.front_url' => 'https://formy.co.il']);

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'visibility' => 'public',
        'properties' => [
            ['id' => 'full_name', 'type' => 'text', 'name' => 'שם מלא', 'required' => true],
            ['id' => 'id_number', 'type' => 'text', 'name' => 'ת.ז.', 'required' => true],
            ['id' => 'mobile', 'type' => 'phone_number', 'name' => 'טלפון נייד'],
            ['id' => 'amount', 'type' => 'number', 'name' => 'סכום', 'required' => true],
            ['id' => 'email', 'type' => 'email', 'name' => 'אימייל'],
        ],
    ]);
});

function fillLinkFor(array $values = [], array $policies = [], array $extra = []): array
{
    return FillLinkService::make()->create(test()->form, array_merge([
        'channel' => FillLink::CHANNEL_SMS,
        'recipient' => ['name' => 'שמרית נרקיס', 'phone' => '0501234567'],
        'values' => $values,
        'policies' => $policies,
        'external_ref' => ['partner' => 'fireberry', 'object_type' => 1, 'record_id' => '9B48A43F-1597-430E-A61D-F5A5921B376E', 'label' => 'שמרית נרקיס (דוגמה)'],
        'sender' => ['name' => 'תומר גל', 'source' => FillLink::SOURCE_FIREBERRY],
    ], $extra));
}

it('carries nothing but an opaque token, and keeps the values encrypted on the server', function () {
    $created = fillLinkFor(['full_name' => 'שמרית נרקיס', 'id_number' => '333333333'], ['id_number' => 'hide']);

    expect($created['url'])->toBe('https://formy.co.il/r/' . $created['token'])
        ->and($created['url'])->not->toContain('333333333')
        ->and(strlen($created['token']))->toBe(32);

    $raw = DB::table('fill_links')->where('id', $created['link']->id)->first();
    expect($raw->token_hash)->not->toBe($created['token'])
        ->and($raw->prefill)->not->toContain('333333333')
        ->and($raw->recipient_phone)->not->toContain('0501234567')
        ->and($raw->external_record_id)->toBe('9b48a43f-1597-430e-a61d-f5a5921b376e');

    expect($created['link']->modes())->toBe(['full_name' => 'confirm', 'id_number' => 'hide']);
});

it('asks for a field whose card value cannot be shaped, instead of guessing', function () {
    $created = fillLinkFor(['amount' => '13,000 ₪ בערך', 'mobile' => '0501234567']);

    expect($created['refused'])->toHaveKey('amount')
        ->and($created['link']->modes())->not->toHaveKey('amount')
        ->and($created['link']->modes()['mobile'])->toBe('confirm');
});

it('opens with the values and modes by POST, and records the first open once', function () {
    $created = fillLinkFor(['full_name' => 'שמרית נרקיס', 'id_number' => '333333333', 'amount' => 1410], [
        'id_number' => 'hide', 'amount' => 'lock',
    ]);

    $response = $this->postJson('/fill/' . $created['token'] . '/open')
        ->assertOk()
        ->assertHeader('Cache-Control', 'no-store, private')
        ->assertJsonPath('status', 'opened')
        ->assertJsonPath('form_slug', $this->form->slug)
        ->assertJsonPath('sender_name', 'תומר גל')
        ->assertJsonPath('modes.id_number', 'hide')
        ->assertJsonPath('modes.amount', 'lock')
        ->assertJsonPath('known_count', 1);

    expect($response->json('params'))->toContain(['full_name', 'שמרית נרקיס'], ['id_number', '333333333']);

    $openedAt = $created['link']->fresh()->first_opened_at;
    expect($openedAt)->not->toBeNull();

    $this->travel(5)->minutes();
    $this->postJson('/fill/' . $created['token'] . '/open')->assertOk();
    expect($created['link']->fresh()->first_opened_at->equalTo($openedAt))->toBeTrue();

    $this->getJson('/fill/' . $created['token'] . '/open')->assertStatus(405);
    $this->postJson('/fill/' . str_repeat('a', 32) . '/open')->assertNotFound();
});

it('writes the known and locked answers over whatever the browser sends, and completes the link', function () {
    Event::fake([FillLinkCompleted::class]);

    $created = fillLinkFor(['full_name' => 'שמרית נרקיס', 'id_number' => '333333333', 'amount' => 1410], [
        'id_number' => 'hide', 'amount' => 'lock',
    ]);

    $this->postJson(route('forms.answer', $this->form->slug), [
        'full_name' => 'שמרית נ.',
        'amount' => 1,
        'email' => 'shimrit@example.com',
        'fill_link_token' => $created['token'],
        'expected_form_revision' => $this->form->definition_revision,
    ])->assertSuccessful();

    $link = $created['link']->fresh();
    $submission = $this->form->submissions()->latest('id')->firstOrFail();

    expect($link->status)->toBe(FillLink::STATUS_COMPLETED)
        ->and($link->submission_id)->toBe($submission->id)
        ->and($submission->data['amount'])->toBe(1410)
        ->and($submission->data['id_number'])->toBe('333333333')
        // A confirm field is the respondent's to correct.
        ->and($submission->data['full_name'])->toBe('שמרית נ.')
        ->and($submission->data)->not->toHaveKey('fill_link_token');

    Event::assertDispatched(FillLinkCompleted::class, fn ($event) => $event->fillLinkId === $link->id && $event->submissionId === $submission->id);
});

it('answers once, and an expired or foreign link opens nothing', function () {
    $created = fillLinkFor(['full_name' => 'שמרית נרקיס', 'id_number' => '333333333', 'amount' => 5]);

    $this->postJson(route('forms.answer', $this->form->slug), [
        'full_name' => 'שמרית נרקיס', 'id_number' => '333333333', 'amount' => 5,
        'fill_link_token' => $created['token'],
        'expected_form_revision' => $this->form->definition_revision,
    ])->assertSuccessful();

    $this->postJson('/fill/' . $created['token'] . '/open')
        ->assertOk()->assertJsonPath('status', 'completed')->assertJsonMissingPath('params');

    $expired = fillLinkFor(['full_name' => 'x'], [], ['ttl_days' => 1]);
    $this->travel(2)->days();
    $this->postJson('/fill/' . $expired['token'] . '/open')
        ->assertOk()->assertJsonPath('status', 'expired')->assertJsonMissingPath('params');

    // A live token pasted onto another form's submission does nothing.
    $other = $this->createForm($this->owner, $this->workspace, [
        'visibility' => 'public',
        'properties' => [['id' => 'amount', 'type' => 'number', 'name' => 'סכום']],
    ]);
    $live = fillLinkFor(['amount' => 1410], ['amount' => 'lock']);
    $this->postJson(route('forms.answer', $other->slug), [
        'amount' => 3,
        'fill_link_token' => $live['token'],
        'expected_form_revision' => $other->definition_revision,
    ])->assertSuccessful();

    expect($other->submissions()->latest('id')->first()->data['amount'])->toBe(3)
        ->and($live['link']->fresh()->status)->toBe(FillLink::STATUS_CREATED);
});

it('lets only the answer that completes a reserved link skip the signed quota', function () {
    config(['plans.tiers.free.limits.signed_submissions_limit' => 0, 'formy.pricing_enabled' => true]);
    $owner = $this->createUser(['email_verified_at' => now()]);
    $workspace = $this->createUserWorkspace($owner);
    $this->form = $this->createForm($owner, $workspace, [
        'visibility' => 'public',
        'properties' => [
            ['id' => 'full_name', 'type' => 'text', 'name' => 'שם מלא'],
            ['id' => 'sig', 'type' => 'signature', 'name' => 'חתימה'],
        ],
    ]);
    $reserved = fillLinkFor(['full_name' => 'שמרית נרקיס'], [], ['entitled' => true]);
    expect($reserved['link']->entitled_at_send)->toBeTrue();
    $answer = fn () => $this->postJson(route('forms.answer', $this->form->slug), [
        'full_name' => 'שמרית נרקיס', 'sig' => \Tests\Helpers\SignatureFixtures::png(),
        'fill_link_token' => $reserved['token'],
        'expected_form_revision' => $this->form->definition_revision,
    ]);

    // Another answer to the same link completes it right after this one's
    // check at the door (the request's own read of the link, then the
    // door's quota exemption: still exempt then), before its write.
    $reads = 0;
    \Illuminate\Support\Facades\DB::listen(function ($query) use (&$reads, $reserved) {
        if (str_contains($query->sql, '"token_hash"') && str_contains($query->sql, 'fill_links') && ++$reads === 2) {
            FillLink::query()->whereKey($reserved['link']->id)->update(['status' => FillLink::STATUS_COMPLETED, 'completed_at' => now()]);
        }
    });

    $before = $this->form->submissions()->count();
    $refused = $answer();

    expect($reads)->toBeGreaterThanOrEqual(3)
        ->and($refused->status())->toBe(403)
        ->and($refused->json('type'))->toBe('plan_limit')
        ->and($this->form->submissions()->count())->toBe($before);
});
