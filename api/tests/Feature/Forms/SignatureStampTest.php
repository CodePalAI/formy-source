<?php

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Storage\FileUploadPathService;
use App\Services\Signature\SignatureEvidenceVerifier;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;

/*
 * "חתימה וחותמת": the signer places their company stamp in a signature field
 * and signs over it. The stamp and the signature arrive as separate layers;
 * the server checks both, re-encodes them, draws the composite the field
 * keeps, and seals the hashes into the signature evidence.
 */

beforeEach(function () {
    Storage::fake();
    Mail::fake();
    config(['formy.pricing_enabled' => true]);
});

/** A small transparent PNG: an ink frame for a stamp, a stroke for a signature. */
function stampTestPng(int $width, int $height, array $ink, string $shape = 'frame'): string
{
    $image = imagecreatetruecolor($width, $height);
    imagesavealpha($image, true);
    imagealphablending($image, false);
    imagefill($image, 0, 0, imagecolorallocatealpha($image, 0, 0, 0, 127));
    imagealphablending($image, true);
    imagesetthickness($image, 4);
    $color = imagecolorallocate($image, $ink[0], $ink[1], $ink[2]);
    if ($shape === 'frame') {
        imagerectangle($image, 6, 6, $width - 7, $height - 7, $color);
        imageline($image, 20, intdiv($height, 2), $width - 20, intdiv($height, 2), $color);
    } else {
        imageline($image, 10, $height - 20, intdiv($width, 2), 20, $color);
        imageline($image, intdiv($width, 2), 20, $width - 10, $height - 30, $color);
    }
    ob_start();
    imagepng($image);
    $bytes = (string) ob_get_clean();
    imagedestroy($image);

    return $bytes;
}

/** The same picture with a text chunk, the way a phone or editor tags a file. */
function stampTestPngWithText(string $png, string $keyword, string $text): string
{
    $data = $keyword . "\0" . $text;
    $chunk = pack('N', strlen($data)) . 'tEXt' . $data . pack('N', crc32('tEXt' . $data));

    // The signature (8 bytes) and the IHDR chunk (25 bytes) come first.
    return substr($png, 0, 33) . $chunk . substr($png, 33);
}

function stampTestDataUrl(string $bytes, string $type = 'png'): string
{
    return 'data:image/' . $type . ';base64,' . base64_encode($bytes);
}

/** A stamp entry the way the signature field sends it. */
function stampTestEntry(array $overrides = []): array
{
    return array_merge([
        'stamp' => stampTestDataUrl(stampTestPng(300, 180, [30, 64, 175])),
        'stamp_box' => ['x' => 140, 'y' => 30, 'w' => 220, 'h' => 132],
        'signature' => stampTestDataUrl(stampTestPng(500, 200, [17, 24, 39], 'stroke')),
        'signature_box' => ['x' => 0, 'y' => 0, 'w' => 500, 'h' => 200],
        'space' => ['w' => 500, 'h' => 200],
        'source' => 'maker',
        'signature_source' => 'drawn',
    ], $overrides);
}

/** The field's answer: the browser's own drawing of stamp and signature. */
function stampTestAnswer(): string
{
    return stampTestDataUrl(stampTestPng(500, 200, [17, 24, 39], 'stroke'));
}

function stampTestForm(string $tier, ?string $mode, bool $required = true): Form
{
    $user = $tier === 'free' ? test()->createUser() : test()->createUserOnTier($tier);

    return test()->createForm($user, test()->createUserWorkspace($user), [
        'properties' => [
            ['id' => 'full_name', 'name' => 'שם מלא', 'type' => 'text'],
            array_filter([
                'id' => 'sig',
                'name' => 'חתימה וחותמת',
                'type' => 'signature',
                'required' => $required,
                'signature_stamp' => $mode,
            ], fn ($value) => $value !== null),
        ],
    ]);
}

function stampTestSubmit(Form $form, array $payload): \Illuminate\Testing\TestResponse
{
    return test()->postJson(route('forms.answer', $form->slug), array_merge([
        'full_name' => 'נועה ישראלי',
        'expected_form_revision' => $form->definition_revision,
    ], $payload));
}

function stampTestFile(Form $form, string $name): ?string
{
    $path = FileUploadPathService::getFileUploadPath($form->id, $name);

    return Storage::exists($path) ? Storage::get($path) : null;
}

it('stores the stamp and the signature as layers and the composite it draws itself', function () {
    $form = stampTestForm('lite', 'required');
    $answer = stampTestAnswer();

    stampTestSubmit($form, [
        'sig' => $answer,
        'signature_stamps' => ['sig' => stampTestEntry()],
        'signature_audit_trail' => [
            ['type' => 'form_opened', 'at' => '2026-11-10T08:00:00Z'],
            ['type' => 'stamp_applied', 'at' => '2026-11-10T08:00:20Z', 'meta' => ['field_id' => 'sig', 'source' => 'maker']],
            ['type' => 'signature_drawn', 'at' => '2026-11-10T08:00:30Z'],
            ['type' => 'submission_confirmed', 'at' => '2026-11-10T08:00:35Z'],
        ],
    ])->assertSuccessful();

    $submission = FormSubmission::where('form_id', $form->id)->latest('id')->firstOrFail();
    $record = $submission->meta['signature_stamps']['sig'];

    // The field keeps the composite the server drew, not the browser's copy.
    expect($submission->data['sig'])->toBe($record['files']['composite'])
        ->and($record['files']['composite'])->toMatch('/^sign_[0-9a-f-]{36}\.png$/')
        ->and($record['files']['stamp'])->toMatch('/^stamp_[0-9a-f-]{36}\.png$/')
        ->and($record['files']['signature'])->toMatch('/^signlayer_[0-9a-f-]{36}\.png$/')
        ->and($record['source'])->toBe('maker')
        ->and($record['signature_source'])->toBe('drawn');

    $composite = stampTestFile($form, $record['files']['composite']);
    $stamp = stampTestFile($form, $record['files']['stamp']);
    $signature = stampTestFile($form, $record['files']['signature']);
    expect($composite)->not->toBeNull()
        ->and(hash('sha256', $composite))->toBe($record['composite_sha256'])
        ->and(hash('sha256', $stamp))->toBe($record['stamp_sha256'])
        ->and(hash('sha256', $signature))->toBe($record['signature_sha256'])
        ->and($composite)->not->toBe(base64_decode(substr($answer, strpos($answer, ',') + 1)));

    // Drawn 1200 wide at the shape of the space the signer saw.
    [$width, $height] = getimagesizefromstring($composite);
    expect($width)->toBe(1200)->and($height)->toBe(480);

    // Sealed into the evidence, applied by the signer, and in the audit trail.
    $evidence = $submission->meta['signature_evidence'];
    expect($evidence['stamps'])->toHaveCount(1)
        ->and($evidence['stamps'][0])->toMatchArray([
            'field_id' => 'sig',
            'applied_by' => 'signer',
            'source' => 'maker',
            'stamp_sha256' => $record['stamp_sha256'],
            'composite_sha256' => $record['composite_sha256'],
        ]);
    $applied = collect($evidence['audit_trail']['events'])->firstWhere('type', 'stamp_applied');
    expect($applied['meta'])->toMatchArray([
        'field_id' => 'sig',
        'applied_by' => 'signer',
        'stamp_sha256' => $record['stamp_sha256'],
    ]);

    $this->postJson(route('signature.verify'), ['reference' => $submission->public_id])
        ->assertSuccessful()
        ->assertJsonPath('verification.valid', true)
        ->assertJsonPath('verification.checks.stamp_integrity', 'verified');
});

it('notices a stored stamp that no longer matches its sealed hash', function () {
    $form = stampTestForm('lite', 'required');
    stampTestSubmit($form, [
        'sig' => stampTestAnswer(),
        'signature_stamps' => ['sig' => stampTestEntry()],
    ])->assertSuccessful();
    $submission = FormSubmission::where('form_id', $form->id)->latest('id')->firstOrFail();
    $name = $submission->meta['signature_stamps']['sig']['files']['stamp'];

    Storage::put(
        FileUploadPathService::getFileUploadPath($form->id, $name),
        stampTestPng(300, 180, [124, 58, 237]),
    );

    $verification = SignatureEvidenceVerifier::verify($submission->fresh());
    expect($verification['checks']['stamp_integrity'])->toBe('failed')
        ->and($verification['valid'])->toBeFalse();
});

it('leaves the stamp check out of a record that never had one', function () {
    $form = stampTestForm('lite', null);
    stampTestSubmit($form, ['sig' => stampTestAnswer()])->assertSuccessful();
    $submission = FormSubmission::where('form_id', $form->id)->latest('id')->firstOrFail();

    expect($submission->meta['signature_stamps'] ?? null)->toBeNull()
        ->and(SignatureEvidenceVerifier::verify($submission)['checks'])->not->toHaveKey('stamp_integrity');
});

it('re-encodes each layer, so nothing the file carried is kept', function () {
    $form = stampTestForm('lite', 'optional');
    $tagged = stampTestPngWithText(stampTestPng(300, 180, [30, 64, 175]), 'Comment', 'GPS 32.0853,34.7818');
    ob_start();
    imagejpeg(imagecreatefromstring(stampTestPng(320, 200, [88, 28, 135])), null, 90);
    $photo = (string) ob_get_clean();

    stampTestSubmit($form, [
        'sig' => stampTestAnswer(),
        'signature_stamps' => ['sig' => stampTestEntry([
            'stamp' => stampTestDataUrl($tagged),
            'signature' => stampTestDataUrl($photo, 'jpeg'),
            'source' => 'photo',
            'signature_source' => 'upload',
        ])],
    ])->assertSuccessful();

    $record = FormSubmission::where('form_id', $form->id)->latest('id')->firstOrFail()->meta['signature_stamps']['sig'];
    $stamp = stampTestFile($form, $record['files']['stamp']);
    $signature = stampTestFile($form, $record['files']['signature']);

    expect($stamp)->toStartWith("\x89PNG\r\n\x1a\n")
        ->and($stamp)->not->toContain('GPS')
        ->and($record['stamp_sha256'])->not->toBe($record['received_stamp_sha256'])
        ->and($signature)->toStartWith("\x89PNG\r\n\x1a\n")
        ->and($record['source'])->toBe('photo')
        ->and($record['signature_source'])->toBe('upload');
});

it('asks for the stamp at the field when it is required', function () {
    $form = stampTestForm('lite', 'required');

    stampTestSubmit($form, ['sig' => stampTestAnswer()])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['sig' => __('messages.form.signature_stamp.required')]);

    expect(FormSubmission::where('form_id', $form->id)->count())->toBe(0);
});

it('does not ask for the stamp of a field the signer cannot see', function () {
    // Signing as a private person hides the company's stamped signature. Its
    // signature, drawn before the switch, may still be in the answers.
    $user = test()->createUserOnTier('lite');
    $form = test()->createForm($user, test()->createUserWorkspace($user), [
        'properties' => [
            ['id' => 'full_name', 'name' => 'שם מלא', 'type' => 'text'],
            [
                'id' => 'signer_type',
                'name' => 'חותמים בשם',
                'type' => 'select',
                'select' => ['options' => [['id' => 'company', 'name' => 'company'], ['id' => 'private', 'name' => 'private']]],
            ],
            [
                'id' => 'sig',
                'name' => 'חתימה וחותמת',
                'type' => 'signature',
                'required' => true,
                'signature_stamp' => 'required',
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [[
                            'identifier' => 'signer_type',
                            'value' => [
                                'operator' => 'equals',
                                'property_meta' => ['id' => 'signer_type', 'type' => 'select'],
                                'value' => 'private',
                            ],
                        ]],
                    ],
                    'actions' => ['hide-block'],
                ],
            ],
        ],
    ]);

    stampTestSubmit($form, ['signer_type' => 'private', 'sig' => stampTestAnswer()])->assertSuccessful();
    stampTestSubmit($form, ['signer_type' => 'company', 'sig' => stampTestAnswer()])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['sig' => __('messages.form.signature_stamp.required')]);
});

it('takes a plain signature when the stamp is optional', function () {
    $form = stampTestForm('lite', 'optional');

    stampTestSubmit($form, ['sig' => stampTestAnswer()])->assertSuccessful();

    $submission = FormSubmission::where('form_id', $form->id)->latest('id')->firstOrFail();
    expect($submission->data['sig'])->toBeString()
        ->and($submission->meta['signature_stamps'] ?? null)->toBeNull()
        ->and($submission->meta['signature_evidence']['stamps'] ?? null)->toBeNull();
});

it('asks for the signature when only the stamp was placed', function (array $payload) {
    $form = stampTestForm('lite', 'optional', required: false);

    stampTestSubmit($form, $payload)
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['sig' => __('messages.form.signature_stamp.missing_signature')]);
})->with([
    'no answer at all' => [['signature_stamps' => ['sig' => stampTestEntry(['signature' => null])]]],
    'no signature layer' => [['sig' => stampTestAnswer(), 'signature_stamps' => ['sig' => stampTestEntry(['signature' => null])]]],
]);

it('refuses a stamp it cannot read safely', function (Closure $stamp, string $reason) {
    $form = stampTestForm('lite', 'required');

    stampTestSubmit($form, [
        'sig' => stampTestAnswer(),
        'signature_stamps' => ['sig' => stampTestEntry(['stamp' => $stamp()])],
    ])->assertUnprocessable()
        ->assertJsonValidationErrors(['sig' => __('messages.form.signature_stamp.' . $reason)]);

    expect(FormSubmission::where('form_id', $form->id)->count())->toBe(0)
        ->and(Storage::allFiles())->toBeEmpty();
})->with([
    'an SVG' => [fn () => 'data:image/svg+xml;base64,' . base64_encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'invalid'],
    'a PNG cut short' => [fn () => stampTestDataUrl(substr(stampTestPng(300, 180, [30, 64, 175]), 0, 60)), 'invalid'],
    'a file over 2 MB' => [fn () => 'data:image/png;base64,' . str_repeat('A', 2_900_000), 'too_large'],
    'too many pixels' => [fn () => stampTestDataUrl(stampTestPng(2400, 2400, [30, 64, 175])), 'too_large'],
    'a side over 2400 pixels' => [fn () => stampTestDataUrl(stampTestPng(2600, 300, [30, 64, 175])), 'too_large'],
]);

it('refuses a stamp placed outside the space it was drawn in', function () {
    $form = stampTestForm('lite', 'required');

    stampTestSubmit($form, [
        'sig' => stampTestAnswer(),
        'signature_stamps' => ['sig' => stampTestEntry(['stamp_box' => ['x' => 900, 'y' => 30, 'w' => 220, 'h' => 132]])],
    ])->assertUnprocessable()
        ->assertJsonValidationErrors(['sig' => __('messages.form.signature_stamp.invalid')]);
});

it('keeps a downgraded form working as a plain signature', function () {
    // Published with the stamp required, then the owner's plan lost uploads.
    $form = stampTestForm('free', 'required');
    expect($form->hasFeature('file_upload'))->toBeFalse();

    stampTestSubmit($form, ['sig' => stampTestAnswer()])->assertSuccessful();
    stampTestSubmit($form, [
        'sig' => stampTestAnswer(),
        'signature_stamps' => ['sig' => stampTestEntry()],
    ])->assertSuccessful();

    $stamped = FormSubmission::where('form_id', $form->id)->get()
        ->filter(fn ($submission) => isset($submission->meta['signature_stamps']));
    expect(FormSubmission::where('form_id', $form->id)->count())->toBe(2)
        ->and($stamped)->toBeEmpty()
        ->and(collect(Storage::allFiles())->filter(fn ($path) => str_contains($path, 'stamp_')))->toBeEmpty();
});

it('keeps the stamp setting only on a plan that includes it', function (string $tier, bool $kept) {
    $owner = $tier === 'free' ? $this->createUser() : $this->createUserOnTier($tier);
    $this->actingAsUser($owner);
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), [
        'properties' => [['id' => 'sig', 'name' => 'חתימה', 'type' => 'signature']],
    ]);

    $payload = (new \App\Http\Resources\FormResource($form))->toArray(request());
    $payload['expected_revision'] = $form->definition_revision;
    $payload['properties'][0]['signature_stamp'] = 'required';
    $this->putJson(route('open.forms.update', $form), $payload)->assertSuccessful();

    $saved = collect($form->fresh()->properties)->firstWhere('id', 'sig');
    if ($kept) {
        expect($saved['signature_stamp'])->toBe('required');
    } else {
        expect($saved)->not->toHaveKey('signature_stamp');
    }
})->with([
    'Free' => ['free', false],
    'Lite' => ['lite', true],
    'Pro' => ['pro', true],
]);

it('never stores a stamp the form owner sends with an edit', function () {
    $form = stampTestForm('lite', 'required');
    stampTestSubmit($form, [
        'sig' => stampTestAnswer(),
        'signature_stamps' => ['sig' => stampTestEntry()],
    ])->assertSuccessful();
    $submission = FormSubmission::where('form_id', $form->id)->latest('id')->firstOrFail();
    $before = $submission->meta['signature_stamps'];
    $files = Storage::allFiles();

    $this->actingAsUser($form->creator);
    $this->putJson(route('open.forms.submissions.update', [
        'form' => $form,
        'submission_id' => $submission->id,
    ]), [
        'full_name' => 'נועה ישראלי-כהן',
        'sig' => $submission->data['sig'],
        'signature_stamps' => ['sig' => stampTestEntry(['source' => 'upload'])],
        'expected_form_revision' => $form->fresh()->definition_revision,
        'expected_submission_revision' => $submission->submission_revision,
    ])->assertSuccessful();

    $edited = $submission->fresh();
    expect($edited->data['full_name'])->toBe('נועה ישראלי-כהן')
        ->and($edited->meta['signature_stamps'])->toBe($before)
        ->and(Storage::allFiles())->toEqualCanonicalizing($files);
});
