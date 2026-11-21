<?php

use App\Models\Evidence\EvidenceObject;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Rendering\CompletionCertificateRenderer;
use App\Services\Evidence\Rendering\SignedDocumentRenderer;
use App\Services\Pdf\BrowsershotPdfDriver;
use App\Services\Pdf\PdfDriver;
use Illuminate\Support\Facades\Storage;

/*
 * BrowsershotPdfDriver prints on its first attempt only once the document's
 * root says data-pdf-paginated="ready". The completion certificate and the
 * signed document are static and system-fonted, so they say it in their
 * markup. Before they did, every evidence render waited out both pagination
 * timeouts and logged two warnings before it printed.
 */

function evrSignaturePng(): string
{
    return base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=');
}

function evrStage(EvidenceRequest $request, string $role, string $mediaType, string $bytes): EvidenceObject
{
    $digest = Digest::of($bytes);
    $path = 'evidence/staging/'.$request->id.'/'.Digest::hexOf($digest);
    Storage::disk('local')->put($path, $bytes);

    return EvidenceObject::query()->create([
        'evidence_request_id' => $request->id,
        'role' => $role,
        'media_type' => $mediaType,
        'bytes' => strlen($bytes),
        'digest' => $digest,
        'disk' => 'local',
        'path' => $path,
        'plane_state' => 'staged',
    ]);
}

function evrRequest(string $direction = 'rtl', string $capacity = 'self'): EvidenceRequest
{
    Storage::fake('local');
    $language = $direction === 'rtl' ? 'he' : 'en';
    $title = $direction === 'rtl' ? 'הסכם שירות' : 'Service agreement';

    $request = EvidenceRequest::factory()->create([
        'workspace_id' => 7,
        'form_id' => 42,
        'signer_capacity' => $capacity,
        'status' => EvidenceRequest::STATUS_COMPLETED,
        'completion_digest' => Digest::of('completion'),
        'completed_at' => now(),
    ]);

    $definition = ['title' => $title, 'properties' => [], 'language' => $language, 'layout_rtl' => $direction === 'rtl'];
    $definitionRow = evrStage($request, 'definition', 'application/json', CanonicalJson::encode([
        'type' => 'formy.evidence.form-definition/v1',
        'form_id' => '42',
        'definition_digest' => Digest::of(CanonicalJson::encode($definition)),
        'definition' => $definition,
    ]));
    $signature = evrStage($request, 'signature_image', 'image/png', evrSignaturePng());

    $approvalRow = evrStage($request, 'approval_input', 'application/json', CanonicalJson::encode([
        'type' => 'formy.evidence.approval-input/v1',
        'request_id' => $request->id,
        'form' => [
            'id' => '42',
            'title' => $title,
            'language' => $language,
            'direction' => $direction,
            'definition_digest' => $definitionRow->digest,
            'definition_object' => $definitionRow->digest,
        ],
        'signer_capacity' => [
            'code' => $capacity,
            'declared' => true,
            'statement' => $capacity === 'self' ? null : trans("evidence.capacity_statements.{$capacity}", [], 'he'),
        ],
        'content' => [
            ['kind' => 'block', 'id' => 'terms', 'block_type' => 'nf-text', 'text' => 'תנאי השירות'],
            ['kind' => 'field', 'id' => 'name', 'field_type' => 'text', 'label' => 'שם', 'value' => 'דוגמה'],
            ['kind' => 'field', 'id' => 'sig', 'field_type' => 'signature', 'label' => 'חתימה', 'value' => [
                'media_type' => 'image/png',
                'bytes' => strlen(evrSignaturePng()),
                'digest' => $signature->digest,
            ]],
        ],
        'disclosure' => ['version' => 'he-v2', 'text' => 'אני מאשר/ת חתימה אלקטרונית', 'locale' => 'he'],
    ]));

    $consentRow = evrStage($request, 'consent_event', 'application/json', CanonicalJson::encode([
        'type' => 'formy.evidence.consent-event/v1',
        'request_id' => $request->id,
        'approval_input' => $approvalRow->digest,
        'verification' => ['channel' => 'email_otp'],
        'platform_recorded_at' => '2026-09-23T05:53:23.940Z',
    ]));

    $request->forceFill([
        'definition_digest' => $definitionRow->digest,
        'approval_input_digest' => $approvalRow->digest,
        'consent_event_digest' => $consentRow->digest,
    ])->save();

    return $request->fresh();
}

function evrCapturingDriver(): PdfDriver
{
    $driver = new class () implements PdfDriver {
        /** @var list<string> */
        public array $html = [];

        public function htmlToPdf(string $html): string
        {
            $this->html[] = $html;

            return "%PDF-1.4\n%%EOF\n";
        }

        public function producesRealPdfs(): bool
        {
            return true;
        }
    };
    app()->instance(PdfDriver::class, $driver);

    return $driver;
}

/** The root element, read the way the browser reads it. */
function evrRoot(string $html): DOMElement
{
    $document = new DOMDocument();
    $previous = libxml_use_internal_errors(true);
    $document->loadHTML($html, LIBXML_NONET);
    libxml_clear_errors();
    libxml_use_internal_errors($previous);

    return $document->documentElement;
}

/**
 * Anything that could still be loading or running once the page is parsed.
 * A static ready flag is only true while this stays empty.
 *
 * @return list<string>
 */
function evrPending(string $html): array
{
    preg_match_all('/<script\b|<link\b|@import|url\(|\b(?:src|href)\s*=\s*+["\']?+(?!data:)[^"\'\s>]*/i', $html, $matches);

    return $matches[0];
}

it('sets the flag that BrowsershotPdfDriver waits for', function () {
    $predicate = (new ReflectionClassConstant(BrowsershotPdfDriver::class, 'PAGINATED_PREDICATE'))->getValue();

    expect($predicate)->toBe("document.documentElement.getAttribute('data-pdf-paginated') === 'ready'");
});

it('prints the completion certificate as soon as it is parsed', function () {
    $driver = evrCapturingDriver();
    $request = evrRequest(capacity: 'organization_representative');

    expect(app(CompletionCertificateRenderer::class)->render($request))->toBe("%PDF-1.4\n%%EOF\n")
        ->and($driver->html)->toHaveCount(1);

    $html = $driver->html[0];
    $root = evrRoot($html);
    expect($root->getAttribute('data-pdf-paginated'))->toBe('ready')
        ->and($root->getAttribute('lang'))->toBe('he')
        ->and($root->getAttribute('dir'))->toBe('rtl')
        ->and($html)->toContain('אישור השלמה')
        ->and($html)->toContain('התפקיד הוצהר על ידי החותם ולא נבדק על ידי Formy.')
        ->and($html)->toContain('not a certificate issued by a certification authority')
        ->and($html)->toContain('not a secure or certified electronic signature')
        ->and($html)->toContain('Server times are not trusted timestamps')
        ->and($html)->toContain('No independent security audit has been performed yet')
        ->and($html)->toContain('30 days from sealing')
        ->and($html)->toContain('the United States')
        ->and($html)->toContain("not the signer's identity or authority")
        ->and($html)->toContain((string) $request->completion_digest)
        ->and(evrPending($html))->toBe([]);
});

it('does not render a protected certificate for incomplete or standard evidence', function (string $profile, string $status) {
    $driver = evrCapturingDriver();
    $request = new EvidenceRequest(['profile' => $profile, 'status' => $status]);

    expect(fn () => app(CompletionCertificateRenderer::class)->render($request))
        ->toThrow(LogicException::class, 'requires completed protected evidence');
    expect($driver->html)->toBe([]);
})->with([
    'pending protection' => [EvidenceRequest::PROFILE_PROTECTED, EvidenceRequest::STATUS_PROCESSING],
    'ended protection' => [EvidenceRequest::PROFILE_PROTECTED, EvidenceRequest::STATUS_FAILED],
    'standard evidence' => [EvidenceRequest::PROFILE_STANDARD, EvidenceRequest::STATUS_COMPLETED],
]);

it('prints the signed document as soon as it is parsed', function (string $direction, string $language) {
    $driver = evrCapturingDriver();
    $request = evrRequest(direction: $direction, capacity: 'organization_representative');

    expect(app(SignedDocumentRenderer::class)->render($request))->toBe("%PDF-1.4\n%%EOF\n")
        ->and($driver->html)->toHaveCount(1);

    $html = $driver->html[0];
    $root = evrRoot($html);
    expect($root->getAttribute('data-pdf-paginated'))->toBe('ready')
        ->and($root->getAttribute('lang'))->toBe($language)
        ->and($root->getAttribute('dir'))->toBe($direction)
        ->and($html)->toContain('src="data:image/png;base64,'.base64_encode(evrSignaturePng()).'"')
        ->and($html)->toContain('אני מצהיר/ה שאני חותם/ת בשם ארגון')
        ->and(evrPending($html))->toBe([]);
})->with([
    'right to left' => ['rtl', 'he'],
    'left to right' => ['ltr', 'en'],
]);
