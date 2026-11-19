<?php

namespace Tests\Helpers;

use App\Events\Forms\FormSubmitted;
use App\Mail\AnnualReport\AnnualReportInvitationMail;
use App\Mail\Forms\SignerIdentityCodeMail;
use App\Models\AnnualReport\AnnualReportRequest;
use App\Models\User;
use App\Models\Workspace;
use App\Services\AnnualReport\AnnualReportStatements;
use App\Services\Pdf\PdfDriver;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Mockery;

/**
 * Annual report remote signing, end to end against a faked PDF service: a
 * representative allowed through the dark-launch gate, a synthetic report and
 * a synthetic client. Nothing here is real data.
 */
trait AnnualReports
{
    protected User $representative;

    protected Workspace $workspace;

    protected string $reportBytes = "%PDF-1.4\nsynthetic annual report fixture\n%%EOF";

    protected int $reportPages = 3;

    /** The PNG a signature pad produces (1x1, synthetic). */
    protected string $drawnSignature = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=';

    protected function prepareAnnualReports(): void
    {
        config([
            'pdf.enabled' => true,
            'pdf.driver' => 'browsershot',
            'pdf.disk' => 'local',
            'pdf.document_service_url' => 'https://internal.test/__pdf/document',
            'pdf.html_render_url' => 'https://internal.test/__pdf/render',
            'annual_report.enabled' => true,
            'annual_report.customers_enabled' => false,
        ]);
        Storage::fake('local');
        Mail::fake();
        Event::fake([FormSubmitted::class]);
        $this->fakePdfService();

        $this->representative = $this->actingAsProUser();
        $this->representative->forceFill(['email_verified_at' => now()])->save();
        $this->workspace = $this->createUserWorkspace($this->representative);
        config(['annual_report.user_ids' => [$this->representative->id]]);
    }

    protected function fakePdfService(): void
    {
        $driver = Mockery::mock(PdfDriver::class);
        $driver->shouldReceive('producesRealPdfs')->andReturnTrue();
        $driver->shouldReceive('htmlToPdf')->andReturn('%PDF-1.4 overlay');
        app()->instance(PdfDriver::class, $driver);

        Http::fake([
            // Like the renderer: the caller's page limit is enforced there.
            'https://internal.test/__pdf/document/inspect' => fn ($request) => $this->reportPages > (int) ($request['max_pages'] ?? 30)
                ? Http::response(['message' => 'The PDF has too many pages.', 'code' => 'PDF_DOCUMENT_PAGE_LIMIT'], 422)
                : Http::response(['pages' => array_fill(0, $this->reportPages, ['width' => 595.28, 'height' => 841.89])]),
            'https://internal.test/__pdf/render' => Http::response('<!doctype html><html data-pdf-document-overlay>overlay</html>'),
            'https://internal.test/__pdf/document/compose' => Http::response("%PDF-1.4\nsigned annual report\n%%EOF"),
        ]);
    }

    /**
     * @return array<string,mixed>
     */
    protected function annualReportPayload(array $overrides = []): array
    {
        return array_replace([
            'client_name' => 'ישראלה ישראלי',
            'client_email' => 'client@example.test',
            'client_phone' => '',
            'tax_year' => 2025,
            'source_pdf' => UploadedFile::fake()->createWithContent('report-2025.pdf', $this->reportBytes),
            'signature_page' => $this->reportPages,
            'signature_x' => 0.06,
            'signature_y' => 0.84,
            'signature_width' => 0.34,
            'signature_height' => 0.09,
            'identity_method' => AnnualReportRequest::METHOD_OTP,
            'delivery_channel' => AnnualReportRequest::CHANNEL_EMAIL,
            'attestation_identification' => AnnualReportRequest::IDENTIFICATION_IN_PERSON,
            'attestation_contact_ownership' => '1',
            'attestation_version' => AnnualReportStatements::ATTESTATION_VERSION,
        ], $overrides);
    }

    protected function sendAnnualReport(array $overrides = [], array $server = []): TestResponse
    {
        return $this->withServerVariables($server)->post(
            route('open.workspaces.annual-reports.store', $this->workspace),
            $this->annualReportPayload($overrides),
            ['Accept' => 'application/json'],
        );
    }

    /**
     * Send a report and return the request and the link token the client got.
     *
     * @return array{0:AnnualReportRequest,1:string}
     */
    protected function sentAnnualReport(array $overrides = [], array $server = []): array
    {
        $id = $this->sendAnnualReport($overrides, $server)->assertCreated()->json('request.id');
        $request = AnnualReportRequest::query()->where('uuid', $id)->firstOrFail();

        return [$request, $this->linkTokenFor($request)];
    }

    protected function linkTokenFor(AnnualReportRequest $request): string
    {
        $token = null;
        Mail::assertQueued(AnnualReportInvitationMail::class, function (AnnualReportInvitationMail $mail) use ($request, &$token) {
            if ($mail->request->id !== $request->id) {
                return false;
            }
            $token = substr($mail->signingUrl, strrpos($mail->signingUrl, '/') + 1);

            return true;
        });

        return (string) $token;
    }

    /** The newest one-time code mailed to the client. */
    protected function lastCode(): string
    {
        $code = null;
        Mail::assertSent(SignerIdentityCodeMail::class, function (SignerIdentityCodeMail $mail) use (&$code) {
            $code = $mail->code;

            return true;
        });

        return (string) $code;
    }

    /**
     * Ask for a code and confirm it, as the client.
     *
     * @return string the access token
     */
    protected function verifyAsClient(string $token): string
    {
        $this->actingAsGuest();
        $this->postJson(route('annual-report-signing.code', $token))->assertOk();

        return (string) $this->postJson(route('annual-report-signing.verify', $token), ['code' => $this->lastCode()])
            ->assertOk()->json('access_token');
    }

    /** @return array<string,string> */
    protected function accessHeader(string $access): array
    {
        return ['X-Annual-Report-Access' => $access];
    }

    /**
     * Open the document and confirm reading it.
     *
     * @return array<string,mixed> the document payload
     */
    protected function openAndConfirm(string $token, string $access): array
    {
        $document = $this->getJson(route('annual-report-signing.document', $token), $this->accessHeader($access))
            ->assertOk()->json();
        $this->postJson(route('annual-report-signing.read-confirmation', $token), [
            'version' => $document['read_confirmation']['version'],
            'sha256' => $document['read_confirmation']['sha256'],
            'document_sha256' => $document['document_template']['sha256'],
        ], $this->accessHeader($access))->assertOk();

        return $document;
    }

    /** @return array<string,mixed> */
    protected function signPayload(array $document, array $overrides = []): array
    {
        return array_replace([
            'signature' => $this->drawnSignature,
            'document_template_hash' => $document['document_template']['revision_hash'],
            'consent' => [
                'accepted' => true,
                'disclosure_version' => 'pdf-v2',
                'disclosure_hash' => str_repeat('a', 64),
                'agreement_locale' => 'he',
                'accepted_at' => now()->toIso8601String(),
            ],
        ], $overrides);
    }
}
