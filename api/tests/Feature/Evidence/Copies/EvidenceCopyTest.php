<?php

use App\Mail\Evidence\EvidenceCopyMail;
use App\Models\Evidence\EvidenceDelivery;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Copies\CopyTokenService;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\Support\Evidence\H2cFixtures;

beforeEach(function () {
    config(['evidence.storage_disk' => 'local', 'evidence.staging_disk' => 'local', 'app.front_url' => 'https://formy.test']);
    Storage::fake('local');
});

function copySetup($test, bool $completed = false, bool $verified = true): array
{
    [$user, $workspace, $form] = H2cFixtures::userWorkspaceForm($test);
    $meta = $verified ? ['signature_evidence' => ['identity' => ['method' => 'email_otp', 'email' => 'signer@example.test']]] : ['signature_evidence' => []];
    $submission = H2cFixtures::submission($form, $meta);
    $request = $completed ? H2cFixtures::completedRequest($form, $submission) : H2cFixtures::request($form, $submission);
    $token = app(CopyTokenService::class)->issueSession($request);

    return [$user, $workspace, $form, $submission, $request, $token];
}

it('shows copy shape before and after completion without counting polling access', function () {
    [, , , , $request, $token] = copySetup($this);

    $this->getJson("/evidence/copies/{$token}")
        ->assertOk()
        ->assertHeader('Referrer-Policy', 'no-referrer')
        ->assertJsonPath('profile', 'protected')
        ->assertJsonPath('files.package', false)
        ->assertJsonPath('email_copy.available', true);

    $delivery = EvidenceDelivery::query()->first();
    expect($delivery->refresh()->access_count)->toBe(0);

    $request->forceFill([
        'status' => EvidenceRequest::STATUS_COMPLETED,
        'completed_at' => now(),
        'delivery_attestation' => ['attestation' => 'ok'],
        'certificate_digest' => 'sha-256:' . str_repeat('1', 64),
    ])->save();

    $this->getJson("/evidence/copies/{$token}")
        ->assertOk()
        ->assertJsonPath('files.package', true)
        ->assertJsonPath('files.certificate', true);
    expect($delivery->refresh()->access_count)->toBe(0);
});

it('returns 404 for expired and revoked tokens and 423 after deletion', function () {
    [, , , , $request, $token] = copySetup($this);
    $delivery = EvidenceDelivery::query()->first();

    $delivery->forceFill(['expires_at' => now()->subMinute()])->save();
    $this->getJson("/evidence/copies/{$token}")->assertNotFound();

    $delivery->forceFill(['expires_at' => now()->addDay(), 'revoked_at' => now()])->save();
    $this->getJson("/evidence/copies/{$token}")->assertNotFound();

    $delivery->forceFill(['revoked_at' => null])->save();
    $request->forceFill(['access_revoked_at' => now()])->save();
    $this->getJson("/evidence/copies/{$token}")->assertStatus(423)->assertJsonPath('code', 'evidence_deleted');
});

it('downloads package and certificate and reports not-ready failures', function () {
    [, , , , $request, $token] = copySetup($this, completed: true);
    H2cFixtures::certificateObject($request, '%PDF-test');

    $this->get("/evidence/copies/{$token}/package")
        ->assertOk()
        ->assertHeader('Content-Type', 'application/zip');

    $this->get("/evidence/copies/{$token}/certificate")
        ->assertOk()
        ->assertHeader('Content-Type', 'application/pdf');

    $request->forceFill(['status' => EvidenceRequest::STATUS_PROCESSING])->save();
    $this->getJson("/evidence/copies/{$token}/package")->assertNotFound()->assertJsonPath('code', 'evidence_not_ready');
});

it('emails a session copy once and the returned link resolves as an email token', function () {
    Mail::fake();
    [, , , , , $token] = copySetup($this, completed: true);

    $this->postJson("/evidence/copies/{$token}/email")
        ->assertOk()
        ->assertJson(['sent' => true, 'recipient_masked' => 's***@example.test']);

    Mail::assertQueued(EvidenceCopyMail::class, function (EvidenceCopyMail $mail) {
        $emailToken = basename(parse_url($mail->link, PHP_URL_PATH));
        $delivery = app(CopyTokenService::class)->resolve($emailToken);

        return $delivery instanceof EvidenceDelivery && $delivery->channel === 'email';
    });

    $this->postJson("/evidence/copies/{$token}/email")->assertStatus(409)->assertJsonPath('code', 'email_copy_already_sent');
});

it('rejects email copy from email token and without verified email', function () {
    [, , , , $request] = copySetup($this, completed: true);
    $emailToken = app(CopyTokenService::class)->issueEmail($request, 'signer@example.test', null, null);
    $this->postJson("/evidence/copies/{$emailToken}/email")->assertStatus(403)->assertJsonPath('code', 'email_copy_not_allowed');

    [, , , , , $sessionToken] = copySetup($this, completed: true, verified: false);
    $this->postJson("/evidence/copies/{$sessionToken}/email")->assertStatus(403)->assertJsonPath('code', 'email_copy_not_allowed');
});

it('lets an owner reissue copy links and rejects another workspace member', function () {
    Mail::fake();
    [$user, , $form, $submission, $request] = copySetup($this, completed: true);
    app(CopyTokenService::class)->issueEmail($request, 'signer@example.test', null, null);
    $this->actingAs($user);

    $this->postJson("/open/forms/{$form->id}/submissions/{$submission->id}/evidence/copy-links")
        ->assertOk()
        ->assertJsonPath('recipient_masked', 's***@example.test');
    expect($request->deliveries()->where('channel', 'email')->count())->toBe(2);
    expect($request->deliveries()->where('channel', 'email')->whereNotNull('revoked_at')->count())->toBe(1);

    [$other] = H2cFixtures::userWorkspaceForm($this);
    $this->actingAs($other);
    $this->getJson("/open/forms/{$form->id}/submissions/{$submission->id}/evidence")->assertStatus(403);
});
