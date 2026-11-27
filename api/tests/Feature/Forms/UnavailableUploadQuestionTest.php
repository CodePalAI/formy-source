<?php

use App\Events\Forms\FormSubmitted;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\Form;
use App\Service\Forms\Submissions\SubmissionAnswerValidator;
use App\Service\Storage\FilenameUrlEncoder;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/*
 * A template or the AI can put an upload question on a Free form, and the
 * owner can publish it. Every upload is then refused, so a *required* upload
 * made the form impossible to send: respondents were told "the file is
 * invalid" and nothing ever arrived.
 */

function uploadQuestionForm(string $tier, array $field = []): Form
{
    $user = $tier === 'free' ? test()->createUser() : test()->createUserOnTier($tier);

    return test()->createForm($user, test()->createUserWorkspace($user), [
        'properties' => [
            ['id' => 'full_name', 'name' => 'Full name', 'type' => 'text', 'required' => true],
            array_merge([
                'id' => 'photos',
                'name' => 'Photos',
                'type' => 'files',
                'required' => true,
            ], $field),
        ],
    ]);
}

beforeEach(function () {
    Storage::fake();
    Mail::fake();
    Queue::fake();
    Event::fake([FormSubmitted::class]);
    config(['formy.pricing_enabled' => true]);
});

it('accepts a submission without the file when the plan refuses uploads', function (array $field) {
    $form = uploadQuestionForm('free', $field);
    expect($form->hasFeature('file_upload'))->toBeFalse();

    $this->postJson('/forms/' . $form->slug . '/answer', [
        'full_name' => 'Dana',
        'expected_form_revision' => $form->definition_revision,
    ])->assertOk();
})->with([
    'files question' => [[]],
    'upload-enabled link question' => [['type' => 'url', 'file_upload' => true]],
]);

it('still requires the file when the plan accepts uploads', function () {
    $form = uploadQuestionForm('basic');
    expect($form->hasFeature('file_upload'))->toBeTrue();

    $this->postJson('/forms/' . $form->slug . '/answer', [
        'full_name' => 'Dana',
        'expected_form_revision' => $form->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors('photos');
});

it('keeps the other required questions required', function () {
    $form = uploadQuestionForm('free');

    $this->postJson('/forms/' . $form->slug . '/answer', [
        'expected_form_revision' => $form->definition_revision,
    ])->assertUnprocessable()
        ->assertJsonValidationErrors('full_name')
        ->assertJsonMissingValidationErrors('photos');
});

it('tells the respondent uploads are unavailable instead of blaming the file', function () {
    $form = uploadQuestionForm('free');

    $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'photos',
        'file' => UploadedFile::fake()->image('photo.jpg'),
    ])->assertUnprocessable()
        ->assertJsonValidationErrors(['field_id' => __('messages.form.uploads_unavailable')]);

    expect(Storage::allFiles('tmp'))->toBeEmpty();
});

/*
 * A signature can be uploaded as a file instead of drawn. That upload is not
 * tied to the form, so it always succeeded, and the plan's upload rule only
 * ran later on the queue - after the respondent had been told their answers
 * arrived. On a Free form that rule refused it and the whole submission was
 * lost. It has to be refused while the respondent can still draw instead.
 */

function signatureQuestionForm(string $tier, bool $required = false): Form
{
    $user = $tier === 'free' ? test()->createUser() : test()->createUserOnTier($tier);

    return test()->createForm($user, test()->createUserWorkspace($user), [
        'properties' => [
            ['id' => 'full_name', 'name' => 'Full name', 'type' => 'text', 'required' => true],
            ['id' => 'signature', 'name' => 'Signature', 'type' => 'signature', 'required' => $required],
        ],
    ]);
}

function uploadedSignatureReference(): string
{
    $upload = test()->post('/upload-file', [
        'file' => UploadedFile::fake()->createWithContent('signature.pdf', str_pad("%PDF-1.4\n", 2_000, 'x')),
    ])->assertCreated()->json();

    return 'signature_' . $upload['uuid'] . '.pdf';
}

function drawnSignature(): string
{
    return 'data:image/png;base64,' . base64_encode(UploadedFile::fake()->image('signature.png', 160, 60)->get());
}

it('refuses an uploaded signature the plan cannot store before telling the respondent it arrived', function (bool $required) {
    $form = signatureQuestionForm('free', $required);
    $answers = [
        'full_name' => 'Dana',
        'signature' => uploadedSignatureReference(),
        'expected_form_revision' => $form->definition_revision,
    ];

    // The queued job refuses it, which is how the submission used to be lost.
    expect(fn () => (new StoreFormSubmissionJob($form, $answers))->handle())
        ->toThrow(ValidationException::class);
    expect($form->submissions()->count())->toBe(0);

    $this->postJson('/forms/' . $form->slug . '/answer', $answers)
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['signature' => __('messages.form.signature_upload_unavailable')]);
    Queue::assertNotPushed(StoreFormSubmissionJob::class);
})->with(['optional' => false, 'required' => true]);

it('accepts a drawn signature on a plan that refuses uploads', function () {
    $form = signatureQuestionForm('free', required: true);

    $this->postJson('/forms/' . $form->slug . '/answer', [
        'full_name' => 'Dana',
        'signature' => drawnSignature(),
        'expected_form_revision' => $form->definition_revision,
    ])->assertOk();
    Queue::assertPushed(StoreFormSubmissionJob::class);
});

it('accepts and stores an uploaded signature when the plan accepts uploads', function () {
    $form = signatureQuestionForm('basic', required: true);
    $answers = [
        'full_name' => 'Dana',
        'signature' => uploadedSignatureReference(),
        'expected_form_revision' => $form->definition_revision,
    ];

    $this->postJson('/forms/' . $form->slug . '/answer', $answers)->assertOk();
    Queue::assertPushed(StoreFormSubmissionJob::class);

    (new StoreFormSubmissionJob($form, $answers))->handle();
    $stored = $form->submissions()->sole()->data['signature'];
    expect(Storage::exists(FileUploadPathService::getFileUploadPath($form->id, $stored)))->toBeTrue();
});

it('keeps a signature stored before the workspace lost uploads', function () {
    $form = signatureQuestionForm('free');
    $storedName = 'signature_' . Str::uuid() . '.pdf';
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, $storedName), "%PDF-1.4\n");
    $signedUrl = URL::signedRoute('open.forms.submissions.file', [$form->id, FilenameUrlEncoder::encode($storedName)]);

    $validated = (new SubmissionAnswerValidator($form, [
        'full_name' => 'Dana',
        'signature' => $signedUrl,
    ]))->validate();

    expect($validated['signature'])->toBe($signedUrl);
});
