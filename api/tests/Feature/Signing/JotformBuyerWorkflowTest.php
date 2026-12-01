<?php

declare(strict_types=1);

use App\Mail\Forms\SignerIdentityCodeMail;
use App\Models\Forms\FormSubmission;
use App\Service\Plans\PlanPolicy;
use App\Services\Pdf\PdfDriver;
use App\Services\Pdf\PdfPayloadSigner;
use App\Services\Pdf\SubmissionPdfImageOptimizer;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Http\Client\Factory as HttpFactory;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\Support\RepoTemplates;

it('keeps unsigned intake separate from independent customer signatures and their PDF payloads', function (
    string $tier,
    int $intakeCount,
    int $signedCount,
) {
    config([
        'app.locale' => 'he',
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'pdf.enabled' => false,
        'pdf.disk' => 'local',
        'pdf.html_render_url' => 'http://nuxt.test/__pdf/render',
        'pdf.signing_secret' => 'jotform-comparison-synthetic-renderer-secret',
        'filesystems.default' => 'local',
        'queue.default' => 'sync',
    ]);
    Mail::fake();
    Storage::fake('local');
    Http::preventStrayRequests();
    Http::fake([
        'nuxt.test/__pdf/render' => Http::response(
            '<!doctype html><html><body>Transport fixture, not a rendered document.</body></html>',
            200,
            ['content-type' => 'text/html'],
        ),
    ]);

    $owner = $this->createUser(['email' => "jotform-owner-$tier@business.test"]);
    $tier === 'free' ? $this->actingAsUser($owner) : $this->actingAsTierUser($tier, $owner);
    $workspace = $this->createUserWorkspace($owner);
    $intake = $this->createForm($owner, $workspace, [
        'layout_rtl' => true,
        'properties' => [
            ['id' => 'intake-name', 'type' => 'text', 'name' => 'שם / Name', 'required' => true],
            ['id' => 'intake-email', 'type' => 'email', 'name' => 'Email', 'required' => true],
            ['id' => 'intake-request', 'type' => 'text', 'name' => 'בקשה / Request', 'required' => true],
        ],
    ]);
    $template = RepoTemplates::record('work-completion-confirmation-form-template');
    expect($template)->not->toBeNull();
    $form = $this->createForm($owner, $workspace, [
        ...$template['structure'],
        'require_signer_identity_verification' => true,
        'pdf_settings' => ['enabled' => true, 'include_signature_certificate' => true],
    ]);
    expect($form->signingSteps()->count())->toBe(0)
        ->and(PlanPolicy::signedSubmissionsAllowance($workspace))->toBe($tier === 'free' ? 5 : 25)
        ->and($form->hasFeature('file_upload'))->toBe($tier !== 'free');

    $this->actingAsGuest();
    for ($index = 0; $index < $intakeCount; $index++) {
        $this->postJson(route('forms.answer', $intake->slug), [
            'intake-name' => "לקוח / Client $index",
            'intake-email' => "intake-$index@business.test",
            'intake-request' => "התקנת Router AX-$index",
            'expected_form_revision' => $intake->definition_revision,
        ])->assertSuccessful();
    }
    expect($intake->submissions()->count())->toBe($intakeCount)
        ->and($intake->submissions()->where('is_signed', true)->count())->toBe(0)
        ->and(PlanPolicy::signedSubmissionsUsed($workspace))->toBe(0);

    // This tests the real PDF payload boundary, not Chromium or a produced PDF.
    $driver = new class () implements PdfDriver {
        public function htmlToPdf(string $html): string
        {
            expect($html)->toContain('Transport fixture');

            return '';
        }

        public function producesRealPdfs(): bool
        {
            return false;
        }
    };
    $renderer = new SubmissionPdfRenderer(
        http: app(HttpFactory::class),
        driver: $driver,
        signer: PdfPayloadSigner::fromConfig(),
        imageOptimizer: app(SubmissionPdfImageOptimizer::class),
    );
    $signature = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    $previous = null;

    for ($index = 0; $index < $signedCount; $index++) {
        $email = "customer-$index@business.test";
        $name = $index === 0 ? 'דנה לוי / Dana Levi' : "נועם / Noam $index";
        $this->assertGuest();
        $this->postJson(route('forms.signer-verification.request', $form->slug), ['email' => $email])
            ->assertSuccessful();
        $code = null;
        Mail::assertSent(SignerIdentityCodeMail::class, function ($mail) use ($email, &$code) {
            if (! $mail->hasTo($email)) {
                return false;
            }
            $code = $mail->code;

            return true;
        });
        $token = $this->postJson(route('forms.signer-verification.confirm', $form->slug), [
            'email' => $email,
            'code' => $code,
        ])->assertSuccessful()->json('identity_token');

        $this->postJson(route('forms.answer', $form->slug), [
            'work-completion-provider-name' => 'שירות לדוגמה / Sample Service',
            'work-completion-client-name' => $name,
            'work-completion-date' => now()->toDateString(),
            'work-completion-work-description' => "התקנת Router AX-$index",
            'work-completion-satisfaction' => 'כן, לשביעות רצוני המלאה',
            'work-completion-signature' => $signature,
            'signature_identity' => ['email' => $email, 'token' => $token],
            'signature_consent' => ['accepted' => true, 'disclosure_version' => 'he-v1'],
            'expected_form_revision' => $form->definition_revision,
        ])->assertSuccessful();

        $submission = $form->submissions()->latest('id')->firstOrFail();
        expect($submission->status)->toBe(FormSubmission::STATUS_COMPLETED)
            ->and($submission->is_signed)->toBeTrue()
            ->and($submission->data['work-completion-client-name'])->toBe($name)
            ->and($submission->data['work-completion-signature'])->not->toBeEmpty()
            ->and($submission->meta['signature_evidence']['identity']['email'])->toBe($email)
            ->and($submission->meta['signature_evidence']['consent']['accepted'])->toBeTrue()
            ->and(PlanPolicy::signedSubmissionsUsed($workspace))->toBe($index + 1);

        expect($renderer->renderSubmission($form->fresh(), $submission->fresh()))->toBe('');
        Http::assertSent(function (HttpRequest $request) use ($submission, $name, $email) {
            $body = $request->data();
            if ($request->url() !== 'http://nuxt.test/__pdf/render' || $body['submission']['id'] !== $submission->id) {
                return false;
            }

            expect($body['is_rtl'])->toBeTrue()
                ->and($body['submission']['data']['work-completion-client-name'])->toBe($name)
                ->and($body['submission']['data']['work-completion-signature'])->not->toBeEmpty()
                ->and($body['signature_evidence']['identity']['email'])->toBe($email)
                ->and($body['signature_evidence']['consent']['accepted'])->toBeTrue();

            return true;
        });

        if ($previous !== null) {
            expect($submission->id)->not->toBe($previous->id)
                ->and($submission->data['work-completion-signature'])->not->toBe($previous->data['work-completion-signature'])
                ->and($previous->fresh()->data)->toBe($previous->data)
                ->and($previous->fresh()->meta['signature_evidence'])->toBe($previous->meta['signature_evidence']);
        }
        $previous = $submission;
    }

    expect($form->submissions()->count())->toBe($signedCount)
        ->and($intake->submissions()->count() + $form->submissions()->count())->toBe($intakeCount + $signedCount)
        ->and(PlanPolicy::signedSubmissionsUsed($workspace))->toBe($signedCount);
})->with([
    'Free two-customer trial' => ['free', 2, 2],
    'Lite monthly workload' => ['lite', 120, 8],
]);
