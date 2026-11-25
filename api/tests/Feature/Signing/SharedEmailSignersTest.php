<?php

use App\Mail\Forms\SignerIdentityCodeMail;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Services\Signature\SignerIdentityVerifier;
use App\Services\Signature\SignerVerificationException;
use App\Services\Signing\SignerNameMatcher;
use App\Services\Signing\SigningChainEvidence;
use App\Services\Signing\SigningFlowService;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| Several signers who share one mailbox
|--------------------------------------------------------------------------
|
| Couples, partners and family members often read one inbox. Each of them is
| still a separate signer: their own link, their own code, their own
| decision. What a shared mailbox cannot do is say which of them opened a
| message, so:
|
|  1. **Codes are held per participant**, never per address. One signer's
|     code, cooldown or lockout must never touch another's.
|  2. **Each signer states who they are** before deciding. The statement is
|     their own declaration — a typed name that differs from the expected one
|     is recorded as such, not refused, and is never presented as identity
|     proof.
|  3. **Where we hold a signer's own mobile number, the code is texted** to
|     it, so the code belongs to one person. When that is impossible the code
|     goes to the shared mailbox and the record says so.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'signing.evidence_secret' => 'base64:' . base64_encode(str_repeat('s', 32)),
        'signing.evidence_previous_secrets' => [],
        'messaging.driver' => 'twilio',
        'messaging.twilio.account_sid' => 'ACtest',
        'messaging.twilio.auth_token' => 'test-token',
        'messaging.twilio.sms_from' => '+15551111111',
    ]);

    Mail::fake();

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'properties' => [
            ['id' => 'owner_1', 'type' => 'email', 'name' => 'Owner 1 email'],
            ['id' => 'owner_2', 'type' => 'email', 'name' => 'Owner 2 email'],
            ['id' => 'cc_field', 'type' => 'email', 'name' => 'Copy email'],
        ],
    ]);
    $this->form->update(['signing_flow_enabled' => true]);
});

function sharedOwnerStep(int $order, string $fieldId, string $name, array $attributes = []): FormSigningStep
{
    return FormSigningStep::factory()->forForm(test()->form)->atOrder($order)->fromField($fieldId)
        ->create(array_merge([
            'action' => FormSigningStep::ACTION_SIGN,
            'label' => 'Owner ' . substr($fieldId, -1),
            'assigned_name' => $name,
        ], $attributes));
}

/**
 * Two owners on one mailbox, both in the first stage so both can act at once.
 *
 * @return array{0: FormSubmission, 1: FormSubmissionParticipant, 2: FormSubmissionParticipant}
 */
function sharedStartPair(bool $verify = false, array $addressing = []): array
{
    $first = sharedOwnerStep(1, 'owner_1', 'Dana Levi', ['require_identity_verification' => $verify]);
    $second = sharedOwnerStep(1, 'owner_2', 'Yossi Levi', ['require_identity_verification' => $verify]);

    $submission = test()->form->submissions()->create([
        'data' => ['owner_1' => 'family@example.com', 'owner_2' => 'Family@Example.com '],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $resolved = [];
    foreach ($addressing as $key => $override) {
        $resolved[$key === 'first' ? $first->id : $second->id] = $override;
    }

    SigningFlowService::make()->initiate($submission, test()->form->fresh(), null, $resolved);
    $submission->refresh();

    $participants = $submission->participants()->orderBy('id')->get();

    return [$submission, $participants->firstWhere('form_signing_step_id', $first->id), $participants->firstWhere('form_signing_step_id', $second->id)];
}

function sharedToken(FormSubmissionParticipant $participant): string
{
    return SigningFlowService::make()->issueTokenFor($participant->fresh());
}

/**
 * Every code mailed so far, in order.
 *
 * @return list<string>
 */
function sharedMailedCodes(): array
{
    $codes = [];
    Mail::assertSent(SignerIdentityCodeMail::class, function (SignerIdentityCodeMail $mail) use (&$codes) {
        $codes[] = $mail->code;

        return true;
    });

    return $codes;
}

function sharedSubmitBody(array $extra = []): array
{
    return array_merge([
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'signature' => 'typed:Dana Levi',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ], $extra);
}

function sharedMarkVerified(FormSubmissionParticipant $participant): void
{
    $participant->refresh()->forceFill([
        'meta' => array_merge($participant->meta ?? [], ['identity_verified_at' => now()->toIso8601String()]),
    ])->save();
}

/*
| Code storage is per participant
*/

it('never lets one participant confirm with the code issued to another on the same address', function () {
    $verifier = app(SignerIdentityVerifier::class);

    $verifier->requestCode($this->form, 'family@example.com', subject: 'participant:1');
    $verifier->requestCode($this->form, 'family@example.com', subject: 'participant:2');
    [$codeForA, $codeForB] = sharedMailedCodes();

    // Both codes went to the same mailbox, so either signer can read either
    // one. Only the code held for B may confirm B.
    if ($codeForA !== $codeForB) {
        expect(fn () => $verifier->confirmCode($this->form, 'family@example.com', $codeForA, 'participant:2'))
            ->toThrow(SignerVerificationException::class);
    }

    expect($verifier->confirmCode($this->form, 'family@example.com', $codeForB, 'participant:2')['channel'])
        ->toBe(SignerIdentityVerifier::DELIVERY_EMAIL)
        ->and($verifier->confirmCode($this->form, 'family@example.com', $codeForA, 'participant:1')['channel'])
        ->toBe(SignerIdentityVerifier::DELIVERY_EMAIL);
});

it('keeps one participant\'s resend cooldown away from another on the same address', function () {
    $verifier = app(SignerIdentityVerifier::class);

    $verifier->requestCode($this->form, 'family@example.com', subject: 'participant:1');

    // B has never asked for a code; A's cooldown must not refuse them.
    expect($verifier->requestCode($this->form, 'family@example.com', subject: 'participant:2')['expires_in'])
        ->toBeGreaterThan(0)
        ->and(fn () => $verifier->requestCode($this->form, 'family@example.com', subject: 'participant:1'))
        ->toThrow(SignerVerificationException::class);
});

it('keeps one participant\'s failed attempts and lockout away from another on the same address', function () {
    config(['signature.otp.max_attempts' => 5]);
    $verifier = app(SignerIdentityVerifier::class);

    $verifier->requestCode($this->form, 'family@example.com', subject: 'participant:1');
    $verifier->requestCode($this->form, 'family@example.com', subject: 'participant:2');
    $codeForB = sharedMailedCodes()[1];

    // Burn A's attempts with codes that cannot match either of them.
    $wrong = $codeForB === '000000' ? '111111' : '000000';
    for ($i = 0; $i < 6; $i++) {
        try {
            $verifier->confirmCode($this->form, 'family@example.com', $wrong, 'participant:1');
        } catch (SignerVerificationException) {
        }
    }

    expect($verifier->confirmCode($this->form, 'family@example.com', $codeForB, 'participant:2')['channel'])
        ->toBe(SignerIdentityVerifier::DELIVERY_EMAIL);
});

it('keeps the public respondent code where it has always been', function () {
    $verifier = app(SignerIdentityVerifier::class);

    $verifier->requestCode($this->form, 'family@example.com', subject: 'participant:7');
    expect(Cache::get('signer_otp:' . $this->form->id . ':' . hash('sha256', 'family@example.com')))->toBeNull();

    $verifier->requestCode($this->form, 'family@example.com');
    expect(Cache::get('signer_otp:' . $this->form->id . ':' . hash('sha256', 'family@example.com')))->toBeArray();
});

it('refuses another signer\'s code at the endpoint as well', function () {
    [, $first, $second] = sharedStartPair(verify: true);
    $this->actingAsGuest();

    $this->postJson(route('signing.verify.request', sharedToken($first)))->assertOk();
    $this->postJson(route('signing.verify.request', sharedToken($second)))->assertOk();
    [$codeForFirst, $codeForSecond] = sharedMailedCodes();

    if ($codeForFirst !== $codeForSecond) {
        $this->postJson(route('signing.verify.confirm', sharedToken($second)), ['code' => $codeForFirst])
            ->assertStatus(422);
        expect($second->fresh()->meta['identity_verified_at'] ?? null)->toBeNull();
    }

    $this->postJson(route('signing.verify.confirm', sharedToken($second)), ['code' => $codeForSecond])
        ->assertOk();
    expect($second->fresh()->meta['identity_verified_at'] ?? null)->not->toBeNull()
        ->and($first->fresh()->meta['identity_verified_at'] ?? null)->toBeNull();
});

/*
| Detection
*/

it('marks every signer who shares a mailbox with another signer of the document', function () {
    [, $first, $second] = sharedStartPair();

    expect($first->meta['shared_email'])->toBe(2)
        ->and($second->meta['shared_email'])->toBe(2);
});

it('does not count a copy recipient on the same address as a second signer', function () {
    sharedOwnerStep(1, 'owner_1', 'Dana Levi');
    FormSigningStep::factory()->forForm($this->form)->atOrder(2)->fromField('cc_field')
        ->create(['action' => FormSigningStep::ACTION_CC, 'label' => 'Copy']);

    $submission = $this->form->submissions()->create([
        'data' => ['owner_1' => 'family@example.com', 'cc_field' => 'family@example.com'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    SigningFlowService::make()->initiate($submission, $this->form->fresh());

    foreach ($submission->fresh()->participants as $participant) {
        expect($participant->meta)->not->toHaveKey('shared_email');
    }
});

it('leaves signers with their own addresses alone', function () {
    sharedOwnerStep(1, 'owner_1', 'Dana Levi');
    sharedOwnerStep(2, 'owner_2', 'Yossi Levi');

    $submission = $this->form->submissions()->create([
        'data' => ['owner_1' => 'dana@example.com', 'owner_2' => 'yossi@example.com'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    SigningFlowService::make()->initiate($submission, $this->form->fresh());

    foreach ($submission->fresh()->participants as $participant) {
        expect($participant->meta)->not->toHaveKey('shared_email');
    }
});

it('tells the signing page to ask for a name statement', function () {
    [, $first] = sharedStartPair();
    $this->actingAsGuest();

    $this->getJson(route('signing.show', sharedToken($first)))
        ->assertOk()
        ->assertJsonPath('participant.shared_email', true)
        ->assertJsonPath('participant.identity_statement_required', true)
        ->assertJsonPath('participant.code_by_phone', false);
});

it('shows the owner which participants share a mailbox, and what each of them stated', function () {
    [$submission, $first] = sharedStartPair();

    $this->actingAsGuest();
    $this->postJson(route('signing.submit', sharedToken($first)), sharedSubmitBody([
        'typed_name' => 'Yossi Levi',
        'declared' => true,
    ]))->assertOk();

    $this->actingAsUser($this->owner);
    $signing = $this->getJson(route('open.forms.submissions.show', [$this->form->id, $submission->id]))
        ->assertOk()->json('data.signing');

    $byId = collect($signing['participants'])->keyBy('id');
    expect($byId[$first->id]['shared_email'])->toBeTrue()
        ->and($byId[$first->id]['identity_statement']['typed_name'])->toBe('Yossi Levi')
        ->and($byId[$first->id]['identity_statement']['matches_expected'])->toBeFalse()
        ->and($byId[$first->id]['identity_statement'])->not->toHaveKeys(['ip', 'user_agent'])
        ->and($byId->except($first->id)->first()['shared_email'])->toBeTrue()
        ->and($byId->except($first->id)->first()['identity_statement'])->toBeNull();
});

/*
| The name statement
*/

it('refuses a shared-mailbox decision that does not say who is signing', function (array $statement) {
    [, $first] = sharedStartPair();
    $this->actingAsGuest();

    $this->postJson(route('signing.submit', sharedToken($first)), sharedSubmitBody($statement))
        ->assertStatus(422)
        ->assertJsonPath('message', trans('messages.signing.identity_statement_required'));

    expect($first->fresh()->decision)->toBeNull();
})->with([
    'nothing' => [[]],
    'name without the declaration' => [['typed_name' => 'Dana Levi']],
    'declaration without a name' => [['declared' => true]],
    'declaration refused' => [['typed_name' => 'Dana Levi', 'declared' => false]],
    'only spaces' => [['typed_name' => "   \u{200F} ", 'declared' => true]],
]);

it('refuses a name that is too short or too long to be one', function (string $name) {
    [, $first] = sharedStartPair();
    $this->actingAsGuest();

    $this->postJson(route('signing.submit', sharedToken($first)), sharedSubmitBody([
        'typed_name' => $name,
        'declared' => true,
    ]))->assertStatus(422)
        ->assertJsonPath('message', trans('messages.signing.identity_statement_name_invalid'));

    expect($first->fresh()->decision)->toBeNull();
})->with([
    'one letter' => ['D'],
    'longer than any stored name' => [str_repeat('א', 192)],
]);

it('records the statement and whether it matches the expected name', function () {
    [, $first] = sharedStartPair();
    $this->actingAsGuest();

    $this->postJson(route('signing.submit', sharedToken($first)), sharedSubmitBody([
        'typed_name' => '  dana   levi. ',
        'declared' => true,
    ]))->assertOk();

    $statement = $first->fresh()->meta['identity_statement'];
    expect($statement['typed_name'])->toBe('dana levi.')
        ->and($statement['expected_name'])->toBe('Dana Levi')
        ->and($statement['matches_expected'])->toBeTrue()
        ->and($statement['declared_at'])->not->toBeNull()
        ->and($statement)->toHaveKeys(['ip', 'user_agent']);
});

it('accepts a name that differs from the expected one, and records the difference', function () {
    [, $first] = sharedStartPair();
    $this->actingAsGuest();

    // A nickname, a maiden name or the spouse signing for themselves under
    // their own name: refusing it would only push the real signer away.
    $this->postJson(route('signing.submit', sharedToken($first)), sharedSubmitBody([
        'typed_name' => 'Yossi Levi',
        'declared' => true,
    ]))->assertOk();

    $participant = $first->fresh();
    expect($participant->decision)->toBe(FormSubmissionParticipant::DECISION_APPROVED)
        ->and($participant->meta['identity_statement']['typed_name'])->toBe('Yossi Levi')
        ->and($participant->meta['identity_statement']['matches_expected'])->toBeFalse();
});

it('asks nothing of a signer with an address of their own', function () {
    sharedOwnerStep(1, 'owner_1', 'Dana Levi');
    $submission = $this->form->submissions()->create([
        'data' => ['owner_1' => 'dana@example.com'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    $due = SigningFlowService::make()->initiate($submission, $this->form->fresh());
    $this->actingAsGuest();

    $this->getJson(route('signing.show', sharedToken($due[0])))
        ->assertOk()
        ->assertJsonPath('participant.identity_statement_required', false);

    $this->postJson(route('signing.submit', sharedToken($due[0])), sharedSubmitBody([
        'typed_name' => 'Somebody',
        'declared' => true,
    ]))->assertOk();

    expect($due[0]->fresh()->meta)->not->toHaveKey('identity_statement');
});

it('binds the statement into the evidence chain', function () {
    [$submission, $first, $second] = sharedStartPair();
    $this->actingAsGuest();

    $this->postJson(route('signing.submit', sharedToken($first)), sharedSubmitBody([
        'typed_name' => 'Dana Levi',
        'declared' => true,
    ]))->assertOk();
    $this->postJson(route('signing.submit', sharedToken($second)), sharedSubmitBody([
        'signature' => 'typed:Yossi Levi',
        'typed_name' => 'Yossi Levi',
        'declared' => true,
    ]))->assertOk();

    expect(SigningChainEvidence::verify($submission->fresh())['intact'])->toBeTrue();

    // Rewriting who said they signed is exactly the edit a dispute turns on.
    $tampered = $first->fresh();
    $meta = $tampered->meta;
    $meta['identity_statement']['typed_name'] = 'Somebody Else';
    $tampered->forceFill(['meta' => $meta])->saveQuietly();

    expect(SigningChainEvidence::verify($submission->fresh())['intact'])->toBeFalse();
});

/*
| Where the code goes
*/

it('texts the code to the signer\'s own number instead of the shared mailbox', function () {
    $texts = [];
    Http::fake(['https://api.twilio.com/*' => function (HttpRequest $request) use (&$texts) {
        $texts[] = $request->data();

        return Http::response(['sid' => 'SMtest'], 201);
    }]);

    [, $first] = sharedStartPair(verify: true, addressing: [
        'first' => ['phone' => '+972522345678'],
        'second' => ['phone' => '+972523456789'],
    ]);
    expect($first->meta['otp_phone'])->toBe('+972522345678');

    $this->actingAsGuest();
    $token = sharedToken($first);

    $this->getJson(route('signing.show', $token))
        ->assertOk()
        ->assertJsonPath('participant.code_by_phone', true);

    $response = $this->postJson(route('signing.verify.request', $token))->assertOk();
    expect($response->json('channel'))->toBe(FormSigningStep::CHANNEL_SMS)
        ->and($response->json('phone_hint'))->toEndWith('78')
        ->and($response->json('shared_mailbox'))->toBeFalse();
    Mail::assertNotSent(SignerIdentityCodeMail::class);

    $text = collect($texts)->firstWhere('To', '+972522345678');
    expect($text)->not->toBeNull();
    preg_match('/\b\d{6}\b/', (string) $text['Body'], $match);

    $this->postJson(route('signing.verify.confirm', $token), ['code' => $match[0]])->assertOk();

    $meta = $first->fresh()->meta;
    expect($meta['identity_method'])->toBe('sms_otp')
        ->and($meta['identity_destination'])->toEndWith('78')
        ->and($meta)->not->toHaveKey('identity_shared_mailbox')
        ->and($meta)->not->toHaveKey('otp_channel_fallback');
});

it('falls back to the shared mailbox when the text cannot be sent, and records it', function () {
    Http::fake(['https://api.twilio.com/*' => Http::response(['message' => 'unavailable'], 500)]);

    [, $first] = sharedStartPair(verify: true, addressing: [
        'first' => ['phone' => '+972522345678'],
    ]);
    $this->actingAsGuest();
    $token = sharedToken($first);

    $response = $this->postJson(route('signing.verify.request', $token))->assertOk();
    expect($response->json('channel'))->toBe(SignerIdentityVerifier::DELIVERY_EMAIL)
        ->and($response->json('phone_hint'))->toBeNull()
        ->and($response->json('shared_mailbox'))->toBeTrue()
        ->and($first->fresh()->meta['otp_channel_fallback']['reason'])->toBe('sms_unavailable');

    $code = sharedMailedCodes()[0];
    $this->postJson(route('signing.verify.confirm', $token), ['code' => $code])->assertOk();

    $meta = $first->fresh()->meta;
    expect($meta['identity_method'])->toBe('email_otp')
        ->and($meta['identity_shared_mailbox'])->toBeTrue();
});

it('sends a shared-mailbox code to the mailbox when no number is held, and says so', function () {
    [, $first] = sharedStartPair(verify: true);
    $this->actingAsGuest();
    $token = sharedToken($first);

    $response = $this->postJson(route('signing.verify.request', $token))->assertOk();
    expect($response->json('channel'))->toBe(SignerIdentityVerifier::DELIVERY_EMAIL)
        ->and($response->json('shared_mailbox'))->toBeTrue()
        ->and($first->fresh()->meta)->not->toHaveKey('otp_channel_fallback');

    $this->postJson(route('signing.verify.confirm', $token), ['code' => sharedMailedCodes()[0]])->assertOk();

    expect($first->fresh()->meta['identity_shared_mailbox'])->toBeTrue();
});

it('puts the code channel, the shared mailbox and the statement on the certificate', function () {
    [$submission, $first] = sharedStartPair(verify: true);
    $this->actingAsGuest();
    $token = sharedToken($first);

    $this->postJson(route('signing.verify.request', $token))->assertOk();
    $this->postJson(route('signing.verify.confirm', $token), ['code' => sharedMailedCodes()[0]])->assertOk();
    $this->postJson(route('signing.submit', $token), sharedSubmitBody([
        'typed_name' => 'Yossi Levi',
        'declared' => true,
    ]))->assertOk();

    $renderer = app(\App\Services\Pdf\SubmissionPdfRenderer::class);
    $method = new ReflectionMethod($renderer, 'buildParticipantEvidence');
    $method->setAccessible(true);
    $chain = $method->invoke($renderer, $submission->fresh());

    // Only the signer who decided is a party; the one still waiting is not.
    expect($chain)->toHaveCount(1)
        ->and($chain[0]['shared_email'])->toBeTrue()
        ->and($chain[0]['verification']['method'])->toBe('email_otp')
        ->and($chain[0]['verification']['destination'])->toContain('***@example.com')
        ->and($chain[0]['verification']['shared_mailbox'])->toBeTrue()
        ->and($chain[0]['verification']['fallback'])->toBeFalse()
        ->and($chain[0]['identity_statement']['typed_name'])->toBe('Yossi Levi')
        ->and($chain[0]['identity_statement']['expected_name'])->toBe('Dana Levi')
        ->and($chain[0]['identity_statement']['matches_expected'])->toBeFalse()
        ->and($chain[0]['identity_statement'])->not->toHaveKeys(['ip', 'user_agent']);
});

it('puts a text-message code on the certificate as one, with the masked number', function () {
    Http::fake(['https://api.twilio.com/*' => Http::response(['sid' => 'SMtest'], 201)]);
    [$submission, $first] = sharedStartPair(verify: true, addressing: [
        'first' => ['phone' => '+972522345678'],
    ]);

    $first->refresh()->forceFill([
        'status' => FormSubmissionParticipant::STATUS_COMPLETED,
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        'completed_at' => now(),
        'meta' => array_merge($first->meta ?? [], [
            'identity_verified_at' => now()->toIso8601String(),
            'identity_method' => 'sms_otp',
            'identity_destination' => '••78',
        ]),
    ])->save();

    $renderer = app(\App\Services\Pdf\SubmissionPdfRenderer::class);
    $method = new ReflectionMethod($renderer, 'buildParticipantEvidence');
    $method->setAccessible(true);
    $chain = $method->invoke($renderer, $submission->fresh());

    expect($chain[0]['verification'])->toMatchArray([
        'method' => 'sms_otp',
        'destination' => '••78',
        'shared_mailbox' => false,
    ]);
});

it('still demands the code before the statement is even considered', function () {
    [, $first] = sharedStartPair(verify: true);
    $this->actingAsGuest();

    $this->postJson(route('signing.submit', sharedToken($first)), sharedSubmitBody([
        'typed_name' => 'Dana Levi',
        'declared' => true,
    ]))->assertStatus(422)
        ->assertJsonPath('message', trans('messages.signing.identity_verification_required'));

    sharedMarkVerified($first);

    $this->postJson(route('signing.submit', sharedToken($first)), sharedSubmitBody([
        'typed_name' => 'Dana Levi',
        'declared' => true,
    ]))->assertOk();
});

/*
| Name comparison
*/

it('compares names without niqqud, punctuation, spacing or case getting in the way', function (?string $typed, ?string $expected, ?bool $matches) {
    expect(SignerNameMatcher::matches($typed, $expected))->toBe($matches);
})->with([
    'identical' => ['ישראל ישראלי', 'ישראל ישראלי', true],
    'niqqud' => ['יִשְׂרָאֵל יִשְׂרְאֵלִי', 'ישראל ישראלי', true],
    'spacing and punctuation' => ['  ישראל   ישראלי. ', 'ישראל ישראלי', true],
    'hyphenated surname' => ['Dana Cohen-Levi', 'dana cohen levi', true],
    'case' => ['DANA LEVI', 'Dana Levi', true],
    'direction marks' => ["\u{200F}ישראל ישראלי\u{200F}", 'ישראל ישראלי', true],
    'different person' => ['Yossi Levi', 'Dana Levi', false],
    'nothing to compare against' => ['Dana Levi', null, null],
    'blank expected' => ['Dana Levi', '  ', null],
]);

it('cleans the stored name without changing what the signer typed', function () {
    expect(SignerNameMatcher::clean("  Dana\u{200F}   Levi \n"))->toBe('Dana Levi')
        ->and(SignerNameMatcher::clean(null))->toBe('');
});
