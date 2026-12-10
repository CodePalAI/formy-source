<?php

use App\Mail\SignerBlockedByQuotaMail;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

/*
 * A respondent refused by the signed-document quota sees a neutral
 * "unavailable" page. The owner used to hear nothing until the next morning's
 * digest, once a month; now they are told at once, at most once a day, with
 * a direct way to lift the limit.
 */

function signerBlockedForm(User $owner, ?string $title = null): array
{
    $signatureId = 'signature_'.Str::random(6);
    $form = test()->createForm($owner, test()->createUserWorkspace($owner), ['visibility' => 'public']);
    $form->properties = array_merge($form->properties, [[
        'id' => $signatureId,
        'name' => 'Signature',
        'type' => 'signature',
    ]]);
    if ($title !== null) {
        $form->title = $title;
    }
    $form->save();

    return [$form, $signatureId];
}

function fillSignedQuota(Form $form, string $signatureId, int $count): void
{
    for ($i = 0; $i < $count; $i++) {
        FormSubmission::forceCreate([
            'form_id' => $form->id,
            'status' => FormSubmission::STATUS_COMPLETED,
            'is_signed' => true,
            'data' => [$signatureId => \Tests\Helpers\SignatureFixtures::png()],
        ]);
    }
}

function submitSigned(Form $form, string $signatureId)
{
    $payload = test()->generateFormSubmissionData($form->fresh());
    $payload[$signatureId] = \Tests\Helpers\SignatureFixtures::png();

    return test()->postJson(route('forms.answer', $form->slug), $payload);
}

beforeEach(function () {
    Mail::fake();
    Cache::flush();
});

it('tells the owner at once when a signer is refused, with a checkout link for the plan that fits', function () {
    config(['audit.categories.billing' => true]);
    $owner = $this->createUser();
    [$form, $signatureId] = signerBlockedForm($owner, 'הצהרת בריאות למתאמנים');
    fillSignedQuota($form, $signatureId, 5);

    submitSigned($form, $signatureId)
        ->assertStatus(403)
        ->assertJsonPath('code', 'signed_submissions');

    Mail::assertQueued(SignerBlockedByQuotaMail::class, function (SignerBlockedByQuotaMail $mail) use ($owner) {
        return $mail->hasTo($owner->email)
            && $mail->formTitle === 'הצהרת בריאות למתאמנים'
            && $mail->allowance === 5
            && $mail->targetTier === 'lite'
            && $mail->planAllowance === 25
            && str_contains($mail->upgradeUrl, '/redirect/checkout?plan=lite&source_surface=email&gate=signer_blocked_email');
    });

    $audit = App\Models\AdminAuditLog::query()->where('action', 'plan.signer_blocked')->sole();
    // Raised in the respondent's request, but nothing about the respondent is kept.
    expect($audit->ip)->toBeNull()
        ->and($audit->session_id)->toBeNull()
        ->and($audit->referrer)->toBeNull()
        ->and($audit->device)->toBeNull();
});

it('sends at most one message a day per account, across its forms and across a deploy', function () {
    // Mid-month, so a day later is still inside the same quota window.
    $this->travelTo(now()->startOfMonth()->addDays(9)->setTime(10, 0));
    $owner = $this->createUser();
    [$form, $signatureId] = signerBlockedForm($owner);
    fillSignedQuota($form, $signatureId, 5);
    [$second, $secondSignature] = signerBlockedForm($owner);

    submitSigned($form, $signatureId)->assertStatus(403);
    submitSigned($form, $signatureId)->assertStatus(403);
    // Every deploy empties the default cache store; the promise must hold.
    Cache::flush();
    submitSigned($second, $secondSignature)->assertStatus(403);

    Mail::assertQueuedCount(1);

    $this->travel(25)->hours();
    submitSigned($second, $secondSignature)->assertStatus(403);

    Mail::assertQueuedCount(2);
});

it('says nothing while signatures are still accepted', function () {
    $owner = $this->createUser();
    [$form, $signatureId] = signerBlockedForm($owner);
    fillSignedQuota($form, $signatureId, 3);

    submitSigned($form, $signatureId)->assertSuccessful();

    Mail::assertNotQueued(SignerBlockedByQuotaMail::class);
});

it('renders the message in Hebrew with the form name and the upgrade button', function () {
    $owner = $this->createUser();
    $mail = new SignerBlockedByQuotaMail(
        owner: $owner,
        formTitle: 'טופס הסכמה לטיפול',
        allowance: 5,
        window: 'month',
        targetTier: 'lite',
        planAllowance: 25,
        upgradeUrl: 'https://formy.co.il/redirect/checkout?plan=lite&source_surface=email&gate=signer_blocked_email',
    );

    $html = $mail->render();

    expect($mail->build()->subject)->toContain('טופס הסכמה לטיפול')
        ->and($html)->toContain('טופס הסכמה לטיפול', 'שדרוג למסלול לייט', 'עד 25 מסמכים חתומים בחודש', 'החודש')
        ->and($html)->toContain('/redirect/checkout?plan=lite&amp;source_surface=email&amp;gate=signer_blocked_email');
});

it('takes a paying owner to the plan change for the next plan, which checkout cannot do', function () {
    $owner = $this->createUserOnTier('lite');
    [$form, $signatureId] = signerBlockedForm($owner);
    fillSignedQuota($form, $signatureId, 25);

    submitSigned($form, $signatureId)->assertStatus(403);

    Mail::assertQueued(SignerBlockedByQuotaMail::class, fn (SignerBlockedByQuotaMail $mail) => $mail->hasTo($owner->email)
        && $mail->targetTier === 'basic'
        && $mail->planAllowance === 150
        && $mail->linkKind === 'change'
        && str_contains($mail->upgradeUrl, '/redirect/upgrade?plan=basic&workspace='.$form->workspace_id.'&source_surface=email&gate=signer_blocked_email'));
});

it('asks a Pro owner to talk to us about Unlimited', function () {
    $owner = $this->createUserOnTier('pro');
    [$form, $signatureId] = signerBlockedForm($owner);
    fillSignedQuota($form, $signatureId, 500);

    submitSigned($form, $signatureId)->assertStatus(403);

    Mail::assertQueued(SignerBlockedByQuotaMail::class, function (SignerBlockedByQuotaMail $mail) {
        $html = $mail->render();

        return $mail->linkKind === 'contact'
            && str_contains($mail->upgradeUrl, '/pricing?source_surface=email&gate=signer_blocked_email#org-quote')
            && str_contains($html, 'דברו איתנו על מסלול ללא הגבלה')
            && ! str_contains($html, 'למסלולים');
    });
});

it('tells the form\'s creator too when they are not the account owner, without a billing button', function () {
    $this->travelTo(now()->startOfMonth()->addDays(9)->setTime(10, 0));
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $member = $this->createUser();
    $workspace->users()->attach($member->id, ['role' => 'user']);
    $signatureId = 'signature_'.Str::random(6);
    $form = $this->createForm($member, $workspace, ['visibility' => 'public', 'title' => 'טופס של חברת צוות']);
    $form->properties = array_merge($form->properties, [['id' => $signatureId, 'name' => 'Signature', 'type' => 'signature']]);
    $form->save();
    expect((int) $form->creator_id)->toBe((int) $member->id);
    fillSignedQuota($form, $signatureId, 5);

    submitSigned($form, $signatureId)->assertStatus(403);

    Mail::assertQueued(SignerBlockedByQuotaMail::class, fn (SignerBlockedByQuotaMail $mail) => $mail->hasTo($owner->email)
        && $mail->audience === SignerBlockedByQuotaMail::AUDIENCE_OWNER);
    Mail::assertQueued(SignerBlockedByQuotaMail::class, function (SignerBlockedByQuotaMail $mail) use ($member, $form) {
        $html = $mail->render();

        return $mail->hasTo($member->email)
            && $mail->audience === SignerBlockedByQuotaMail::AUDIENCE_PUBLISHER
            && str_contains($mail->upgradeUrl, '/forms/'.$form->slug.'/show/share')
            && str_contains($html, 'רק בעלי החשבון יכולים לשדרג את המסלול')
            && ! str_contains($html, 'שדרוג למסלול')
            && ! str_contains($html, '/redirect/checkout');
    });
    Mail::assertQueuedCount(2);

    // Once a day for the creator as well.
    submitSigned($form, $signatureId)->assertStatus(403);
    Mail::assertQueuedCount(2);
});

it('sends the owner one message when they created the form themselves', function () {
    $owner = $this->createUser();
    [$form, $signatureId] = signerBlockedForm($owner);
    fillSignedQuota($form, $signatureId, 5);

    submitSigned($form, $signatureId)->assertStatus(403);

    Mail::assertQueuedCount(1);
});

it('does not write to a creator who has left the workspace', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $former = $this->createUser();
    $workspace->users()->attach($former->id, ['role' => 'user']);
    $signatureId = 'signature_'.Str::random(6);
    $form = $this->createForm($former, $workspace, ['visibility' => 'public']);
    $form->properties = array_merge($form->properties, [['id' => $signatureId, 'name' => 'Signature', 'type' => 'signature']]);
    $form->save();
    $workspace->users()->detach($former->id);
    fillSignedQuota($form, $signatureId, 5);

    submitSigned($form, $signatureId)->assertStatus(403);

    Mail::assertQueuedCount(1);
    Mail::assertNotQueued(SignerBlockedByQuotaMail::class, fn ($mail) => $mail->hasTo($former->email));
});

it('tells the respondent only that the form cannot be signed now', function () {
    $owner = $this->createUser();
    [$form, $signatureId] = signerBlockedForm($owner);
    fillSignedQuota($form, $signatureId, 5);

    submitSigned($form, $signatureId)
        ->assertStatus(403)
        ->assertExactJson([
            'type' => 'plan_limit',
            'code' => 'signed_submissions',
            'message' => trans('messages.public_form.signing_unavailable'),
        ]);
});


it('shows a form title written as a link as text, to the owner and to the creator', function (string $audience) {
    // Any member names a form; the email goes to someone who trusts it.
    $mail = new SignerBlockedByQuotaMail(
        owner: $this->createUser(),
        formTitle: '[x](https://evil.example)',
        allowance: 5,
        window: 'month',
        targetTier: 'lite',
        planAllowance: 25,
        upgradeUrl: 'https://formy.co.il/redirect/checkout?plan=lite&source_surface=email&gate=signer_blocked_email',
        audience: $audience,
    );

    $html = $mail->render();

    expect($html)->not->toContain('href="https://evil.example')
        ->and($html)->toContain("[x](https:\u{200B}//evil.example)")
        // The subject is plain text, never rendered as Markdown.
        ->and($mail->build()->subject)->toContain('[x](https://evil.example)');
})->with([SignerBlockedByQuotaMail::AUDIENCE_OWNER, SignerBlockedByQuotaMail::AUDIENCE_PUBLISHER]);
