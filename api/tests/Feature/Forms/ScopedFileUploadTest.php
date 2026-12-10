<?php

use App\Events\Forms\FormSubmitted;
use App\Exceptions\PlanLimitException;
use App\Http\Controllers\Content\SignedStorageUrlController;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Mail\StorageBlockedMail;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Rules\StorageFile;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Plans\PlanPolicy;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\FilenameUrlEncoder;
use App\Service\Storage\StorageFileNameParser;
use App\Service\Storage\TemporaryUploadService;
use App\Service\Storage\UploadSecurityService;
use Aws\S3\S3Client;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

function scopedUploadForm(string $tier = 'basic', array $field = [], array $attributes = []): Form
{
    $user = match ($tier) {
        'free' => test()->createUser(),
        'enterprise' => test()->createEnterpriseUser(),
        default => test()->createUserOnTier($tier),
    };

    return test()->createForm($user, test()->createUserWorkspace($user), array_merge([
        'properties' => [array_merge([
            'id' => 'attachment',
            'name' => 'Attachment',
            'type' => 'files',
            'allowed_file_types' => 'pdf',
        ], $field)],
    ], $attributes));
}

function scopedPdf(int $bytes, string $name = 'document.pdf'): UploadedFile
{
    return UploadedFile::fake()->createWithContent($name, str_pad("%PDF-1.4\n", $bytes, 'x'));
}

function scopedFileReference(array $upload, string $name = 'document', string $extension = 'pdf'): string
{
    return $name . '_' . $upload['uuid'] . '.' . $extension;
}

/**
 * A respondent refused by the owner's file storage learns only that the form
 * cannot take it right now: the same 403 and code, and none of the owner's
 * figures, the plan that would lift them, or owner copy.
 */
function assertRespondentStorageRefusal($response, string $messageKey): void
{
    $response->assertForbidden()->assertExactJson([
        'type' => 'plan_limit',
        'code' => 'workspace_storage',
        'message' => trans($messageKey),
    ]);
}

dataset('scoped known text uploads', [
    'Markdown' => ['md', "# Upload notes\n\nA genuine Markdown document.\n", 45],
    'Markdown alias' => ['markdown', "# Upload notes\n\nA genuine Markdown document.\n", 45],
    'YAML' => ['yaml', "name: example\nenabled: true\n", 28],
    'YML' => ['yml', "name: example\nenabled: true\n", 28],
]);

dataset('scoped text format impostors', [
    'binary as Markdown' => ['md', 'md', fn () => UploadedFile::fake()->image('image.png')->get()],
    'PDF as YAML' => ['yaml', 'yaml', "%PDF-1.4\nNot YAML"],
    'active HTML as YML' => ['yml', 'yml', '<html><script>alert(1)</script></html>'],
    'plain text as PDF' => ['pdf', 'pdf', "# Notes\nPlain text"],
    'plain text as image' => ['png', 'png', "# Notes\nPlain text"],
    'unregistered extension' => ['customformat', 'customformat', "# Notes\nPlain text"],
    'extension not allowed' => ['md', 'yaml', "name: example\nenabled: true\n"],
    'blocked active extension' => ['html', 'html', "# Notes\nPlain text"],
]);

beforeEach(function () {
    Storage::fake();
    Http::preventStrayRequests();
    Mail::fake();
    Queue::fake();
    Event::fake([FormSubmitted::class]);
    config(['formy.pricing_enabled' => true]);
});

it('ingests a real 12 MB file for a Basic form whose limit is 25 MB', function () {
    $form = scopedUploadForm(attributes: ['editable_submissions' => true]);
    $contents = str_pad("%PDF-1.4\n", 12_000_000, 'x');

    expect($form->workspace->max_file_size)->toBe(25_000_000);

    $response = $this->post('/forms/' . $form->slug . '/upload-file', [
        'file' => UploadedFile::fake()->createWithContent('document.pdf', $contents),
        'field_id' => 'attachment',
    ])->assertCreated();

    expect(Storage::size($response->json('key')))->toBe(12_000_000)
        ->and(Storage::get($response->json('key')))->toBe($contents);

    $reference = scopedFileReference($response->json());
    $this->postJson('/forms/' . $form->slug . '/answer', ['attachment' => [$reference], 'expected_form_revision' => $form->definition_revision])->assertOk();
    $submission = $form->submissions()->firstOrFail();

    expect($submission->data['attachment'])->toBe([$reference])
        ->and(Storage::get(FileUploadPathService::getFileUploadPath($form->id, $reference)))->toBe($contents)
        ->and(Storage::exists($response->json('key')))->toBeFalse()
        ->and($form->workspace->fresh()->storage_used_bytes)->toBe(12_000_000);
});

it('uses the exact workspace byte limit without rounding it up', function (string $tier, int $limit) {
    $form = scopedUploadForm($tier);
    expect($form->hasFeature('file_upload'))->toBeTrue()
        ->and($form->workspace->max_file_size)->toBe($limit);

    $upload = $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment',
        'file' => scopedPdf($limit),
    ])->assertCreated()->json();
    expect(Storage::size($upload['key']))->toBe($limit);

    $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment',
        'file' => scopedPdf($limit + 1),
    ])->assertUnprocessable()->assertJsonValidationErrors('file');
})->with([
    'Lite' => ['lite', 10_000_000],
    'Basic' => ['basic', 25_000_000],
    'Pro' => ['pro', 50_000_000],
    'Enterprise' => ['enterprise', 100_000_000],
]);

it('never gives an unbound guest or authenticated asset upload more than 5 million bytes', function (bool $authenticated) {
    if ($authenticated) {
        $this->actingAsEnterpriseUser();
    }

    $this->post('/upload-file', ['file' => scopedPdf(4_999_999)])->assertCreated();
    $this->post('/upload-file', ['file' => scopedPdf(5_000_000)])->assertCreated();
    $this->post('/upload-file', ['file' => scopedPdf(5_000_001)])
        ->assertUnprocessable()->assertJsonValidationErrors('file');
})->with([false, true]);

it('rejects missing malformed and foreign field context rather than falling back to a guest upload', function (array $context) {
    $form = scopedUploadForm();
    $this->post('/forms/' . $form->slug . '/upload-file', [
        'file' => scopedPdf(100),
        ...$context,
    ])->assertUnprocessable()->assertJsonValidationErrors('field_id');
    expect(Storage::allFiles('tmp'))->toBeEmpty();
})->with([
    'missing' => [[]],
    'empty' => [['field_id' => '']],
    'array' => [['field_id' => ['attachment']]],
    'path traversal' => [['field_id' => '../attachment']],
    'foreign field' => [['field_id' => 'another-forms-field']],
]);

it('does not trust client-supplied workspace or form IDs', function (string $key) {
    $form = scopedUploadForm('lite');
    $foreign = scopedUploadForm('enterprise');
    $this->post('/forms/' . $form->slug . '/upload-file', [
        'file' => scopedPdf(100),
        'field_id' => 'attachment',
        $key => $key === 'form_id' ? $foreign->id : $foreign->workspace_id,
    ])->assertUnprocessable()->assertJsonValidationErrors($key);
})->with(['form_id', 'workspace_id']);

it('does not accept form context on the unbound endpoint', function () {
    $form = scopedUploadForm();
    $this->post('/upload-file', [
        'file' => scopedPdf(12_000_000),
        'form_id' => $form->id,
        'field_id' => 'attachment',
    ])->assertUnprocessable();
    expect(Storage::allFiles('tmp'))->toBeEmpty();
});

it('rejects missing and deleted forms', function (bool $deleted) {
    $form = scopedUploadForm();
    $slug = $deleted ? $form->slug : 'does-not-exist';
    if ($deleted) {
        $form->delete();
    }

    $this->post('/forms/' . $slug . '/upload-file', [
        'field_id' => 'attachment',
        'file' => scopedPdf(100),
    ])->assertNotFound();
})->with([false, true]);

it('rejects private draft closed and expired forms even for their owner', function (array $attributes, bool $owner) {
    $form = scopedUploadForm(attributes: $attributes);
    if ($owner) {
        $this->actingAsUser(User::findOrFail($form->creator_id));
    }
    $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment',
        'file' => scopedPdf(100),
    ])->assertForbidden();
})->with([
    'private' => [['visibility' => 'private']],
    'draft' => [['visibility' => 'draft']],
    'closed' => [['visibility' => 'closed']],
    'expired' => [fn () => ['closes_at' => now()->subMinute()]],
])->with([false, true]);

it('preserves password checks and the authenticated owner bypass', function (string $access, int $status) {
    $form = scopedUploadForm(attributes: ['password' => 'test-password']);
    if ($access === 'owner') {
        $this->actingAsUser(User::findOrFail($form->creator_id));
    } elseif ($access === 'foreign-user') {
        $this->actingAsEnterpriseUser();
    } elseif ($access !== 'missing') {
        $this->withHeaders(['form-password' => hash('sha256', $access === 'correct' ? 'test-password' : 'wrong')]);
    }

    $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment',
        'file' => scopedPdf(6_000_000),
    ])->assertStatus($status);
})->with([
    ['missing', 403], ['wrong', 403], ['foreign-user', 403], ['correct', 201], ['owner', 201],
]);

it('uses the target workspace limit rather than the authenticated uploader tier', function () {
    $form = scopedUploadForm('lite');
    $this->actingAsEnterpriseUser();
    $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment',
        'file' => scopedPdf(10_000_001),
    ])->assertUnprocessable()->assertJsonValidationErrors('file');
});

it('rejects non-upload and inaccessible field definitions', function (array $field) {
    $form = scopedUploadForm(field: $field);
    $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment',
        'file' => scopedPdf(100),
    ])->assertUnprocessable()->assertJsonValidationErrors('field_id');
})->with([
    'text' => [['type' => 'text']],
    'ordinary URL' => [['type' => 'url', 'file_upload' => false]],
    'signature is not a file question' => [['type' => 'signature']],
    'image block' => [['type' => 'nf-image']],
    'hidden' => [['hidden' => true]],
    'disabled' => [['disabled' => true]],
    'PDF-only' => [['pdf_display_mode' => 'pdf_only']],
]);

it('applies the same field size and type rules to files and upload-enabled URLs', function (string $type) {
    $form = scopedUploadForm(field: [
        'type' => $type,
        'file_upload' => true,
        'max_file_size' => 2,
        'allowed_file_types' => ' PDF, jpg ',
    ]);
    $endpoint = '/forms/' . $form->slug . '/upload-file';
    $this->post($endpoint, ['field_id' => 'attachment', 'file' => scopedPdf(2_000_000, 'Document.PDF')])->assertCreated();
    $this->post($endpoint, ['field_id' => 'attachment', 'file' => scopedPdf(2_000_001)])
        ->assertUnprocessable()->assertJsonValidationErrors('file');
    $this->post($endpoint, ['field_id' => 'attachment', 'file' => scopedPdf(100, 'document.txt')])
        ->assertUnprocessable()->assertJsonValidationErrors('file');
    $this->post($endpoint, [
        'field_id' => 'attachment',
        'file' => UploadedFile::fake()->createWithContent('spoofed.pdf', 'this is plain text, not a PDF'),
    ])->assertUnprocessable()->assertJsonValidationErrors('file');
})->with(['files', 'url']);

it('does not enable the paid URL upload toggle on a free workspace', function () {
    $form = scopedUploadForm('free', ['type' => 'url', 'file_upload' => true]);
    $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment',
        'file' => scopedPdf(100),
    ])->assertUnprocessable()->assertJsonValidationErrors('field_id');
});

it('denies new contextual uploads when the shared file-upload entitlement is absent', function (string $type, bool $owner) {
    $form = scopedUploadForm('free', ['type' => $type, 'file_upload' => true]);
    expect($form->hasFeature('file_upload'))->toBeFalse();
    $endpoint = '/forms/' . $form->slug;
    if ($owner) {
        $form->update(['visibility' => 'private']);
        $submission = $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
        $this->actingAsUser(User::findOrFail($form->creator_id));
        $endpoint = '/open/forms/' . $form->slug . '/submissions/' . $submission->id;
    }

    $this->post($endpoint . '/upload-file', [
        'field_id' => 'attachment', 'file' => scopedPdf(100),
    ])->assertUnprocessable();
    expect(Storage::allFiles('tmp'))->toBeEmpty();
})->with(['files', 'url'])->with([false, true]);

it('blocks generic temporary adoption without the shared file-upload entitlement', function (string $path, string $type) {
    $fieldId = (string) Str::uuid();
    $form = $path === 'partial'
        ? scopedUploadForm('pro', ['id' => $fieldId, 'type' => $type, 'file_upload' => true], ['enable_partial_submissions' => true])
        : scopedUploadForm('free', ['id' => $fieldId, 'type' => $type, 'file_upload' => true]);
    if ($path === 'partial') {
        config(['plans.tiers.pro.features.file_upload' => false]);
        expect($form->workspace->hasFeature('partial_submissions'))->toBeTrue();
    }
    expect($form->hasFeature('file_upload'))->toBeFalse();
    $upload = $this->post('/upload-file', ['file' => scopedPdf(100)])->assertCreated()->json();
    $reference = scopedFileReference($upload);
    $payload = [$fieldId => $path === 'partial' ? $reference : [$reference]];

    if ($path === 'job') {
        expect(fn () => (new StoreFormSubmissionJob($form, $payload))->handle())->toThrow(ValidationException::class);
    } elseif ($path === 'owner') {
        $form->update(['visibility' => 'closed']);
        $submission = $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
        $this->actingAsUser(User::findOrFail($form->creator_id));
        $this->putJson('/open/forms/' . $form->slug . '/submissions/' . $submission->id, $payload + ['expected_form_revision' => $form->definition_revision, 'expected_submission_revision' => $submission->submission_revision])
            ->assertUnprocessable();
    } else {
        $this->postJson('/forms/' . $form->slug . '/answer', [
            ...$payload, 'is_partial' => $path === 'partial', 'expected_form_revision' => $form->definition_revision,
        ])->assertUnprocessable();
    }
    expect(Storage::exists($upload['key']))->toBeTrue()
        ->and(Storage::allFiles('forms'))->toBeEmpty()
        ->and($form->workspace->fresh()->storage_used_bytes)->toBe(0);
})->with(['answer', 'partial', 'job', 'owner'])->with(['files', 'url']);

it('enforces the shared file-upload entitlement in the ingestion service itself', function () {
    $form = scopedUploadForm('free');
    expect(fn () => app(TemporaryUploadService::class)->store(scopedPdf(100), $form, $form->properties[0]))
        ->toThrow(ValidationException::class);
    expect(Storage::allFiles('tmp'))->toBeEmpty();
});

it('does not turn Free branding into respondent file-upload permission', function (bool $directJob) {
    $form = scopedUploadForm('free', ['allowed_file_types' => 'png']);
    $upload = $this->post('/upload-file', [
        'file' => UploadedFile::fake()->image('picture.png'),
    ])->assertCreated()->json();
    $reference = scopedFileReference($upload, 'picture', 'png');
    $asset = $this->postJson('/open/forms/assets/upload', ['url' => $reference])->assertOk()->json();
    $form->update(['logo_picture' => $asset['url']]);
    $payload = ['attachment' => [$asset['url']]];
    if ($directJob) {
        expect(fn () => (new StoreFormSubmissionJob($form, $payload))->handle())->toThrow(ValidationException::class);
    } else {
        $this->postJson('/forms/' . $form->slug . '/answer', $payload + ['expected_form_revision' => $form->definition_revision])->assertUnprocessable();
    }
    expect(Storage::exists('assets/forms/' . $reference))->toBeTrue()
        ->and(Storage::allFiles('forms'))->toBeEmpty()
        ->and($form->workspace->fresh()->storage_used_bytes)->toBe(0);
})->with([false, true]);

it('does not mistake temporary foreign or missing files for saved references without upload entitlement', function (string $kind, bool $signedUrl) {
    $form = scopedUploadForm('free');
    $sourceForm = $kind === 'foreign' ? scopedUploadForm('free') : $form;
    $uuid = (string) Str::uuid();
    $reference = scopedFileReference(['uuid' => $uuid]);
    $path = $kind === 'temporary' ? 'tmp/' . $uuid : FileUploadPathService::getFileUploadPath($sourceForm->id, $reference);
    if ($kind !== 'missing') {
        Storage::put($path, str_pad("%PDF-1.4\n", 100, 'x'));
    }
    $value = $signedUrl ? URL::temporaryPublicSignedRoute('open.forms.submissions.file', now()->addMinutes(10), [
        $sourceForm->id, FilenameUrlEncoder::encode($reference),
    ]) : $reference;
    $payload = ['attachment' => [$value]];
    $this->postJson('/forms/' . $form->slug . '/answer', $payload + ['expected_form_revision' => $form->definition_revision])
        ->assertUnprocessable()->assertJsonValidationErrors('attachment.0');
    expect(fn () => (new StoreFormSubmissionJob($form, $payload))->handle())->toThrow(ValidationException::class);
    expect(Storage::exists($path))->toBe($kind !== 'missing')
        ->and(Storage::allFiles(FileUploadPathService::getFileUploadPath($form->id)))->toBeEmpty()
        ->and($form->workspace->fresh()->storage_used_bytes)->toBe(0)
        ->and($form->submissions()->count())->toBe(0);
})->with(['temporary', 'foreign', 'missing'])->with([false, true]);

it('keeps Free branding at the exact generic five-million-byte boundary', function () {
    $form = scopedUploadForm('free');
    $this->actingAsUser(User::findOrFail($form->creator_id));
    expect($form->hasFeature('file_upload'))->toBeFalse()
        ->and($form->workspace->max_file_size)->toBe(5_000_000);
    $png = UploadedFile::fake()->image('logo.png')->get();
    $upload = $this->post('/upload-file', [
        'file' => UploadedFile::fake()->createWithContent('logo.png', str_pad($png, 5_000_000, "\0")),
    ])->assertCreated()->json();
    $reference = scopedFileReference($upload, 'logo', 'png');
    $this->postJson('/open/forms/assets/upload', ['url' => $reference])->assertOk();
    // Accepted at the bound; what is stored is the picture alone, because
    // bytes after a PNG's IEND are not part of it (ImageMetadataStripper).
    expect(Storage::get('assets/forms/' . $reference))->toBe($png);
    $this->post('/upload-file', [
        'file' => UploadedFile::fake()->createWithContent('logo.png', str_pad($png, 5_000_001, "\0")),
    ])->assertUnprocessable()->assertJsonValidationErrors('file');
});

it('honors an explicit shared upload grant without changing the Free byte limit', function () {
    config([
        'feature-flags.enabled' => true,
        'feature-flags.flags.upload_question_test' => ['label' => 'Upload test grant', 'plan_feature' => 'file_upload'],
    ]);
    $form = scopedUploadForm('free');
    $owner = User::findOrFail($form->creator_id);
    expect($form->hasFeature('file_upload'))->toBeFalse();
    FeatureFlags::set($owner, 'upload_question_test', true);
    $form->refresh();
    expect($form->hasFeature('file_upload'))->toBeTrue()
        ->and($form->workspace->max_file_size)->toBe(5_000_000);
    $upload = $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment', 'file' => scopedPdf(100),
    ])->assertCreated()->json();
    (new StoreFormSubmissionJob($form, ['attachment' => [scopedFileReference($upload)]]))->handle();
    expect($form->workspace->fresh()->storage_used_bytes)->toBe(100);
    $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment', 'file' => scopedPdf(5_000_001),
    ])->assertUnprocessable()->assertJsonValidationErrors('file');
    FeatureFlags::set($owner, 'upload_question_test', false);
    $form->refresh();
    expect($form->hasFeature('file_upload'))->toBeFalse();
    $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment', 'file' => scopedPdf(100),
    ])->assertUnprocessable();
});

/*
| The `file_upload` account flag: a Lite capability comped onto one account
| below Lite from the admin panel. Byte limits are plan limits, not features,
| so the holder keeps its own plan's caps.
*/

it('registers file uploads as a reversible account flag with no deployment switch', function () {
    expect(FeatureFlags::definitions()['file_upload'] ?? null)->toMatchArray([
        'plan_feature' => 'file_upload',
        'deployment_flag' => null,
        'dangerous' => false,
    ]);
});

it('opens uploads on Free for an owner holding the file_upload flag, at the Free byte limits', function (string $type) {
    config(['feature-flags.enabled' => true]);
    $form = scopedUploadForm('free', ['type' => $type, 'file_upload' => true]);
    $owner = User::findOrFail($form->creator_id);
    expect($form->hasFeature('file_upload'))->toBeFalse()
        ->and($this->getJson('/forms/' . $form->slug)->assertOk()->json('features.file_upload'))->toBeFalse();

    FeatureFlags::set($owner, 'file_upload', true);
    FeatureFlags::invalidate($owner->fresh());
    $form->refresh();

    // The public form's upload widget and the editor's upload controls both
    // read the `features` map, so the grant has to reach it, not only the
    // server gates.
    expect($form->hasFeature('file_upload'))->toBeTrue()
        ->and(PlanPolicy::workspaceFeatures($form->workspace)['file_upload'])->toBeTrue()
        ->and(PlanPolicy::tierForWorkspace($form->workspace))->toBe('free')
        ->and($form->workspace->max_file_size)->toBe(5_000_000)
        ->and($this->getJson('/forms/' . $form->slug)->assertOk()->json('features.file_upload'))->toBeTrue();
    $this->actingAsUser($owner);
    $listed = collect($this->getJson(route('open.workspaces.index'))->assertOk()->json())->firstWhere('id', $form->workspace_id);
    expect($listed['features']['file_upload'])->toBeTrue();

    $upload = $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment', 'file' => scopedPdf(100),
    ])->assertCreated()->json();
    $reference = scopedFileReference($upload);
    $this->postJson('/forms/' . $form->slug . '/answer', [
        'attachment' => [$reference], 'expected_form_revision' => $form->definition_revision,
    ])->assertOk();
    (new StoreFormSubmissionJob($form->fresh(), ['attachment' => [$reference]]))->handle();
    expect($form->submissions()->firstOrFail()->data['attachment'])->toBe([$reference])
        ->and(Storage::exists(FileUploadPathService::getFileUploadPath($form->id, $reference)))->toBeTrue()
        ->and($form->workspace->fresh()->storage_used_bytes)->toBe(100);
    $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment', 'file' => scopedPdf(5_000_001),
    ])->assertUnprocessable()->assertJsonValidationErrors('file');

    // Revoking behaves like a downgrade: new uploads stop, stored files stay.
    FeatureFlags::set($owner->fresh(), 'file_upload', false);
    FeatureFlags::invalidate($owner->fresh());
    $form->refresh();
    expect($form->hasFeature('file_upload'))->toBeFalse()
        ->and(PlanPolicy::workspaceFeatures($form->workspace)['file_upload'])->toBeFalse();
    $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment', 'file' => scopedPdf(100),
    ])->assertUnprocessable();
    expect(Storage::exists(FileUploadPathService::getFileUploadPath($form->id, $reference)))->toBeTrue();
})->with(['files', 'url']);

it('preserves Free owner edits of actual stored files without granting new uploads', function (string $referenceType, string $status, string $type) {
    $form = scopedUploadForm('free', ['type' => $type, 'file_upload' => true], ['visibility' => 'private', 'password' => 'protected']);
    $form->update(['properties' => [...$form->properties, ['id' => 'note', 'name' => 'Note', 'type' => 'text']]]);
    $reference = StorageFileNameParser::parse('contract (signed)_' . Str::uuid() . '.pdf')->getMovedFileName();
    $path = FileUploadPathService::getFileUploadPath($form->id, $reference);
    Storage::put($path, str_pad("%PDF-1.4\n", 6_000_000, 'x'));
    $form->workspace->forceFill(['storage_used_bytes' => 6_000_000])->saveQuietly();
    $submission = $form->submissions()->create(['data' => ['attachment' => [$reference]], 'status' => $status]);
    $this->actingAsUser(User::findOrFail($form->creator_id));
    expect($form->hasFeature('file_upload'))->toBeFalse();
    $value = $referenceType === 'filename' ? $reference : URL::temporaryPublicSignedRoute(
        'open.forms.submissions.file',
        now()->addMinutes(10),
        [$form->id, FilenameUrlEncoder::encode($reference)],
    );
    $endpoint = '/open/forms/' . $form->slug . '/submissions/' . $submission->id;
    $this->putJson($endpoint, [
        'attachment' => [$value], 'note' => 'Updated',
        'expected_form_revision' => $form->definition_revision,
        'expected_submission_revision' => $submission->submission_revision,
    ])->assertOk();
    expect($submission->fresh()->data['attachment'])->toBe([$reference])
        ->and($submission->fresh()->data['note'])->toBe('Updated')
        ->and(Storage::size($path))->toBe(6_000_000)
        ->and($form->workspace->fresh()->storage_used_bytes)->toBe(6_000_000);

    $submission->refresh()->forceFill(['routing_status' => FormSubmission::ROUTING_IN_PROGRESS])->saveQuietly();
    $this->putJson($endpoint, [
        'attachment' => [$value],
        'expected_form_revision' => $form->definition_revision,
        'expected_submission_revision' => $submission->submission_revision,
    ])->assertStatus(423);
    $this->post($endpoint . '/upload-file', ['field_id' => 'attachment', 'file' => scopedPdf(100)])->assertStatus(423);
})->with(['filename', 'signed URL'])->with([FormSubmission::STATUS_COMPLETED, FormSubmission::STATUS_PARTIAL])->with(['files', 'url']);

it('preserves genuine scalar partial files when only new file-upload entitlement is removed', function (string $type) {
    $fieldId = (string) Str::uuid();
    $form = scopedUploadForm('pro', ['id' => $fieldId, 'type' => $type, 'file_upload' => true], ['enable_partial_submissions' => true]);
    $upload = $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => $fieldId, 'file' => scopedPdf(6_000_000),
    ])->assertCreated()->json();
    $reference = scopedFileReference($upload);
    $partial = $this->postJson('/forms/' . $form->slug . '/answer', [
        'is_partial' => true, $fieldId => $reference, 'expected_form_revision' => $form->definition_revision,
    ])->assertOk()->json();
    config(['plans.tiers.pro.features.file_upload' => false]);
    expect($form->hasFeature('file_upload'))->toBeFalse()
        ->and($form->workspace->hasFeature('partial_submissions'))->toBeTrue();
    $signedUrl = URL::temporaryPublicSignedRoute('open.forms.submissions.file', now()->addMinutes(10), [
        $form->id, FilenameUrlEncoder::encode($reference),
    ]);
    foreach ([$reference, $signedUrl] as $value) {
        $partial = $this->postJson('/forms/' . $form->slug . '/answer', [
            'is_partial' => true, 'submission_hash' => $partial['submission_hash'], $fieldId => $value, 'expected_form_revision' => $form->definition_revision,
            'expected_submission_revision' => $partial['submission_revision'],
        ])->assertOk()->json();
        expect($form->submissions()->firstOrFail()->data[$fieldId])->toBe([$reference])
            ->and($form->workspace->fresh()->storage_used_bytes)->toBe(6_000_000);
    }
})->with(['files', 'url']);

it('denies a queued temporary batch after the shared upload entitlement is removed', function () {
    $form = scopedUploadForm('pro');
    $uploads = [];
    foreach ([1, 2] as $number) {
        $uploads[] = $this->post('/forms/' . $form->slug . '/upload-file', [
            'field_id' => 'attachment', 'file' => scopedPdf(100),
        ])->assertCreated()->json();
    }
    $queued = serialize(new StoreFormSubmissionJob($form, ['attachment' => array_map('scopedFileReference', $uploads)]));
    config(['plans.tiers.pro.features.file_upload' => false]);
    expect(fn () => unserialize($queued)->handle())->toThrow(ValidationException::class);
    foreach ($uploads as $upload) {
        expect(Storage::exists($upload['key']))->toBeTrue();
    }
    expect(Storage::allFiles('forms'))->toBeEmpty()
        ->and($form->workspace->fresh()->storage_used_bytes)->toBe(0)
        ->and($form->submissions()->count())->toBe(0);
});

it('accepts known-text byte fixtures through API ingress and generic temporary adoption', function (string $extension, string $contents, int $size, bool $contextual) {
    $form = scopedUploadForm(field: ['allowed_file_types' => $extension]);
    $file = UploadedFile::fake()->createWithContent('notes.' . $extension, $contents);
    expect($file->getSize())->toBe($size)
        ->and(app(UploadSecurityService::class)->inspectUploadedFile($file)->mimeType)->toBe('text/plain');
    $upload = $this->post(
        $contextual ? '/forms/' . $form->slug . '/upload-file' : '/upload-file',
        ['file' => $file, ...($contextual ? ['field_id' => 'attachment'] : [])],
    )->assertCreated()->json();
    $reference = scopedFileReference($upload, 'notes', $extension);
    (new StoreFormSubmissionJob($form, ['attachment' => [$reference]]))->handle();
    expect(Storage::get(FileUploadPathService::getFileUploadPath($form->id, $reference)))->toBe($contents)
        ->and($form->workspace->fresh()->storage_used_bytes)->toBe($size);
})->with('scoped known text uploads')->with([false, true]);

it('keeps known-text compatibility bounded during ingress and adoption', function (string $allowed, string $extension, string $contents, bool $ingress) {
    $form = scopedUploadForm(field: ['allowed_file_types' => $allowed]);
    if ($ingress) {
        $this->post('/forms/' . $form->slug . '/upload-file', [
            'field_id' => 'attachment', 'file' => UploadedFile::fake()->createWithContent('notes.' . $extension, $contents),
        ])->assertUnprocessable()->assertJsonValidationErrors('file');
    } else {
        $uuid = (string) Str::uuid();
        Storage::put('tmp/' . $uuid, $contents);
        $payload = ['attachment' => [scopedFileReference(['uuid' => $uuid], 'notes', $extension)]];
        $this->postJson('/forms/' . $form->slug . '/answer', $payload + ['expected_form_revision' => $form->definition_revision])
            ->assertUnprocessable()->assertJsonValidationErrors('attachment.0');
        expect(fn () => (new StoreFormSubmissionJob($form, $payload))->handle())->toThrow(ValidationException::class);
        expect(Storage::exists('tmp/' . $uuid))->toBeTrue();
    }
    expect(Storage::allFiles('forms'))->toBeEmpty();
})->with('scoped text format impostors')->with([false, true]);

it('resolves conditional field visibility and disabled state from submitted answers', function () {
    $form = scopedUploadForm(field: [
        'hidden' => true,
        'disabled' => true,
        'logic' => [
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'permission',
                    'value' => [
                        'operator' => 'equals',
                        'property_meta' => ['id' => 'permission', 'type' => 'text'],
                        'value' => 'yes',
                    ],
                ]],
            ],
            'actions' => ['show-block', 'enable-block'],
        ],
    ]);
    $form->update(['properties' => [
        ...$form->properties, ['id' => 'permission', 'type' => 'text', 'name' => 'Permission'],
    ]]);
    $endpoint = '/forms/' . $form->slug . '/upload-file';
    $this->post($endpoint, [
        'field_id' => 'attachment', 'file' => scopedPdf(100),
        'answers' => json_encode(['permission' => 'no']),
    ])->assertUnprocessable()->assertJsonValidationErrors('field_id');
    $this->post($endpoint, [
        'field_id' => 'attachment', 'file' => scopedPdf(6_000_000),
        'answers' => json_encode(['permission' => 'yes']),
    ])->assertCreated();
    $this->post($endpoint, [
        'field_id' => 'attachment', 'file' => scopedPdf(100), 'answers' => '{broken JSON',
    ])->assertUnprocessable()->assertJsonValidationErrors('answers');
});

it('rejects malformed file references even after the form has a permanent upload directory', function () {
    $form = scopedUploadForm();
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, 'existing.pdf'), '%PDF-1.4');
    $this->postJson('/forms/' . $form->slug . '/answer', [
        'attachment' => ['not-a-file-reference'], 'expected_form_revision' => $form->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors('attachment.0');
});

it('validates actual temporary bytes even when their reference looks like a saved URL', function (string $violation) {
    $form = scopedUploadForm(field: ['max_file_size' => 1]);
    $contents = $violation === 'size'
        ? str_pad("%PDF-1.4\n", 2_000_000, 'x')
        : UploadedFile::fake()->image('picture.png')->get();
    $upload = $this->post('/upload-file', [
        'file' => UploadedFile::fake()->createWithContent('document.bin', $contents),
    ])->assertCreated()->json();
    $payload = ['attachment' => ['https://example.invalid/' . scopedFileReference($upload)]];

    $this->postJson('/forms/' . $form->slug . '/answer', $payload + ['expected_form_revision' => $form->definition_revision])
        ->assertUnprocessable()->assertJsonValidationErrors('attachment.0');
    expect(fn () => (new StoreFormSubmissionJob($form, $payload))->handle())->toThrow(ValidationException::class);
    expect(Storage::exists($upload['key']))->toBeTrue()
        ->and($form->submissions()->count())->toBe(0);
})->with(['size', 'type']);

it('accepts ambiguous CSV and TSV text without accepting binary or active-content impostors', function (string $extension, string $contents) {
    $form = scopedUploadForm(field: ['allowed_file_types' => $extension]);
    $endpoint = '/forms/' . $form->slug . '/upload-file';
    $upload = $this->post($endpoint, [
        'field_id' => 'attachment',
        'file' => UploadedFile::fake()->createWithContent('table.' . $extension, $contents),
    ])->assertCreated()->json();
    $reference = scopedFileReference($upload, 'table', $extension);
    (new StoreFormSubmissionJob($form, ['attachment' => [$reference]]))->handle();
    expect(Storage::get(FileUploadPathService::getFileUploadPath($form->id, $reference)))->toBe($contents);

    foreach (['%PDF-1.4', '<html><script>alert(1)</script></html>', UploadedFile::fake()->image('image.png')->get()] as $impostor) {
        $this->post($endpoint, [
            'field_id' => 'attachment',
            'file' => UploadedFile::fake()->createWithContent('table.' . $extension, $impostor),
        ])->assertUnprocessable()->assertJsonValidationErrors('file');
    }
})->with([['csv', "Name\nAva\nBo\n"], ['tsv', "Name\tCity\nAva\tHaifa\n"]]);

it('uses authoritative computed values for upload visibility and disabled state', function () {
    config(['formy.computed_fields' => true]);
    $form = scopedUploadForm(field: [
        'hidden' => true,
        'disabled' => true,
        'logic' => [
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'calculated',
                    'value' => [
                        'operator' => 'equals',
                        'property_meta' => ['id' => 'calculated', 'type' => 'computed'],
                        'value' => 1,
                    ],
                ]],
            ],
            'actions' => ['show-block', 'enable-block'],
        ],
    ]);
    $properties = [...$form->properties, ['id' => 'calculated', 'name' => 'Calculated', 'type' => 'computed', 'formula' => '0']];
    $form->update(['properties' => $properties]);
    $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment', 'answers' => ['calculated' => 1], 'file' => scopedPdf(6_000_000),
    ])->assertUnprocessable()->assertJsonValidationErrors('field_id');

    $properties[1]['formula'] = '1';
    $form->update(['properties' => $properties]);
    $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment', 'answers' => ['calculated' => 0], 'file' => scopedPdf(6_000_000),
    ])->assertCreated();
});

describe('authorized owner-edit ingestion', function () {
    it('replaces files on private and closed submissions without opening the respondent route', function (string $visibility, bool $hidden) {
        $form = scopedUploadForm(field: ['hidden' => $hidden], attributes: ['visibility' => $visibility, 'password' => 'protected']);
        $submission = $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
        $this->actingAsUser(User::findOrFail($form->creator_id));
        $this->post('/forms/' . $form->slug . '/upload-file', [
            'field_id' => 'attachment', 'file' => scopedPdf(100),
        ])->assertForbidden();

        $endpoint = '/open/forms/' . $form->slug . '/submissions/' . $submission->id;
        $upload = $this->post($endpoint . '/upload-file', [
            'field_id' => 'attachment', 'file' => scopedPdf(6_000_000),
        ])->assertCreated()->json();
        $this->putJson($endpoint, [
            'attachment' => [scopedFileReference($upload)],
            'expected_form_revision' => $form->definition_revision,
            'expected_submission_revision' => $submission->submission_revision,
        ])->assertOk();
        expect($submission->fresh()->data['attachment'])->toBe([scopedFileReference($upload)])
            ->and($form->workspace->fresh()->storage_used_bytes)->toBe(6_000_000);
    })->with(['private', 'closed'])->with([false, true]);

    it('denies guest foreign and readonly actors even for small replacements', function (string $actor, int $status) {
        $form = scopedUploadForm(attributes: ['visibility' => 'private']);
        $submission = $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
        if ($actor !== 'guest') {
            $user = $this->createUser();
            if ($actor === 'readonly') {
                $form->workspace->users()->attach($user, ['role' => 'readonly']);
            }
            $this->actingAsUser($user);
        }
        $endpoint = '/open/forms/' . $form->slug . '/submissions/' . $submission->id;
        $this->post($endpoint . '/upload-file', [
            'field_id' => 'attachment', 'file' => scopedPdf(100),
        ])->assertStatus($status);
        $this->postJson($endpoint . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf', 'file_size' => 100,
        ])->assertStatus($status);
        expect(Storage::allFiles('tmp'))->toBeEmpty();
    })->with([['guest', 401], ['foreign', 403], ['readonly', 403]]);

    it('requires the existing submission to belong to the route form', function (string $invalid) {
        $form = scopedUploadForm();
        $this->actingAsUser(User::findOrFail($form->creator_id));
        $foreign = scopedUploadForm()->submissions()->create(['data' => []]);
        $id = match ($invalid) {
            'foreign' => $foreign->id,
            'missing' => 999999,
            'malformed' => 'not-an-id',
        };
        $this->post('/open/forms/' . $form->slug . '/submissions/' . $id . '/upload-file', [
            'field_id' => 'attachment', 'file' => scopedPdf(100),
        ])->assertNotFound();
    })->with(['foreign', 'missing', 'malformed']);

    it('does not let body metadata select owner-edit authorization', function () {
        $form = scopedUploadForm();
        $submission = $form->submissions()->create(['data' => []]);
        $this->post('/forms/' . $form->slug . '/upload-file', [
            'field_id' => 'attachment', 'file' => scopedPdf(100), 'submission_id' => $submission->id,
        ])->assertUnprocessable()->assertJsonValidationErrors('submission_id');
    });

    it('preserves field restrictions quotas and signing locks for owner replacements', function (string $boundary, int $status) {
        $form = scopedUploadForm(field: ['max_file_size' => 1], attributes: ['visibility' => 'private']);
        $submission = $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
        $this->actingAsUser(User::findOrFail($form->creator_id));
        if ($boundary === 'locked') {
            $submission->update(['routing_status' => FormSubmission::ROUTING_IN_PROGRESS]);
        }
        if ($boundary === 'quota') {
            $form->workspace->forceFill(['storage_used_bytes' => $form->workspace->max_storage_bytes])->saveQuietly();
        }
        if ($boundary === 'disabled') {
            $form->update(['properties' => [array_merge($form->properties[0], ['disabled' => true])]]);
        }
        $file = match ($boundary) {
            'size' => scopedPdf(1_000_001),
            'type' => UploadedFile::fake()->image('picture.png'),
            default => scopedPdf(100),
        };
        $this->post('/open/forms/' . $form->slug . '/submissions/' . $submission->id . '/upload-file', [
            'field_id' => 'attachment', 'file' => $file,
        ])->assertStatus($status);
        expect(Storage::allFiles('tmp'))->toBeEmpty();
    })->with([['size', 422], ['type', 422], ['disabled', 422], ['quota', 403], ['locked', 423]]);

    it('keeps the plan details when a member replacing a file runs out of storage', function () {
        $form = scopedUploadForm(attributes: ['visibility' => 'private']);
        $submission = $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
        $this->actingAsUser(User::findOrFail($form->creator_id));
        $form->workspace->forceFill(['storage_used_bytes' => $form->workspace->max_storage_bytes])->saveQuietly();

        $this->post('/open/forms/' . $form->slug . '/submissions/' . $submission->id . '/upload-file', [
            'field_id' => 'attachment', 'file' => scopedPdf(100),
        ])->assertForbidden()
            ->assertJsonPath('type', 'plan_limit')
            ->assertJsonPath('code', 'workspace_storage')
            ->assertJsonPath('limit', $form->workspace->max_storage_bytes)
            ->assertJsonPath('target_plan', 'pro');
    });

    it('does not expand the existing API-token submission-edit allowlist', function () {
        $form = scopedUploadForm();
        $submission = $form->submissions()->create(['data' => []]);
        \Laravel\Sanctum\Sanctum::actingAs(User::findOrFail($form->creator_id), ['forms-write']);
        $this->post('/open/forms/' . $form->slug . '/submissions/' . $submission->id . '/upload-file', [
            'field_id' => 'attachment', 'file' => scopedPdf(100),
        ])->assertNotFound();
    });
});

it('enforces storage budget before ingesting contextual bytes', function () {
    $form = scopedUploadForm();
    $form->workspace->forceFill(['storage_used_bytes' => $form->workspace->max_storage_bytes - 2_000_000])->saveQuietly();
    assertRespondentStorageRefusal($this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment',
        'file' => scopedPdf(2_000_001),
    ]), 'messages.public_form.upload_unavailable');
    expect(Storage::allFiles('tmp'))->toBeEmpty();
});

it('does not adopt a contextual upload into another form field workspace or asset', function (string $destination) {
    $form = scopedUploadForm(field: ['allowed_file_types' => 'png']);
    $upload = $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment',
        'file' => UploadedFile::fake()->image('picture.png'),
    ])->assertCreated()->json();
    $reference = scopedFileReference($upload, 'picture', 'png');

    if ($destination === 'asset') {
        $this->postJson('/open/forms/assets/upload', ['url' => $reference])
            ->assertUnprocessable()->assertJsonValidationErrors('url');
    } else {
        $target = $form;
        $fieldId = 'attachment';
        if ($destination === 'form') {
            $target = scopedUploadForm(field: ['allowed_file_types' => 'png']);
        } elseif ($destination === 'workspace') {
            $target->update(['workspace_id' => scopedUploadForm()->workspace_id]);
        } else {
            $fieldId = 'other';
            $target->update(['properties' => [
                ...$target->properties,
                ['id' => $fieldId, 'name' => 'Other', 'type' => 'files'],
            ]]);
        }
        $this->postJson('/forms/' . $target->slug . '/answer', [$fieldId => [$reference], 'expected_form_revision' => $target->definition_revision])
            ->assertUnprocessable()->assertJsonValidationErrors($fieldId . '.0');
    }
    expect(Storage::exists($upload['key']))->toBeTrue();
})->with(['form', 'field', 'workspace', 'asset']);

it('revalidates field size and actual type during adoption including legacy temp uploads', function (bool $legacy) {
    $form = scopedUploadForm();
    $uuid = (string) Str::uuid();
    $path = FileUploadPathService::getTmpFileUploadPath($uuid, $legacy ? null : $form, $legacy ? null : 'attachment');
    Storage::put($path, str_pad("%PDF-1.4\n", 6_000_000, 'x'));
    if (!$legacy) {
        $form->update(['properties' => [array_merge($form->properties[0], ['max_file_size' => 5])]]);
    }
    $this->postJson('/forms/' . $form->slug . '/answer', [
        'attachment' => [scopedFileReference(['uuid' => $uuid])], 'expected_form_revision' => $form->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors('attachment.0');

    Storage::put($path, '<html>not a PDF</html>');
    $this->postJson('/forms/' . $form->slug . '/answer', [
        'attachment' => [scopedFileReference(['uuid' => $uuid])], 'expected_form_revision' => $form->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors('attachment.0');
})->with([false, true]);

it('pins real unbound submission and public asset adoption at the exact five-million-byte boundary', function (int $bytes, bool $accepted) {
    $form = scopedUploadForm();
    $uuid = (string) Str::uuid();
    Storage::put('tmp/' . $uuid, str_pad("%PDF-1.4\n", $bytes, 'x'));
    expect(StorageFile::forField($form, $form->properties[0])->passes('attachment.0', scopedFileReference(['uuid' => $uuid])))
        ->toBe($accepted);

    $png = UploadedFile::fake()->image('picture.png')->get();
    Storage::put('tmp/' . $uuid, str_pad($png, $bytes, "\0"));
    $this->postJson('/open/forms/assets/upload', [
        'url' => scopedFileReference(['uuid' => $uuid], 'picture', 'png'),
    ])->assertStatus($accepted ? 200 : 422);
})->with([[4_999_999, true], [5_000_000, true], [5_000_001, false]]);

it('keeps bundled transport ceilings above a real 100 MB file plus multipart framing', function () {
    $root = dirname(base_path());
    $required = 100_000_000 + 1_000_000;
    foreach (['docker-compose.yml', 'docker-compose.dev.yml'] as $file) {
        $contents = file_get_contents($root . '/' . $file);
        foreach (['PHP_UPLOAD_MAX_FILESIZE', 'PHP_POST_MAX_SIZE', 'NGINX_MAX_BODY_SIZE'] as $setting) {
            expect(preg_match('/' . $setting . '[=:]\s*"?(\d+)[mM]/', $contents, $match))->toBe(1);
            expect((int) $match[1] * 1024 * 1024)->toBeGreaterThan($required);
        }
    }
    $nginx = file_get_contents($root . '/docker/nginx.prod.conf');
    preg_match('/client_max_body_size\s+(\d+)m;/', $nginx, $match);
    expect((int) $match[1] * 1024 * 1024)->toBeGreaterThan($required);
    $entrypoint = file_get_contents($root . '/docker/php-fpm-entrypoint');
    foreach (['upload_max_filesize', 'post_max_size'] as $setting) {
        preg_match('/' . $setting . ' = (\d+)M/', $entrypoint, $match);
        expect((int) $match[1] * 1024 * 1024)->toBeGreaterThan($required);
    }
});

it('rechecks storage at submission and in the queued adoption job', function () {
    $form = scopedUploadForm();
    $upload = $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment', 'file' => scopedPdf(6_000_000),
    ])->assertCreated()->json();
    $payload = ['attachment' => [scopedFileReference($upload)]];
    $form->workspace->forceFill(['storage_used_bytes' => $form->workspace->max_storage_bytes])->saveQuietly();

    assertRespondentStorageRefusal(
        $this->postJson('/forms/' . $form->slug . '/answer', $payload + ['expected_form_revision' => $form->definition_revision]),
        'messages.public_form.storage_unavailable',
    );
    expect(fn () => (new StoreFormSubmissionJob($form, $payload))->handle())->toThrow(PlanLimitException::class);
    expect(Storage::exists($upload['key']))->toBeTrue()
        ->and($form->submissions()->count())->toBe(0);
});

it('rejects the combined storage cost of otherwise admissible files including partial drafts', function (bool $partial) {
    $fieldId = (string) Str::uuid();
    $otherFieldId = (string) Str::uuid();
    $form = scopedUploadForm('pro', ['id' => $fieldId], ['enable_partial_submissions' => true]);
    $form->update(['properties' => [
        ...$form->properties,
        ['id' => $otherFieldId, 'name' => 'Other attachment', 'type' => 'files', 'allowed_file_types' => 'pdf'],
    ]]);
    $initialUsage = $form->workspace->max_storage_bytes - 10_000_000;
    $form->workspace->forceFill(['storage_used_bytes' => $initialUsage])->saveQuietly();
    $payload = ['is_partial' => $partial];
    $keys = [];
    foreach ([$fieldId, $otherFieldId] as $id) {
        $upload = $this->post('/forms/' . $form->slug . '/upload-file', [
            'field_id' => $id, 'file' => scopedPdf(6_000_000),
        ])->assertCreated()->json();
        $payload[$id] = [scopedFileReference($upload)];
        $keys[] = $upload['key'];
    }

    assertRespondentStorageRefusal(
        $this->postJson('/forms/' . $form->slug . '/answer', $payload + ['expected_form_revision' => $form->definition_revision]),
        'messages.public_form.storage_unavailable',
    );
    expect(fn () => (new StoreFormSubmissionJob($form, $payload))->handle())->toThrow(PlanLimitException::class);
    expect($form->workspace->fresh()->storage_used_bytes)->toBe($initialUsage)
        ->and($form->submissions()->count())->toBe(0);
    foreach ($keys as $key) {
        expect(Storage::exists($key))->toBeTrue();
    }
})->with([false, true]);

it('does not let queued jobs spend a stale copy of the same storage budget', function () {
    $form = scopedUploadForm();
    $initialUsage = $form->workspace->max_storage_bytes - 10_000_000;
    $form->workspace->forceFill(['storage_used_bytes' => $initialUsage])->saveQuietly();
    $jobs = [];
    foreach ([1, 2] as $number) {
        $upload = $this->post('/forms/' . $form->slug . '/upload-file', [
            'field_id' => 'attachment', 'file' => scopedPdf(6_000_000, 'document' . $number . '.pdf'),
        ])->assertCreated()->json();
        $jobs[] = new StoreFormSubmissionJob($form->fresh()->load('workspace'), [
            'attachment' => [scopedFileReference($upload, 'document' . $number)],
        ]);
    }
    $jobs[0]->handle();
    expect(fn () => $jobs[1]->handle())->toThrow(PlanLimitException::class);
    expect($form->workspace->fresh()->storage_used_bytes)->toBe($initialUsage + 6_000_000)
        ->and($form->submissions()->count())->toBe(1);
});

it('preflights reloaded field rules before moving any files in a queued batch', function () {
    $form = scopedUploadForm(field: ['allowed_file_types' => 'png,pdf', 'multiple' => true]);
    $png = UploadedFile::fake()->image('picture.png');
    $pngSize = $png->getSize();
    $imageUpload = $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment', 'file' => $png,
    ])->assertCreated()->json();
    $pdfUpload = $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => 'attachment', 'file' => scopedPdf(100),
    ])->assertCreated()->json();
    $payload = ['attachment' => [
        scopedFileReference($imageUpload, 'picture', 'png'), scopedFileReference($pdfUpload),
    ]];
    $queued = serialize(new StoreFormSubmissionJob($form, $payload));
    $originalProperties = $form->properties;
    $form->update(['properties' => [array_merge($originalProperties[0], ['allowed_file_types' => 'png'])]]);

    expect(fn () => unserialize($queued)->handle())->toThrow(\App\Exceptions\FormRevisionException::class);
    expect(fn () => (new StoreFormSubmissionJob($form, $payload))->handle())->toThrow(ValidationException::class);
    expect(Storage::exists($imageUpload['key']))->toBeTrue()
        ->and(Storage::exists($pdfUpload['key']))->toBeTrue()
        ->and(Storage::allFiles(FileUploadPathService::getFileUploadPath($form->id)))->toBeEmpty()
        ->and($form->workspace->fresh()->storage_used_bytes)->toBe(0)
        ->and($form->submissions()->count())->toBe(0);

    $form->update(['properties' => $originalProperties]);
    expect(fn () => unserialize($queued)->handle())->toThrow(\App\Exceptions\FormRevisionException::class);
    (new StoreFormSubmissionJob($form, $payload))->handle();
    expect($form->submissions()->firstOrFail()->data['attachment'])->toBe($payload['attachment'])
        ->and($form->workspace->fresh()->storage_used_bytes)->toBe($pngSize + 100);
});

it('validates and meters file adoption for partial submissions without requiring unfinished answers', function () {
    $fieldId = (string) Str::uuid();
    $unfinishedFieldId = (string) Str::uuid();
    $form = scopedUploadForm('pro', ['id' => $fieldId], ['enable_partial_submissions' => true]);
    $form->update(['properties' => [
        ...$form->properties,
        ['id' => $unfinishedFieldId, 'name' => 'Unfinished', 'type' => 'text', 'required' => true],
    ]]);
    $upload = $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => $fieldId, 'file' => scopedPdf(6_000_000),
    ])->assertCreated()->json();

    $partial = $this->postJson('/forms/' . $form->slug . '/answer', [
        'is_partial' => true, $fieldId => [scopedFileReference($upload)], 'expected_form_revision' => $form->definition_revision,
    ])->assertOk()->json();
    expect($form->submissions()->firstOrFail()->status)->toBe(FormSubmission::STATUS_PARTIAL)
        ->and($form->workspace->fresh()->storage_used_bytes)->toBe(6_000_000);

    $form->workspace->forceFill(['storage_used_bytes' => $form->workspace->max_storage_bytes])->saveQuietly();
    $this->postJson('/forms/' . $form->slug . '/answer', [
        'submission_hash' => $partial['submission_hash'],
        'expected_submission_revision' => $partial['submission_revision'],
        $fieldId => [scopedFileReference($upload)],
        $unfinishedFieldId => 'Completed',
        'expected_form_revision' => $form->definition_revision,
    ])->assertOk();
    Queue::assertNotPushed(StoreFormSubmissionJob::class);
    expect($form->submissions()->firstOrFail()->status)->toBe(FormSubmission::STATUS_COMPLETED)
        ->and($form->submissions()->firstOrFail()->data[$fieldId])->toBe([scopedFileReference($upload)])
        ->and($form->workspace->fresh()->storage_used_bytes)->toBe($form->workspace->max_storage_bytes)
        ->and(Storage::size(FileUploadPathService::getFileUploadPath($form->id, scopedFileReference($upload))))->toBe(6_000_000);

    $bad = (string) Str::uuid();
    Storage::put('tmp/' . $bad, '<html>not a PDF</html>');
    $this->postJson('/forms/' . $form->slug . '/answer', [
        'is_partial' => true, $fieldId => [scopedFileReference(['uuid' => $bad])], 'expected_form_revision' => $form->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors($fieldId . '.0');
});

it('preserves scalar partial references and saved URLs while rejecting raw and foreign file payloads', function () {
    $fieldId = (string) Str::uuid();
    $form = scopedUploadForm('pro', ['id' => $fieldId], ['enable_partial_submissions' => true]);
    $upload = $this->post('/forms/' . $form->slug . '/upload-file', [
        'field_id' => $fieldId, 'file' => scopedPdf(6_000_000),
    ])->assertCreated()->json();
    $reference = scopedFileReference($upload);
    $partial = $this->postJson('/forms/' . $form->slug . '/answer', [
        'is_partial' => true, $fieldId => $reference, 'expected_form_revision' => $form->definition_revision,
    ])->assertOk()->json();
    $savedUrl = URL::temporaryPublicSignedRoute('open.forms.submissions.file', now()->addMinutes(10), [
        $form->id, FilenameUrlEncoder::encode($reference),
    ]);
    foreach ([$reference, $savedUrl] as $savedValue) {
        $partial = $this->postJson('/forms/' . $form->slug . '/answer', [
            'is_partial' => true, 'submission_hash' => $partial['submission_hash'], $fieldId => $savedValue, 'expected_form_revision' => $form->definition_revision,
            'expected_submission_revision' => $partial['submission_revision'],
        ])->assertOk()->json();
        expect($form->submissions()->firstOrFail()->data[$fieldId])->toBe([$reference])
            ->and($form->workspace->fresh()->storage_used_bytes)->toBe(6_000_000);
    }
    foreach (['data:image/png;base64,invalid', ['name' => 'raw.pdf', 'size' => 100]] as $invalid) {
        $this->postJson('/forms/' . $form->slug . '/answer', [
            'is_partial' => true, $fieldId => $invalid, 'expected_form_revision' => $form->definition_revision,
        ])->assertUnprocessable();
    }
    $foreign = scopedUploadForm('pro', ['id' => $fieldId], ['enable_partial_submissions' => true]);
    $this->postJson('/forms/' . $foreign->slug . '/answer', [
        'is_partial' => true, $fieldId => $reference, 'expected_form_revision' => $foreign->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors($fieldId . '.0');
    expect(Storage::size(FileUploadPathService::getFileUploadPath($form->id, $reference)))->toBe(6_000_000);
});

describe('direct S3 form uploads', function () {
    beforeEach(function () {
        config([
            'filesystems.default' => 's3',
            'filesystems.disks.s3.bucket' => 'uploads-test',
            'filesystems.disks.s3.region' => 'us-east-1',
            'filesystems.disks.s3.endpoint' => null,
            'filesystems.disks.s3.use_post_uploads' => null,
        ]);
        Storage::fake('s3');
        $client = new S3Client([
            'version' => 'latest', 'region' => 'us-east-1',
            'credentials' => ['key' => 'testing-key', 'secret' => 'testing-secret'],
        ]);
        $controller = Mockery::mock(SignedStorageUrlController::class)->makePartial()->shouldAllowMockingProtectedMethods();
        $controller->shouldReceive('storageClient')->andReturn($client);
        $this->app->instance(SignedStorageUrlController::class, $controller);
    });

    it('denies signing without the shared file-upload entitlement', function (bool $owner) {
        $form = scopedUploadForm('free');
        $endpoint = '/forms/' . $form->slug;
        if ($owner) {
            $form->update(['visibility' => 'private']);
            $submission = $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
            $this->actingAsUser(User::findOrFail($form->creator_id));
            $endpoint = '/open/forms/' . $form->slug . '/submissions/' . $submission->id;
        }
        $this->postJson($endpoint . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf', 'file_size' => 100,
        ])->assertUnprocessable();
    })->with([false, true]);

    it('signs and completes a direct upload on Free for an owner holding the file_upload flag', function () {
        config(['feature-flags.enabled' => true]);
        $form = scopedUploadForm('free');
        $owner = User::findOrFail($form->creator_id);
        $sign = fn () => $this->postJson('/forms/' . $form->slug . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf', 'file_size' => 100,
        ]);
        $sign()->assertUnprocessable();

        FeatureFlags::set($owner, 'file_upload', true);
        FeatureFlags::invalidate($owner->fresh());

        $issued = $sign()->assertCreated()->json();
        Storage::put($issued['key'], str_pad("%PDF-1.4\n", 100, 'x'));
        $approved = $this->postJson('/forms/' . $form->slug . '/uploads/complete', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf',
            'uuid' => $issued['uuid'], 'upload_token' => $issued['upload_token'],
        ])->assertCreated()->json();
        $reference = scopedFileReference($approved);
        (new StoreFormSubmissionJob($form->fresh(), ['attachment' => [$reference]]))->handle();
        expect(Storage::exists(FileUploadPathService::getFileUploadPath($form->id, $reference)))->toBeTrue();

        // A grant revoked between signing and completion refuses the upload,
        // exactly as a downgrade does.
        $pending = $sign()->assertCreated()->json();
        Storage::put($pending['key'], str_pad("%PDF-1.4\n", 100, 'x'));
        FeatureFlags::set($owner->fresh(), 'file_upload', false);
        FeatureFlags::invalidate($owner->fresh());
        $this->postJson('/forms/' . $form->slug . '/uploads/complete', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf',
            'uuid' => $pending['uuid'], 'upload_token' => $pending['upload_token'],
        ])->assertUnprocessable();
    });

    it('rechecks the shared file-upload entitlement at completion', function (bool $owner) {
        $form = scopedUploadForm('pro');
        $endpoint = '/forms/' . $form->slug;
        if ($owner) {
            $form->update(['visibility' => 'private']);
            $submission = $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
            $this->actingAsUser(User::findOrFail($form->creator_id));
            $endpoint = '/open/forms/' . $form->slug . '/submissions/' . $submission->id;
        }
        $issued = $this->postJson($endpoint . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf', 'file_size' => 100,
        ])->assertCreated()->json();
        Storage::put($issued['key'], str_pad("%PDF-1.4\n", 100, 'x'));
        config(['plans.tiers.pro.features.file_upload' => false]);
        expect($form->hasFeature('file_upload'))->toBeFalse();
        $this->postJson($endpoint . '/uploads/complete', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf',
            'uuid' => $issued['uuid'], 'upload_token' => $issued['upload_token'],
        ])->assertUnprocessable();
        expect(Storage::allFiles('forms'))->toBeEmpty();
    })->with([false, true]);

    it('accepts known-text byte fixtures through actual-byte S3 completion and adoption', function (string $extension, string $contents, int $size) {
        $form = scopedUploadForm(field: ['allowed_file_types' => $extension]);
        $issued = $this->postJson('/forms/' . $form->slug . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'notes.' . $extension, 'file_size' => $size,
        ])->assertCreated()->json();
        Storage::put($issued['key'], $contents);
        expect(Storage::size($issued['key']))->toBe($size);
        $approved = $this->postJson('/forms/' . $form->slug . '/uploads/complete', [
            'field_id' => 'attachment', 'file_name' => 'notes.' . $extension,
            'uuid' => $issued['uuid'], 'upload_token' => $issued['upload_token'],
        ])->assertCreated()->json();
        $reference = scopedFileReference($approved, 'notes', $extension);
        (new StoreFormSubmissionJob($form, ['attachment' => [$reference]]))->handle();
        expect(Storage::get(FileUploadPathService::getFileUploadPath($form->id, $reference)))->toBe($contents);
    })->with('scoped known text uploads');

    it('keeps known-text compatibility bounded at actual-byte S3 completion', function (string $allowed, string $extension, string $contents) {
        $form = scopedUploadForm(field: ['allowed_file_types' => $allowed]);
        $issued = $this->postJson('/forms/' . $form->slug . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'notes.' . $extension, 'file_size' => strlen($contents),
        ])->assertCreated()->json();
        Storage::put($issued['key'], $contents);
        $this->postJson('/forms/' . $form->slug . '/uploads/complete', [
            'field_id' => 'attachment', 'file_name' => 'notes.' . $extension,
            'uuid' => $issued['uuid'], 'upload_token' => $issued['upload_token'],
        ])->assertUnprocessable()->assertJsonValidationErrors('file');
        expect(Storage::exists($issued['key']))->toBeFalse()
            ->and(Storage::allFiles('forms'))->toBeEmpty();
    })->with('scoped text format impostors');

    it('rechecks upload entitlement when completing directly through the service', function () {
        $form = scopedUploadForm('pro');
        $issued = $this->postJson('/forms/' . $form->slug . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf', 'file_size' => 100,
        ])->assertCreated()->json();
        Storage::put($issued['key'], str_pad("%PDF-1.4\n", 100, 'x'));
        config(['plans.tiers.pro.features.file_upload' => false]);
        expect(fn () => app(TemporaryUploadService::class)->complete(
            $form,
            $form->properties[0],
            $issued['uuid'],
            'document.pdf',
            $issued['upload_token'],
        ))->toThrow(ValidationException::class);
        expect(Storage::exists($issued['key']))->toBeFalse()
            ->and(Storage::allFiles('forms'))->toBeEmpty();
    });

    it('binds the policy and completion to exact bytes key bucket and original context', function () {
        $form = scopedUploadForm('enterprise');
        $issued = $this->postJson('/forms/' . $form->slug . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf',
            'file_size' => 100_000_000, 'content_type' => 'application/pdf',
        ])->assertCreated()->json();
        $policy = json_decode(base64_decode($issued['inputs']['Policy']), true);
        expect($policy['conditions'])
            ->toContain(['content-length-range', 100_000_000, 100_000_000])
            ->toContain(['bucket' => 'uploads-test'])
            ->toContain(['key' => $issued['key']]);
        expect($issued['key'])->toBe(FileUploadPathService::getPendingFileUploadPath($issued['uuid'], $form, 'attachment'));

        Storage::put($issued['key'], str_pad("%PDF-1.4\n", 100_000_000, 'x'));
        $this->postJson('/forms/' . $form->slug . '/answer', [
            'attachment' => [scopedFileReference($issued)], 'expected_form_revision' => $form->definition_revision,
        ])->assertUnprocessable()->assertJsonValidationErrors('attachment.0');

        $approved = $this->postJson('/forms/' . $form->slug . '/uploads/complete', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf',
            'uuid' => $issued['uuid'], 'upload_token' => $issued['upload_token'],
        ])->assertCreated()->json();
        expect($approved['uuid'])->not->toBe($issued['uuid'])
            ->and(Storage::size($approved['key']))->toBe(100_000_000)
            ->and(Storage::exists($issued['key']))->toBeFalse();

        // Replaying the direct upload cannot overwrite the inspected reference.
        Storage::put($issued['key'], 'changed pending contents');
        (new StoreFormSubmissionJob($form, ['attachment' => [scopedFileReference($approved)]]))->handle();
        expect($form->workspace->fresh()->storage_used_bytes)->toBe(100_000_000)
            ->and(Storage::size(FileUploadPathService::getFileUploadPath($form->id, scopedFileReference($approved))))->toBe(100_000_000);
    });

    it('pins owner completion to its authorized submission and still supports private-form replacement', function () {
        $form = scopedUploadForm();
        $submission = $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
        $otherSubmission = $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
        $this->actingAsUser(User::findOrFail($form->creator_id));
        $endpoint = '/open/forms/' . $form->slug . '/submissions/' . $submission->id;
        $issued = $this->postJson($endpoint . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf', 'file_size' => 6_000_000,
        ])->assertCreated()->json();
        Storage::put($issued['key'], str_pad("%PDF-1.4\n", 6_000_000, 'x'));
        $payload = [
            'field_id' => 'attachment', 'file_name' => 'document.pdf',
            'uuid' => $issued['uuid'], 'upload_token' => $issued['upload_token'],
        ];
        $this->postJson('/forms/' . $form->slug . '/uploads/complete', $payload)->assertUnprocessable();
        $this->postJson('/open/forms/' . $form->slug . '/submissions/' . $otherSubmission->id . '/uploads/complete', $payload)
            ->assertUnprocessable();
        $form->update(['visibility' => 'private', 'password' => 'protected']);
        $approved = $this->postJson($endpoint . '/uploads/complete', $payload)->assertCreated()->json();
        $this->putJson($endpoint, [
            'attachment' => [scopedFileReference($approved)],
            'expected_form_revision' => $form->definition_revision,
            'expected_submission_revision' => $submission->submission_revision,
        ])->assertOk();
        expect($submission->fresh()->data['attachment'])->toBe([scopedFileReference($approved)])
            ->and($form->workspace->fresh()->storage_used_bytes)->toBe(6_000_000);
    });

    it('accepts actual CSV and TSV text through completion as well as API ingress', function (string $extension, string $contents) {
        $form = scopedUploadForm(field: ['allowed_file_types' => $extension]);
        $issued = $this->postJson('/forms/' . $form->slug . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'table.' . $extension, 'file_size' => strlen($contents),
        ])->assertCreated()->json();
        Storage::put($issued['key'], $contents);
        $approved = $this->postJson('/forms/' . $form->slug . '/uploads/complete', [
            'field_id' => 'attachment', 'file_name' => 'table.' . $extension,
            'uuid' => $issued['uuid'], 'upload_token' => $issued['upload_token'],
        ])->assertCreated()->json();
        expect(Storage::get($approved['key']))->toBe($contents);
    })->with([['csv', "Name\nAva\nBo\n"], ['tsv', "Name\tCity\nAva\tHaifa\n"]]);

    it('rechecks authoritative computed visibility at signing and completion', function () {
        config(['formy.computed_fields' => true]);
        $form = scopedUploadForm(field: [
            'hidden' => true,
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [[
                        'identifier' => 'calculated',
                        'value' => [
                            'operator' => 'equals',
                            'property_meta' => ['id' => 'calculated', 'type' => 'computed'],
                            'value' => 1,
                        ],
                    ]],
                ],
                'actions' => ['show-block'],
            ],
        ]);
        $properties = [...$form->properties, ['id' => 'calculated', 'name' => 'Calculated', 'type' => 'computed', 'formula' => '0']];
        $form->update(['properties' => $properties]);
        $signingPayload = [
            'field_id' => 'attachment', 'file_name' => 'document.pdf', 'file_size' => 100,
            'answers' => ['calculated' => 1],
        ];
        $this->postJson('/forms/' . $form->slug . '/signed-storage-url', $signingPayload)
            ->assertUnprocessable()->assertJsonValidationErrors('field_id');
        $properties[1]['formula'] = '1';
        $form->update(['properties' => $properties]);
        $issued = $this->postJson('/forms/' . $form->slug . '/signed-storage-url', $signingPayload)->assertCreated()->json();
        Storage::put($issued['key'], str_pad("%PDF-1.4\n", 100, 'x'));
        $properties[1]['formula'] = '0';
        $form->update(['properties' => $properties]);
        $this->postJson('/forms/' . $form->slug . '/uploads/complete', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf',
            'uuid' => $issued['uuid'], 'upload_token' => $issued['upload_token'], 'answers' => ['calculated' => 1],
        ])->assertUnprocessable()->assertJsonValidationErrors('field_id');
    });

    it('rechecks owner write permission at completion', function () {
        $form = scopedUploadForm(attributes: ['visibility' => 'private']);
        $submission = $form->submissions()->create(['data' => []]);
        $owner = User::findOrFail($form->creator_id);
        $this->actingAsUser($owner);
        $endpoint = '/open/forms/' . $form->slug . '/submissions/' . $submission->id;
        $issued = $this->postJson($endpoint . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf', 'file_size' => 100,
        ])->assertCreated()->json();
        Storage::put($issued['key'], str_pad("%PDF-1.4\n", 100, 'x'));
        $form->workspace->users()->updateExistingPivot($owner->id, ['role' => 'readonly']);
        $this->postJson($endpoint . '/uploads/complete', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf',
            'uuid' => $issued['uuid'], 'upload_token' => $issued['upload_token'],
        ])->assertForbidden();
        expect(Storage::exists($issued['key']))->toBeTrue()
            ->and(Storage::allFiles('forms'))->toBeEmpty();
    });

    it('rejects a tier-exceeding declaration without issuing a policy', function () {
        $form = scopedUploadForm('lite');
        $this->postJson('/forms/' . $form->slug . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf', 'file_size' => 10_000_001,
        ])->assertUnprocessable()->assertJsonValidationErrors('file');
    });

    it('rejects inaccessible or invalid form context before issuing a policy', function (string $invalid, int $status) {
        $form = scopedUploadForm();
        $payload = ['field_id' => 'attachment', 'file_name' => 'document.pdf', 'file_size' => 6_000_000];
        if ($invalid === 'missing') {
            unset($payload['field_id']);
        }
        if ($invalid === 'malformed') {
            $payload['field_id'] = ['attachment'];
        }
        if ($invalid === 'foreign') {
            $payload['field_id'] = 'another-field';
        }
        if ($invalid === 'workspace') {
            $payload['workspace_id'] = scopedUploadForm('enterprise')->workspace_id;
        }
        if ($invalid === 'private') {
            $form->update(['visibility' => 'private']);
        }
        if ($invalid === 'password') {
            $form->update(['password' => 'secret']);
        }
        if ($invalid === 'type') {
            $form->update(['properties' => [['id' => 'attachment', 'type' => 'text', 'name' => 'Text']]]);
        }

        $this->postJson('/forms/' . $form->slug . '/signed-storage-url', $payload)->assertStatus($status);
        expect(Storage::allFiles('tmp'))->toBeEmpty();
    })->with([
        ['missing', 422], ['malformed', 422], ['foreign', 422], ['workspace', 422],
        ['private', 403], ['password', 403], ['type', 422],
    ]);

    it('rejects storage overage before issuing a policy', function () {
        $form = scopedUploadForm();
        $form->workspace->forceFill(['storage_used_bytes' => $form->workspace->max_storage_bytes - 99])->saveQuietly();
        assertRespondentStorageRefusal($this->postJson('/forms/' . $form->slug . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf', 'file_size' => 100,
        ]), 'messages.public_form.upload_unavailable');
        expect(Storage::allFiles('tmp'))->toBeEmpty();
        // The owner hears that storage turned a respondent away.
        Mail::assertQueued(StorageBlockedMail::class, fn (StorageBlockedMail $mail) => $mail->hasTo(User::findOrFail($form->creator_id)->email));
    });

    it('refuses a direct upload that no longer fits when it completes, in neutral words for a respondent only', function (bool $owner) {
        $form = scopedUploadForm();
        $endpoint = '/forms/' . $form->slug;
        if ($owner) {
            $form->update(['visibility' => 'private']);
            $submission = $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
            $this->actingAsUser(User::findOrFail($form->creator_id));
            $endpoint = '/open/forms/' . $form->slug . '/submissions/' . $submission->id;
        }
        $issued = $this->postJson($endpoint . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf', 'file_size' => 100,
        ])->assertCreated()->json();
        Storage::put($issued['key'], str_pad("%PDF-1.4\n", 100, 'x'));
        $form->workspace->forceFill(['storage_used_bytes' => $form->workspace->max_storage_bytes])->saveQuietly();

        $response = $this->postJson($endpoint . '/uploads/complete', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf',
            'uuid' => $issued['uuid'], 'upload_token' => $issued['upload_token'],
        ]);

        if ($owner) {
            // A member replacing a file in a saved response is the owner's
            // side: the plan details stay for the upgrade dialog.
            $response->assertForbidden()
                ->assertJsonPath('code', 'workspace_storage')
                ->assertJsonPath('limit', $form->workspace->max_storage_bytes)
                ->assertJsonPath('target_plan', 'pro');
            Mail::assertNotQueued(StorageBlockedMail::class);
        } else {
            assertRespondentStorageRefusal($response, 'messages.public_form.upload_unavailable');
            Mail::assertQueued(StorageBlockedMail::class);
        }
        expect(Storage::exists($issued['key']))->toBeFalse()
            ->and(Storage::allFiles('forms'))->toBeEmpty();
    })->with(['respondent' => false, 'owner' => true]);

    it('rejects completion when actual size content key name token or context differ', function (string $mismatch) {
        $form = scopedUploadForm();
        $issued = $this->postJson('/forms/' . $form->slug . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf', 'file_size' => 100,
        ])->assertCreated()->json();
        Storage::put($issued['key'], match ($mismatch) {
            'size' => str_pad("%PDF-1.4\n", 101, 'x'),
            'content' => str_pad('<html>active</html>', 100, ' '),
            default => str_pad("%PDF-1.4\n", 100, 'x'),
        });
        $payload = [
            'field_id' => 'attachment', 'file_name' => 'document.pdf',
            'uuid' => $issued['uuid'], 'upload_token' => $issued['upload_token'],
        ];
        $target = $form;
        if ($mismatch === 'key') {
            $payload['uuid'] = (string) Str::uuid();
        }
        if ($mismatch === 'name') {
            $payload['file_name'] = 'other.pdf';
        }
        if ($mismatch === 'token') {
            $payload['upload_token'] = 'not-a-server-token';
        }
        if ($mismatch === 'missing-token') {
            unset($payload['upload_token']);
        }
        if ($mismatch === 'missing-object') {
            Storage::delete($issued['key']);
        }
        if ($mismatch === 'form') {
            $target = scopedUploadForm();
        }
        if ($mismatch === 'workspace') {
            $form->update(['workspace_id' => scopedUploadForm()->workspace_id]);
        }
        if ($mismatch === 'field') {
            $form->update(['properties' => [...$form->properties, ['id' => 'other', 'type' => 'files', 'name' => 'Other']]]);
            $payload['field_id'] = 'other';
        }
        if ($mismatch === 'expired') {
            $this->travel(6)->minutes();
        }

        $this->postJson('/forms/' . $target->slug . '/uploads/complete', $payload)->assertUnprocessable();
        expect($form->submissions()->count())->toBe(0);
        expect(Storage::allFiles('forms'))->toBeEmpty();
    })->with(['size', 'content', 'key', 'name', 'token', 'missing-token', 'missing-object', 'form', 'workspace', 'field', 'expired']);

    it('rechecks password visibility field rules and quota at completion', function (string $change, int $status) {
        $form = scopedUploadForm();
        $issued = $this->postJson('/forms/' . $form->slug . '/signed-storage-url', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf', 'file_size' => 6_000_000,
        ])->assertCreated()->json();
        Storage::put($issued['key'], str_pad("%PDF-1.4\n", 6_000_000, 'x'));
        match ($change) {
            'password' => $form->update(['password' => 'now-protected']),
            'private' => $form->update(['visibility' => 'private']),
            'field-size' => $form->update(['properties' => [array_merge($form->properties[0], ['max_file_size' => 5])]]),
            'field-type' => $form->update(['properties' => [array_merge($form->properties[0], ['allowed_file_types' => 'png'])]]),
            'quota' => $form->workspace->forceFill(['storage_used_bytes' => $form->workspace->max_storage_bytes])->saveQuietly(),
        };

        $this->postJson('/forms/' . $form->slug . '/uploads/complete', [
            'field_id' => 'attachment', 'file_name' => 'document.pdf',
            'uuid' => $issued['uuid'], 'upload_token' => $issued['upload_token'],
        ])->assertStatus($status);
    })->with([['password', 403], ['private', 403], ['field-size', 422], ['field-type', 422], ['quota', 403]]);

    it('keeps unbound signing completion and asset adoption at 5 million bytes', function () {
        $form = scopedUploadForm('free');
        $this->actingAsUser(User::findOrFail($form->creator_id));
        expect($form->hasFeature('file_upload'))->toBeFalse();
        $this->postJson('/vapor/signed-storage-url', [
            'file_name' => 'large.png', 'file_size' => 5_000_001,
        ])->assertUnprocessable()->assertJsonValidationErrors('file');
        $picture = UploadedFile::fake()->image('picture.png')->get();
        $png = str_pad($picture, 5_000_000, "\0");
        $issued = $this->postJson('/vapor/signed-storage-url', [
            'file_name' => 'picture.png', 'file_size' => strlen($png), 'content_type' => 'image/png',
        ])->assertCreated()->json();
        Storage::put($issued['key'], $png);
        $approved = $this->postJson('/uploads/complete', [
            'file_name' => 'picture.png', 'uuid' => $issued['uuid'], 'upload_token' => $issued['upload_token'],
        ])->assertCreated()->json();
        $this->postJson('/open/forms/assets/upload', [
            'url' => scopedFileReference($approved, 'picture', 'png'),
        ])->assertOk();
        expect(Storage::get('assets/forms/' . scopedFileReference($approved, 'picture', 'png')))->toBe($picture);
    });

    it('uses API ingestion for custom endpoints unless POST support is explicitly enabled', function () {
        config(['filesystems.disks.s3.endpoint' => 'https://objects.example.test']);
        $this->getJson('/content/feature-flags')->assertOk()->assertJsonPath('storage.local', true);
        $this->postJson('/vapor/signed-storage-url', ['file_name' => 'document.pdf', 'file_size' => 100])->assertNotFound();
        $form = scopedUploadForm('enterprise');
        $upload = $this->post('/forms/' . $form->slug . '/upload-file', [
            'field_id' => 'attachment', 'file' => scopedPdf(100_000_000),
        ])->assertCreated()->json();
        expect(Storage::disk('s3')->size($upload['key']))->toBe(100_000_000);

        config(['filesystems.disks.s3.use_post_uploads' => true]);
        $this->getJson('/content/feature-flags')->assertOk()->assertJsonPath('storage.local', false);
        $this->postJson('/vapor/signed-storage-url', ['file_name' => 'document.pdf', 'file_size' => 100])->assertCreated();
    });
});

/**
 * A file reference's extension cannot name another file. A respondent's
 * `x_<own-uuid>.pdf/<name>` used to be stored as `<name>`: basename() cut the
 * upload's own UUID away and kept the name the request chose, which the job
 * then checked as a different upload from the one whose bytes it moved. It is
 * refused on the way in; a stored name never holds a separator, so every name
 * already saved is derived exactly as before.
 */
it('refuses a file reference whose extension names another file', function (string $uploadedVia) {
    // Editable, so the answer is stored before the response, files included.
    $form = scopedUploadForm(field: ['allowed_file_types' => ''], attributes: ['editable_submissions' => true]);
    $own = $this->post('/forms/' . $form->slug . '/upload-file', ['field_id' => 'attachment', 'file' => scopedPdf(100)])->assertCreated()->json();
    $other = $uploadedVia === 'public'
        ? $this->post('/upload-file', ['file' => UploadedFile::fake()->image('picture.png')])->assertCreated()->json()
        : $this->post('/forms/' . $form->slug . '/upload-file', ['field_id' => 'attachment', 'file' => scopedPdf(200)])->assertCreated()->json();

    $this->postJson('/forms/' . $form->slug . '/answer', [
        'attachment' => ['x_' . $own['uuid'] . '.pdf/' . $other['uuid']],
        'expected_form_revision' => $form->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors('attachment.0');

    expect(Storage::allFiles(FileUploadPathService::getFileUploadPath($form->id)))->toBeEmpty()
        ->and($form->submissions()->count())->toBe(0)
        ->and(Storage::exists($own['key']))->toBeTrue()
        ->and(Storage::exists($other['key']))->toBeTrue();

    // The respondent's own reference still goes through.
    $reference = scopedFileReference($own);
    $this->postJson('/forms/' . $form->slug . '/answer', [
        'attachment' => [$reference],
        'expected_form_revision' => $form->definition_revision,
    ])->assertOk();

    expect(Storage::exists(FileUploadPathService::getFileUploadPath($form->id, $reference)))->toBeTrue();
})->with(['public', 'form']);
