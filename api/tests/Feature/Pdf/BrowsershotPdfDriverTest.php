<?php

declare(strict_types=1);

use App\Services\Pdf\BrowsershotPdfDriver;
use App\Services\Pdf\DocumentPdfGateway;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Log;

/*
| Browsershot refuses a document that merely *contains* `file:/`,
| `view-source`, or a local-host reference — anywhere, including inside a
| comment — and it does so in `setHtml()`, before any browser is launched.
|
| That verdict is on the html argument, so it is identical on every attempt.
| Running the retry ladder against it triples the latency, emits two warnings
| about fidelity guarantees that were never the problem, and buries the real
| cause underneath them. Production showed exactly that: three
| "retrying with fewer guarantees" lines above the one line that mattered.
*/

/** A document Browsershot rejects outright, for the reason the customer hit. */
function rejectedHtml(): string
{
    return '<!doctype html><html><body><!-- renders from a file:// temp file --></body></html>';
}

it('fails fast when Browsershot rejects the document', function (): void {
    Log::spy();

    $thrown = null;

    try {
        (new BrowsershotPdfDriver())->htmlToPdf(rejectedHtml());
    } catch (Throwable $exception) {
        $thrown = $exception;
    }

    expect($thrown)->toBeInstanceOf(RuntimeException::class)
        ->and($thrown->getMessage())->toContain('Browsershot rejected the document');

    // The distinguishing behaviour: no retry ladder, so no misleading warnings.
    Log::shouldNotHaveReceived('warning');
})->skip(
    ! class_exists(\Spatie\Browsershot\Browsershot::class),
    'spatie/browsershot is not installed.'
);

it('still retries a genuine render failure', function (): void {
    // The ladder exists for timing and fidelity failures — a font that never
    // arrives, a pagination signal that never fires. Fixing the fast path must
    // not quietly disable it, so this pins the other branch with a chrome
    // binary that cannot exist.
    config()->set('pdf.browsershot.chrome_path', '/nonexistent/chromium-'.uniqid());

    Log::spy();

    $thrown = null;

    try {
        (new BrowsershotPdfDriver())->htmlToPdf('<!doctype html><html><body>ok</body></html>');
    } catch (Throwable $exception) {
        $thrown = $exception;
    }

    expect($thrown)->toBeInstanceOf(RuntimeException::class)
        ->and($thrown->getMessage())->toContain('Browsershot failed to render the PDF');

    Log::shouldHaveReceived('warning')
        ->withArgs(fn (string $message) => str_contains($message, 'retrying with fewer guarantees'))
        ->times(3);
})->skip(
    ! class_exists(\Spatie\Browsershot\Browsershot::class),
    'spatie/browsershot is not installed.'
);

it('uses actual Puppeteer CSS-size and transparency options for document overlays', function () {
    $html = '<!doctype html><html data-pdf-document-overlay><body></body></html>';
    $driver = new BrowsershotPdfDriver();
    $build = new ReflectionMethod($driver, 'build');
    $shot = $build->invoke($driver, $html, [], false, true);
    try {
        $options = $shot->createPdfCommand()['options'];
        expect($options['preferCSSPageSize'])->toBeTrue()
            ->and($options['omitBackground'])->toBeTrue()
            ->and($options['function'])->toContain('data-pdf-document-ready')
            ->and($options['function'])->toContain('throw new Error');
    } finally {
        (new ReflectionMethod($shot, 'cleanupTemporaryHtmlFile'))->invoke($shot);
    }
});

it('never retries an original-document overlay with weaker rendering guarantees', function () {
    config()->set('pdf.browsershot.chrome_path', '/nonexistent/document-chromium-'.uniqid());
    Log::spy();
    expect(fn () => (new BrowsershotPdfDriver())->htmlToPdf(
        '<!doctype html><html data-pdf-document-overlay><body></body></html>',
    ))->toThrow(RuntimeException::class, 'failed to render the original PDF overlay');
    Log::shouldNotHaveReceived('warning', fn (string $message) => str_starts_with($message, 'PdfRenderRetry:'));
    Log::shouldHaveReceived('warning')->once()
        ->withArgs(fn (string $message, array $context) => $message === 'PdfOverlayFailed: An original-document PDF overlay did not render.'
            && $context['reason'] === 'render_failed');
});

it('names the reason an overlay gave for failing, without its URLs', function () {
    $driver = new BrowsershotPdfDriver();
    $reason = new ReflectionMethod($driver, 'overlayFailureReason');

    expect($reason->invoke($driver, new RuntimeException('Error: Original PDF overlay failed: asset-error at https://x.test/a.png')))->toBe('asset-error')
        ->and($reason->invoke($driver, new RuntimeException('Original PDF overlay failed: zone-overflow')))->toBe('zone-overflow')
        ->and($reason->invoke($driver, new RuntimeException('Navigation timeout')))->toBe('render_failed');
});

it('only recognizes the document marker on the actual HTML root', function () {
    expect(DocumentPdfGateway::isOverlayHtml('<!doctype html><html data-pdf-document-overlay lang="he">'))->toBeTrue()
        ->and(DocumentPdfGateway::isOverlayHtml('<!doctype html><html><body>data-pdf-document-overlay</body></html>'))->toBeFalse()
        ->and(DocumentPdfGateway::isOverlayHtml('<!doctype html><html><body><html data-pdf-document-overlay></html></body></html>'))->toBeFalse();
});

/*
| The documents rendered here are built from customer-written text, so the
| renderer is boxed in: Formy's runner sets the document as page content and
| aborts every request but data:/blob: URLs and https images on the
| allowlist (the document's fonts are embedded in it); the document carries a CSP; and node and Chromium start from
| an empty environment.
*/

use App\Services\Pdf\ChromeSession;
use App\Services\Pdf\IsolatedBrowsershot;
use App\Services\Pdf\PdfBrowserIncident;
use App\Services\Pdf\PdfRenderPolicy;
use App\Services\Pdf\PdfRequiredImageMissing;

function isolatedBuild(string $html, array $config = [], bool $paginated = false): IsolatedBrowsershot
{
    $driver = new BrowsershotPdfDriver();

    return (new ReflectionMethod($driver, 'build'))->invoke($driver, $html, $config, false, $paginated);
}

it('renders through Formy\'s runner with an allowlist of names only', function () {
    config()->set('filesystems.disks.s3', ['region' => 'eu-west-1', 'bucket' => 'formy-files', 'url' => null, 'endpoint' => null, 'temporary_url_rewrites' => []]);
    config()->set('app.url', 'http://localhost');
    $shot = isolatedBuild('<!doctype html><html><head></head><body>ok</body></html>');
    try {
        $options = $shot->createPdfCommand()['options'];
        expect((new ReflectionProperty($shot, 'binPath'))->getValue($shot))->toBe(resource_path('pdf/isolated-browser.cjs'))
            ->and($options['allowedHosts'])->toContain('formy-files.s3.eu-west-1.amazonaws.com', 'formy-files.s3.amazonaws.com')
            // S3's path-style hosts serve every bucket: only Formy's path on them.
            ->and($options['allowedHosts'])->not->toContain('s3.eu-west-1.amazonaws.com', 's3.amazonaws.com')
            ->and($options['allowedPathPrefixes'])->toBe(['s3.amazonaws.com/formy-files/', 's3.eu-west-1.amazonaws.com/formy-files/'])
            ->and($options['requiredImageSelector'])->toBe(BrowsershotPdfDriver::REQUIRED_IMAGE_SELECTOR)
            ->and($options['allowedHosts'])->not->toContain('localhost', 'fonts.googleapis.com', 'fonts.gstatic.com');
    } finally {
        (new ReflectionMethod($shot, 'cleanupTemporaryHtmlFile'))->invoke($shot);
    }
});

/*
| Production stores files on a path-style S3 disk with no endpoint (the
| default), so a stored file's route answers with a presigned URL on S3's
| global host: https://s3.amazonaws.com/<bucket>/<key>.
*/
function productionLikeS3Disk(): void
{
    config()->set('filesystems.disks.s3', [
        'driver' => 's3',
        'key' => 'AKIAEXAMPLEEXAMPLE00',
        'secret' => str_repeat('x', 40),
        'region' => 'us-east-1',
        'bucket' => 'formy-uploads-000000000000',
        'url' => null,
        'endpoint' => null,
        'use_path_style_endpoint' => true,
        'temporary_url_rewrites' => [],
    ]);
    config()->set('app.url', 'https://formy.test');
    app('filesystem')->forgetDisk('s3');
}

/** Whether the runner's allowlist (hosts, or host/path prefixes) lets $url through. */
function policyAllows(string $url): bool
{
    $parts = parse_url($url);
    $host = strtolower((string) ($parts['host'] ?? ''));
    $place = $host.($parts['path'] ?? '/');
    if (($parts['scheme'] ?? '') !== 'https') {
        return false;
    }
    if (in_array($host, PdfRenderPolicy::allowedHosts(), true)) {
        return true;
    }
    foreach (PdfRenderPolicy::allowedPathPrefixes() as $prefix) {
        if (str_starts_with($place, $prefix)) {
            return true;
        }
    }

    return false;
}

it('lets the renderer load the presigned URL a stored file\'s route redirects to, on a path-style disk', function () {
    productionLikeS3Disk();
    $presigned = \Illuminate\Support\Facades\Storage::disk('s3')->temporaryUrl('forms/1/submissions/sign_layer.png', now()->addMinutes(5));

    expect(parse_url($presigned, PHP_URL_HOST))->toBe('s3.amazonaws.com')
        ->and(policyAllows($presigned))->toBeTrue();

    $html = PdfRenderPolicy::withContentSecurityPolicy('<!doctype html><html><head></head><body></body></html>', PdfRenderPolicy::allowedHosts(), PdfRenderPolicy::allowedPathPrefixes());
    expect($html)->toContain('https://s3.amazonaws.com/formy-uploads-000000000000/');
});

it('allows S3\'s shared path-style hosts only under Formy\'s bucket', function () {
    productionLikeS3Disk();

    expect(PdfRenderPolicy::allowedHosts())->not->toContain('s3.amazonaws.com', 's3.us-east-1.amazonaws.com')
        ->and(policyAllows('https://s3.amazonaws.com/other-bucket/x.png'))->toBeFalse()
        ->and(policyAllows('https://s3.amazonaws.com/formy-uploads-000000000000-evil/x.png'))->toBeFalse()
        ->and(policyAllows('https://s3.us-east-1.amazonaws.com/other-bucket/x.png'))->toBeFalse()
        ->and(policyAllows('https://s3.us-east-1.amazonaws.com/formy-uploads-000000000000/x.png'))->toBeTrue()
        ->and(policyAllows('https://formy-uploads-000000000000.s3.amazonaws.com/x.png'))->toBeTrue();

    // A storage URL with a path names a place on its host, never the host.
    config()->set('filesystems.disks.s3.url', 'https://s3.amazonaws.com/formy-uploads-000000000000');
    expect(PdfRenderPolicy::allowedHosts())->not->toContain('s3.amazonaws.com')
        ->and(policyAllows('https://s3.amazonaws.com/other-bucket/x.png'))->toBeFalse();
});

it('puts a CSP first in the document head that pins the document\'s own scripts', function () {
    $html = PdfRenderPolicy::withContentSecurityPolicy('<!doctype html><html><head><title>x</title></head><body><script>run()</script></body></html>', ['files.formy.test']);
    $head = substr($html, strpos($html, '<head>') + 6);
    $hash = base64_encode(hash('sha256', 'run()', true));
    expect($head)->toStartWith('<meta http-equiv="Content-Security-Policy"')
        ->and($html)->toContain("script-src &#039;sha256-{$hash}&#039;")
        ->and($html)->toContain("frame-src &#039;none&#039;")
        ->and($html)->toContain("base-uri &#039;none&#039;")
        ->and($html)->toContain("form-action &#039;none&#039;")
        ->and($html)->toContain("style-src &#039;unsafe-inline&#039;; font-src data:; img-src data: blob: https://files.formy.test;")
        ->and($html)->not->toContain('fonts.g');
});

it('starts node, and so Chromium, from an empty environment with a private HOME and TMPDIR', function () {
    $shot = isolatedBuild('<!doctype html><html><body>ok</body></html>');
    try {
        $command = $shot->sharedBrowserCommand('/scratch/formy-pdf-x');
        expect($command)->toBeString()->toContain("exec env -i HOME='/scratch/formy-pdf-x' TMPDIR='/scratch/formy-pdf-x' PATH=\"\$PATH\" NODE_PATH=\"\$NODE_PATH\" ");
    } finally {
        (new ReflectionMethod($shot, 'cleanupTemporaryHtmlFile'))->invoke($shot);
    }
});

it('never starts a runner without a private directory', function () {
    $shot = isolatedBuild('<!doctype html><html><body>ok</body></html>');
    try {
        expect(fn () => (new ReflectionMethod($shot, 'getFullCommand'))->invoke($shot, ['url' => 'x', 'action' => 'pdf', 'options' => []]))
            ->toThrow(LogicException::class);
    } finally {
        (new ReflectionMethod($shot, 'cleanupTemporaryHtmlFile'))->invoke($shot);
    }
});

/*
| The same, in a real Chromium. Runs where FORMY_PDF_CHROME_PATH and
| FORMY_PDF_NODE_MODULE_PATH point at a Chromium and a puppeteer install;
| skipped elsewhere. Targets are harmless: a canary environment variable set
| here, and system files whose first line is recognisable.
*/
$realChromium = fn (): bool => is_executable((string) env('FORMY_PDF_CHROME_PATH'))
    && is_dir((string) env('FORMY_PDF_NODE_MODULE_PATH'));

// The PDF browser workflow (.github/workflows/pdf-browser.yml) sets this, so
// a Chromium it failed to install fails the run instead of skipping it.
it('has a real Chromium where the run requires one', function () use ($realChromium) {
    expect($realChromium())->toBeTrue();
})->skip(fn () => ! env('FORMY_PDF_REQUIRE_REAL_CHROMIUM'), 'Only where FORMY_PDF_REQUIRE_REAL_CHROMIUM is set.');

function realChromiumConfig(): array
{
    return [
        'chrome_path' => env('FORMY_PDF_CHROME_PATH'),
        'node_module_path' => env('FORMY_PDF_NODE_MODULE_PATH'),
        'node_binary' => env('FORMY_PDF_NODE_BINARY') ?: null,
        // Production's Chromium flags. Without `--no-sandbox` Chromium's own
        // sandbox kills its renderer inside a container, so a render can fail
        // for a reason production never sees.
        'extra_args' => config('pdf.browsershot.extra_args'),
        'timeout' => 60,
    ];
}

/**
 * Runs $work with a shot factory: per-render shots launch their own Chromium;
 * shared ones connect to one ChromeSession (the batch path), exactly as
 * BrowsershotPdfDriver does. Each render gets its private directory in
 * IsolatedBrowsershot::callBrowser().
 *
 * @param  callable(callable(string, array): IsolatedBrowsershot): mixed  $work
 */
function withShots(bool $shared, callable $work): mixed
{
    if (! $shared) {
        return $work(fn (string $html, array $config = []) => isolatedBuild($html, $config));
    }

    $session = ChromeSession::start(isolatedBuild('<!doctype html><html></html>', realChromiumConfig()), 60.0);
    try {
        return $work(fn (string $html, array $config = []) => isolatedBuild($html, $config)->setWSEndpoint($session->wsEndpoint));
    } finally {
        $session->close();
    }
}

function pdfText(string $pdf): string
{
    $file = tempnam(sys_get_temp_dir(), 'formy-pdf-text-');
    file_put_contents($file, $pdf);
    try {
        return (string) shell_exec('pdftotext '.escapeshellarg($file).' - 2>/dev/null');
    } finally {
        @unlink($file);
    }
}

it('loads nothing but the document: no local files, internal hosts, frames or navigation', function (bool $shared) {
    $canary = 'canary-'.bin2hex(random_bytes(6));
    putenv("FORMY_PDF_CANARY={$canary}");
    $targets = ['/etc/passwd', '/proc/1/environ', '/proc/self/environ', '/etc/hostname', 'http://169.254.170.2/', 'http://169.254.169.254/', 'http://127.0.0.1/', 'http://[::1]/'];
    $markup = '';
    foreach ($targets as $target) {
        $src = htmlspecialchars($target, ENT_QUOTES);
        $markup .= "<iframe src=\"{$src}\" style=\"width:600px;height:200px\"></iframe><object data=\"{$src}\"></object><embed src=\"{$src}\"><img src=\"{$src}\">"
            ."<svg width=\"10\" height=\"10\"><image href=\"{$src}\"/><foreignObject width=\"600\" height=\"200\"><iframe src=\"{$src}\"></iframe></foreignObject></svg>"
            ."<div style=\"background:url('{$src}')\">x</div>";
    }
    $html = '<!doctype html><html data-pdf-paginated="ready"><head><base href="/proc/"><meta http-equiv="refresh" content="0;url=https://example.com/environ">'
        .'<style>@import url("/etc/passwd"); body{background:url("/proc/1/environ")}</style></head>'
        .'<body><p>שלום, document ok</p><a href="self/environ">relative</a>'.$markup
        .'<img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" alt="pixel"></body></html>';

    Log::spy();
    Exceptions::fake();
    try {
        config()->set('pdf.browsershot', realChromiumConfig());
        $driver = new BrowsershotPdfDriver();
        $pdf = $shared
            ? $driver->withSharedBrowser(fn () => $driver->htmlToPdf($html))
            : $driver->htmlToPdf($html);
        // A render that fell back from the shared browser is always reported,
        // so nothing reported means the shared path rendered it.
        Exceptions::assertNothingReported();
        $text = pdfText($pdf);
        expect($pdf)->toStartWith('%PDF')
            ->and($text)->toContain('document ok')
            ->and($text)->toContain('שלום')
            ->and($text)->not->toContain('root:x:0:0')
            ->and($text)->not->toContain($canary)
            ->and($text)->not->toContain('PATH=');
        Log::shouldHaveReceived('warning')
            ->withArgs(fn (string $message, array $context) => str_contains($message, 'refused requests') && $context['count'] > 0);
    } finally {
        putenv('FORMY_PDF_CANARY');
    }
})->with(['launched per render' => false, 'shared browser, fresh context' => true])
    ->skip(fn () => ! $realChromium() || ! trim((string) shell_exec('command -v pdftotext')), 'No local Chromium, puppeteer and pdftotext configured.');

it('keeps the page away from the local disk and refuses navigation', function (bool $shared) {
    $result = withShots($shared, fn (callable $shot) => json_decode($shot('<!doctype html><html><head></head><body>ok</body></html>', realChromiumConfig())->evaluate(<<<'JS'
(async () => {
  const probe = async (url) => { try { await fetch(url); return 'read' } catch (e) { return 'blocked' } };
  return JSON.stringify({ origin: location.protocol, local: await probe('/etc/passwd'), metadata: await probe('http://169.254.169.254/') });
})()
JS), true));
    expect($result)->toBe(['origin' => 'about:', 'local' => 'blocked', 'metadata' => 'blocked']);
})->with(['launched per render' => false, 'shared browser, fresh context' => true])
    ->skip(fn () => ! $realChromium(), 'No local Chromium and puppeteer configured.');

it('has the runner itself refuse what the CSP would: other schemes, hosts off the allowlist, frames', function (bool $shared) {
    // Straight to the runner, without the driver's CSP, so the runner's own
    // refusals are what is tested.
    $shot = IsolatedBrowsershot::html('<!doctype html><html><body>'
        .'<img src="http://127.0.0.1:9/x.png"><img src="https://not-allowed.example/x.png?signature=signed-secret#part">'
        .'<img src="https://files.formy.test:8443/x.png"><img src="https://files.formy.test/x.png"><iframe src="https://files.formy.test/"></iframe>'
        .'<link rel="stylesheet" href="https://files.formy.test/x.css">'
        .'</body></html>')
        ->setOption('allowedHosts', ['files.formy.test', 'localhost', '10.0.0.1'])
        ->setChromePath((string) env('FORMY_PDF_CHROME_PATH'))
        ->setNodeModulePath((string) env('FORMY_PDF_NODE_MODULE_PATH'))
        ->setNodeBinary((string) (env('FORMY_PDF_NODE_BINARY') ?: 'node'))
        ->addChromiumArguments((array) config('pdf.browsershot.extra_args'))
        ->timeout(60);
    $refused = collect((function () use ($shared, $shot) {
        if (! $shared) {
            $shot->evaluate('1');

            return $shot->refusedRequests();
        }
        // Same runner options, connected to a shared Chromium instead.
        $session = ChromeSession::start(isolatedBuild('<!doctype html><html></html>', realChromiumConfig()), 60.0);
        try {
            $shot->setWSEndpoint($session->wsEndpoint)->evaluate('1');

            return $shot->refusedRequests();
        } finally {
            $session->close();
        }
    })());
    expect($refused->firstWhere('url', 'http://127.0.0.1:9/x.png')['reason'] ?? null)->toBe('scheme')
        ->and($refused->firstWhere('url', 'https://not-allowed.example/x.png')['reason'] ?? null)->toBe('host')
        ->and($refused->firstWhere('url', 'https://files.formy.test/')['reason'] ?? null)->toBe('navigation')
        ->and($refused->firstWhere('url', 'https://files.formy.test/x.css')['reason'] ?? null)->toBe('type')
        ->and($refused->firstWhere('url', 'https://files.formy.test:8443/x.png')['reason'] ?? null)->toBe('port')
        ->and($refused->pluck('url'))->not->toContain('https://files.formy.test/x.png')
        // A report keeps a URL's origin and path, never its signed query.
        ->and(json_encode($refused->all()))->not->toContain('signed-secret');
})->with(['launched per render' => false, 'shared browser, fresh context' => true])
    ->skip(fn () => ! $realChromium(), 'No local Chromium and puppeteer configured.');

it('gives node and Chromium none of the PHP worker\'s environment', function () {
    putenv('FORMY_PDF_ENV_SENTINEL=must-not-leak');
    $dump = tempnam(sys_get_temp_dir(), 'formy-pdf-env-');
    $node = trim((string) shell_exec('command -v node')) ?: '/usr/bin/node';
    $wrapper = tempnam(sys_get_temp_dir(), 'formy-pdf-node-');
    file_put_contents($wrapper, "#!/bin/sh\nenv > ".escapeshellarg($dump)."\nexec ".escapeshellarg((string) (env('FORMY_PDF_NODE_BINARY') ?: $node))." \"\$@\"\n");
    chmod($wrapper, 0755);
    try {
        $shot = isolatedBuild('<!doctype html><html><body>ok</body></html>', ['node_binary' => $wrapper] + realChromiumConfig());
        $shot->evaluate('1');
        $environment = (string) file_get_contents($dump);
        expect($environment)->toContain('PATH=')
            ->and($environment)->not->toContain('FORMY_PDF_ENV_SENTINEL')
            ->and($environment)->not->toContain('APP_KEY')
            ->and($environment)->not->toContain('DB_PASSWORD');
    } finally {
        putenv('FORMY_PDF_ENV_SENTINEL');
        @unlink($dump);
        @unlink($wrapper);
    }
})->skip(fn () => ! $realChromium(), 'No local Chromium and puppeteer configured.');

/*
| A bulk export renders every PDF through one shared Chromium instead of a
| launch per document. The browser is started lazily, on the first render,
| and a setup that cannot start it must be seen in Sentry while the export
| still renders each document the way it did before sharing existed.
*/

it('runs a shared-browser batch without starting a browser until something renders', function () {
    // A node binary that cannot exist: starting a session would fail and be reported.
    config()->set('pdf.browsershot.node_binary', '/nonexistent/node-'.uniqid());
    config()->set('pdf.browsershot.node_module_path', base_path('node_modules'));
    Exceptions::fake();
    $driver = new BrowsershotPdfDriver();

    $result = $driver->withSharedBrowser(fn () => $driver->withSharedBrowser(fn () => 'nested work result'));

    expect($result)->toBe('nested work result');
    Exceptions::assertNothingReported();
})->skip(
    ! class_exists(\Spatie\Browsershot\Browsershot::class),
    'spatie/browsershot is not installed.'
);

it('reports a shared browser that cannot start and renders each document in a browser of its own', function () {
    config()->set('pdf.browsershot.node_binary', '/nonexistent/node-'.uniqid());
    config()->set('pdf.browsershot.node_module_path', base_path('node_modules'));
    Exceptions::fake();
    Log::spy();
    $driver = new BrowsershotPdfDriver();
    $failures = [];

    $driver->withSharedBrowser(function () use ($driver, &$failures) {
        foreach (['first', 'second'] as $document) {
            try {
                $driver->htmlToPdf("<!doctype html><html><body>{$document}</body></html>");
            } catch (RuntimeException $e) {
                $failures[] = $e->getMessage();
            }
        }
    }, ['form_id' => 41, 'export_job_id' => 'job-7', 'pass' => 2]);

    // Both documents went through the full per-render retry ladder, unchanged.
    expect($failures)->toHaveCount(2)
        ->each->toContain('Browsershot failed to render the PDF');
    Log::shouldHaveReceived('warning')
        ->withArgs(fn (string $message) => str_contains($message, 'retrying with fewer guarantees'))
        ->times(6);
    // The broken setup is reported once, not once per document or attempt.
    Exceptions::assertReportedCount(1);
    // With what is needed to find the batch and the failure in Sentry.
    Exceptions::assertReported(fn (PdfBrowserIncident $e) => str_contains($e->getMessage(), 'Shared Chromium exited before it was ready')
        && $e->context()['form_id'] === 41
        && $e->context()['export_job_id'] === 'job-7'
        && $e->context()['pass'] === 2
        && $e->context()['pdf_index'] === 0
        && str_contains($e->context()['browser_error'], 'Shared Chromium exited before it was ready')
        && $e->getPrevious() instanceof RuntimeException);
})->skip(
    ! class_exists(\Spatie\Browsershot\Browsershot::class),
    'spatie/browsershot is not installed.'
);

it('launches a browser per render outside a shared-browser batch', function () {
    config()->set('pdf.browsershot.node_binary', '/nonexistent/node-'.uniqid());
    config()->set('pdf.browsershot.node_module_path', base_path('node_modules'));
    Exceptions::fake();
    Log::spy();

    expect(fn () => (new BrowsershotPdfDriver())->htmlToPdf('<!doctype html><html><body>ok</body></html>'))
        ->toThrow(RuntimeException::class, 'Browsershot failed to render the PDF');

    // No session was attempted, so nothing about a shared browser is reported.
    Exceptions::assertNothingReported();
})->skip(
    ! class_exists(\Spatie\Browsershot\Browsershot::class),
    'spatie/browsershot is not installed.'
);

it('surfaces the launcher error at once when the shared Chromium cannot start', function () {
    $emptyModules = storage_path('framework/testing/empty-node-modules-'.uniqid());
    mkdir($emptyModules, 0777, true);

    try {
        $started = microtime(true);
        $thrown = null;
        try {
            ChromeSession::start(isolatedBuild('<!doctype html><html></html>', ['node_module_path' => $emptyModules]), 30.0);
        } catch (RuntimeException $e) {
            $thrown = $e;
        }

        // The launcher dies on its first line; that must not wait out the 30s startup timeout.
        expect(microtime(true) - $started)->toBeLessThan(10.0)
            ->and($thrown?->getMessage())->toContain('Shared Chromium exited before it was ready')
            ->and($thrown?->getMessage())->toContain("Cannot find module 'puppeteer'");
    } finally {
        rmdir($emptyModules);
    }
})->skip(
    fn () => (new \Symfony\Component\Process\ExecutableFinder())->find('node') === null
        || (new \Symfony\Component\Process\Process(['node', '-e', 'require.resolve("puppeteer")'], base_path('resources/pdf')))->run() === 0,
    'needs node on PATH, with puppeteer not resolvable from resources/pdf.'
);

it('reports a shared Chromium that does not close cleanly', function () {
    // A stand-in puppeteer whose browser starts fine but fails to close.
    $modules = storage_path('framework/testing/failing-close-node-modules-'.uniqid());
    mkdir($modules.'/puppeteer', 0777, true);
    file_put_contents($modules.'/puppeteer/index.js', <<<'JS'
module.exports = {
  launch: async () => ({
    wsEndpoint: () => 'ws://127.0.0.1:9/devtools/browser/stand-in',
    on: () => {},
    close: async () => { throw new Error('stand-in browser refused to close') },
  }),
}
JS);
    Exceptions::fake();

    try {
        $session = ChromeSession::start(isolatedBuild('<!doctype html><html></html>', ['node_module_path' => $modules]), 30.0);
        $session->close();

        Exceptions::assertReported(fn (RuntimeException $e) => str_contains($e->getMessage(), 'Shared Chromium runner ended with exit code 4')
            && str_contains($e->getMessage(), 'stand-in browser refused to close'));
        expect(is_dir($session->directory()))->toBeFalse();
    } finally {
        unlink($modules.'/puppeteer/index.js');
        rmdir($modules.'/puppeteer');
        rmdir($modules);
    }
})->skip(
    fn () => (new \Symfony\Component\Process\ExecutableFinder())->find('node') === null,
    'needs node on PATH.'
);

/*
| What the shared Chromium may and may not keep between the documents of a
| batch: it is started by the same runner, under `env -i`, with a HOME and
| TMPDIR of its own; each render connects with a private scratch directory
| and opens a fresh browser context, which it closes before it disconnects.
*/

it('starts the shared Chromium through the runner, with a private HOME and TMPDIR', function () {
    $directory = IsolatedBrowsershot::privateDirectory();
    try {
        $command = isolatedBuild('<!doctype html><html></html>')->sharedBrowserCommand($directory);

        expect($command)->toContain("exec env -i HOME='{$directory}' TMPDIR='{$directory}' ")
            ->and($command)->toContain('isolated-browser.cjs')
            ->and($command)->toContain('"action":"serve"')
            ->and($command)->not->toContain('HOME=/tmp');
    } finally {
        IsolatedBrowsershot::releaseDirectory($directory);
    }
});

it('gives every scratch directory to its owner alone and removes it whole', function () {
    $first = IsolatedBrowsershot::privateDirectory();
    $second = IsolatedBrowsershot::privateDirectory();
    mkdir($first.'/profile/Default', 0700, true);
    file_put_contents($first.'/profile/Default/Cookies', 'x');

    expect($first)->not->toBe($second)
        ->and(basename($first))->toMatch('/^formy-pdf-[0-9a-f]{24}$/')
        ->and(fileperms($first) & 0777)->toBe(0700)
        ->and(fileperms($second) & 0777)->toBe(0700);

    IsolatedBrowsershot::releaseDirectory($first);
    IsolatedBrowsershot::releaseDirectory($second);

    expect(is_dir($first))->toBeFalse()->and(is_dir($second))->toBeFalse();
});

it('renders a batch in fresh contexts of one Chromium and leaves no directory behind', function () {
    $before = glob(sys_get_temp_dir().'/formy-pdf-*') ?: [];
    $session = ChromeSession::start(isolatedBuild('<!doctype html><html></html>', realChromiumConfig()), 60.0);
    $port = parse_url($session->wsEndpoint, PHP_URL_PORT);
    // Through the HTTP client: DevTools keeps the connection alive, so
    // file_get_contents() would sit out default_socket_timeout on every call.
    $targets = fn (): array => collect(\Illuminate\Support\Facades\Http::timeout(5)->get("http://127.0.0.1:{$port}/json/list")->json())
        ->where('type', 'page')->pluck('url')->values()->all();
    $baseline = $targets();

    try {
        expect(fileperms($session->directory()) & 0777)->toBe(0700);
        $seen = [];
        foreach (['first', 'second'] as $render) {
            // Whatever a render could leave behind for the next one.
            $seen[$render] = json_decode(isolatedBuild('<!doctype html><html><body>ok</body></html>', realChromiumConfig())
                ->setWSEndpoint($session->wsEndpoint)
                ->evaluate(<<<'JS'
(async () => {
  const left = { name: window.name, history: history.length, caches: await (async () => { try { return (await caches.keys()).length } catch (e) { return 'unavailable' } })() };
  try { left.cookie = document.cookie; document.cookie = 'formy=1' } catch (e) { left.cookie = 'unavailable' }
  try { left.storage = localStorage.getItem('formy'); localStorage.setItem('formy', '1') } catch (e) { left.storage = 'unavailable' }
  window.name = 'formy-previous-render';
  return JSON.stringify(left);
})()
JS), true);
            // The render closed its context, and with it its page.
            expect($targets())->toBe($baseline);
        }

        expect($seen['second'])->toBe($seen['first'])
            ->and($seen['second']['name'])->toBe('');
    } finally {
        $directory = $session->directory();
        $session->close();
    }

    expect($session->isRunning())->toBeFalse()
        ->and(is_dir($directory))->toBeFalse()
        ->and(glob(sys_get_temp_dir().'/formy-pdf-*') ?: [])->toBe($before);
})->skip(fn () => ! $realChromium(), 'No local Chromium and puppeteer configured.');

it('starts the shared Chromium with none of the PHP worker\'s environment', function () {
    putenv('FORMY_PDF_ENV_SENTINEL=must-not-leak');
    $dump = tempnam(sys_get_temp_dir(), 'formy-pdf-env-');
    $node = trim((string) shell_exec('command -v node')) ?: '/usr/bin/node';
    $wrapper = tempnam(sys_get_temp_dir(), 'formy-pdf-node-');
    file_put_contents($wrapper, "#!/bin/sh\nenv > ".escapeshellarg($dump)."\nexec ".escapeshellarg((string) (env('FORMY_PDF_NODE_BINARY') ?: $node))." \"\$@\"\n");
    chmod($wrapper, 0755);
    try {
        $session = ChromeSession::start(isolatedBuild('<!doctype html><html></html>', ['node_binary' => $wrapper] + realChromiumConfig()), 60.0);
        $directory = $session->directory();
        $session->close();
        $environment = (string) file_get_contents($dump);

        expect($environment)->toContain("HOME={$directory}\n")
            ->and($environment)->toContain("TMPDIR={$directory}\n")
            ->and($environment)->not->toContain('FORMY_PDF_ENV_SENTINEL')
            ->and($environment)->not->toContain('APP_KEY')
            ->and($environment)->not->toContain('DB_PASSWORD');
    } finally {
        putenv('FORMY_PDF_ENV_SENTINEL');
        @unlink($dump);
        @unlink($wrapper);
    }
})->skip(fn () => ! $realChromium(), 'No local Chromium and puppeteer configured.');

/*
| Every render, in a batch or not, runs with a HOME and TMPDIR made for it
| alone and released when it ends: after a PDF, after a failure, and after
| the runner stops itself at the end of its budget. Anything the render
| started that is still running then is killed and reported, and a directory
| that cannot be deleted is reported too.
|
| The stand-in puppeteer below keeps these tests to node alone: its browser
| writes a profile into TMPDIR like Chromium does and logs its launch and
| close, and the document says how the render goes.
*/

function standInPuppeteer(string $log): string
{
    $modules = storage_path('framework/testing/stand-in-puppeteer-'.uniqid());
    mkdir($modules.'/puppeteer', 0777, true);
    file_put_contents($modules.'/puppeteer/index.js', 'const log = '.json_encode($log).";\n".<<<'JS'
const fs = require('fs')
const { spawn } = require('child_process')
const note = (line) => fs.appendFileSync(log, line + '\n')
module.exports = {
  launch: async () => {
    fs.mkdirSync(process.env.TMPDIR + '/profile/Default', { recursive: true })
    fs.writeFileSync(process.env.TMPDIR + '/profile/Default/Cookies', 'stand-in')
    note('launch ' + process.env.HOME + ' ' + process.env.TMPDIR)
    return {
      newPage: async () => {
        const handlers = {}
        let content = ''
        return {
        setRequestInterception: async () => {},
        on: (event, handler) => { handlers[event] = handler },
        emulateMediaType: async () => {},
        setViewport: async () => {},
        setDefaultTimeout: () => {},
        setContent: async (html) => {
          content = html
          if (html.includes('stand-in:csp') && handlers.console) {
            handlers.console({ type: () => 'error', text: () => "Loading the image 'https://s3.amazonaws.com/other-bucket/x.png' violates the following Content Security Policy directive: \"img-src data: blob:\". The action has been blocked." })
          }
          if (html.includes('stand-in:hang')) return new Promise(() => {})
          if (html.includes('stand-in:orphan')) {
            spawn('sleep', ['300'], { detached: true, stdio: 'ignore' }).unref()
            throw new Error('stand-in render failed and left a process behind')
          }
          if (html.includes('stand-in:fail')) throw new Error('stand-in render failed')
        },
        waitForFunction: async () => {},
        // The runner asks for the images that did not load with the
        // driver's selector as the argument.
        evaluate: async (fn, selector) => {
          if (typeof selector !== 'string') return 42
          const unloaded = (url, required) => [{ status: 0, url, reason: 'image_not_loaded', type: 'image', required }]
          if (content.includes('stand-in:unloaded-signature')) return unloaded('https://formy.test/open/sig.png?expires=1&signature=signed-secret', true)
          if (content.includes('stand-in:unloaded-photo')) return unloaded('https://formy.test/open/photo.png', false)
          return []
        },
        pdf: async () => Buffer.from('%PDF-stand-in'),
        }
      },
      close: async () => note('close'),
    }
  },
}
JS);

    return $modules;
}

$hasNode = fn (): bool => (new \Symfony\Component\Process\ExecutableFinder())->find('node') !== null;

it('gives every render a HOME and TMPDIR of its own and removes it, whether the render succeeds or fails', function () {
    $log = storage_path('framework/testing/stand-in-'.uniqid().'.log');
    $modules = standInPuppeteer($log);
    Exceptions::fake();
    try {
        $pdf = isolatedBuild('<!doctype html><html><body>ok</body></html>', ['node_module_path' => $modules])->pdf();
        expect(fn () => isolatedBuild('<!doctype html><html><body>stand-in:fail</body></html>', ['node_module_path' => $modules])->pdf())
            ->toThrow(Exception::class, 'stand-in render failed');

        $lines = file($log, FILE_IGNORE_NEW_LINES);
        $launches = array_values(array_filter($lines, fn (string $line) => str_starts_with($line, 'launch ')));
        expect($pdf)->toBe('%PDF-stand-in')
            ->and($launches)->toHaveCount(2)
            // Both renders closed their browser, the failed one included.
            ->and(array_count_values($lines)['close'] ?? 0)->toBe(2);

        $directories = [];
        foreach ($launches as $launch) {
            [, $home, $tmp] = explode(' ', $launch);
            expect($home)->toBe($tmp)
                ->and(dirname($home))->toBe(rtrim(sys_get_temp_dir(), '/'))
                ->and(basename($home))->toMatch('/^formy-pdf-[0-9a-f]{24}$/')
                ->and(is_dir($home))->toBeFalse();
            $directories[] = $home;
        }
        expect($directories[0])->not->toBe($directories[1]);
        Exceptions::assertNothingReported();
    } finally {
        (new \Illuminate\Filesystem\Filesystem())->deleteDirectory($modules);
        @unlink($log);
    }
})->skip(fn () => ! $hasNode(), 'needs node on PATH.');

it('logs an image the document\'s CSP blocked, which the runner\'s interception never sees', function () {
    $log = storage_path('framework/testing/stand-in-'.uniqid().'.log');
    $modules = standInPuppeteer($log);
    Log::spy();
    try {
        $shot = isolatedBuild('<!doctype html><html><body>stand-in:csp</body></html>', ['node_module_path' => $modules]);
        $shot->pdf();
        (new ReflectionMethod(BrowsershotPdfDriver::class, 'inspectRender'))->invoke(new BrowsershotPdfDriver(), $shot);

        expect($shot->refusedRequests())->toBe([['url' => 'https://s3.amazonaws.com/other-bucket/x.png', 'reason' => 'csp', 'type' => 'img-src']]);
        Log::shouldHaveReceived('warning')
            ->withArgs(fn (string $message, array $context) => $message === 'PdfRenderRefused: PDF render refused requests outside its allowlist.'
                && $context['event'] === 'PdfRenderRefused' && $context['count'] === 1 && $context['reasons'] === ['csp']
                && $context['hosts'] === ['s3.amazonaws.com'] && ! str_contains(json_encode($context), 'x.png'));
    } finally {
        (new \Illuminate\Filesystem\Filesystem())->deleteDirectory($modules);
        @unlink($log);
    }
})->skip(fn () => ! $hasNode(), 'needs node on PATH.');

it('never produces a PDF without a signature that did not load, and reports it', function () {
    $log = storage_path('framework/testing/stand-in-'.uniqid().'.log');
    $modules = standInPuppeteer($log);
    config()->set('pdf.browsershot', ['node_module_path' => $modules, 'timeout' => 30]);
    Exceptions::fake();
    Log::spy();
    try {
        expect(fn () => (new BrowsershotPdfDriver())->htmlToPdf('<!doctype html><html><body>stand-in:unloaded-signature</body></html>'))
            ->toThrow(RuntimeException::class, 'A signature image in the document did not load');

        Exceptions::assertReported(fn (PdfRequiredImageMissing $e) => $e->context()['images'] === [['host' => 'formy.test', 'required' => true]]
            && ! str_contains(json_encode($e->context()).$e->getMessage(), 'signed-secret'));
        // The signed link is in no log line either.
        Log::shouldNotHaveReceived('warning', fn (string $message, array $context = []) => str_contains($message.json_encode($context), 'signed-secret'));
        Log::shouldHaveReceived('warning')
            ->withArgs(fn (string $message, array $context) => $message === 'PdfRenderFailed: Browsershot failed to render the PDF on every attempt.'
                && $context['reason'] === 'required_image_missing');
        // Every rung of the ladder tried, and each one closed its browser.
        expect(array_count_values(file($log, FILE_IGNORE_NEW_LINES))['close'] ?? 0)->toBe(3);
    } finally {
        (new \Illuminate\Filesystem\Filesystem())->deleteDirectory($modules);
        @unlink($log);
    }
})->skip(fn () => ! $hasNode(), 'needs node on PATH.');

it('logs any other image that did not load, and still produces the PDF', function () {
    $log = storage_path('framework/testing/stand-in-'.uniqid().'.log');
    $modules = standInPuppeteer($log);
    config()->set('pdf.browsershot', ['node_module_path' => $modules, 'timeout' => 30]);
    Exceptions::fake();
    Log::spy();
    try {
        expect((new BrowsershotPdfDriver())->htmlToPdf('<!doctype html><html><body>stand-in:unloaded-photo</body></html>'))->toBe('%PDF-stand-in');

        Log::shouldHaveReceived('warning')
            ->withArgs(fn (string $message, array $context) => $message === 'PdfImageNotLoaded: PDF render printed images that did not load.'
                && $context['required'] === 0 && $context['images'][0] === ['host' => 'formy.test', 'required' => false]
                && ! str_contains(json_encode($context), 'photo.png'));
        Exceptions::assertNothingReported();
    } finally {
        (new \Illuminate\Filesystem\Filesystem())->deleteDirectory($modules);
        @unlink($log);
    }
})->skip(fn () => ! $hasNode(), 'needs node on PATH.');

it('stops a render at the end of its budget, closes its browser, and removes its directory', function () {
    $log = storage_path('framework/testing/stand-in-'.uniqid().'.log');
    $modules = standInPuppeteer($log);
    Exceptions::fake();
    try {
        $started = microtime(true);
        $thrown = null;
        try {
            isolatedBuild('<!doctype html><html><body>stand-in:hang</body></html>', ['node_module_path' => $modules])->timeout(2)->pdf();
        } catch (Throwable $e) {
            $thrown = $e;
        }
        $elapsed = microtime(true) - $started;

        $lines = file($log, FILE_IGNORE_NEW_LINES);
        [, $directory] = explode(' ', $lines[0]);
        // The runner's own stop, well before Browsershot's backstop kill (2s + 5s).
        expect($thrown?->getMessage())->toContain('PDF render exceeded its 2000 ms budget.')
            ->and($elapsed)->toBeLessThan(6.0)
            ->and($lines)->toContain('close')
            ->and(is_dir($directory))->toBeFalse();
        // The runner closed what it started: nothing was left to kill.
        Exceptions::assertNothingReported();
    } finally {
        (new \Illuminate\Filesystem\Filesystem())->deleteDirectory($modules);
        @unlink($log);
    }
})->skip(fn () => ! $hasNode(), 'needs node on PATH.');

it('kills and reports what a render leaves running', function () {
    $log = storage_path('framework/testing/stand-in-'.uniqid().'.log');
    $modules = standInPuppeteer($log);
    Exceptions::fake();
    $incident = null;
    try {
        expect(fn () => isolatedBuild('<!doctype html><html><body>stand-in:orphan</body></html>', ['node_module_path' => $modules])->pdf())
            ->toThrow(Exception::class, 'stand-in render failed and left a process behind');

        Exceptions::assertReported(function (PdfBrowserIncident $e) use (&$incident) {
            $incident = $e;

            return $e->getMessage() === 'Processes of a PDF render outlived it and were killed.';
        });
        $context = $incident->context();
        expect(implode("\n", $context['processes']))->toContain('sleep 300')
            ->and(array_unique(array_values($context['killed'])))->toBe([true])
            ->and(IsolatedBrowsershot::processesUsing($context['directory']))->toBe([])
            ->and(is_dir($context['directory']))->toBeFalse();
    } finally {
        foreach (array_keys($incident?->context()['processes'] ?? []) as $pid) {
            @posix_kill($pid, 9);
        }
        (new \Illuminate\Filesystem\Filesystem())->deleteDirectory($modules);
        @unlink($log);
    }
})->skip(fn () => ! $hasNode() || ! is_dir('/proc/self') || ! function_exists('posix_kill'), 'needs node and /proc.');

it('reports a private directory it cannot remove', function () {
    $directory = IsolatedBrowsershot::privateDirectory();
    mkdir($directory.'/locked');
    file_put_contents($directory.'/locked/file', 'x');
    chmod($directory.'/locked', 0500);
    Exceptions::fake();
    try {
        IsolatedBrowsershot::releaseDirectory($directory);

        Exceptions::assertReported(fn (PdfBrowserIncident $e) => $e->getMessage() === 'A PDF render\'s private directory could not be removed.'
            && $e->context()['directory'] === $directory);
    } finally {
        @chmod($directory.'/locked', 0700);
        (new \Illuminate\Filesystem\Filesystem())->deleteDirectory($directory);
    }
})->skip(fn () => ! function_exists('posix_geteuid') || posix_geteuid() === 0, 'root can remove anything.');

it('renders in a real Chromium without leaving anything behind or reporting anything', function () {
    Exceptions::fake();
    $before = glob(sys_get_temp_dir().'/formy-pdf-*') ?: [];

    $pdf = isolatedBuild('<!doctype html><html><body>ok</body></html>', realChromiumConfig())->pdf();

    expect($pdf)->toStartWith('%PDF')
        ->and(glob(sys_get_temp_dir().'/formy-pdf-*') ?: [])->toBe($before);
    Exceptions::assertNothingReported();
})->skip(fn () => ! $realChromium(), 'No local Chromium and puppeteer configured.');

it('closes a real Chromium when a render runs out of time', function () {
    Exceptions::fake();
    $before = glob(sys_get_temp_dir().'/formy-pdf-*') ?: [];
    $started = microtime(true);

    expect(fn () => isolatedBuild('<!doctype html><html><body>never ready</body></html>', realChromiumConfig())
        ->waitForFunction('false', timeout: 600000)
        ->timeout(4)
        ->pdf())->toThrow(Exception::class, 'PDF render exceeded its 4000 ms budget.');

    expect(microtime(true) - $started)->toBeLessThan(9.0)
        ->and(glob(sys_get_temp_dir().'/formy-pdf-*') ?: [])->toBe($before);
    // Its Chromium was closed by the runner, not found and killed afterwards.
    Exceptions::assertNothingReported();
})->skip(fn () => ! $realChromium(), 'No local Chromium and puppeteer configured.');

it('reports a shared Chromium lost mid-batch with what is needed to find it, and finishes with a browser per PDF', function () {
    config()->set('pdf.browsershot', array_merge((array) config('pdf.browsershot', []), realChromiumConfig()));
    Exceptions::fake();
    $driver = new BrowsershotPdfDriver();
    $pdfs = [];

    $driver->withSharedBrowser(function () use ($driver, &$pdfs) {
        foreach (['first', 'second', 'third'] as $index => $document) {
            if ($index === 1) {
                // The shared Chromium dies between the first and second PDF.
                $session = (new ReflectionProperty($driver, 'session'))->getValue($driver);
                foreach (array_keys(IsolatedBrowsershot::processesUsing($session->directory())) as $pid) {
                    posix_kill($pid, 9);
                }
                $deadline = microtime(true) + 5;
                while ($session->isRunning() && microtime(true) < $deadline) {
                    usleep(50_000);
                }
            }
            $pdfs[] = $driver->htmlToPdf("<!doctype html><html data-pdf-paginated=\"ready\"><body>{$document}</body></html>");
        }
    }, ['form_id' => 73, 'export_job_id' => 'job-q3', 'pass' => 2]);

    expect($pdfs)->toHaveCount(3)->each->toStartWith('%PDF');
    Exceptions::assertReported(fn (PdfBrowserIncident $e) => $e->getMessage() === 'The shared Chromium exited mid-batch; the batch continues with a browser per PDF.'
        && $e->context()['form_id'] === 73
        && $e->context()['export_job_id'] === 'job-q3'
        && $e->context()['pass'] === 2
        && $e->context()['pdf_index'] === 1
        && $e->context()['shared_browser_alive'] === false
        && $e->context()['browser_error'] !== ''
        && $e->getPrevious() !== null);
})->skip(fn () => ! $realChromium() || ! is_dir('/proc/self') || ! function_exists('posix_kill'), 'No local Chromium, puppeteer and /proc.');

it('does not blame the shared Chromium for a document that fails in a browser of its own too, and keeps sharing', function () {
    config()->set('pdf.browsershot', array_merge((array) config('pdf.browsershot', []), realChromiumConfig()));
    Exceptions::fake();
    Log::spy();
    $driver = new BrowsershotPdfDriver();
    $sessionProperty = new ReflectionProperty($driver, 'session');
    $sessions = [];
    $pdfs = [];

    $driver->withSharedBrowser(function () use ($driver, $sessionProperty, &$sessions, &$pdfs) {
        // Never signals its pagination: every paginated attempt fails, in any
        // browser, until the last rung renders it without that wait.
        $pdfs[] = $driver->htmlToPdf('<!doctype html><html><body>never paginated</body></html>');
        $sessions[] = $sessionProperty->getValue($driver);
        $pdfs[] = $driver->htmlToPdf('<!doctype html><html data-pdf-paginated="ready"><body>paginated</body></html>');
        $sessions[] = $sessionProperty->getValue($driver);
        expect($sessions[1]?->isRunning())->toBeTrue();
    });

    expect($pdfs)->toHaveCount(2)->each->toStartWith('%PDF')
        ->and($sessions[0])->toBeInstanceOf(ChromeSession::class)
        ->and($sessions[1])->toBe($sessions[0])
        ->and((new ReflectionProperty($driver, 'sharingDisabled'))->getValue($driver))->toBeFalse();
    // The document's own failure is not a shared-browser incident.
    Exceptions::assertNothingReported();
    // Tried once through the shared browser and once in its own; the
    // remaining rungs skip the shared browser.
    Log::shouldHaveReceived('warning')
        ->withArgs(fn (string $message) => str_contains($message, 'the document is at fault, not sharing'))
        ->once();
})->skip(fn () => ! $realChromium(), 'No local Chromium and puppeteer configured.');

it('reports a render that fails only through a live shared Chromium, and finishes with a browser per PDF', function () {
    config()->set('pdf.browsershot', array_merge((array) config('pdf.browsershot', []), realChromiumConfig(), ['timeout' => 5]));
    Exceptions::fake();
    $driver = new BrowsershotPdfDriver();
    $pdfs = [];

    $driver->withSharedBrowser(function () use ($driver, &$pdfs) {
        foreach (['first', 'second', 'third'] as $index => $document) {
            if ($index === 1) {
                // The shared Chromium stays alive but stops answering: the render
                // through it runs out of its 5s budget, while a browser of its own
                // renders the same document. It resumes later so it can be closed.
                $session = (new ReflectionProperty($driver, 'session'))->getValue($driver);
                $pids = array_keys(IsolatedBrowsershot::processesUsing($session->directory()));
                expect($pids)->not->toBeEmpty();
                foreach ($pids as $pid) {
                    posix_kill($pid, SIGSTOP);
                }
                exec('(sleep 7; kill -CONT '.implode(' ', $pids).') > /dev/null 2>&1 &');
            }
            $pdfs[] = $driver->htmlToPdf("<!doctype html><html data-pdf-paginated=\"ready\"><body>{$document}</body></html>");
        }
    }, ['form_id' => 74, 'export_job_id' => 'job-q3-live', 'pass' => 1]);

    expect($pdfs)->toHaveCount(3)->each->toStartWith('%PDF')
        ->and((new ReflectionProperty($driver, 'sharingDisabled'))->getValue($driver))->toBeTrue();
    Exceptions::assertReported(fn (PdfBrowserIncident $e) => $e->getMessage() === 'A render failed through the shared Chromium but not in a browser of its own; the batch continues with a browser per PDF.'
        && $e->context()['form_id'] === 74
        && $e->context()['export_job_id'] === 'job-q3-live'
        && $e->context()['pass'] === 1
        && $e->context()['pdf_index'] === 1
        && $e->context()['shared_browser_alive'] === true
        && str_contains($e->context()['browser_error'], 'budget')
        && $e->getPrevious() !== null);
})->skip(fn () => ! $realChromium() || ! is_dir('/proc/self') || ! function_exists('posix_kill'), 'No local Chromium, puppeteer and /proc.');

/*
| The failure end to end, in a real Chromium, with nothing made
| up between the document and the bytes: the images' sources are the signed
| file route's real URLs, the route answers with its real redirect (a
| presigned URL the S3 disk signs, configured as production's is: path-style,
| no endpoint, us-east-1, so on s3.amazonaws.com), and the assertion is on the
| images Chromium put in the PDF, not on the HTML. A local https server plays
| both hosts; Chromium maps every name to it and accepts its throwaway
| certificate.
*/
function storageStandIn(string $directory, array $routes, array $objects): array
{
    exec('openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=formy.test'
        .' -keyout '.escapeshellarg($directory.'/key.pem').' -out '.escapeshellarg($directory.'/cert.pem').' 2>/dev/null', $ignored, $status);
    if ($status !== 0) {
        throw new RuntimeException('openssl could not make a certificate.');
    }
    file_put_contents($directory.'/map.json', json_encode(['routes' => $routes, 'objects' => $objects]));
    file_put_contents($directory.'/server.cjs', <<<'JS'
const https = require('https')
const fs = require('fs')
const dir = __dirname
const { routes, objects } = JSON.parse(fs.readFileSync(dir + '/map.json', 'utf8'))
const server = https.createServer({ key: fs.readFileSync(dir + '/key.pem'), cert: fs.readFileSync(dir + '/cert.pem') }, (req, res) => {
  const host = String(req.headers.host || '').split(':')[0]
  const path = decodeURIComponent(new URL(req.url, 'https://' + host).pathname)
  if (host === 'formy.test' && routes[path]) {
    res.writeHead(302, { Location: routes[path] })
    return res.end()
  }
  // What S3 answers for the route's presigned URL: the bytes as a download.
  if (host === 's3.amazonaws.com' && objects[path]) {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment' })
    return res.end(fs.readFileSync(dir + '/' + objects[path]))
  }
  res.writeHead(404)
  res.end()
})
server.listen(0, '127.0.0.1', () => console.log(server.address().port))
JS);
    $server = new \Symfony\Component\Process\Process([(string) (env('FORMY_PDF_NODE_BINARY') ?: 'node'), $directory.'/server.cjs']);
    $server->start();
    $port = null;
    $server->waitUntil(function (string $type, string $output) use (&$port) {
        if ($type === \Symfony\Component\Process\Process::OUT && preg_match('/(\d+)/', $output, $match)) {
            $port = (int) $match[1];

            return true;
        }

        return false;
    });

    return [$server, ['ignore-certificate-errors', "host-resolver-rules=MAP * 127.0.0.1:{$port}"]];
}

it('prints a signature and an uploaded photo served through the signed file route\'s redirect to path-style S3', function () {
    productionLikeS3Disk();
    config()->set('filesystems.default', 's3');
    \Illuminate\Support\Facades\URL::forceRootUrl('https://formy.test');
    \Illuminate\Support\Facades\URL::forceScheme('https');
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), []);

    $directory = storage_path('framework/testing/storage-stand-in-'.uniqid());
    mkdir($directory, 0777, true);
    $signature = imagecreatetruecolor(286, 119);
    imagealphablending($signature, false);
    imagesavealpha($signature, true);
    imagefill($signature, 0, 0, imagecolorallocatealpha($signature, 0, 0, 0, 127));
    imagesetthickness($signature, 4);
    imageline($signature, 10, 60, 270, 80, imagecolorallocatealpha($signature, 40, 40, 40, 0));
    imagepng($signature, $directory.'/signature.png');
    $photo = imagecreatetruecolor(200, 150);
    imagefill($photo, 0, 0, imagecolorallocate($photo, 30, 120, 200));
    imagejpeg($photo, $directory.'/photo.jpg', 85);
    $files = ['sign_00000000-0000-4000-8000-000000000000.png' => 'signature.png', 'photo.jpg' => 'photo.jpg'];

    // The route itself, in process: its storage lookup answered, its presigned
    // URL signed by the real S3 disk (locally, with throwaway credentials).
    $manager = app('filesystem');
    $presigner = $manager->disk('s3');
    \Illuminate\Support\Facades\Storage::shouldReceive('exists')->andReturn(true);
    \Illuminate\Support\Facades\Storage::shouldReceive('temporaryUrl')->andReturnUsing(fn (...$arguments) => $presigner->temporaryUrl(...$arguments));
    $sources = [];
    $routes = [];
    $objects = [];
    foreach ($files as $name => $local) {
        $source = \Illuminate\Support\Facades\URL::temporaryPublicSignedRoute('open.forms.submissions.file', now()->addHour(), [$form->id, \App\Service\Storage\FilenameUrlEncoder::encode($name)]);
        $location = (string) $this->get(parse_url($source, PHP_URL_PATH).'?'.parse_url($source, PHP_URL_QUERY))->assertRedirect()->headers->get('Location');
        expect(parse_url($location, PHP_URL_HOST))->toBe('s3.amazonaws.com')
            ->and(parse_url($location, PHP_URL_PATH))->toStartWith('/formy-uploads-000000000000/');
        $sources[$name] = $source;
        $routes[rawurldecode((string) parse_url($source, PHP_URL_PATH))] = $location;
        $objects[rawurldecode((string) parse_url($location, PHP_URL_PATH))] = $local;
    }
    \Illuminate\Support\Facades\Storage::swap($manager);
    $routes['/elsewhere/sign.png'] = 'https://s3.amazonaws.com/another-bucket/sign.png';

    [$server, $arguments] = storageStandIn($directory, $routes, $objects);
    try {
        $chromium = realChromiumConfig();
        config()->set('pdf.browsershot', ['extra_args' => [...(array) $chromium['extra_args'], ...$arguments]] + $chromium);
        Exceptions::fake();
        Log::spy();
        $document = fn (string $signature, string $photo) => '<!doctype html><html data-pdf-paginated="ready"><head></head><body><p>document ok</p>'
            .'<div class="pdf-block__signature"><img class="pdf-block__signature-image" src="'.e($signature).'" alt=""></div>'
            .'<div class="pdf-block__file-gallery"><figure><img class="pdf-block__file-image" src="'.e($photo).'" alt=""></figure></div>'
            .'</body></html>';

        $pdf = (new BrowsershotPdfDriver())->htmlToPdf($document($sources['sign_00000000-0000-4000-8000-000000000000.png'], $sources['photo.jpg']));
        $sizes = \App\Services\Pdf\PdfImageAudit::imageSizes($pdf);
        expect($sizes)->toContain('286x119', '200x150')
            ->and(\App\Services\Pdf\PdfImageAudit::brokenImageIcons($pdf))->toBe(0);
        Exceptions::assertNothingReported();
        Log::shouldNotHaveReceived('warning');

        // Another bucket on the same shared host stays refused, and is seen.
        expect(fn () => (new BrowsershotPdfDriver())->htmlToPdf($document('https://formy.test/elsewhere/sign.png', $sources['photo.jpg'])))
            ->toThrow(RuntimeException::class, 'A signature image in the document did not load');
        Exceptions::assertReported(PdfRequiredImageMissing::class);
        Log::shouldHaveReceived('warning')
            ->withArgs(fn (string $message, array $context) => $message === 'PdfRenderRefused: PDF render refused requests outside its allowlist.'
                && collect($context['requests'])->contains(fn (array $request) => $request['host'] === 's3.amazonaws.com' && $request['reason'] === 'path')
                && ! str_contains(json_encode($context), 'another-bucket'));
    } finally {
        $server->stop(1);
        (new \Illuminate\Filesystem\Filesystem())->deleteDirectory($directory);
    }
})->skip(fn () => ! $realChromium() || ! function_exists('imagejpeg') || ! trim((string) shell_exec('command -v openssl')), 'No local Chromium, puppeteer, GD and openssl configured.');

/*
| A logo, cover or image block on a host Formy does not serve is outside the
| renderer's allowlist, so Chromium refuses it and the PDF prints without it.
| The renderer inlines such images before the document reaches Chromium
| (PdfOutsideImageInliner), so the PDF has them and Chromium fetches nothing.
*/
it('prints an outside-host logo once it is inlined, which Chromium alone refuses', function () {
    $logo = imagecreatetruecolor(120, 60);
    imagefill($logo, 0, 0, imagecolorallocate($logo, 200, 40, 40));
    ob_start();
    imagepng($logo);
    $png = (string) ob_get_clean();
    $outside = 'https://images.outside.test/brand/logo.png?w=120';
    $document = fn (string $source) => '<!doctype html><html data-pdf-paginated="ready"><head></head><body><p>document ok</p>'
        .'<img class="pdf-header__logo" src="'.e($source).'" alt=""></body></html>';

    config()->set('pdf.browsershot', realChromiumConfig());
    Exceptions::fake();
    Log::spy();

    $refused = (new BrowsershotPdfDriver())->htmlToPdf($document($outside));
    expect(\App\Services\Pdf\PdfImageAudit::imageSizes($refused))->not->toContain('120x60');
    Log::shouldHaveReceived('warning')
        ->withArgs(fn (string $message, array $context = []) => str_starts_with($message, 'PdfRenderRefused:') || str_starts_with($message, 'PdfImageNotLoaded:'));

    \Illuminate\Support\Facades\Http::fake(['images.outside.test/*' => \Illuminate\Support\Facades\Http::response($png, 200, ['Content-Type' => 'image/png'])]);
    $inliner = new \App\Services\Pdf\PdfOutsideImageInliner(
        app(\Illuminate\Http\Client\Factory::class),
        app(\App\Services\Pdf\SubmissionPdfImageOptimizer::class),
        fn (string $url): array => ['allow_redirects' => false],
    );
    $form = $inliner->inline(['id' => 1, 'logo_picture' => $outside]);
    expect($form['logo_picture'])->toStartWith('data:image/');

    $printed = (new BrowsershotPdfDriver())->htmlToPdf($document($form['logo_picture']));
    expect(\App\Services\Pdf\PdfImageAudit::imageSizes($printed))->toContain('120x60')
        ->and(\App\Services\Pdf\PdfImageAudit::brokenImageIcons($printed))->toBe(0);
})->skip(fn () => ! $realChromium() || ! function_exists('imagepng'), 'No local Chromium, puppeteer and GD configured.');
