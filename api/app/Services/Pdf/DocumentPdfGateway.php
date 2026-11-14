<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Client\Response;
use Illuminate\Validation\ValidationException;
use RuntimeException;

final class DocumentPdfGateway
{
    /** What an ordinary original-PDF upload may be. */
    public const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
    public const MAX_PAGES = 30;

    /** What an annual report (AnnualReportRequests) may be. */
    public const ANNUAL_REPORT_MAX_SOURCE_BYTES = 25 * 1024 * 1024;
    public const ANNUAL_REPORT_MAX_PAGES = 100;

    /**
     * The largest source any stored descriptor may describe: the ceiling every
     * reader checks, whichever upload path created it. Each upload path still
     * enforces its own limit.
     */
    public const STORED_MAX_SOURCE_BYTES = self::ANNUAL_REPORT_MAX_SOURCE_BYTES;
    public const STORED_MAX_PAGES = self::ANNUAL_REPORT_MAX_PAGES;

    /** The composed PDF: the source plus the overlay and certificate pages. */
    public const MAX_COMPOSED_BYTES = 64 * 1024 * 1024;

    public static function isOverlayHtml(string $html): bool
    {
        return preg_match('/\A\s*<!doctype html>\s*<html\b[^>]*\sdata-pdf-document-overlay(?:\s|=|>)/i', $html) === 1;
    }

    public function __construct(
        private readonly Factory $http,
        private readonly PdfPayloadSigner $signer,
    ) {
    }

    public function inspect(
        int $formId,
        string $source,
        int $maxPages = self::MAX_PAGES,
        int $maxBytes = self::MAX_SOURCE_BYTES,
    ): array {
        $maxPages = min($maxPages, self::STORED_MAX_PAGES);
        $maxBytes = min($maxBytes, self::STORED_MAX_SOURCE_BYTES);
        $response = $this->post('inspect', [
            'token' => $this->signer->signPreview($formId),
            'form_id' => $formId,
            'source_pdf' => base64_encode($source),
            // The renderer enforces the caller's limits, so an over-long PDF is
            // refused as an invalid upload rather than a renderer failure.
            'max_pages' => $maxPages,
            'max_bytes' => $maxBytes,
        ]);

        if (in_array($response->status(), [400, 413, 422], true)) {
            throw ValidationException::withMessages([
                'source_pdf' => trans('document_signing.invalid_pdf'),
            ]);
        }
        if (! $response->successful()) {
            throw $this->failure('inspection', $response);
        }

        $pages = $response->json('pages');
        if (! is_array($pages) || ! array_is_list($pages) || count($pages) < 1 || count($pages) > self::STORED_MAX_PAGES) {
            throw new RuntimeException('Document PDF inspection returned invalid pages.');
        }
        if (count($pages) > $maxPages) {
            // A renderer that predates the per-request limit enforces only its
            // own ceiling; the caller's limit still holds.
            throw ValidationException::withMessages([
                'source_pdf' => trans('document_signing.invalid_pdf'),
            ]);
        }
        foreach ($pages as $page) {
            foreach (['width', 'height'] as $dimension) {
                $value = is_array($page) ? ($page[$dimension] ?? null) : null;
                if (! is_numeric($value) || ! is_finite((float) $value) || $value < 72 || $value > 2000) {
                    throw new RuntimeException('Document PDF inspection returned an invalid page size.');
                }
            }
        }

        return array_map(fn (array $page) => [
            'width' => (float) $page['width'],
            'height' => (float) $page['height'],
        ], $pages);
    }

    public function compose(int $formId, ?int $submissionId, string $source, string $overlay): string
    {
        $response = $this->post('compose', [
            'token' => $submissionId === null
                ? $this->signer->signPreview($formId)
                : $this->signer->signSubmission($formId, $submissionId),
            'form_id' => $formId,
            'submission_id' => $submissionId,
            'source_pdf' => base64_encode($source),
            'overlay_pdf' => base64_encode($overlay),
        ]);

        if (! $response->successful() || ! str_starts_with($response->body(), '%PDF-')
            || strlen($response->body()) > self::MAX_COMPOSED_BYTES) {
            throw $this->failure('composition', $response);
        }

        return $response->body();
    }

    private function failure(string $action, Response $response): RuntimeException
    {
        $detail = $response->json('message');

        return new RuntimeException('Document PDF '.$action.' failed with HTTP '.$response->status()
            .(is_string($detail) ? ': '.mb_substr($detail, 0, 400) : '.'));
    }

    private function post(string $action, array $body): Response
    {
        $base = (string) config('pdf.document_service_url');
        if ($base === '') {
            throw new RuntimeException('The internal document PDF service is not configured.');
        }

        try {
            return $this->http->timeout((int) config('pdf.browsershot.timeout', 30))
                ->acceptJson()->asJson()->withoutRedirecting()
                ->post(rtrim($base, '/').'/'.$action, $body);
        } catch (ConnectionException $exception) {
            throw new RuntimeException('The internal document PDF service could not be reached.', previous: $exception);
        }
    }
}
