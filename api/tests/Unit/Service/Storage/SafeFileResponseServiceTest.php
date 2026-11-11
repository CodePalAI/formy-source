<?php

use App\Service\Storage\SafeFileResponseService;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

// `tests/Pest.php` only binds TestCase to `Feature`, and this service reaches
// the container for `trans()` and `response()`, so bind it explicitly here.
uses(TestCase::class);

/**
 * Form assets are streamed through this service, which forces a download for
 * anything that isn't safe to render inline. Audio has to be exempt: an
 * `nf-audio` block plays the asset URL through the form's own player, and a
 * `Content-Disposition: attachment` header makes the browser download the file
 * instead of playing it.
 */
function serveAsset(string $path, string $mimeType, ?string $downloadName = null)
{
    $stream = fopen('php://temp', 'r+');
    fwrite($stream, 'asset content');
    rewind($stream);

    Storage::shouldReceive('readStream')->once()->with($path)->andReturn($stream);
    Storage::shouldReceive('mimeType')->once()->with($path)->andReturn($mimeType);

    try {
        return app(SafeFileResponseService::class)->serve($path, $downloadName ?? basename($path));
    } finally {
        if (is_resource($stream)) {
            fclose($stream);
        }
    }
}

it('serves audio assets inline so nf-audio blocks can play them', function () {
    $response = serveAsset('forms/assets/podcast.mp3', 'audio/mpeg');

    expect($response->headers->get('Content-Type'))->toBe('audio/mpeg')
        ->and($response->headers->get('Content-Disposition'))->toBeNull();
});

it('serves every supported audio container inline', function (string $path, string $mimeType) {
    $response = serveAsset($path, $mimeType);

    expect($response->headers->get('Content-Disposition'))->toBeNull();
})->with([
    ['forms/assets/lesson.wav', 'audio/wav'],
    ['forms/assets/lesson.ogg', 'audio/ogg'],
    ['forms/assets/lesson.m4a', 'audio/mp4'],
    ['forms/assets/lesson.aac', 'audio/aac'],
    ['forms/assets/lesson.webm', 'audio/webm'],
]);

it('keeps serving images inline', function () {
    $response = serveAsset('forms/assets/logo.png', 'image/png');

    expect($response->headers->get('Content-Disposition'))->toBeNull();
});

it('still forces a download for everything else', function () {
    $response = serveAsset('forms/assets/handbook.pdf', 'application/pdf');

    expect($response->headers->get('Content-Disposition'))->toContain('attachment');
});

it('keeps the hardening headers on inline audio', function () {
    $response = serveAsset('forms/assets/podcast.mp3', 'audio/mpeg');

    expect($response->headers->get('X-Content-Type-Options'))->toBe('nosniff')
        ->and($response->headers->get('X-Frame-Options'))->toBe('DENY')
        ->and($response->headers->get('Content-Security-Policy'))->toContain("script-src 'none'");
});

/**
 * A media element cannot report a duration for a response of unknown length:
 * it yields `duration: Infinity`, which leaves the nf-audio seek bar disabled
 * and both timestamps stuck on 0:00 for any clip without its own duration
 * header. Serving a real Content-Length (and honouring Range requests, so
 * seeking refetches rather than buffers) is what makes the player usable for
 * assets uploaded through our own endpoint.
 */
function serveRealAsset(string $name, string $contents, array $server = [])
{
    Storage::fake();
    Storage::put('forms/assets/' . $name, $contents);

    request()->server->replace($server);
    request()->headers->replace(collect($server)
        ->filter(fn ($value, $key) => str_starts_with($key, 'HTTP_'))
        ->mapWithKeys(fn ($value, $key) => [str_replace('_', '-', substr($key, 5)) => $value])
        ->all());

    return app(SafeFileResponseService::class)->serve('forms/assets/' . $name, $name);
}

function bodyOf($response): string
{
    ob_start();
    $response->sendContent();

    return ob_get_clean();
}

it('advertises a byte length so the player can resolve a duration', function () {
    $response = serveRealAsset('clip.mp3', str_repeat('a', 512));

    expect($response->getStatusCode())->toBe(200)
        ->and($response->headers->get('Content-Length'))->toBe('512')
        ->and($response->headers->get('Accept-Ranges'))->toBe('bytes')
        ->and(bodyOf($response))->toHaveLength(512);
});

it('answers a range request with the exact slice so seeking works', function () {
    $response = serveRealAsset('clip.mp3', '0123456789', ['HTTP_RANGE' => 'bytes=2-5']);

    expect($response->getStatusCode())->toBe(206)
        ->and($response->headers->get('Content-Range'))->toBe('bytes 2-5/10')
        ->and($response->headers->get('Content-Length'))->toBe('4')
        ->and(bodyOf($response))->toBe('2345');
});

it('treats an open-ended range as "to the end of the file"', function () {
    $response = serveRealAsset('clip.mp3', '0123456789', ['HTTP_RANGE' => 'bytes=7-']);

    expect($response->getStatusCode())->toBe(206)
        ->and($response->headers->get('Content-Range'))->toBe('bytes 7-9/10')
        ->and(bodyOf($response))->toBe('789');
});

it('supports a suffix range', function () {
    $response = serveRealAsset('clip.mp3', '0123456789', ['HTTP_RANGE' => 'bytes=-3']);

    expect($response->getStatusCode())->toBe(206)
        ->and($response->headers->get('Content-Range'))->toBe('bytes 7-9/10')
        ->and(bodyOf($response))->toBe('789');
});

it('clamps a range that runs past the end of the file', function () {
    $response = serveRealAsset('clip.mp3', '0123456789', ['HTTP_RANGE' => 'bytes=8-99']);

    expect($response->getStatusCode())->toBe(206)
        ->and($response->headers->get('Content-Range'))->toBe('bytes 8-9/10')
        ->and(bodyOf($response))->toBe('89');
});

it('rejects an unsatisfiable range with 416', function () {
    $response = serveRealAsset('clip.mp3', '0123456789', ['HTTP_RANGE' => 'bytes=50-60']);

    expect($response->getStatusCode())->toBe(416)
        ->and($response->headers->get('Content-Range'))->toBe('bytes */10');
});

it('ignores a malformed range header rather than failing the request', function () {
    $response = serveRealAsset('clip.mp3', '0123456789', ['HTTP_RANGE' => 'pages=1-2']);

    expect($response->getStatusCode())->toBe(200)
        ->and(bodyOf($response))->toBe('0123456789');
});

it('still forces a download for a ranged non-media asset', function () {
    $response = serveRealAsset('notes.txt', '0123456789', ['HTTP_RANGE' => 'bytes=0-3']);

    expect($response->getStatusCode())->toBe(206)
        ->and($response->headers->get('Content-Disposition'))->toContain('attachment');
});
