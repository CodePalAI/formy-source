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
final class BrowsershotPdfDriver implements PdfDriver, SharesBrowserSession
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

    /**
     * The images a document must not print without: a signature (drawn,
     * stamped, in a document zone, or in the certificate's chain). A render
     * where one of them did not load fails (PdfRequiredImageMissing) rather
     * than print a broken-image icon where the signature belongs. Kept in
     * sync with `client/lib/forms/pdf/buildPdfHtml.js`.
     */
    public const REQUIRED_IMAGE_SELECTOR = 'img.pdf-block__signature-image, .pdf-block__signature img, img.pdf-document-zone__signature, '
        .'.pdf-certificate__audit-signature img, .pdf-certificate__typed-stamp img, .pdf-certificate__stamp-image img';

    /** Milliseconds to allow for that signal. The document's own cap is 5s. */
    private const PAGINATION_TIMEOUT_MS = 8000;

    /** Inside withSharedBrowser(): renders may connect to one browser for the whole batch. */
    private bool $batching = false;

    /** The batch's browser, started lazily on the first render that needs it. */
    private ?ChromeSession $session = null;

    /**
     * Set once the shared browser failed to start or failed a render: the rest
     * of the batch launches a browser per render, which is the behaviour every
     * render had before sharing existed.
     */
    private bool $sharingDisabled = false;

    /**
     * What the batch is (form, export, pass), from the caller, attached to
     * every report about its shared browser.
     *
     * @var array<string, mixed>
     */
    private array $batchContext = [];

    /** How many PDFs the batch has started rendering; the next one's 0-based index. */
    private int $renderedInBatch = 0;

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
        //   1. Wait for the network (the document's images on Formy's storage),
        //      then for the document to repaginate. The fonts are embedded in
        //      the document as data: URLs, so they need no host; the in-document
        //      script waits for them to decode before it measures pages.
        //   2. Skip the network wait. A slow or unreachable storage host costs
        //      an image, not correctness — but pagination is still measured.
        //      Never a signature: a render that lost one fails on every rung
        //      (REQUIRED_IMAGE_SELECTOR), so it is retried, not printed without.
        //   3. Take whatever renders. Only reached if the in-document script
        //      never signalled at all, where the server-side estimate stands.
        $attempts = $documentOverlay ? [
            ['network' => false, 'paginated' => true],
        ] : [
            ['network' => true, 'paginated' => true],
            ['network' => false, 'paginated' => true],
            ['network' => false, 'paginated' => false],
        ];

        $pdfIndex = $this->renderedInBatch++;
        // Cleared once this document has failed in a browser of its own as well
        // as in the shared one: its remaining attempts skip the shared browser.
        $throughShared = true;
        $last = null;
        foreach ($attempts as $index => $attempt) {
            try {
                $pdf = $this->renderAttempt($html, $config, $attempt['network'], $attempt['paginated'], $pdfIndex, $throughShared);
                if ($index > 0) {
                    PdfLog::warning('PdfRenderDegraded', 'PDF rendered only after dropping guarantees.', [
                        'attempt' => $index + 1,
                        'wait_for_network_idle' => $attempt['network'],
                        'wait_for_pagination' => $attempt['paginated'],
                    ] + $this->batchContext);
                }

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
                    if ($e instanceof PdfRequiredImageMissing) {
                        report($e);
                    }
                    PdfLog::warning('PdfOverlayFailed', 'An original-document PDF overlay did not render.', [
                        'reason' => $this->overlayFailureReason($e),
                    ] + $this->batchContext);
                    throw new RuntimeException('Browsershot failed to render the original PDF overlay: '.$e->getMessage(), 0, $e);
                }

                $last = $e;
                PdfLog::warning('PdfRenderRetry', 'Browsershot render attempt failed; retrying with fewer guarantees.', [
                    'attempt' => $index + 1,
                    'wait_for_network_idle' => $attempt['network'],
                    'wait_for_pagination' => $attempt['paginated'],
                    'exception' => $e instanceof PdfRequiredImageMissing ? $e->getMessage() : mb_substr($e->getMessage(), 0, 500),
                ] + $this->batchContext);
            }
        }

        $failure = new RuntimeException('Browsershot failed to render the PDF: '.$last?->getMessage(), 0, $last);
        PdfLog::warning('PdfRenderFailed', 'Browsershot failed to render the PDF on every attempt.', [
            'reason' => $last instanceof PdfRequiredImageMissing ? 'required_image_missing' : 'render_failed',
        ] + $this->batchContext);
        if ($last instanceof PdfRequiredImageMissing) {
            // Never absorbed: whoever retries or gives up, the missing
            // signature is seen.
            report($last);
        }

        throw $failure;
    }

    public function withSharedBrowser(callable $work, array $context = []): mixed
    {
        if ($this->batching || ! class_exists(\Spatie\Browsershot\Browsershot::class)) {
            return $work();
        }

        $this->batching = true;
        $this->sharingDisabled = false;
        $this->batchContext = $context;
        $this->renderedInBatch = 0;

        try {
            return $work();
        } finally {
            $this->batching = false;
            $this->batchContext = [];
            $this->renderedInBatch = 0;
            $this->closeSession();
        }
    }

    /**
     * One render with one set of guarantees.
     *
     * Through the batch's shared browser when there is one: the render gets a
     * fresh browser context there, its own private HOME and TMPDIR (as every
     * render does, see IsolatedBrowsershot::callBrowser()), and every
     * protection of the isolated runner (env -i, setContent, the request
     * allowlist, the CSP). A render that fails there is rendered again, with
     * the same guarantees, in a browser of its own: a fault in the shared
     * browser must never cost a document a fidelity guarantee that a fresh
     * launch would have kept. Whatever fails in that fresh browser fails
     * exactly as it did before sharing existed.
     *
     * Which of the two is to blame decides what is reported:
     *   - the shared Chromium is gone: it is reported, and the batch goes on
     *     with a browser per PDF;
     *   - the render fails through the shared Chromium but succeeds in a
     *     browser of its own: sharing is at fault, so the same;
     *   - it fails in a browser of its own too: the document is at fault (for
     *     instance it never signals its pagination), not sharing. Its failure
     *     goes up the retry ladder exactly as without sharing, the shared
     *     browser stays in use for the rest of the batch, and this document's
     *     remaining attempts skip it, so a failing document costs one extra
     *     attempt, not one per rung.
     *
     * @param  array<string, mixed>  $config
     */
    private function renderAttempt(string $html, array $config, bool $waitForNetworkIdle, bool $waitForPagination, int $pdfIndex, bool &$throughShared): string
    {
        $sharedFailure = null;
        $endpoint = $throughShared ? $this->sharedEndpoint($config, $pdfIndex) : null;
        if ($endpoint !== null) {
            try {
                $browsershot = $this->build($html, $config, $waitForNetworkIdle, $waitForPagination)
                    ->setWSEndpoint($endpoint);
                $pdf = $browsershot->pdf();
                $this->inspectRender($browsershot);

                return $pdf;
            } catch (Throwable $e) {
                if ($this->isRejectedInput($e)) {
                    throw $e;
                }

                if ($this->session?->isRunning()) {
                    $sharedFailure = $e;
                } else {
                    $this->abandonSharedBrowser($e, $pdfIndex);
                }
            }
        }

        $browsershot = $this->build($html, $config, $waitForNetworkIdle, $waitForPagination);
        try {
            $pdf = $browsershot->pdf();
        } catch (Throwable $e) {
            if ($sharedFailure !== null) {
                $throughShared = false;
                Log::warning('A render failed through the shared Chromium and again in a browser of its own; the document is at fault, not sharing.', [
                    'shared_exception' => $sharedFailure->getMessage(),
                    'exception' => $e->getMessage(),
                ] + $this->batchContext + ['pdf_index' => $pdfIndex]);
            }

            throw $e;
        }
        $this->inspectRender($browsershot);

        if ($sharedFailure !== null) {
            $this->abandonSharedBrowser($sharedFailure, $pdfIndex);
        }

        return $pdf;
    }

    /**
     * @param  array<string, mixed>  $config
     */
    private function sharedEndpoint(array $config, int $pdfIndex): ?string
    {
        if (! $this->batching || $this->sharingDisabled) {
            return null;
        }

        if ($this->session === null) {
            try {
                // Launched with exactly the options a render of this batch would launch with.
                $this->session = ChromeSession::start(
                    $this->build('<!doctype html><html></html>', $config, false, false),
                    (float) ($config['timeout'] ?? 30),
                );
            } catch (Throwable $e) {
                // Not fatal to the batch (every render can still launch its own
                // browser, as before), but a broken browser setup must be seen.
                $this->sharingDisabled = true;
                report(new PdfBrowserIncident(
                    'The shared Chromium for a PDF batch did not start; the batch continues with a browser per PDF: '.$e->getMessage(),
                    $this->incidentContext($pdfIndex, $e->getMessage()),
                    $e,
                ));

                return null;
            }
        }

        return $this->session->wsEndpoint;
    }

    private function abandonSharedBrowser(Throwable $e, int $pdfIndex): void
    {
        $sessionAlive = $this->session?->isRunning() ?? false;
        $browserError = $e->getMessage();
        $sessionOutput = $sessionAlive ? '' : trim((string) $this->session?->errorOutput());
        if ($sessionOutput !== '') {
            $browserError .= "\nShared Chromium output: ".$sessionOutput;
        }

        Log::warning('Render through the shared Chromium failed; the rest of the batch launches a browser per render.', [
            'shared_browser_alive' => $sessionAlive,
            'exception' => $e->getMessage(),
        ] + $this->batchContext + ['pdf_index' => $pdfIndex]);

        // Reported either way: the document still gets its PDF from a browser
        // of its own, but a shared browser that dies, or a render that only
        // fails through it, is a fault in sharing and must be seen rather than
        // absorbed by that fallback. At most once per batch, since sharing
        // stops here.
        report(new PdfBrowserIncident(
            $sessionAlive
                ? 'A render failed through the shared Chromium but not in a browser of its own; the batch continues with a browser per PDF.'
                : 'The shared Chromium exited mid-batch; the batch continues with a browser per PDF.',
            $this->incidentContext($pdfIndex, $browserError) + ['shared_browser_alive' => $sessionAlive],
            $e,
        ));

        $this->sharingDisabled = true;
        $this->closeSession();
    }

    /**
     * What a report about the batch's shared browser carries: the batch (form,
     * export, pass, as the caller gave them), which PDF it happened on, and
     * what the browser said.
     *
     * @return array<string, mixed>
     */
    private function incidentContext(int $pdfIndex, string $browserError): array
    {
        return $this->batchContext + [
            // 0-based, among the PDFs this batch rendered; PDFs reused from
            // storage are not rendered and not counted.
            'pdf_index' => $pdfIndex,
            'browser_error' => mb_substr($browserError, 0, 4000),
        ];
    }

    private function closeSession(): void
    {
        $session = $this->session;
        $this->session = null;
        $session?->close();
    }

    /**
     * What the render could not load, logged so a document that tries to
     * reach outside its allowlist, or loses an image on the way, leaves a
     * trace. URLs are truncated, never fetched. A signature that did not
     * load fails the render (see REQUIRED_IMAGE_SELECTOR).
     */
    private function inspectRender(\Spatie\Browsershot\Browsershot $browsershot): void
    {
        if (! $browsershot instanceof IsolatedBrowsershot) {
            return;
        }
        $refused = $browsershot->refusedRequests();
        if ($refused !== []) {
            PdfLog::warning('PdfRenderRefused', 'PDF render refused requests outside its allowlist.', [
                'count' => count($refused),
                'reasons' => array_values(array_unique(array_column($refused, 'reason'))),
                'hosts' => array_values(array_unique(array_map(fn (array $request) => PdfLog::hostOf($request['url']), $refused))),
                'requests' => PdfLog::describe($refused),
            ] + $this->batchContext);
        }

        $unloaded = $browsershot->unloadedImages();
        if ($unloaded === []) {
            return;
        }
        $required = array_values(array_filter($unloaded, fn (array $image) => $image['required']));
        PdfLog::warning('PdfImageNotLoaded', 'PDF render printed images that did not load.', [
            'count' => count($unloaded),
            'required' => count($required),
            'hosts' => array_values(array_unique(array_map(fn (array $image) => PdfLog::hostOf($image['url']), $unloaded))),
            'images' => PdfLog::describe($unloaded),
        ] + $this->batchContext);
        if ($required !== []) {
            throw new PdfRequiredImageMissing(
                'A signature image in the document did not load; the PDF was not produced without it.',
                ['images' => PdfLog::describe($required, 10), 'refused' => PdfLog::describe($refused, 10)] + $this->batchContext + PdfLog::context(),
            );
        }
    }

    /** Why an overlay failed, from the document's own verdict, when it gave one. */
    private function overlayFailureReason(Throwable $e): string
    {
        if ($e instanceof PdfRequiredImageMissing) {
            return 'required_image_missing';
        }

        return preg_match('/Original PDF overlay failed: ([a-z-]+)/', $e->getMessage(), $match) === 1 ? $match[1] : 'render_failed';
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
    private function build(string $html, array $config, bool $waitForNetworkIdle, bool $waitForPagination): IsolatedBrowsershot
    {
        $allowedHosts = PdfRenderPolicy::allowedHosts();
        $allowedPathPrefixes = PdfRenderPolicy::allowedPathPrefixes();
        $browsershot = IsolatedBrowsershot::html(PdfRenderPolicy::withContentSecurityPolicy($html, $allowedHosts, $allowedPathPrefixes))
            ->setOption('allowedHosts', $allowedHosts)
            ->setOption('allowedPathPrefixes', $allowedPathPrefixes)
            ->setOption('requiredImageSelector', self::REQUIRED_IMAGE_SELECTOR)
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
