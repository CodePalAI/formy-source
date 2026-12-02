<?php

declare(strict_types=1);

/*
| Formy PDF feature — bounding what a photo-heavy submission costs.
|
| The headless browser embeds source images verbatim, so a handful of phone
| photos produced an 11.5MB attachment that SES refused outright and the whole
| notification was lost. These tests pin the two guarantees that prevent it:
| images shrink before they reach the document, and the total is capped.
|
| Everything here must also be fail-soft — an image we cannot process is left
| exactly as it was, never dropped.
*/

use App\Models\Forms\Form;
use App\Service\Storage\FileUploadPathService;
use App\Services\Pdf\SubmissionPdfImageOptimizer;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    // Every case here builds its fixture by encoding a JPEG, so a PHP whose GD
    // was compiled without JPEG support cannot run any of them. The subject
    // itself already checks for the same function and skips optimisation when
    // it is absent, so there is nothing to assert on such a runtime.
    //
    // Skipped rather than left to fail: the development container ships a
    // bundled GD without JPEG, and a contributor following the documented test
    // command should not have to learn which of the red lines are theirs.
    // Continuous integration runs on a PHP that has it, so nothing is lost.
    if (! function_exists('imagejpeg')) {
        test()->markTestSkipped('This PHP has GD without JPEG support, so no JPEG fixture can be encoded.');
    }

    config([
        'pdf.image_optimization.enabled' => true,
        'pdf.image_optimization.max_dimension' => 1400,
        'pdf.image_optimization.quality' => 78,
        'pdf.image_optimization.skip_below_bytes' => 300 * 1024,
        'pdf.image_optimization.total_budget_bytes' => 4 * 1024 * 1024,
        'pdf.image_optimization.max_source_pixels' => 40_000_000,
    ]);
    Storage::fake('local');
});

/**
 * A JPEG with enough visual noise that it does not compress down to nothing —
 * a flat colour would encode to a few hundred bytes and never exercise the
 * size thresholds these tests are about.
 */
function noisyJpeg(int $width, int $height, int $quality = 100): string
{
    $image = imagecreatetruecolor($width, $height);

    for ($x = 0; $x < $width; $x += 4) {
        for ($y = 0; $y < $height; $y += 4) {
            $colour = imagecolorallocate(
                $image,
                ($x * 7 + $y * 3) % 256,
                ($x * 13 + $y * 11) % 256,
                ($x * 5 + $y * 17) % 256,
            );
            imagefilledrectangle($image, $x, $y, $x + 3, $y + 3, $colour);
        }
    }

    ob_start();
    imagejpeg($image, null, $quality);
    $bytes = (string) ob_get_clean();
    imagedestroy($image);

    return $bytes;
}

function storeSubmissionImage(Form $form, string $fileName, string $bytes): void
{
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, $fileName), $bytes);
}

function submissionPayload(array $entries): array
{
    return [
        'data' => [
            'photos' => new Collection($entries),
        ],
    ];
}

function makeOptimizerForm(object $test): Form
{
    $user = $test->actingAsTierUser('basic');
    $workspace = $test->createUserWorkspace($user);

    return $test->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'photos', 'name' => 'Photos', 'type' => 'files'],
        ],
    ]);
}

it('shrinks a large photo into an inline payload the browser need not fetch', function () {
    $form = makeOptimizerForm($this);
    $original = noisyJpeg(3000, 2000);

    expect(strlen($original))->toBeGreaterThan(300 * 1024);

    storeSubmissionImage($form, 'photo.jpg', $original);

    $result = app(SubmissionPdfImageOptimizer::class)->optimize(
        $form,
        submissionPayload([
            ['file_url' => 'https://formy.test/signed/photo.jpg', 'file_name' => 'photo.jpg'],
        ])
    );

    $entry = $result['data']['photos']->first();

    expect($entry['file_url'])->toStartWith('data:image/jpeg;base64,');

    $decoded = base64_decode(substr($entry['file_url'], strlen('data:image/jpeg;base64,')));

    // Materially smaller — this is what keeps the message under the SES cap.
    expect(strlen($decoded))->toBeLessThan(strlen($original));

    // And bounded by the configured longest edge.
    [$width, $height] = getimagesizefromstring($decoded);
    expect(max($width, $height))->toBe(1400);
});

it('shrinks every photo to fit rather than dropping the later ones', function () {
    $form = makeOptimizerForm($this);

    // A budget far too small for eight photos at full quality. The naive
    // approach spends it on the first few and turns the rest into filenames;
    // sharing it out keeps all eight visible, just smaller.
    config([
        'pdf.image_optimization.skip_below_bytes' => 0,
        'pdf.image_optimization.total_budget_bytes' => 900 * 1024,
    ]);

    $entries = [];
    for ($i = 0; $i < 8; $i++) {
        storeSubmissionImage($form, "p{$i}.jpg", noisyJpeg(2400, 1800));
        $entries[] = ['file_url' => "https://formy.test/signed/p{$i}.jpg", 'file_name' => "p{$i}.jpg"];
    }

    $result = app(SubmissionPdfImageOptimizer::class)->optimize($form, submissionPayload($entries));

    $urls = $result['data']['photos']->pluck('file_url')->all();

    // Every photo is present as an inline payload — none demoted to a name.
    expect($urls)->toHaveCount(8);
    foreach ($urls as $url) {
        expect($url)->toStartWith('data:image/jpeg;base64,');
    }

    $total = collect($urls)->sum(
        fn ($url) => strlen(base64_decode(substr($url, strlen('data:image/jpeg;base64,'))))
    );

    expect($total)->toBeLessThanOrEqual(900 * 1024);
});

/** The bytes behind a data: URL of the given type. */
function inlinedBytes(string $url, string $type): string
{
    expect($url)->toStartWith("data:{$type};base64,");

    return (string) base64_decode(substr($url, strlen("data:{$type};base64,")));
}

it('inlines an already-small image byte for byte, so it keeps its original fidelity and needs no fetch', function () {
    $form = makeOptimizerForm($this);
    $original = noisyJpeg(120, 120, 60);
    storeSubmissionImage($form, 'logo.jpg', $original);

    $result = app(SubmissionPdfImageOptimizer::class)->optimize(
        $form,
        submissionPayload([
            ['file_url' => 'https://formy.test/signed/logo.jpg', 'file_name' => 'logo.jpg'],
        ])
    );

    expect(inlinedBytes($result['data']['photos']->first()['file_url'], 'image/jpeg'))->toBe($original);
});

it('shrinks small photos too rather than dropping them when the budget is tight', function () {
    $form = makeOptimizerForm($this);

    // Every photo sits *below* the skip threshold, so none of them would be
    // touched on fidelity grounds — yet together they overrun the budget.
    // Shrinking has to kick in anyway, otherwise the later ones get dropped
    // for being small, which is the worst possible trade.
    config([
        'pdf.image_optimization.skip_below_bytes' => 10 * 1024 * 1024,
        'pdf.image_optimization.total_budget_bytes' => 3 * 1024 * 1024,
    ]);

    $entries = [];
    for ($i = 0; $i < 10; $i++) {
        storeSubmissionImage($form, "s{$i}.jpg", noisyJpeg(1600, 1200));
        $entries[] = ['file_url' => "https://formy.test/signed/s{$i}.jpg", 'file_name' => "s{$i}.jpg"];
    }

    // Untouched they are ~35MB in total, so without shrinking the budget is
    // spent on the first photo alone and the other nine vanish.
    $result = app(SubmissionPdfImageOptimizer::class)->optimize($form, submissionPayload($entries));

    $urls = $result['data']['photos']->pluck('file_url')->all();

    expect($urls)->toHaveCount(10);
    foreach ($urls as $url) {
        expect($url)->toStartWith('data:image/jpeg;base64,');
    }

    $total = collect($urls)->sum(
        fn ($url) => strlen(base64_decode(substr($url, strlen('data:image/jpeg;base64,'))))
    );

    expect($total)->toBeLessThanOrEqual(3 * 1024 * 1024);
});

it('inlines images past the client fetch cap so they render instead of becoming filenames', function () {
    $form = makeOptimizerForm($this);

    // The client demotes a *fetched* image to a bare filename once a field
    // holds more than PDF_MAX_EMBEDDED_IMAGES of them. These 16 are all small
    // enough that nothing else would touch them, so without cap awareness the
    // last four would silently disappear from the PDF.
    config(['pdf.image_optimization.skip_below_bytes' => 10 * 1024 * 1024]);

    $entries = [];
    $originals = [];
    for ($i = 0; $i < 16; $i++) {
        $originals[$i] = noisyJpeg(300, 200, 70);
        storeSubmissionImage($form, "c{$i}.jpg", $originals[$i]);
        $entries[] = ['file_url' => "https://formy.test/signed/c{$i}.jpg", 'file_name' => "c{$i}.jpg"];
    }

    $urls = app(SubmissionPdfImageOptimizer::class)
        ->optimize($form, submissionPayload($entries))['data']['photos']
        ->pluck('file_url')->values()->all();

    // The first twelve are within the cap and keep their original fidelity.
    foreach (array_slice($urls, 0, 12) as $i => $url) {
        expect(inlinedBytes($url, 'image/jpeg'))->toBe($originals[$i]);
    }

    // The rest arrive inline, which the cap exempts — so all sixteen render.
    foreach (array_slice($urls, 12) as $url) {
        expect($url)->toStartWith('data:image/jpeg;base64,');
    }
});

it('counts the fetch cap per field, matching how the client applies it', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'before', 'name' => 'Before', 'type' => 'files'],
            ['id' => 'after', 'name' => 'After', 'type' => 'files'],
        ],
    ]);

    config(['pdf.image_optimization.skip_below_bytes' => 10 * 1024 * 1024]);

    $originals = [];
    $build = function (string $prefix) use ($form, &$originals) {
        $entries = [];
        for ($i = 0; $i < 8; $i++) {
            $originals["{$prefix}{$i}.jpg"] = noisyJpeg(300, 200, 70);
            storeSubmissionImage($form, "{$prefix}{$i}.jpg", $originals["{$prefix}{$i}.jpg"]);
            $entries[] = [
                'file_url' => "https://formy.test/signed/{$prefix}{$i}.jpg",
                'file_name' => "{$prefix}{$i}.jpg",
            ];
        }

        return new Collection($entries);
    };

    $result = app(SubmissionPdfImageOptimizer::class)->optimize($form, [
        'data' => ['before' => $build('b'), 'after' => $build('a')],
    ]);

    // Sixteen images across two fields, but only eight in each — under the
    // per-answer cap, so none of them needs shrinking to survive.
    foreach (['before', 'after'] as $field) {
        foreach ($result['data'][$field] as $entry) {
            expect(inlinedBytes($entry['file_url'], 'image/jpeg'))->toBe($originals[$entry['file_name']]);
        }
    }
});

it('drops an image only after shrinking cannot make it fit, and never the first', function () {
    $form = makeOptimizerForm($this);

    // A budget too small for even one floor-sized photo. The first still has
    // to survive — a gallery with nothing in it looks like a broken document,
    // and the attachment guard is the real backstop for size.
    config([
        'pdf.image_optimization.skip_below_bytes' => 0,
        'pdf.image_optimization.total_budget_bytes' => 1,
    ]);

    storeSubmissionImage($form, 'a.jpg', noisyJpeg(800, 600));
    storeSubmissionImage($form, 'b.jpg', noisyJpeg(800, 600));

    $result = app(SubmissionPdfImageOptimizer::class)->optimize(
        $form,
        submissionPayload([
            ['file_url' => 'https://formy.test/signed/a.jpg', 'file_name' => 'a.jpg'],
            ['file_url' => 'https://formy.test/signed/b.jpg', 'file_name' => 'b.jpg'],
        ])
    );

    $urls = $result['data']['photos']->pluck('file_url')->all();

    expect($urls[0])->toStartWith('data:image/jpeg;base64,');
    // Beyond the budget the image is dropped rather than embedded, and the
    // renderer falls back to printing its filename.
    expect($urls[1])->toBe('');
    expect($result['data']['photos']->pluck('file_name')->all())->toBe(['a.jpg', 'b.jpg']);
});

/** Ink strokes on a transparent sheet, the way a signature is stored. */
function inkOnTransparentPng(int $width, int $height, int $margin = 40): string
{
    $image = imagecreatetruecolor($width, $height);
    imagealphablending($image, false);
    imagesavealpha($image, true);
    imagefilledrectangle($image, 0, 0, $width - 1, $height - 1, imagecolorallocatealpha($image, 0, 0, 0, 127));
    imagealphablending($image, true);
    imagesetthickness($image, 9);

    // Seeded, so the fixture is the same on every run.
    mt_srand(5568);
    for ($stroke = 0; $stroke < 60; $stroke++) {
        $ink = imagecolorallocatealpha($image, mt_rand(10, 60), mt_rand(20, 70), mt_rand(90, 180), mt_rand(0, 40));
        imageline(
            $image,
            mt_rand($margin, $width - $margin), mt_rand($margin, $height - $margin),
            mt_rand($margin, $width - $margin), mt_rand($margin, $height - $margin),
            $ink,
        );
    }
    mt_srand();

    ob_start();
    imagepng($image, null, 9);
    $bytes = (string) ob_get_clean();
    imagedestroy($image);

    return $bytes;
}

function makeSignedOptimizerForm(object $test): Form
{
    $user = $test->actingAsTierUser('basic');
    $workspace = $test->createUserWorkspace($user);

    return $test->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'photos', 'name' => 'Photos', 'type' => 'files'],
            ['id' => 'sig', 'name' => 'Signature', 'type' => 'signature'],
        ],
    ]);
}

it('inlines a small drawn signature as it is, so the renderer never fetches it', function () {
    // A signature pad's export: a few KB of dark ink on transparency, far
    // under the re-encoding threshold. Fetched by URL it depends on a redirect
    // to presigned storage the boxed-in renderer may not follow.
    $form = makeSignedOptimizerForm($this);
    $original = inkOnTransparentPng(286, 119, 10);
    storeSubmissionImage($form, 'sign_layer.png', $original);

    $result = app(SubmissionPdfImageOptimizer::class)->optimize($form, ['data' => [
        'sig' => new Collection([['file_url' => 'https://formy.test/signed/sign_layer.png', 'file_name' => 'sign_layer.png']]),
    ]]);

    expect(strlen($original))->toBeLessThan(300 * 1024)
        ->and(inlinedBytes($result['data']['sig']->first()['file_url'], 'image/png'))->toBe($original);
});

it('prints a signature whose stored file is gone as its file name, and reports it', function () {
    \Illuminate\Support\Facades\Exceptions::fake();
    $form = makeSignedOptimizerForm($this);
    storeSubmissionImage($form, 'a.jpg', noisyJpeg(200, 100, 60));

    $result = app(SubmissionPdfImageOptimizer::class)->optimize($form, ['data' => [
        'photos' => new Collection([['file_url' => 'https://formy.test/signed/a.jpg', 'file_name' => 'a.jpg']]),
        'sig' => new Collection([['file_url' => 'https://formy.test/signed/gone.png', 'file_name' => 'gone.png']]),
    ]]);

    expect($result['data']['sig']->first()['file_url'])->toBe('')
        ->and($result['data']['photos']->first()['file_url'])->toStartWith('data:image/jpeg;base64,');
    \Illuminate\Support\Facades\Exceptions::assertReported(fn (\App\Services\Pdf\PdfBrowserIncident $e) => str_contains($e->getMessage(), 'no stored file')
        && $e->context()['field_id'] === 'sig');
});

it('shrinks a signature without putting it on a white box', function () {
    // Over a company stamp, or the letterhead behind it, the page has to show
    // through around the ink. A JPEG has no transparency to keep.
    config(['pdf.image_optimization.skip_below_bytes' => 0]);
    $form = makeSignedOptimizerForm($this);
    $original = inkOnTransparentPng(2800, 1120);
    storeSubmissionImage($form, 'sign_layer.png', $original);

    $result = app(SubmissionPdfImageOptimizer::class)->optimize($form, ['data' => [
        'sig' => new Collection([['file_url' => 'https://formy.test/signed/sign_layer.png', 'file_name' => 'sign_layer.png']]),
    ]]);

    $url = $result['data']['sig']->first()['file_url'];
    expect($url)->toStartWith('data:image/png;base64,');
    $decoded = base64_decode(substr($url, strlen('data:image/png;base64,')));
    [$width] = getimagesizefromstring($decoded);
    $image = imagecreatefromstring($decoded);
    $corner = imagecolorsforindex($image, imagecolorat($image, 2, 2));
    imagedestroy($image);

    expect(strlen($decoded))->toBeLessThan(strlen($original))
        ->and($width)->toBe(1400)
        ->and($corner['alpha'])->toBe(127);
});

it('still shrinks a signature uploaded as a large photo', function () {
    $form = makeSignedOptimizerForm($this);
    $original = noisyJpeg(3000, 1200);
    storeSubmissionImage($form, 'signature-photo.jpg', $original);

    $result = app(SubmissionPdfImageOptimizer::class)->optimize($form, ['data' => [
        'sig' => new Collection([['file_url' => 'https://formy.test/signed/signature-photo.jpg', 'file_name' => 'signature-photo.jpg']]),
    ]]);

    $url = $result['data']['sig']->first()['file_url'];
    expect($url)->toStartWith('data:image/jpeg;base64,')
        ->and(strlen(base64_decode(substr($url, strlen('data:image/jpeg;base64,')))))->toBeLessThan(strlen($original));
});

it('never drops the signature to make room for photos', function () {
    $form = makeSignedOptimizerForm($this);
    config([
        'pdf.image_optimization.skip_below_bytes' => 0,
        'pdf.image_optimization.total_budget_bytes' => 1,
    ]);
    storeSubmissionImage($form, 'a.jpg', noisyJpeg(800, 600));
    storeSubmissionImage($form, 'b.jpg', noisyJpeg(800, 600));
    storeSubmissionImage($form, 'sign_layer.png', inkOnTransparentPng(600, 240));

    $result = app(SubmissionPdfImageOptimizer::class)->optimize($form, ['data' => [
        'photos' => new Collection([
            ['file_url' => 'https://formy.test/signed/a.jpg', 'file_name' => 'a.jpg'],
            ['file_url' => 'https://formy.test/signed/b.jpg', 'file_name' => 'b.jpg'],
        ]),
        'sig' => new Collection([['file_url' => 'https://formy.test/signed/sign_layer.png', 'file_name' => 'sign_layer.png']]),
    ]]);

    // The signature is charged first, so it is the photos that give way.
    expect($result['data']['sig']->first()['file_url'])->not->toBe('')
        ->and($result['data']['photos']->pluck('file_url')->all())->toBe(['', '']);
});

it('leaves the original URL alone when the bytes are not a decodable image', function () {
    $form = makeOptimizerForm($this);

    // Right extension, wrong content — must not be dropped from the document.
    storeSubmissionImage($form, 'broken.jpg', str_repeat('not-an-image', 40_000));

    $result = app(SubmissionPdfImageOptimizer::class)->optimize(
        $form,
        submissionPayload([
            ['file_url' => 'https://formy.test/signed/broken.jpg', 'file_name' => 'broken.jpg'],
        ])
    );

    expect($result['data']['photos']->first()['file_url'])
        ->toBe('https://formy.test/signed/broken.jpg');
});

it('ignores non-image uploads entirely', function () {
    $form = makeOptimizerForm($this);
    storeSubmissionImage($form, 'contract.pdf', str_repeat('x', 400 * 1024));

    $result = app(SubmissionPdfImageOptimizer::class)->optimize(
        $form,
        submissionPayload([
            ['file_url' => 'https://formy.test/signed/contract.pdf', 'file_name' => 'contract.pdf'],
        ])
    );

    expect($result['data']['photos']->first()['file_url'])
        ->toBe('https://formy.test/signed/contract.pdf');
});

it('leaves the payload untouched when a stored file is missing', function () {
    $form = makeOptimizerForm($this);

    $result = app(SubmissionPdfImageOptimizer::class)->optimize(
        $form,
        submissionPayload([
            ['file_url' => 'https://formy.test/signed/gone.jpg', 'file_name' => 'gone.jpg'],
        ])
    );

    expect($result['data']['photos']->first()['file_url'])
        ->toBe('https://formy.test/signed/gone.jpg');
});

it('can be switched off entirely', function () {
    $form = makeOptimizerForm($this);
    config(['pdf.image_optimization.enabled' => false]);
    storeSubmissionImage($form, 'photo.jpg', noisyJpeg(3000, 2000));

    $result = app(SubmissionPdfImageOptimizer::class)->optimize(
        $form,
        submissionPayload([
            ['file_url' => 'https://formy.test/signed/photo.jpg', 'file_name' => 'photo.jpg'],
        ])
    );

    expect($result['data']['photos']->first()['file_url'])
        ->toBe('https://formy.test/signed/photo.jpg');
});

it('rotates a photo whose orientation lives in EXIF rather than in its pixels', function () {
    $form = makeOptimizerForm($this);

    // Orientation 6 = rotate 90° clockwise. The browser honours this tag; GD
    // does not, so without baking it in every portrait phone photo would
    // arrive on its side.
    $landscape = noisyJpeg(2000, 1000);
    storeSubmissionImage($form, 'rotated.jpg', withExifOrientation($landscape, 6));

    $result = app(SubmissionPdfImageOptimizer::class)->optimize(
        $form,
        submissionPayload([
            ['file_url' => 'https://formy.test/signed/rotated.jpg', 'file_name' => 'rotated.jpg'],
        ])
    );

    $entry = $result['data']['photos']->first();
    expect($entry['file_url'])->toStartWith('data:image/jpeg;base64,');

    $decoded = base64_decode(substr($entry['file_url'], strlen('data:image/jpeg;base64,')));
    [$width, $height] = getimagesizefromstring($decoded);

    // A landscape source tagged "rotate 90°" must come out portrait.
    expect($height)->toBeGreaterThan($width);
});

it('does not rotate a photo that is already upright', function () {
    $form = makeOptimizerForm($this);

    storeSubmissionImage($form, 'upright.jpg', withExifOrientation(noisyJpeg(2000, 1000), 1));

    $result = app(SubmissionPdfImageOptimizer::class)->optimize(
        $form,
        submissionPayload([
            ['file_url' => 'https://formy.test/signed/upright.jpg', 'file_name' => 'upright.jpg'],
        ])
    );

    $entry = $result['data']['photos']->first();
    $decoded = base64_decode(substr($entry['file_url'], strlen('data:image/jpeg;base64,')));
    [$width, $height] = getimagesizefromstring($decoded);

    expect($width)->toBeGreaterThan($height);
});

/**
 * Splice a minimal EXIF APP1 segment carrying just the orientation tag into a
 * JPEG, so the parser is exercised against a real byte layout.
 */
function withExifOrientation(string $jpeg, int $orientation): string
{
    // TIFF header (big endian) + IFD0 with a single orientation entry.
    $tiff = 'MM' . "\x00\x2A" . pack('N', 8)
        . pack('n', 1)
        . pack('n', 0x0112) . pack('n', 3) . pack('N', 1) . pack('n', $orientation) . "\x00\x00"
        . pack('N', 0);

    $payload = "Exif\x00\x00" . $tiff;
    $segment = "\xFF\xE1" . pack('n', strlen($payload) + 2) . $payload;

    // Insert immediately after the SOI marker.
    return substr($jpeg, 0, 2) . $segment . substr($jpeg, 2);
}

/**
 * A landscape image whose four quadrants are distinct flat colours, so the
 * geometry of any transform is readable straight off the output pixels.
 */
function quadrantJpeg(int $width = 800, int $height = 400): string
{
    $image = imagecreatetruecolor($width, $height);

    $colours = [
        [0, 0, [255, 0, 0]],                                  // top-left     red
        [1, 0, [0, 255, 0]],                                  // top-right    green
        [0, 1, [0, 0, 255]],                                  // bottom-left  blue
        [1, 1, [255, 255, 0]],                                // bottom-right yellow
    ];

    foreach ($colours as [$cx, $cy, [$r, $g, $b]]) {
        imagefilledrectangle(
            $image,
            (int) ($cx * $width / 2),
            (int) ($cy * $height / 2),
            (int) (($cx + 1) * $width / 2) - 1,
            (int) (($cy + 1) * $height / 2) - 1,
            imagecolorallocate($image, $r, $g, $b)
        );
    }

    ob_start();
    imagejpeg($image, null, 100);
    $bytes = (string) ob_get_clean();
    imagedestroy($image);

    return $bytes;
}

/** Classify a sampled pixel as one of the four quadrant colours. */
function nearestQuadrantColour(string $jpeg, float $fx, float $fy): string
{
    $image = imagecreatefromstring($jpeg);
    $x = (int) round(imagesx($image) * $fx);
    $y = (int) round(imagesy($image) * $fy);
    $rgb = imagecolorat($image, $x, $y);
    imagedestroy($image);

    $sample = [($rgb >> 16) & 0xFF, ($rgb >> 8) & 0xFF, $rgb & 0xFF];

    $palette = ['R' => [255, 0, 0], 'G' => [0, 255, 0], 'B' => [0, 0, 255], 'Y' => [255, 255, 0]];

    $best = '?';
    $bestDistance = PHP_INT_MAX;
    foreach ($palette as $name => $candidate) {
        $distance = ($sample[0] - $candidate[0]) ** 2
            + ($sample[1] - $candidate[1]) ** 2
            + ($sample[2] - $candidate[2]) ** 2;
        if ($distance < $bestDistance) {
            $bestDistance = $distance;
            $best = $name;
        }
    }

    return $best;
}

/*
| Orientation is the one place where "optimising" an image can silently make
| it *wrong* rather than merely smaller: the browser honours the EXIF tag and
| GD does not, so a portrait photo would arrive on its side. The mirrored
| values (2/4/5/7) are the ones naive implementations get backwards, so all
| eight are pinned against the corner colours they must produce.
*/
dataset('exif orientations', [
    // orientation => [top-left, top-right, bottom-left, bottom-right]
    'normal (1)' => [1, ['R', 'G', 'B', 'Y']],
    'mirror horizontal (2)' => [2, ['G', 'R', 'Y', 'B']],
    'rotate 180 (3)' => [3, ['Y', 'B', 'G', 'R']],
    'mirror vertical (4)' => [4, ['B', 'Y', 'R', 'G']],
    'transpose (5)' => [5, ['R', 'B', 'G', 'Y']],
    'rotate 90 CW (6)' => [6, ['B', 'R', 'Y', 'G']],
    'transverse (7)' => [7, ['Y', 'G', 'B', 'R']],
    'rotate 270 CW (8)' => [8, ['G', 'Y', 'R', 'B']],
]);

it('bakes in every EXIF orientation exactly as the browser would render it', function (int $orientation, array $expected) {
    // Force actual downscaling; some GD builds otherwise keep this flat image
    // unchanged because re-encoding it at the same dimensions grows the file.
    config([
        'pdf.image_optimization.skip_below_bytes' => 0,
        'pdf.image_optimization.max_dimension' => 200,
    ]);

    $form = makeOptimizerForm($this);
    storeSubmissionImage($form, 'q.jpg', withExifOrientation(quadrantJpeg(), $orientation));

    $result = app(SubmissionPdfImageOptimizer::class)->optimize(
        $form,
        submissionPayload([
            ['file_url' => 'https://formy.test/signed/q.jpg', 'file_name' => 'q.jpg'],
        ])
    );

    $url = $result['data']['photos']->first()['file_url'];
    expect($url)->toStartWith('data:image/jpeg;base64,');

    $decoded = base64_decode(substr($url, strlen('data:image/jpeg;base64,')));

    // Sample well inside each quadrant so JPEG ringing at the seams cannot
    // flip the classification.
    expect([
        nearestQuadrantColour($decoded, 0.25, 0.25),
        nearestQuadrantColour($decoded, 0.75, 0.25),
        nearestQuadrantColour($decoded, 0.25, 0.75),
        nearestQuadrantColour($decoded, 0.75, 0.75),
    ])->toBe($expected);
})->with('exif orientations');

it('never hands the browser a stored image past the pixel limit, inline or by URL', function (int $width, int $height, int $quality) {
    config(['pdf.image_optimization.max_source_pixels' => 10_000]);
    $form = makeOptimizerForm($this);
    storeSubmissionImage($form, 'wide.jpg', noisyJpeg($width, $height, $quality));

    $result = app(SubmissionPdfImageOptimizer::class)->optimize($form, submissionPayload([
        ['file_url' => 'https://formy.test/signed/wide.jpg', 'file_name' => 'wide.jpg'],
    ]));

    expect($result['data']['photos']->first()['file_url'])->toBe('');
})->with([
    'small file, left as it is below the threshold' => [200, 100, 60],
    'large file, which shrinking refuses to decode' => [1200, 900, 100],
]);

it('reports a signature past the pixel limit rather than drawing it', function () {
    \Illuminate\Support\Facades\Exceptions::fake();
    config(['pdf.image_optimization.max_source_pixels' => 10_000]);
    $form = makeSignedOptimizerForm($this);
    storeSubmissionImage($form, 'sign_layer.png', inkOnTransparentPng(286, 119, 10));

    $result = app(SubmissionPdfImageOptimizer::class)->optimize($form, ['data' => [
        'sig' => new Collection([['file_url' => 'https://formy.test/signed/sign_layer.png', 'file_name' => 'sign_layer.png']]),
    ]]);

    expect($result['data']['sig']->first()['file_url'])->toBe('');
    \Illuminate\Support\Facades\Exceptions::assertReported(fn (\App\Services\Pdf\PdfBrowserIncident $e) => str_contains($e->getMessage(), 'pixel limit')
        && $e->context()['field_id'] === 'sig');
});

it('prints no outside image past the pixel limit, however small its file', function () {
    config(['pdf.image_optimization.max_source_pixels' => 10_000]);
    $optimizer = app(SubmissionPdfImageOptimizer::class);

    expect($optimizer->printableDataUrl(noisyJpeg(200, 100, 60), 300 * 1024))->toBeNull()
        ->and($optimizer->printableDataUrl(noisyJpeg(1200, 900, 100), 300 * 1024))->toBeNull()
        ->and($optimizer->printableDataUrl(noisyJpeg(90, 90, 60), 300 * 1024))->toStartWith('data:image/jpeg;base64,');
});

/**
 * A GIF whose 1x1 logical screen hides a 16384x16384 frame: getimagesize reads
 * the screen, while a browser grows its canvas to cover the frame.
 */
function canvasBombGif(string $beforeFrame = ''): string
{
    return (string) hex2bin('47494638396101000100800000000000ffffff' . $beforeFrame . '2c00000000004000400002024401003b');
}

function smallGif(): string
{
    $image = imagecreate(40, 30);
    imagecolorallocate($image, 20, 120, 200);
    ob_start();
    imagegif($image);
    $bytes = (string) ob_get_clean();
    imagedestroy($image);

    return $bytes;
}

it('measures a GIF by the canvas a browser draws, not the screen it declares', function (string $bomb) {
    expect(array_slice(getimagesizefromstring($bomb), 0, 2))->toBe([1, 1]);
    $form = makeOptimizerForm($this);
    storeSubmissionImage($form, 'bomb.gif', $bomb);
    storeSubmissionImage($form, 'small.gif', smallGif());
    $optimizer = app(SubmissionPdfImageOptimizer::class);

    $result = $optimizer->optimize($form, submissionPayload([
        ['file_url' => 'https://formy.test/signed/bomb.gif', 'file_name' => 'bomb.gif'],
        ['file_url' => 'https://formy.test/signed/small.gif', 'file_name' => 'small.gif'],
    ]));

    expect($result['data']['photos']->values()[0]['file_url'])->toBe('')
        ->and($result['data']['photos']->values()[1]['file_url'])->toStartWith('data:image/gif;base64,')
        ->and($optimizer->printableDataUrl($bomb, 300 * 1024))->toBeNull()
        ->and($optimizer->printableDataUrl(smallGif(), 300 * 1024))->toStartWith('data:image/gif;base64,');
})->with([
    'the frame right after the colour table' => [canvasBombGif()],
    'the frame after an extension block' => [canvasBombGif('21f9040000000000')],
    'a file cut short before its frame ends' => [substr(canvasBombGif(), 0, 26)],
]);
