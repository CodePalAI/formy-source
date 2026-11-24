<?php

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Service\Storage\FileUploadPathService;
use App\Services\Signature\SignatureEvidenceVerifier;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;

/*
 * A signer in a signing round whose step asks for a company stamp under the
 * signature ("חתימה וחותמת"). The stamp is the signer's own: placed on their
 * link, checked and re-encoded by the server, and bound into their link of
 * the signing chain.
 */

beforeEach(function () {
    Storage::fake();
    Mail::fake();
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);
});

function stampRoundPng(int $width, int $height, array $ink): string
{
    $image = imagecreatetruecolor($width, $height);
    imagesavealpha($image, true);
    imagealphablending($image, false);
    imagefill($image, 0, 0, imagecolorallocatealpha($image, 0, 0, 0, 127));
    imagealphablending($image, true);
    imagesetthickness($image, 4);
    $color = imagecolorallocate($image, $ink[0], $ink[1], $ink[2]);
    imagerectangle($image, 6, 6, $width - 7, $height - 7, $color);
    imageline($image, 10, $height - 12, $width - 10, 12, $color);
    ob_start();
    imagepng($image);
    $bytes = (string) ob_get_clean();
    imagedestroy($image);

    return 'data:image/png;base64,' . base64_encode($bytes);
}

function stampRoundEntry(): array
{
    return [
        'stamp' => stampRoundPng(300, 180, [30, 64, 175]),
        'stamp_box' => ['x' => 140, 'y' => 30, 'w' => 220, 'h' => 132],
        'signature' => stampRoundPng(500, 200, [17, 24, 39]),
        'signature_box' => ['x' => 0, 'y' => 0, 'w' => 500, 'h' => 200],
        'space' => ['w' => 500, 'h' => 200],
        'source' => 'upload',
        'signature_source' => 'drawn',
    ];
}

/** A one-step round whose signer is asked for a stamp; returns their link token. */
function stampRound(\Tests\TestCase $test, $owner, string $stamp): array
{
    $workspace = $test->createUserWorkspace($owner);
    $form = $test->createForm($owner, $workspace);
    $form->update(['signing_flow_enabled' => true]);
    FormSigningStep::factory()->forForm($form)->atOrder(1)
        ->create(['assigned_email' => 'manager@example.com', 'stamp' => $stamp]);
    $submission = $form->submissions()->create([
        'data' => ['q' => 'the answer'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'is_signed' => true,
    ]);
    $participant = SigningFlowService::make()->initiate($submission, $form->fresh())[0];
    $token = SigningFlowService::make()->issueTokenFor($participant);
    $test->actingAsGuest();

    return [$form, $submission, $participant, $token];
}

function stampRoundApproval(array $extra = []): array
{
    return array_merge([
        'decision' => 'approved',
        'signature' => stampRoundPng(500, 200, [17, 24, 39]),
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ], $extra);
}

it('asks the signer for the stamp their step requires', function () {
    [, , $participant, $token] = stampRound($this, $this->createProUser(), 'required');

    expect($participant->meta['stamp_mode'])->toBe('required');
    $this->getJson(route('signing.show', $token))
        ->assertOk()
        ->assertJsonPath('participant.stamp', 'required');

    $this->postJson(route('signing.submit', $token), stampRoundApproval())
        ->assertUnprocessable()
        ->assertJsonPath('message', __('messages.signing.stamp_required'));
    expect($participant->fresh()->decision)->toBeNull();
});

it('keeps the stamp the signer placed, and the composite the server drew', function () {
    [$form, $submission, $participant, $token] = stampRound($this, $this->createProUser(), 'required');

    $this->postJson(route('signing.submit', $token), stampRoundApproval(['stamp' => stampRoundEntry()]))
        ->assertSuccessful();

    $participant->refresh();
    $record = $participant->meta['stamp'];
    $composite = base64_decode(substr($participant->signature, strpos($participant->signature, ',') + 1));
    expect($participant->decision)->toBe('approved')
        ->and($participant->signature)->toStartWith('data:image/png;base64,')
        ->and(hash('sha256', $composite))->toBe($record['composite_sha256'])
        ->and($record['source'])->toBe('upload')
        ->and($record['files'])->toHaveKeys(['stamp', 'signature'])
        ->and($record['files'])->not->toHaveKey('composite');
    $stampPath = FileUploadPathService::getFileUploadPath($form->id, $record['files']['stamp']);
    expect(hash('sha256', Storage::get($stampPath)))->toBe($record['stamp_sha256']);

    $verification = SignatureEvidenceVerifier::verify($submission->fresh());
    expect($verification['checks']['stamp_integrity'])->toBe('verified');

    Storage::put($stampPath, base64_decode(substr(stampRoundPng(300, 180, [124, 58, 237]), 22)));
    expect(SignatureEvidenceVerifier::verify($submission->fresh())['checks']['stamp_integrity'])->toBe('failed');
});

it('keeps a typed name as typed, and puts the stored stamp under it on the record', function () {
    [, $submission, $participant, $token] = stampRound($this, $this->createProUser(), 'required');
    $entry = array_merge(stampRoundEntry(), ['signature' => null, 'signature_box' => null]);

    $this->postJson(route('signing.submit', $token), stampRoundApproval([
        'signature' => 'typed:Dana Cohen',
        'stamp' => $entry,
    ]))->assertSuccessful();

    $participant->refresh();
    expect($participant->signature)->toBe('typed:Dana Cohen')
        ->and($participant->meta['stamp']['files'])->toHaveKey('stamp')
        ->and($participant->meta['stamp'])->not->toHaveKey('composite_sha256');

    $renderer = app(\App\Services\Pdf\SubmissionPdfRenderer::class);
    $method = new ReflectionMethod($renderer, 'buildParticipantEvidence');
    $method->setAccessible(true);
    $chain = $method->invoke($renderer, $submission->fresh());

    // Said as what it is: a typed name over a stamp, with the stamp itself.
    expect($chain[0]['stamp']['typed'])->toBeTrue()
        ->and($chain[0]['stamp']['image'])->toStartWith('data:image/png;base64,')
        ->and($chain[0]['stamp']['stamp_sha256'])->toBe($participant->meta['stamp']['stamp_sha256']);
});

it('leaves no stamp behind when the decision fails to land', function () {
    [$form, , $participant, $token] = stampRound($this, $this->createProUser(), 'required');
    $usedBefore = (int) $form->workspace->fresh()->storage_used_bytes;
    // Anything inside the decision can throw: a document that changed, a
    // chain that cannot be sealed. The stamp's files are written before it.
    \App\Models\Forms\FormSubmissionParticipant::saving(function ($row) {
        if ($row->decision === 'approved') {
            throw new RuntimeException('The signing chain could not be sealed.');
        }
    });

    $this->postJson(route('signing.submit', $token), stampRoundApproval(['stamp' => stampRoundEntry()]))
        ->assertServerError();

    expect($participant->fresh()->decision)->toBeNull()
        ->and(collect(Storage::allFiles())->filter(fn ($path) => preg_match('/(stamp|signlayer)_/', $path) === 1))->toBeEmpty()
        ->and((int) $form->workspace->fresh()->storage_used_bytes)->toBe($usedBefore);
});

it('turns the step back into a plain signature when the plan no longer includes the stamp', function () {
    [, , $participant, $token] = stampRound($this, $this->createUser(), 'required');

    $this->getJson(route('signing.show', $token))
        ->assertOk()
        ->assertJsonPath('participant.stamp', null);
    $this->postJson(route('signing.submit', $token), stampRoundApproval(['stamp' => stampRoundEntry()]))
        ->assertSuccessful();

    expect($participant->fresh()->decision)->toBe('approved')
        ->and($participant->fresh()->meta['stamp'] ?? null)->toBeNull()
        ->and(collect(Storage::allFiles())->filter(fn ($path) => str_contains($path, 'stamp_')))->toBeEmpty();
});

it('lets the owner ask for a stamp on a signing step only on a plan that includes it', function (bool $pro) {
    $owner = $this->actingAsUser($pro ? $this->createProUser() : $this->createUser());
    $form = $this->createForm($owner, $this->createUserWorkspace($owner));
    $form->update(['signing_flow_enabled' => true]);

    $response = $this->putJson(route('open.forms.signing-steps.update', $form->id), [
        'signing_flow_enabled' => true,
        'steps' => [[
            'routing_order' => 1,
            'action' => FormSigningStep::ACTION_SIGN,
            'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
            'assigned_email' => 'manager@example.com',
            'assigned_name' => 'Dana',
            'stamp' => 'required',
        ]],
        'expected_revision' => $form->fresh()->definition_revision,
    ]);

    if ($pro) {
        $response->assertSuccessful()->assertJsonPath('steps.0.stamp', 'required');
        expect($form->signingSteps()->first()->stampMode())->toBe('required');
    } else {
        $response->assertForbidden()
            ->assertJsonPath('code', 'signature_stamp')
            ->assertJsonPath('message', __('messages.plan_limit.signature_stamp', ['plan' => \App\Service\Plans\PlanPolicy::tierLabel('lite')]));
        expect($form->signingSteps()->count())->toBe(0);
    }
})->with(['Pro' => [true], 'Free' => [false]]);
