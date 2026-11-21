<?php

declare(strict_types=1);

use App\Services\Pdf\BrowsershotPdfDriver;
use App\Services\Pdf\DocumentPdfGateway;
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
    Log::shouldNotHaveReceived('warning');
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

use App\Services\Pdf\IsolatedBrowsershot;
use App\Services\Pdf\PdfRenderPolicy;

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
            ->and($options['allowedHosts'])->toContain('s3.eu-west-1.amazonaws.com', 'formy-files.s3.eu-west-1.amazonaws.com')
            ->and($options['allowedHosts'])->not->toContain('localhost', 'fonts.googleapis.com', 'fonts.gstatic.com');
    } finally {
        (new ReflectionMethod($shot, 'cleanupTemporaryHtmlFile'))->invoke($shot);
    }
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

it('starts node, and so Chromium, from an empty environment', function () {
    $shot = isolatedBuild('<!doctype html><html><body>ok</body></html>');
    try {
        $command = (new ReflectionMethod($shot, 'getFullCommand'))->invoke($shot, ['url' => 'x', 'action' => 'pdf', 'options' => []]);
        expect($command)->toBeString()->toContain('exec env -i HOME=/tmp PATH="$PATH" NODE_PATH="$NODE_PATH" ');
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

function realChromiumConfig(): array
{
    return [
        'chrome_path' => env('FORMY_PDF_CHROME_PATH'),
        'node_module_path' => env('FORMY_PDF_NODE_MODULE_PATH'),
        'node_binary' => env('FORMY_PDF_NODE_BINARY') ?: null,
        'timeout' => 60,
    ];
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

it('loads nothing but the document: no local files, internal hosts, frames or navigation', function () {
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
    try {
        config()->set('pdf.browsershot', realChromiumConfig());
        $pdf = (new BrowsershotPdfDriver())->htmlToPdf($html);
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
})->skip(fn () => ! $realChromium() || ! trim((string) shell_exec('command -v pdftotext')), 'No local Chromium, puppeteer and pdftotext configured.');

it('keeps the page away from the local disk and refuses navigation', function () {
    $shot = isolatedBuild('<!doctype html><html><head></head><body>ok</body></html>', realChromiumConfig());
    $result = json_decode($shot->evaluate(<<<'JS'
(async () => {
  const probe = async (url) => { try { await fetch(url); return 'read' } catch (e) { return 'blocked' } };
  return JSON.stringify({ origin: location.protocol, local: await probe('/etc/passwd'), metadata: await probe('http://169.254.169.254/') });
})()
JS), true);
    expect($result)->toBe(['origin' => 'about:', 'local' => 'blocked', 'metadata' => 'blocked']);
})->skip(fn () => ! $realChromium(), 'No local Chromium and puppeteer configured.');

it('has the runner itself refuse what the CSP would: other schemes, hosts off the allowlist, frames', function () {
    // Straight to the runner, without the driver's CSP, so the runner's own
    // refusals are what is tested.
    $shot = IsolatedBrowsershot::html('<!doctype html><html><body>'
        .'<img src="http://127.0.0.1:9/x.png"><img src="https://not-allowed.example/x.png">'
        .'<img src="https://files.formy.test/x.png"><iframe src="https://files.formy.test/"></iframe>'
        .'<link rel="stylesheet" href="https://files.formy.test/x.css">'
        .'</body></html>')
        ->setOption('allowedHosts', ['files.formy.test', 'localhost', '10.0.0.1'])
        ->setChromePath((string) env('FORMY_PDF_CHROME_PATH'))
        ->setNodeModulePath((string) env('FORMY_PDF_NODE_MODULE_PATH'))
        ->setNodeBinary((string) (env('FORMY_PDF_NODE_BINARY') ?: 'node'))
        ->timeout(60);
    $shot->evaluate('1');
    $refused = collect($shot->refusedRequests());
    expect($refused->firstWhere('url', 'http://127.0.0.1:9/x.png')['reason'] ?? null)->toBe('scheme')
        ->and($refused->firstWhere('url', 'https://not-allowed.example/x.png')['reason'] ?? null)->toBe('host')
        ->and($refused->firstWhere('url', 'https://files.formy.test/')['reason'] ?? null)->toBe('navigation')
        ->and($refused->firstWhere('url', 'https://files.formy.test/x.css')['reason'] ?? null)->toBe('type')
        ->and($refused->pluck('url'))->not->toContain('https://files.formy.test/x.png');
})->skip(fn () => ! $realChromium(), 'No local Chromium and puppeteer configured.');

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
