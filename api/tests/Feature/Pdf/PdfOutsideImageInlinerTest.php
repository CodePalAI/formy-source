<?php

use App\Services\Pdf\PdfOutsideImageInliner;
use App\Services\Pdf\SubmissionPdfImageOptimizer;
use Illuminate\Http\Client\Factory as HttpFactory;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

function outsidePng(int $width = 40, int $height = 30): string
{
    $image = imagecreatetruecolor($width, $height);
    imagefill($image, 0, 0, imagecolorallocate($image, 20, 120, 200));
    ob_start();
    imagepng($image);

    return (string) ob_get_clean();
}

/**
 * An inliner whose address check is a stand-in: hosts named in $refused are
 * refused the way PublicWebhookUrl refuses a private address, and every other
 * host passes, so the fake HTTP client answers without DNS.
 */
function outsideInliner(array $refused = []): PdfOutsideImageInliner
{
    return new PdfOutsideImageInliner(
        app(HttpFactory::class),
        app(SubmissionPdfImageOptimizer::class),
        function (string $url) use ($refused): array {
            if (in_array(parse_url($url, PHP_URL_HOST), $refused, true)) {
                throw new InvalidArgumentException('not public');
            }

            return ['allow_redirects' => false];
        },
    );
}

beforeEach(function () {
    config()->set('filesystems.disks.s3', ['bucket' => 'formy-uploads-test', 'region' => 'us-east-1']);
    config()->set('app.url', 'https://formy.test');
    config()->set('pdf.outside_images', [
        'enabled' => true,
        'max_bytes' => 1024 * 1024,
        'timeout_seconds' => 5,
        'deadline_seconds' => 15,
        'max_images' => 12,
        'total_budget_bytes' => 3 * 1024 * 1024,
    ]);
});

it('inlines every image a form shows from an outside host, and leaves Formy\'s own alone', function () {
    $png = outsidePng();
    Http::fake([
        'images.example/*' => Http::response($png, 200, ['Content-Type' => 'image/png']),
    ]);
    $stored = 'https://formy-uploads-test.s3.amazonaws.com/forms/logo.png';

    $form = outsideInliner()->inline([
        'id' => 7,
        'logo_picture' => $stored,
        'cover_picture' => 'https://images.example/cover.png?w=2000',
        'pdf_settings' => ['letterhead' => ['mode' => 'artwork', 'image' => 'https://images.example/letterhead.png']],
        'properties' => [
            ['id' => 'a', 'type' => 'nf-image', 'image_block' => 'https://images.example/block.png'],
            ['id' => 'b', 'type' => 'text'],
            ['id' => 'c', 'type' => 'nf-image', 'image_block' => 'data:image/png;base64,AAAA'],
        ],
    ]);

    $inline = 'data:image/png;base64,'.base64_encode($png);
    expect($form['logo_picture'])->toBe($stored)
        ->and($form['cover_picture'])->toBe($inline)
        ->and($form['pdf_settings']['letterhead']['image'])->toBe($inline)
        ->and($form['properties'][0]['image_block'])->toBe($inline)
        ->and($form['properties'][1])->toBe(['id' => 'b', 'type' => 'text'])
        ->and($form['properties'][2]['image_block'])->toBe('data:image/png;base64,AAAA');
    Http::assertSentCount(3);
});

it('fetches the same outside image once however often the form shows it', function () {
    Http::fake(['images.example/*' => Http::response(outsidePng(), 200)]);

    $form = outsideInliner()->inline([
        'logo_picture' => 'https://images.example/same.png',
        'cover_picture' => 'https://images.example/same.png',
    ]);

    expect($form['logo_picture'])->toStartWith('data:image/png;base64,')->toBe($form['cover_picture']);
    Http::assertSentCount(1);
});

it('never fetches from a private or link-local address, and logs the host only', function () {
    Http::fake();
    Log::spy();
    $inliner = new PdfOutsideImageInliner(app(HttpFactory::class), app(SubmissionPdfImageOptimizer::class));

    $form = $inliner->inline([
        'id' => 7,
        'logo_picture' => 'https://169.254.169.254/latest/meta-data/iam',
        'cover_picture' => 'https://127.0.0.1/admin.png',
        'properties' => [['id' => 'a', 'image_block' => 'https://10.0.0.8/internal.png']],
    ]);

    expect($form['logo_picture'])->toBe('')
        ->and($form['cover_picture'])->toBe('')
        ->and($form['properties'][0]['image_block'])->toBe('');
    Http::assertNothingSent();
    Log::shouldHaveReceived('warning')
        ->withArgs(fn (string $message, array $context) => str_starts_with($message, 'PdfOutsideImageDropped:')
            && $context['reason'] === 'address_refused' && $context['host'] === '169.254.169.254'
            && $context['slot'] === 'logo' && $context['form_id'] === 7
            && ! str_contains(json_encode($context), 'meta-data'));
});

it('re-checks every redirect hop, and refuses one that leads to a private address', function () {
    Http::fake([
        'images.example/*' => Http::response('', 302, ['Location' => 'https://metadata.internal/latest']),
        '*' => Http::response(outsidePng(), 200),
    ]);

    $form = outsideInliner(['metadata.internal'])->inline(['cover_picture' => 'https://images.example/cover.png']);

    expect($form['cover_picture'])->toBe('');
    Http::assertSentCount(1);
    Http::assertNotSent(fn (Request $request) => str_contains($request->url(), 'metadata.internal'));
});

it('follows a few public redirects, but not an endless chain', function () {
    $png = outsidePng();
    Http::fake([
        'images.example/hop' => Http::response('', 302, ['Location' => 'https://cdn.example/final.png']),
        'cdn.example/*' => Http::response($png, 200),
        'loop.example/*' => Http::response('', 302, ['Location' => 'https://loop.example/again']),
    ]);

    expect(outsideInliner()->inline(['cover_picture' => 'https://images.example/hop'])['cover_picture'])
        ->toBe('data:image/png;base64,'.base64_encode($png))
        ->and(outsideInliner()->inline(['cover_picture' => 'https://loop.example/start'])['cover_picture'])
        ->toBe('');
});

it('refuses plain http, a page that is not an image, an error and an oversized image', function () {
    config()->set('pdf.outside_images.max_bytes', 2048);
    Http::fake([
        'images.example/page' => Http::response('<html><body>hello</body></html>', 200, ['Content-Type' => 'text/html']),
        'images.example/missing.png' => Http::response('', 404),
        'images.example/huge.png' => Http::response(str_repeat('x', 4096), 200),
        'images.example/declared.png' => Http::response('x', 200, ['Content-Length' => '999999']),
    ]);
    Log::spy();

    $form = outsideInliner()->inline([
        'logo_picture' => 'http://images.example/plain.png',
        'cover_picture' => 'https://images.example/page',
        'properties' => [
            ['image_block' => 'https://images.example/missing.png'],
            ['image_block' => 'https://images.example/huge.png'],
            ['image_block' => 'https://images.example/declared.png'],
        ],
    ]);

    expect([$form['logo_picture'], $form['cover_picture'], ...array_column($form['properties'], 'image_block')])
        ->each->toBe('');
    foreach (['not_https', 'not_an_image', 'status_404', 'too_large'] as $reason) {
        Log::shouldHaveReceived('warning')
            ->withArgs(fn (string $message, array $context) => ($context['reason'] ?? null) === $reason);
    }
});

it('says an outside image was dropped for its pixel count, not as a non-image', function () {
    // A 1x1 GIF screen hiding a 16384x16384 frame.
    Http::fake(['images.example/*' => Http::response(hex2bin('47494638396101000100800000000000ffffff2c00000000004000400002024401003b'), 200)]);
    Log::spy();

    $form = outsideInliner()->inline(['logo_picture' => 'https://images.example/bomb.gif']);

    expect($form['logo_picture'])->toBe('');
    Log::shouldHaveReceived('warning')
        ->withArgs(fn (string $message, array $context) => ($context['reason'] ?? null) === 'too_many_pixels');
});

it('stops fetching past the per-document image limit', function () {
    config()->set('pdf.outside_images.max_images', 1);
    Http::fake(['images.example/*' => Http::response(outsidePng(), 200)]);

    $form = outsideInliner()->inline([
        'logo_picture' => 'https://images.example/one.png',
        'cover_picture' => 'https://images.example/two.png',
    ]);

    expect($form['logo_picture'])->toStartWith('data:image/png;base64,')
        ->and($form['cover_picture'])->toBe('');
    Http::assertSentCount(1);
});

it('does nothing when switched off', function () {
    config()->set('pdf.outside_images.enabled', false);
    Http::fake();

    $form = outsideInliner()->inline(['cover_picture' => 'https://images.example/cover.png']);

    expect($form['cover_picture'])->toBe('https://images.example/cover.png');
    Http::assertNothingSent();
});

it('fetches through curl, with the address pin, a sink and one wall-clock timeout per request', function () {
    $sent = [];
    $png = outsidePng();
    $inliner = new PdfOutsideImageInliner(
        app(HttpFactory::class),
        app(SubmissionPdfImageOptimizer::class),
        fn (string $url) => ['allow_redirects' => false, 'curl' => [CURLOPT_RESOLVE => ['images.example:443:203.0.113.7']]],
        null,
        function ($request, array $options) use (&$sent, $png) {
            $sent[] = $options;

            return new \GuzzleHttp\Promise\FulfilledPromise(new \GuzzleHttp\Psr7\Response(200, ['Content-Type' => 'image/png'], $png));
        },
    );

    expect($inliner->inline(['cover_picture' => 'https://images.example/cover.png'])['cover_picture'])->toStartWith('data:image/png;base64,')
        ->and($sent)->toHaveCount(1)
        ->and($sent[0])->not->toHaveKey('stream')
        ->and($sent[0]['timeout'])->toEqual(5)
        ->and($sent[0]['connect_timeout'])->toEqual(5)
        ->and($sent[0]['sink'])->toBeInstanceOf(\App\Services\Pdf\CappedSinkStream::class)
        ->and($sent[0]['curl'][CURLOPT_RESOLVE])->toBe(['images.example:443:203.0.113.7']);

    $default = new PdfOutsideImageInliner(app(HttpFactory::class), app(SubmissionPdfImageOptimizer::class));
    expect((fn () => $this->handler)->call($default))->toBeInstanceOf(\GuzzleHttp\Handler\CurlHandler::class);
});

it('stops at one deadline for the whole document, and shortens the last request to fit it', function () {
    config()->set('pdf.outside_images.deadline_seconds', 15);
    $now = 0.0;
    $timeouts = [];
    $png = outsidePng();
    Log::spy();
    $inliner = new PdfOutsideImageInliner(
        app(HttpFactory::class),
        app(SubmissionPdfImageOptimizer::class),
        fn (string $url) => ['allow_redirects' => false],
        function () use (&$now): float {
            return $now;
        },
        function ($request, array $options) use (&$now, &$timeouts, $png) {
            $timeouts[] = $options['timeout'];
            $now += 6;

            return new \GuzzleHttp\Promise\FulfilledPromise(new \GuzzleHttp\Psr7\Response(200, [], $png));
        },
    );

    $form = $inliner->inline([
        'id' => 7,
        'properties' => array_map(fn (int $i) => ['image_block' => "https://images.example/{$i}.png"], range(1, 4)),
    ]);

    expect($timeouts)->toEqual([5, 5, 3])
        ->and(array_map(fn (array $p) => $p['image_block'] !== '', $form['properties']))->toBe([true, true, true, false]);
    Log::shouldHaveReceived('warning')
        ->withArgs(fn (string $message, array $context) => ($context['reason'] ?? null) === 'deadline' && $context['slot'] === 'image_block');
});

it('sends no request when less than a millisecond of the deadline is left, or the address lookup used it up', function (float $leftAfterLookup) {
    config()->set('pdf.outside_images.deadline_seconds', 15);
    $now = 0.0;
    $sent = 0;
    Log::spy();
    $inliner = new PdfOutsideImageInliner(
        app(HttpFactory::class),
        app(SubmissionPdfImageOptimizer::class),
        function (string $url) use (&$now, $leftAfterLookup) {
            $now = 15 - $leftAfterLookup;

            return ['allow_redirects' => false];
        },
        function () use (&$now): float {
            return $now;
        },
        function () use (&$sent) {
            $sent++;

            return new \GuzzleHttp\Promise\FulfilledPromise(new \GuzzleHttp\Psr7\Response(200, [], outsidePng()));
        },
    );

    expect($inliner->inline(['cover_picture' => 'https://images.example/cover.png'])['cover_picture'])->toBe('')
        ->and($sent)->toBe(0);
    Log::shouldHaveReceived('warning')->withArgs(fn (string $message, array $context) => ($context['reason'] ?? null) === 'deadline');
})->with([
    'half a millisecond left' => [0.0005],
    'a lookup that ran past the deadline' => [-1.0],
]);

it('gives up on a host that drips its answer, and stops an oversized download as it passes the cap, over real curl', function () {
    $dir = sys_get_temp_dir().'/formy-pdf-drip-'.bin2hex(random_bytes(4));
    mkdir($dir);
    file_put_contents("{$dir}/router.php", <<<'PHP'
        <?php
        header('Content-Type: image/png');
        while (ob_get_level()) {
            ob_end_flush();
        }
        if (str_starts_with($_SERVER['REQUEST_URI'], '/drip')) {
            for ($i = 0; $i < 40; $i++) {
                echo 'x';
                flush();
                usleep(300000);
            }
        } else {
            for ($i = 0; $i < 400; $i++) {
                echo str_repeat('y', 8192);
                flush();
            }
        }
        PHP);
    $port = random_int(20000, 60000);
    $server = proc_open([PHP_BINARY, '-S', "127.0.0.1:{$port}", "{$dir}/router.php"], [['pipe', 'r'], ['file', '/dev/null', 'w'], ['file', '/dev/null', 'w']], $pipes);
    try {
        for ($i = 0; $i < 50 && @fsockopen('127.0.0.1', $port) === false; $i++) {
            usleep(100000);
        }
        config()->set('pdf.outside_images.timeout_seconds', 1);
        config()->set('pdf.outside_images.max_bytes', 1024 * 1024);
        Log::spy();
        // The inliner only fetches https; this test server speaks plain http on loopback.
        $curl = new \GuzzleHttp\Handler\CurlHandler();
        $inliner = new PdfOutsideImageInliner(
            app(HttpFactory::class),
            app(SubmissionPdfImageOptimizer::class),
            fn (string $url) => ['allow_redirects' => false],
            null,
            fn ($request, array $options) => $curl($request->withUri($request->getUri()->withScheme('http')->withPort($port)), $options),
        );

        $started = microtime(true);
        $form = $inliner->inline([
            'logo_picture' => "https://127.0.0.1:{$port}/drip",
            'cover_picture' => "https://127.0.0.1:{$port}/big",
        ]);
        $elapsed = microtime(true) - $started;
    } finally {
        proc_terminate($server);
        proc_close($server);
        array_map('unlink', glob("{$dir}/*"));
        rmdir($dir);
    }

    // The drip alone would take 12 s, and the per-read timeout of a stream would never fire.
    expect($form['logo_picture'])->toBe('')
        ->and($form['cover_picture'])->toBe('')
        ->and($elapsed)->toBeLessThan(5.0);
    Log::shouldHaveReceived('warning')->withArgs(fn (string $message, array $context) => ($context['reason'] ?? null) === 'fetch_failed' && $context['slot'] === 'logo');
    Log::shouldHaveReceived('warning')->withArgs(fn (string $message, array $context) => ($context['reason'] ?? null) === 'too_large' && $context['slot'] === 'cover');
});
