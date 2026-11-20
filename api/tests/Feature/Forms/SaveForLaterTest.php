<?php

use App\Mail\Forms\ResumeLinkMail;
use App\Models\Forms\Form;
use App\Models\Forms\FormResumeLink;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\SaveForLater\ResumeLinks;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;

/*
 * "שמירה והמשך אחר כך": a respondent saves a draft on the server and gets an
 * emailed link that reopens it, on any device, for 30 days.
 */

/**
 * A form with a name, an email, a page break and a signature, owned by a
 * user on the given tier (null: the free plan).
 *
 * @return array{0: Form, 1: array{name: string, email: string, sig: string, note: string}}
 */
function saveForLaterForm($test, ?string $tier = 'basic', array $overrides = []): array
{
    $user = $tier === null ? $test->actingAsUser() : $test->actingAsTierUser($tier);
    $workspace = $test->createUserWorkspace($user);
    $ids = [
        'name' => (string) Str::uuid(),
        'email' => (string) Str::uuid(),
        'note' => (string) Str::uuid(),
        'sig' => (string) Str::uuid(),
    ];
    $form = $test->createForm($user, $workspace, array_merge([
        'visibility' => 'public',
        'properties' => [
            ['id' => $ids['name'], 'name' => 'שם מלא', 'type' => 'text', 'hidden' => false, 'required' => true],
            ['id' => $ids['email'], 'name' => 'אימייל', 'type' => 'email', 'hidden' => false, 'required' => true],
            ['id' => (string) Str::uuid(), 'name' => 'עמוד 2', 'type' => 'nf-page-break', 'hidden' => false],
            ['id' => $ids['note'], 'name' => 'הערות', 'type' => 'text', 'hidden' => false, 'required' => false],
            ['id' => $ids['sig'], 'name' => 'חתימה', 'type' => 'signature', 'hidden' => false, 'required' => true],
        ],
    ], $overrides));
    $test->actingAsGuest();

    return [$form->fresh(), $ids];
}

function saveForLaterPayload(Form $form, array $answers, array $intent = [], array $extra = []): array
{
    return array_merge($answers, [
        'is_partial' => true,
        'expected_form_revision' => $form->definition_revision,
        'save_for_later' => array_merge(['email' => 'dana@example.com', 'page' => 1, 'history' => [0]], $intent),
    ], $extra);
}

/** The token the queued mail carries, read back out of its link. */
function mailedResumeToken(): string
{
    $token = null;
    Mail::assertQueued(ResumeLinkMail::class, function (ResumeLinkMail $mail) use (&$token) {
        parse_str((string) parse_url($mail->resumeUrl, PHP_URL_FRAGMENT), $fragment);
        $token = $fragment['resume'] ?? null;

        return true;
    });

    return (string) $token;
}

const FAKE_SIGNATURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

beforeEach(function () {
    Mail::fake();
    RateLimiter::clear('save-for-later');
});

it('saves a draft without its signature and emails a link back to it', function () {
    [$form, $ids] = saveForLaterForm($this);

    $response = $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה כהן',
        $ids['email'] => 'dana@example.com',
        $ids['sig'] => FAKE_SIGNATURE,
        'signature_stamps' => [$ids['sig'] => ['stamp' => 'x']],
    ]))->assertOk()
        ->assertJsonPath('save_for_later.email', 'dana@example.com')
        ->assertJsonPath('save_for_later.mailed', true);

    expect($response->json('submission_hash'))->toBeString()
        ->and($response->headers->get('Cache-Control'))->toContain('no-store');

    $draft = FormSubmission::where('form_id', $form->id)->sole();
    expect($draft->status)->toBe(FormSubmission::STATUS_PARTIAL)
        ->and($draft->data[$ids['name']])->toBe('דנה כהן')
        ->and($draft->data[$ids['sig']] ?? null)->toBeNull()
        ->and($draft->data)->not->toHaveKey('signature_stamps')
        ->and($draft->data)->not->toHaveKey('save_for_later');

    $link = FormResumeLink::sole();
    expect($link->form_submission_id)->toBe($draft->id)
        ->and($link->email)->toBe('dana@example.com')
        ->and($link->owns_draft)->toBeTrue()
        ->and($link->position)->toMatchArray(['page' => 1, 'history' => [0], 'layout' => ResumeLinks::layoutOf($form)])
        ->and($link->expires_at->between(now()->addDays(29), now()->addDays(31)))->toBeTrue()
        // The table keeps a hash of the token and the address encrypted.
        ->and(\DB::table('form_resume_links')->value('email'))->not->toBe('dana@example.com');

    Mail::assertQueued(ResumeLinkMail::class, fn (ResumeLinkMail $mail) => $mail->hasTo('dana@example.com')
        // In the fragment, which no browser sends: the token stays out of
        // request lines, access logs and Referer headers.
        && str_starts_with($mail->resumeUrl, $form->share_url . '#resume=')
        && parse_url($mail->resumeUrl, PHP_URL_QUERY) === null
        && $mail->hasSignature === true);
    $token = mailedResumeToken();
    expect(strlen($token))->toBe(40)
        ->and($link->token_hash)->toBe(FormResumeLink::hashToken($token));
});

it('refuses a save that holds nothing but a signature', function () {
    [$form, $ids] = saveForLaterForm($this);

    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['sig'] => FAKE_SIGNATURE,
    ]))->assertStatus(422)->assertJsonPath('code', 'save_for_later_empty');

    expect(FormSubmission::count())->toBe(0);
    Mail::assertNothingQueued();
});

it('checks the address the link goes to', function () {
    [$form, $ids] = saveForLaterForm($this);

    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ], ['email' => 'not-an-address']))->assertStatus(422)->assertJsonValidationErrors('save_for_later.email');

    expect(FormSubmission::count())->toBe(0);
});

it('moves the live link along when the respondent saves again to the same address', function () {
    [$form, $ids] = saveForLaterForm($this);

    $first = $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ]))->assertOk();
    $link = FormResumeLink::sole();
    $this->travel(2)->days();

    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה כהן',
        $ids['note'] => 'עוד רגע',
    ], ['email' => 'Dana@Example.com ', 'page' => 2, 'history' => [0, 1]], [
        'submission_hash' => $first->json('submission_hash'),
        'expected_submission_revision' => $first->json('submission_revision'),
    ]))->assertOk()
        ->assertJsonPath('save_for_later.mailed', false)
        ->assertJsonPath('message', trans('messages.save_for_later.saved_again'));

    Mail::assertQueuedCount(1);
    expect(FormResumeLink::count())->toBe(1);
    $link->refresh();
    expect($link->position['page'])->toBe(2)
        ->and($link->position['history'])->toBe([0, 1])
        ->and($link->expires_at->between(now()->addDays(29), now()->addDays(31)))->toBeTrue()
        ->and(FormSubmission::sole()->data[$ids['note']])->toBe('עוד רגע');
});

it('keeps a saved link current quietly, and never mails for it', function () {
    [$form, $ids] = saveForLaterForm($this);
    $first = $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ]))->assertOk();
    $link = FormResumeLink::sole();

    // The page moved on a step and kept the link up with it. A quiet save
    // that also asks to resend still sends nothing.
    $quiet = $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה כהן',
        $ids['note'] => 'בהמשך',
    ], ['page' => 2, 'history' => [0, 1], 'quiet' => true, 'resend' => true], [
        'submission_hash' => $first->json('submission_hash'),
        'expected_submission_revision' => $first->json('submission_revision'),
    ]))->assertOk()
        ->assertJsonPath('save_for_later.mailed', false);

    Mail::assertQueuedCount(1);
    expect(FormResumeLink::count())->toBe(1)
        ->and($link->refresh()->position['page'])->toBe(2)
        ->and(FormSubmission::sole()->data[$ids['note']])->toBe('בהמשך');

    // Once that link is cancelled, a quiet save stores nothing and says so,
    // rather than mailing a new link nobody asked for.
    $this->postJson(route('forms.resume.revoke', $form->slug), ['submission_hash' => $first->json('submission_hash')])
        ->assertOk();
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה כהן',
        $ids['note'] => 'שינוי אחרי הביטול',
    ], ['page' => 2, 'history' => [0, 1], 'quiet' => true], [
        'submission_hash' => $first->json('submission_hash'),
        'expected_submission_revision' => $quiet->json('submission_revision'),
    ]))->assertStatus(422)
        ->assertJsonPath('code', 'save_for_later_link_gone');

    Mail::assertQueuedCount(1);
    expect(FormSubmission::sole()->data[$ids['note']])->toBe('בהמשך')
        ->and(FormResumeLink::query()->live()->count())->toBe(0);

    // A first save is never quiet: with no link out, nothing is stored.
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'נועה',
    ], ['email' => 'noa@example.com', 'quiet' => true]))->assertStatus(422)
        ->assertJsonPath('code', 'save_for_later_link_gone');
    expect(FormSubmission::count())->toBe(1);
    Mail::assertQueuedCount(1);
});

it('sends the link again on request, and a new address replaces the old link', function () {
    [$form, $ids] = saveForLaterForm($this);

    $first = $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ], ['email' => 'dana@exmaple.com']))->assertOk();
    $firstToken = mailedResumeToken();

    $second = $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ], ['email' => 'dana@example.com'], [
        'submission_hash' => $first->json('submission_hash'),
        'expected_submission_revision' => $first->json('submission_revision'),
    ]))->assertOk()->assertJsonPath('save_for_later.mailed', true);

    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ], ['email' => 'dana@example.com', 'resend' => true], [
        'submission_hash' => $first->json('submission_hash'),
        'expected_submission_revision' => $second->json('submission_revision'),
    ]))->assertOk()->assertJsonPath('save_for_later.mailed', true);

    Mail::assertQueuedCount(3);
    expect(FormResumeLink::count())->toBe(3)
        ->and(FormResumeLink::query()->live()->count())->toBe(1)
        ->and(FormResumeLink::query()->live()->sole()->email)->toBe('dana@example.com');

    // The mistyped address's link now says it was replaced, and opens nothing.
    $this->postJson(route('forms.resume.open', $form->slug), ['token' => $firstToken])
        ->assertOk()
        ->assertJsonPath('status', 'replaced')
        ->assertJsonMissingPath('data');
});

it('limits how many links one address can be sent', function () {
    config(['formy.save_for_later.per_email_per_hour' => 2]);
    [$form, $ids] = saveForLaterForm($this);

    foreach (range(1, 2) as $attempt) {
        $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
            $ids['name'] => "ניסיון {$attempt}",
        ]))->assertOk();
    }

    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'ניסיון 3',
    ]))->assertStatus(429)
        ->assertHeader('Retry-After')
        ->assertJsonPath('code', 'save_for_later_rate_limited');

    // Refused before anything was kept.
    expect(FormSubmission::count())->toBe(2);
    Mail::assertQueuedCount(2);
});

it('opens the draft and the step it was saved on from any device', function () {
    [$form, $ids] = saveForLaterForm($this);
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה כהן',
        $ids['email'] => 'dana@example.com',
    ], ['page' => 1, 'history' => [0]]))->assertOk();
    $token = mailedResumeToken();

    $response = $this->postJson(route('forms.resume.open', $form->slug), ['token' => $token])
        ->assertOk()
        ->assertHeader('Referrer-Policy', 'no-referrer')
        ->assertJsonPath('status', 'open')
        ->assertJsonPath("data.{$ids['name']}", 'דנה כהן')
        ->assertJsonPath('position.page', 1)
        ->assertJsonPath('position.history', [0])
        ->assertJsonPath('form_changed', false)
        ->assertJsonPath('has_signature', true)
        ->assertJsonPath('email', 'dana@example.com');

    $draft = FormSubmission::sole();
    expect($response->json('submission_id'))->toBe($draft->public_id)
        ->and($response->json('submission_revision'))->toBe($draft->submission_revision)
        ->and($response->json('expires_at'))->toBeString()
        ->and(FormResumeLink::sole()->opened_at)->not->toBeNull();
});

it('keeps the step through an edit that leaves the pages alone, and drops it when they move', function () {
    [$form, $ids] = saveForLaterForm($this);
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ], ['page' => 1]))->assertOk();
    $token = mailedResumeToken();

    // New wording and colour: same fields, same pages.
    $properties = $form->properties;
    $properties[0]['name'] = 'השם שלך';
    $form->forceFill(['properties' => $properties, 'color' => '#0f766e'])->save();
    $this->postJson(route('forms.resume.open', $form->slug), ['token' => $token])
        ->assertOk()
        ->assertJsonPath('position.page', 1)
        ->assertJsonPath('form_changed', false);

    // The page break moves: the answers come back, the step does not.
    $properties = $form->fresh()->properties;
    [$properties[2], $properties[3]] = [$properties[3], $properties[2]];
    $form->fresh()->forceFill(['properties' => $properties])->save();
    $this->postJson(route('forms.resume.open', $form->slug), ['token' => $token])
        ->assertOk()
        ->assertJsonPath('status', 'open')
        ->assertJsonPath("data.{$ids['name']}", 'דנה')
        ->assertJsonPath('position', null)
        ->assertJsonPath('form_changed', true);
});

it('finishes the draft from the link, and the link then says the form was sent', function () {
    [$form, $ids] = saveForLaterForm($this);
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ]))->assertOk();
    $token = mailedResumeToken();
    $opened = $this->postJson(route('forms.resume.open', $form->slug), ['token' => $token])->assertOk();

    $this->postJson(route('forms.answer', $form->slug), [
        $ids['name'] => 'דנה כהן',
        $ids['email'] => 'dana@example.com',
        $ids['sig'] => FAKE_SIGNATURE,
        'submission_hash' => $opened->json('submission_id'),
        'expected_submission_revision' => $opened->json('submission_revision'),
        'expected_form_revision' => $form->definition_revision,
    ])->assertOk();

    $sent = FormSubmission::sole();
    expect($sent->status)->toBe(FormSubmission::STATUS_COMPLETED)
        ->and($sent->data[$ids['sig']] ?? null)->not->toBeNull();

    $link = FormResumeLink::sole();
    expect($link->revoked_reason)->toBe(FormResumeLink::REVOKED_COMPLETED)
        ->and($link->email)->toBeNull();

    $this->postJson(route('forms.resume.open', $form->slug), ['token' => $token])
        ->assertOk()
        ->assertJsonPath('status', 'completed')
        ->assertJsonMissingPath('data');
});

it('says when a link has expired, and never opens it', function () {
    [$form, $ids] = saveForLaterForm($this);
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ]))->assertOk();
    $token = mailedResumeToken();

    $this->travel(31)->days();

    $this->postJson(route('forms.resume.open', $form->slug), ['token' => $token])
        ->assertOk()
        ->assertJsonPath('status', 'expired')
        ->assertJsonMissingPath('data');
    expect($this->postJson(route('forms.resume.open', $form->slug), ['token' => $token])->json('expired_at'))->toBeString();
});

it('answers an unknown or malformed token with not found', function () {
    [$form] = saveForLaterForm($this);

    $this->postJson(route('forms.resume.open', $form->slug), ['token' => Str::random(40)])
        ->assertNotFound()->assertJsonPath('status', 'not_found');
    $this->postJson(route('forms.resume.open', $form->slug), ['token' => '../../etc'])
        ->assertNotFound();
    $this->postJson(route('forms.resume.open', $form->slug), [])
        ->assertNotFound();
});

it('never opens one form\'s link on another form', function () {
    [$form, $ids] = saveForLaterForm($this);
    [$other] = saveForLaterForm($this);
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ]))->assertOk();

    $this->postJson(route('forms.resume.open', $other->slug), ['token' => mailedResumeToken()])
        ->assertNotFound();
});

it('stops opening links kindly once the owner switches the option off or the plan no longer has it', function () {
    [$form, $ids] = saveForLaterForm($this);
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ]))->assertOk();
    $token = mailedResumeToken();

    $form->forceFill(['save_for_later' => false])->saveQuietly();
    $this->postJson(route('forms.resume.open', $form->slug), ['token' => $token])
        ->assertOk()->assertJsonPath('status', 'unavailable')->assertJsonMissingPath('data');

    $form->forceFill(['save_for_later' => true])->saveQuietly();
    $this->postJson(route('forms.resume.open', $form->slug), ['token' => $token])
        ->assertOk()->assertJsonPath('status', 'open');

    // The owner's subscription ends: the form drops to the free plan.
    $form->creator->subscriptions()->update(['status' => 'canceled', 'ends_at' => now()->subDay()]);
    $form->creator->flush();
    \Illuminate\Support\Facades\Cache::flush();
    $this->postJson(route('forms.resume.open', $form->slug), ['token' => $token])
        ->assertOk()->assertJsonPath('status', 'unavailable');
});

it('is not offered on the free plan, and the server refuses it there', function () {
    [$form, $ids] = saveForLaterForm($this, null);

    $this->getJson(route('forms.show', $form->slug))->assertOk()->assertJsonPath('offers_save_for_later', false);

    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ]))->assertStatus(403)->assertJsonPath('code', 'save_for_later_unavailable');

    expect(FormSubmission::count())->toBe(0);
    Mail::assertNothingQueued();
});

it('is offered on paid plans unless the owner switched it off', function () {
    [$form] = saveForLaterForm($this);
    $this->getJson(route('forms.show', $form->slug))->assertOk()->assertJsonPath('offers_save_for_later', true);

    $form->forceFill(['save_for_later' => false])->saveQuietly();
    $this->getJson(route('forms.show', $form->slug))->assertOk()->assertJsonPath('offers_save_for_later', false);

    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        collect($form->properties)->first()['id'] => 'דנה',
    ]))->assertStatus(403)->assertJsonPath('code', 'save_for_later_unavailable');
});

it('refuses a save for later the owner switched off, even where the form keeps partial responses', function () {
    [$form, $ids] = saveForLaterForm($this, 'basic', ['enable_partial_submissions' => true]);
    $form->forceFill(['save_for_later' => false])->saveQuietly();
    $form = $form->fresh();

    // A page loaded before the switch: no draft, no link, no mail, so no
    // respondent leaves holding a link that could never open.
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ]))->assertStatus(403)->assertJsonPath('code', 'save_for_later_unavailable');
    expect(FormSubmission::count())->toBe(0)
        ->and(FormResumeLink::count())->toBe(0);
    Mail::assertNothingQueued();

    // The form's own partial responses carry on as before.
    $this->postJson(route('forms.answer', $form->slug), [
        $ids['name'] => 'דנה',
        'is_partial' => true,
        'expected_form_revision' => $form->definition_revision,
    ])->assertOk();
    expect(FormSubmission::sole()->status)->toBe(FormSubmission::STATUS_PARTIAL);
});

it('is never offered on a form that updates stored responses by a matching answer', function () {
    [$form, $ids] = saveForLaterForm($this, 'basic');
    $form->forceFill(['database_fields_update' => [$ids['email']]])->saveQuietly();

    expect($form->fresh()->offersSaveForLater())->toBeFalse();
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form->fresh(), [
        $ids['email'] => 'someone@example.com',
    ]))->assertStatus(403);
    Mail::assertNothingQueued();
});

it('is never offered beside protected signing evidence', function () {
    [$form, $ids] = saveForLaterForm($this, 'basic');
    $form->forceFill(['signing_evidence_profile' => 'protected'])->saveQuietly();

    expect($form->fresh()->offersSaveForLater())->toBeFalse();
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form->fresh(), [
        $ids['name'] => 'דנה',
    ]))->assertStatus(403)->assertJsonPath('code', 'save_for_later_unavailable');
    expect(FormSubmission::count())->toBe(0);
    Mail::assertNothingQueued();
});

it('cancels the live link from the device that saved it, and from the link itself', function () {
    [$form, $ids] = saveForLaterForm($this);
    $saved = $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ]))->assertOk();
    $token = mailedResumeToken();

    $this->postJson(route('forms.resume.revoke', $form->slug), ['submission_hash' => $saved->json('submission_hash')])
        ->assertOk()->assertJsonPath('revoked', 1);
    $this->postJson(route('forms.resume.open', $form->slug), ['token' => $token])
        ->assertOk()->assertJsonPath('status', 'revoked');

    // A new link, cancelled by its own token.
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ], ['email' => 'dana.cohen@example.com'], [
        'submission_hash' => $saved->json('submission_hash'),
        'expected_submission_revision' => $saved->json('submission_revision'),
    ]))->assertOk()->assertJsonPath('save_for_later.mailed', true);
    $newToken = null;
    Mail::assertQueued(ResumeLinkMail::class, function (ResumeLinkMail $mail) use (&$newToken) {
        if ($mail->hasTo('dana.cohen@example.com')) {
            parse_str((string) parse_url($mail->resumeUrl, PHP_URL_FRAGMENT), $fragment);
            $newToken = $fragment['resume'];
        }

        return true;
    });
    $this->postJson(route('forms.resume.revoke', $form->slug), ['token' => $newToken])
        ->assertOk()->assertJsonPath('revoked', 1);
    expect(FormResumeLink::query()->live()->count())->toBe(0);

    $this->postJson(route('forms.resume.revoke', $form->slug), ['submission_hash' => (string) Str::uuid()])
        ->assertNotFound();
});

it('keeps signatures out of a linked draft that the background sync writes to', function () {
    [$form, $ids] = saveForLaterForm($this, 'basic', ['enable_partial_submissions' => true]);
    $saved = $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ]))->assertOk();

    $this->postJson(route('forms.answer', $form->slug), [
        $ids['name'] => 'דנה כהן',
        $ids['sig'] => FAKE_SIGNATURE,
        'is_partial' => true,
        'submission_hash' => $saved->json('submission_hash'),
        'expected_submission_revision' => $saved->json('submission_revision'),
        'expected_form_revision' => $form->definition_revision,
    ])->assertOk();

    $draft = FormSubmission::sole();
    expect($draft->data[$ids['name']])->toBe('דנה כהן')
        ->and($draft->data[$ids['sig']] ?? null)->toBeNull();
    // A form that collects partial responses keeps its drafts as partial responses.
    expect(FormResumeLink::sole()->owns_draft)->toBeFalse();
});

it('purges drafts that only their link kept, and old link rows', function () {
    [$form, $ids] = saveForLaterForm($this);
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ]))->assertOk();

    [$collecting, $collectingIds] = saveForLaterForm($this, 'basic', ['enable_partial_submissions' => true]);
    $this->postJson(route('forms.answer', $collecting->slug), saveForLaterPayload($collecting, [
        $collectingIds['name'] => 'יעל',
    ], ['email' => 'yael@example.com']))->assertOk();

    // Still live: nothing goes.
    expect(app(ResumeLinks::class)->purge())->toBe(['drafts' => 0, 'links' => 0]);

    $this->travel(31)->days();
    $this->artisan('forms:purge-resume-links')->assertSuccessful();

    expect(FormSubmission::where('form_id', $form->id)->exists())->toBeFalse()
        // A form that keeps partial responses keeps the draft as one of them.
        ->and(FormSubmission::where('form_id', $collecting->id)->exists())->toBeTrue();

    // The expired rows stay a while longer, so an old link can still say "expired".
    expect(FormResumeLink::where('form_id', $collecting->id)->exists())->toBeTrue();
    $this->travel(31)->days();
    app(ResumeLinks::class)->purge();
    expect(FormResumeLink::count())->toBe(0);
});

it('shows saved drafts to the owner where partial responses are shown', function () {
    [$form, $ids] = saveForLaterForm($this);

    $this->actingAsUser($form->creator);
    $this->getJson(route('open.forms.show', $form->slug))->assertOk()->assertJsonPath('has_saved_drafts', false);

    $this->actingAsGuest();
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ]))->assertOk();

    $this->actingAsUser($form->creator);
    $this->getJson(route('open.forms.show', $form->slug))->assertOk()->assertJsonPath('has_saved_drafts', true);
    expect($form->fresh()->showsDraftResponses())->toBeTrue();
});

it('is switched off by the protected questionnaire preset, and back on when the preset goes', function () {
    [$form, $ids] = saveForLaterForm($this);
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ]))->assertOk();
    $token = mailedResumeToken();

    $form->forceFill(['privacy_preset' => \App\Service\Privacy\FormPrivacyPolicy::PRESET_PROTECTED])->saveQuietly();
    $form = $form->fresh();
    expect($form->save_for_later)->toBeFalse()
        // Masked, not overwritten: the owner's own choice is still on the row.
        ->and($form->getAttributes()['save_for_later'])->toBeTruthy();
    $this->getJson(route('forms.show', $form->slug))->assertOk()->assertJsonPath('offers_save_for_later', false);
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'יעל',
    ], ['email' => 'yael@example.com']))->assertStatus(403);
    $this->postJson(route('forms.resume.open', $form->slug), ['token' => $token])
        ->assertOk()->assertJsonPath('status', 'unavailable')->assertJsonMissingPath('data');

    $form->forceFill(['privacy_preset' => \App\Service\Privacy\FormPrivacyPolicy::PRESET_STANDARD])->saveQuietly();
    $this->postJson(route('forms.resume.open', $form->slug), ['token' => $token])
        ->assertOk()->assertJsonPath('status', 'open');
});

it('writes the mail in Hebrew, right to left, with the link in a left-to-right panel', function () {
    // The link is a key to somebody's answers, so the queued mail is
    // encrypted: the token is never readable in the queue or a failed job.
    expect(class_implements(ResumeLinkMail::class))
        ->toHaveKey(\Illuminate\Contracts\Queue\ShouldBeEncrypted::class);
    [$form, $ids] = saveForLaterForm($this);
    $this->postJson(route('forms.answer', $form->slug), saveForLaterPayload($form, [
        $ids['name'] => 'דנה',
    ]))->assertOk();
    $link = FormResumeLink::sole();
    $url = ResumeLinks::resumeUrl($form, mailedResumeToken());

    $html = (new ResumeLinkMail($form, $link, $url, 'he', true, true))->render();
    expect($html)->toContain('אפשר להמשיך מאיפה שעצרתם')
        ->toContain('dir="rtl"')
        ->toContain('dir="ltr"')
        ->toContain(e($url))
        ->toContain('תתבקשו לחתום שוב')
        ->toContain('הקבצים שהעליתם נשמרו')
        ->not->toContain("\u{00AB}")
        ->not->toContain("\u{00BB}");

    $english = (new ResumeLinkMail($form, $link, $url, 'en'))->render();
    expect($english)->toContain('Pick up where you left off')
        ->toContain('lang="en"')
        ->not->toContain('sign again');
});
