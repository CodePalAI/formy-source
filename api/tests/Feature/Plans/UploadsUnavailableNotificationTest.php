<?php

use App\Mail\UploadsUnavailableMail;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;

/*
 * A Free form can carry an upload question that no respondent can use, so its
 * responses arrive without the files. The owner is told when that happens, at
 * most once a week per form, with the plan that accepts files.
 */

function uploadAlertForm(User $owner, array $upload = ['type' => 'files']): App\Models\Forms\Form
{
    return test()->createForm($owner, test()->createUserWorkspace($owner), [
        'visibility' => 'public',
        'title' => 'יומן עבודה יומי',
        'properties' => [
            ['id' => 'full_name', 'name' => 'שם מלא', 'type' => 'text', 'required' => true],
            array_merge(['id' => 'photos', 'name' => 'תמונות מהעבודה', 'required' => true], $upload),
        ],
    ]);
}

function answerWithoutFile(App\Models\Forms\Form $form)
{
    return test()->postJson('/forms/'.$form->slug.'/answer', [
        'full_name' => 'דנה',
        'expected_form_revision' => $form->definition_revision,
    ]);
}

beforeEach(function () {
    Mail::fake();
    Cache::flush();
    config(['formy.pricing_enabled' => true]);
});

it('tells a Free owner once a week that responses arrive without the files', function () {
    $owner = $this->createUser();
    $form = uploadAlertForm($owner);

    answerWithoutFile($form)->assertOk();
    answerWithoutFile($form)->assertOk();
    // Every deploy empties the default cache store; the weekly promise holds.
    Cache::flush();
    answerWithoutFile($form)->assertOk();

    Mail::assertQueued(UploadsUnavailableMail::class, 1);
    Mail::assertQueued(UploadsUnavailableMail::class, fn (UploadsUnavailableMail $mail) => $mail->hasTo($owner->email)
        && $mail->fieldName === 'תמונות מהעבודה'
        && $mail->targetTier === 'lite'
        && $mail->fileSizeMb === 10
        && str_contains($mail->upgradeUrl, '/redirect/checkout?plan=lite&source_surface=email&gate=uploads_unavailable_email'));

    $this->travel(8)->days();
    answerWithoutFile($form->fresh())->assertOk();
    Mail::assertQueued(UploadsUnavailableMail::class, 2);
});

it('covers upload-enabled link questions too', function () {
    $form = uploadAlertForm($this->createUser(), ['type' => 'url', 'file_upload' => true]);

    answerWithoutFile($form)->assertOk();

    Mail::assertQueued(UploadsUnavailableMail::class, 1);
});

it('says nothing when the plan accepts files or the form asks for none', function () {
    $paid = uploadAlertForm($this->createUserOnTier('lite'));
    $this->postJson('/forms/'.$paid->slug.'/answer', [
        'full_name' => 'דנה',
        'photos' => [],
        'expected_form_revision' => $paid->definition_revision,
    ]);

    $owner = $this->createUser();
    $plain = $this->createForm($owner, $this->createUserWorkspace($owner), [
        'visibility' => 'public',
        'properties' => [['id' => 'full_name', 'name' => 'שם מלא', 'type' => 'text', 'required' => true]],
    ]);
    $this->postJson('/forms/'.$plain->slug.'/answer', [
        'full_name' => 'דנה',
        'expected_form_revision' => $plain->definition_revision,
    ])->assertOk();

    Mail::assertNotQueued(UploadsUnavailableMail::class);
});

it('renders in Hebrew with the question, the plan and its file size', function () {
    $mail = new UploadsUnavailableMail(
        owner: $this->createUser(),
        formTitle: 'יומן עבודה יומי',
        fieldName: 'תמונות מהעבודה',
        targetTier: 'lite',
        fileSizeMb: 10,
        upgradeUrl: 'https://formy.co.il/redirect/checkout?plan=lite&source_surface=email&gate=uploads_unavailable_email',
    );

    expect($mail->build()->subject)->toContain('יומן עבודה יומי')
        ->and($mail->render())->toContain('תמונות מהעבודה', 'שדרוג למסלול לייט', 'עד 10MB לקובץ');
});

it('lets the owner unsubscribe from it, unlike a refused signature', function () {
    $owner = $this->createUser();
    $mail = (new UploadsUnavailableMail(
        owner: $owner,
        formTitle: 'יומן עבודה יומי',
        fieldName: 'תמונות מהעבודה',
        targetTier: 'lite',
        fileSizeMb: 10,
        upgradeUrl: 'https://formy.co.il/pricing',
    ))->to($owner->email);

    expect($mail->render())->toContain('להסרה מהדיוור', '/email/unsubscribe?')
        ->and($mail->headers()->text['List-Unsubscribe'])->toContain('/api/email/unsubscribe?')
        ->and($mail->headers()->text['List-Unsubscribe-Post'])->toBe('List-Unsubscribe=One-Click');

    $refused = (new App\Mail\SignerBlockedByQuotaMail(
        owner: $owner,
        formTitle: 'טופס הסכמה',
        allowance: 5,
        window: 'month',
        targetTier: 'lite',
        planAllowance: 25,
        upgradeUrl: 'https://formy.co.il/pricing',
    ))->to($owner->email);

    expect($refused->render())->not->toContain('להסרה מהדיוור')
        ->and($refused->headers()->text)->toBe([]);
});

it('shows a form title and a question written as links as text', function () {
    // Whoever edits the form names it and its questions; the owner trusts the email.
    $mail = new UploadsUnavailableMail(
        owner: $this->createUser(),
        formTitle: '[x](https://evil.example)',
        fieldName: '[y](https://evil.example/field)',
        targetTier: 'lite',
        fileSizeMb: 10,
        upgradeUrl: 'https://formy.co.il/redirect/checkout?plan=lite&source_surface=email&gate=uploads_unavailable_email',
    );

    $html = $mail->render();

    expect($html)->not->toContain('href="https://evil.example')
        ->and($html)->toContain("[x](https:\u{200B}//evil.example)", "[y](https:\u{200B}//evil.example/field)")
        // The subject is plain text, never rendered as Markdown.
        ->and($mail->build()->subject)->toContain('[x](https://evil.example)');
});
