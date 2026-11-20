<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use Illuminate\Support\Facades\Log;
use RuntimeException;
use Throwable;

/**
 * Formy PDF feature — production driver backed by `spatie/browsershot`.
 *
 * Wrapped in a `class_exists()` guard so the class file can be loaded in
 * environments without the package installed; `htmlToPdf()` then throws
 * a deterministic, actionable error instead of a class-not-found
 * fatal. Once `composer require spatie/browsershot` is run and the
 * Chromium dependencies are present in the docker image, this driver
 * just works without further code changes.
 *
 * Configuration lives in `config/pdf.php` under the `browsershot` key:
 *   - node_binary, npm_binary, chrome_path: paths inside the api container.
 *   - extra_args: Chromium flags (`--no-sandbox` is required in docker).
 *   - timeout: Browsershot navigation timeout in seconds.
 */
final class BrowsershotPdfDriver implements PdfDriver
{
    /**
     * JS predicate the printable document satisfies once it has repaginated
     * itself against its own real layout. Kept in sync with
     * `client/lib/forms/pdf/measuredPagination.js`.
     */
    private const PAGINATED_PREDICATE = "document.documentElement.getAttribute('data-pdf-paginated') === 'ready'";

    private const DOCUMENT_READY_PREDICATE = <<<'JS'
(() => {
    const root = document.documentElement;
    if (root.getAttribute('data-pdf-document-ready') === 'error' || root.hasAttribute('data-pdf-document-error')) {
        throw new Error('Original PDF overlay failed: ' + root.getAttribute('data-pdf-document-error'));
    }
    return root.getAttribute('data-pdf-document-ready') === 'ready';
})()
JS;

    /** Milliseconds to allow for that signal. The document's own cap is 5s. */
    private const PAGINATION_TIMEOUT_MS = 8000;

    public function producesRealPdfs(): bool
    {
        return class_exists(\Spatie\Browsershot\Browsershot::class);
    }

    public function htmlToPdf(string $html): string
    {
        if (! class_exists(\Spatie\Browsershot\Browsershot::class)) {
            throw new RuntimeException(
                'spatie/browsershot is not installed. '
                .'Run `composer require spatie/browsershot` and rebuild the api container with Chromium.'
            );
        }

        $config = (array) config('pdf.browsershot', []);
        $documentOverlay = DocumentPdfGateway::isOverlayHtml($html);

        // Each attempt drops one fidelity guarantee, because a slightly worse
        // document always beats a failed export.
        //
        //   1. Wait for the webfonts, then for the document to repaginate. The
        //      Hebrew face arrives from a stylesheet, and printing before it
        //      resolves swaps in a fallback with different advance widths —
        //      which changes wrapping, and therefore where pages break.
        //   2. Skip the network wait. The api image ships Noto Sans Hebrew
        //      locally, so an unreachable font host costs fidelity, not
        //      correctness — but pagination is still measured.
        //   3. Take whatever renders. Only reached if the in-document script
        //      never signalled at all, where the server-side estimate stands.
        $attempts = $documentOverlay ? [
            ['network' => false, 'paginated' => true],
        ] : [
            ['network' => true, 'paginated' => true],
            ['network' => false, 'paginated' => true],
            ['network' => false, 'paginated' => false],
        ];

        $last = null;
        foreach ($attempts as $index => $attempt) {
            try {
                $browsershot = $this->build($html, $config, $attempt['network'], $attempt['paginated']);
                $pdf = $browsershot->pdf();
                $this->reportRefusals($browsershot);

                return $pdf;
            } catch (Throwable $e) {
                // Some failures are verdicts on the input, not on the render.
                // Browsershot rejects the document before Chromium starts when
                // it contains a `file:`/`view-source` token or a local-host
                // reference, and every attempt re-submits the identical string
                // — so retrying buys nothing, costs three times the latency,
                // and buries the real cause under two misleading warnings
                // about guarantees that were never the problem.
                if ($this->isRejectedInput($e)) {
                    throw new RuntimeException('Browsershot rejected the document: '.$e->getMessage(), 0, $e);
                }
                if ($documentOverlay) {
                    throw new RuntimeException('Browsershot failed to render the original PDF overlay: '.$e->getMessage(), 0, $e);
                }

                $last = $e;
                Log::warning('Browsershot render attempt failed; retrying with fewer guarantees.', [
                    'attempt' => $index + 1,
                    'wait_for_network_idle' => $attempt['network'],
                    'wait_for_pagination' => $attempt['paginated'],
                    'exception' => $e->getMessage(),
                ]);
            }
        }

        throw new RuntimeException('Browsershot failed to render the PDF: '.$last?->getMessage(), 0, $last);
    }

    /**
     * Requests the renderer refused, logged so a document that tries to reach
     * outside its allowlist leaves a trace. URLs are truncated, never fetched.
     */
    private function reportRefusals(\Spatie\Browsershot\Browsershot $browsershot): void
    {
        if (! $browsershot instanceof IsolatedBrowsershot) {
            return;
        }
        $refused = $browsershot->refusedRequests();
        if ($refused === []) {
            return;
        }
        Log::warning('PDF render refused requests outside its allowlist.', [
            'count' => count($refused),
            'requests' => array_slice($refused, 0, 20),
        ]);
    }

        /**
     * Did Browsershot refuse the input outright, rather than fail to render it?
     *
     * These are raised by `setHtml()` / `setUrl()` during construction, before
     * any browser is launched, so they are deterministic in the html argument
     * and identical on every attempt.
     */
    private function isRejectedInput(Throwable $e): bool
    {
        return $e instanceof \Spatie\Browsershot\Exceptions\HtmlIsNotAllowedToContainFile
            || $e instanceof \Spatie\Browsershot\Exceptions\FileUrlNotAllowed
            || $e instanceof \Spatie\Browsershot\Exceptions\FileDoesNotExistException;
    }

    /**
     * @param  array<string, mixed>  $config
     */
    private function build(string $html, array $config, bool $waitForNetworkIdle, bool $waitForPagination): \Spatie\Browsershot\Browsershot
    {
        $allowedHosts = PdfRenderPolicy::allowedHosts();
        $browsershot = IsolatedBrowsershot::html(PdfRenderPolicy::withContentSecurityPolicy($html, $allowedHosts))
            ->setOption('allowedHosts', $allowedHosts)
            ->format('A4')
            ->showBackground()
            ->emulateMedia('print')
            ->timeout((int) ($config['timeout'] ?? 30));
        $documentOverlay = DocumentPdfGateway::isOverlayHtml($html);
        if ($documentOverlay) {
            $browsershot->setOption('preferCSSPageSize', true)->setOption('omitBackground', true);
        }

        if ($waitForNetworkIdle) {
            $browsershot->waitUntilNetworkIdle();
        }

        if ($waitForPagination) {
            $browsershot->waitForFunction(
                $documentOverlay ? self::DOCUMENT_READY_PREDICATE : self::PAGINATED_PREDICATE,
                null,
                self::PAGINATION_TIMEOUT_MS,
            );
        }

        if (! empty($config['node_binary'])) {
            $browsershot->setNodeBinary((string) $config['node_binary']);
        }
        if (! empty($config['npm_binary'])) {
            $browsershot->setNpmBinary((string) $config['npm_binary']);
        }
        if (! empty($config['node_module_path'])) {
            $browsershot->setNodeModulePath((string) $config['node_module_path']);
        }
        if (! empty($config['chrome_path'])) {
            $browsershot->setChromePath((string) $config['chrome_path']);
        }

        $extraArgs = (array) ($config['extra_args'] ?? []);
        if ($extraArgs !== []) {
            $browsershot->addChromiumArguments($extraArgs);
        }

        return $browsershot;
    }
}
