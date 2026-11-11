<?php

use App\Events\Forms\FormSubmitted;
use App\Integrations\Handlers\AbstractIntegrationHandler;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\FormSubmission;
use App\Notifications\Forms\FormEmailNotification;
use App\Service\Forms\SubmissionUrlService;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Str;

/*
| A signed response is no longer its respondent's to edit (Tomer, 27.10).
| Its evidence names the answers that were signed; an edit through the public
| link would leave a signature over words the signer never saw, and its PDF
| could no longer be produced. The edit is refused in the form's language, and
| nothing offers it: not the thank-you page, not a notification's edit link.
| The owner may still correct it, unsigned responses stay editable, and a draft
| is not signed until it is completed.
*/

beforeEach(function () {
    $this->owner = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($this->owner);
    // UUIDs, as a draft's answers must be keyed.
    $this->sigId = Str::uuid()->toString();
    $this->nameId = Str::uuid()->toString();
    $this->form = $this->createForm($this->owner, $workspace, [
        'editable_submissions' => true,
        'enable_partial_submissions' => true,
        'properties' => [
            ['id' => $this->nameId, 'type' => 'text', 'name' => 'Name'],
            ['id' => $this->sigId, 'type' => 'signature', 'name' => 'Signature', 'required' => false],
        ],
    ]);
    $this->actingAsGuest();
});

const SIGNED_EDIT_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function signedEditAnswer(object $test, array $answers): \Illuminate\Testing\TestResponse
{
    return $test->postJson(route('forms.answer', $test->form), $answers + [
        'expected_form_revision' => $test->form->fresh()->definition_revision,
    ]);
}

function signedEditSigned(object $test, string $name, array $extra = []): array
{
    return [
        $test->nameId => $name,
        $test->sigId => SIGNED_EDIT_PNG,
        'signature_consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ] + $extra;
}

it('refuses a respondent\'s edit of a signed response in the form\'s words, and keeps what was signed', function () {
    $signed = signedEditAnswer($this, signedEditSigned($this, 'Jane Doe'))->assertSuccessful();
    $uuid = $signed->json('submission_id');
    expect($signed->json('submission_editable'))->toBeFalse();

    $locale = $this->form->language === 'en' ? 'en' : 'he';
    signedEditAnswer($this, signedEditSigned($this, 'Changed after signing', [
        'submission_id' => $uuid,
        'expected_submission_revision' => $signed->json('submission_revision'),
    ]))
        ->assertForbidden()
        ->assertJson([
            'code' => 'signed_response_locked',
            'message' => trans('messages.public_form.signed_response_locked', [], $locale),
        ]);

    // Its edit link no longer opens it for editing either.
    $this->getJson(route('forms.fetchSubmission', ['form' => $this->form->slug, 'submission_id' => $uuid]))
        ->assertForbidden()
        ->assertJson(['code' => 'signed_response_locked']);

    $stored = FormSubmission::query()->where('public_id', $uuid)->sole();
    expect($stored->data[$this->nameId])->toBe('Jane Doe')
        ->and($stored->submission_revision)->toBe($signed->json('submission_revision'))
        ->and(SubmissionUrlService::respondentEditUrl($this->form, $stored))->toBeNull()
        ->and(AbstractIntegrationHandler::formatWebhookData($this->form, ['submission_id' => $stored->id]))->not->toHaveKey('edit_link');
});

it('still saves a respondent\'s edit of an unsigned editable response', function () {
    $first = signedEditAnswer($this, [$this->nameId => 'Jane Doe'])->assertSuccessful();
    expect($first->json('submission_editable'))->toBeTrue();

    signedEditAnswer($this, [
        $this->nameId => 'Jane Smith',
        'submission_id' => $first->json('submission_id'),
        'expected_submission_revision' => $first->json('submission_revision'),
    ])->assertSuccessful();

    $stored = FormSubmission::query()->where('public_id', $first->json('submission_id'))->sole();
    expect($stored->data[$this->nameId])->toBe('Jane Smith')
        ->and(SubmissionUrlService::respondentEditUrl($this->form, $stored))->toContain('submission_id=' . $stored->public_id)
        ->and(AbstractIntegrationHandler::formatWebhookData($this->form, ['submission_id' => $stored->id]))->toHaveKey('edit_link');
});

it('lets a respondent finish a draft that carries a signature: it is not signed until it is completed', function () {
    $draft = signedEditAnswer($this, signedEditSigned($this, 'Draft name', ['is_partial' => true]))->assertSuccessful();
    expect($draft->json('submission_status'))->toBe(FormSubmission::STATUS_PARTIAL)
        ->and($draft->json('submission_editable'))->toBeTrue();

    signedEditAnswer($this, signedEditSigned($this, 'Final name', [
        'submission_id' => $draft->json('submission_id'),
        'expected_submission_revision' => $draft->json('submission_revision'),
    ]))->assertSuccessful()->assertJson(['submission_status' => FormSubmission::STATUS_COMPLETED, 'submission_editable' => false]);

    expect(FormSubmission::query()->where('public_id', $draft->json('submission_id'))->sole()->data[$this->nameId])->toBe('Final name');
});

it('leaves the owner\'s edit of a signed response as it was', function () {
    $signed = signedEditAnswer($this, signedEditSigned($this, 'Jane Doe'))->assertSuccessful();
    $submission = FormSubmission::query()->where('public_id', $signed->json('submission_id'))->sole();
    $evidence = $submission->meta['signature_evidence'];

    StoreFormSubmissionJob::forOwner(
        $this->owner,
        $submission,
        $this->form->fresh()->definition_revision,
        $submission->submission_revision,
        [$this->nameId => 'Corrected by the owner', $this->sigId => SIGNED_EDIT_PNG],
    )->handle();

    $amended = $submission->fresh();
    expect($amended->data[$this->nameId])->toBe('Corrected by the owner')
        ->and($amended->meta['signature_evidence'])->toBe($evidence);
});

/** The form matches a returning respondent on their name, with a note to rewrite. */
function signedEditMatching(object $test): string
{
    $notesId = Str::uuid()->toString();
    $test->form->update([
        'database_fields_update' => [$test->nameId],
        'properties' => [...$test->form->properties, ['id' => $notesId, 'type' => 'text', 'name' => 'Notes']],
    ]);

    return $notesId;
}

it('refuses a matching resubmission onto a signed response, draft or complete, and writes nothing', function () {
    $notesId = signedEditMatching($this);
    $signed = signedEditAnswer($this, signedEditSigned($this, 'Jane Doe', [$notesId => 'Signed text']))->assertSuccessful();

    $locale = $this->form->language === 'en' ? 'en' : 'he';
    signedEditAnswer($this, signedEditSigned($this, 'Jane Doe', [$notesId => 'Rewritten after signing']))
        ->assertForbidden()
        ->assertJson([
            'code' => 'signed_response_locked',
            'message' => trans('messages.public_form.signed_response_locked', [], $locale),
        ]);
    signedEditAnswer($this, [$this->nameId => 'Jane Doe', $notesId => 'A draft over it', 'is_partial' => true])
        ->assertForbidden()
        ->assertJson(['code' => 'signed_response_locked']);

    $stored = FormSubmission::query()->where('form_id', $this->form->id)->sole();
    expect($stored->public_id)->toBe($signed->json('submission_id'))
        ->and($stored->data[$notesId])->toBe('Signed text')
        ->and($stored->submission_revision)->toBe($signed->json('submission_revision'));
});

it('still writes a matching resubmission onto an unsigned response', function () {
    $notesId = signedEditMatching($this);
    $first = signedEditAnswer($this, [$this->nameId => 'Jane Doe', $notesId => 'First'])->assertSuccessful();

    signedEditAnswer($this, [$this->nameId => 'Jane Doe', $notesId => 'Second'])->assertSuccessful();

    $stored = FormSubmission::query()->where('form_id', $this->form->id)->sole();
    expect($stored->public_id)->toBe($first->json('submission_id'))
        ->and($stored->data[$notesId])->toBe('Second');
});

it('offers the edit button in a notification email only for a response its respondent may still edit', function () {
    $signed = signedEditAnswer($this, signedEditSigned($this, 'Jane Doe'))->assertSuccessful();
    $unsigned = signedEditAnswer($this, [$this->nameId => 'John Roe'])->assertSuccessful();
    $integration = (object) [
        'send_to' => 'owner@example.com',
        'sender_name' => 'Formy',
        'subject' => 'New response',
        'email_content' => 'A new response arrived',
        'include_submission_data' => true,
        'include_hidden_fields_submission_data' => false,
        'link_edit_submission' => true,
    ];
    $email = function (string $publicId) use ($integration): string {
        $submission = FormSubmission::query()->where('public_id', $publicId)->sole();
        $event = new FormSubmitted($this->form->fresh(), [...$submission->data, 'submission_id' => $submission->id]);

        return (string) (new FormEmailNotification($event, $integration))
            ->toMail((new AnonymousNotifiable())->route('mail', 'owner@example.com'))
            ->render();
    };

    $signedEmail = $email($signed->json('submission_id'));
    expect($signedEmail)->toContain('A new response arrived')
        ->not->toContain('submission_id=');
    expect($email($unsigned->json('submission_id')))
        ->toContain($this->form->fresh()->share_url . '?submission_id=' . $unsigned->json('submission_id'));
});

