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
