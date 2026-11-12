<?php

use App\Service\AI\Documents\ImageTiler;
use Tests\Helpers\DocumentFixtures;

beforeEach(function () {
    if (! function_exists('imagecreatetruecolor') || ! (gd_info()['PNG Support'] ?? false)) {
        $this->markTestSkipped('GD with PNG support is not available');
    }
});

it('leaves an ordinary screenshot whole', function () {
    expect((new ImageTiler())->tiles(DocumentFixtures::screenshot(400, 860), 'image/png'))->toBeNull();
});

it('cuts a full-length screenshot into screen-sized slices along blank rows', function () {
    $tiles = (new ImageTiler())->tiles(DocumentFixtures::screenshot(400, 3600), 'image/png');

    expect($tiles)->toBeArray()->and(count($tiles))->toBeGreaterThan(2);

    $total = 0;
    foreach ($tiles as $index => $tile) {
        $size = getimagesizefromstring($tile['bytes']);
        expect($tile['mime'])->toBe('image/png')
            ->and($size[0])->toBe(400)
            ->and($size[1])->toBeLessThanOrEqual((int) round(400 * 2 * 1.2));

        // Every cut but the last lands in a gap between questions, so the
        // bottom row of each slice is blank.
        if ($index < count($tiles) - 1) {
            $image = imagecreatefromstring($tile['bytes']);
            $row = [];
            for ($x = 0; $x < 400; $x += 5) {
                $row[] = imagecolorat($image, $x, $size[1] - 1) & 0xFF;
            }
            imagedestroy($image);
            expect(min($row))->toBeGreaterThan(200);
        }

        $total += $size[1];
    }

    // Slices do not overlap and lose nothing.
    expect($total)->toBe(3600);
});

it('keeps a photograph a JPEG', function () {
    if (! (gd_info()['JPEG Support'] ?? false)) {
        $this->markTestSkipped('GD without JPEG support');
    }

    $tiles = (new ImageTiler())->tiles(DocumentFixtures::screenshot(300, 2400, 'jpeg'), 'image/jpeg');

    expect($tiles)->toBeArray()
        ->and(array_unique(array_column($tiles, 'mime')))->toBe(['image/jpeg']);
});

it('decodes a tall WebP without losing any rows', function () {
    if (! (gd_info()['WebP Support'] ?? false)) {
        $this->markTestSkipped('GD without WebP support');
    }

    $tiles = (new ImageTiler())->tiles(DocumentFixtures::screenshot(300, 2400, 'webp'), 'image/webp');

    expect($tiles)->toBeArray()->and(count($tiles))->toBeGreaterThan(1);
    $height = 0;

    foreach ($tiles as $tile) {
        $size = getimagesizefromstring($tile['bytes']);
        expect($size[0])->toBe(300)->and($tile['mime'])->toBe('image/png');
        $height += $size[1];
    }

    expect($height)->toBe(2400);
});

it('refuses what it cannot decode rather than guessing', function () {
    expect((new ImageTiler())->tiles('not an image', 'image/png'))->toBeNull()
        ->and((new ImageTiler())->tiles(DocumentFixtures::screenshot(300, 2400), 'image/heic'))->toBeNull();
});

it('finds the gaps of a screenshot with a transparent background', function () {
    $image = imagecreatetruecolor(300, 2400);
    imagealphablending($image, false);
    imagesavealpha($image, true);
    imagefilledrectangle($image, 0, 0, 299, 2399, imagecolorallocatealpha($image, 0, 0, 0, 127));
    $ink = imagecolorallocatealpha($image, 0, 0, 0, 0);

    for ($top = 20; $top < 2340; $top += 90) {
        for ($x = 10; $x < 290; $x += 7) {
            imagefilledrectangle($image, $x, $top, $x + 3, $top + 49, $ink);
        }
    }

    ob_start();
    imagepng($image);
    $bytes = ob_get_clean();
    imagedestroy($image);

    $tiles = (new ImageTiler())->tiles($bytes, 'image/png');
    $top = 0;

    foreach (array_slice($tiles, 0, -1) as $tile) {
        $top += getimagesizefromstring($tile['bytes'])[1];
        // Each cut lands in a gap: rows 50-89 of each 90px question row are blank.
        expect(($top - 20) % 90)->toBeGreaterThanOrEqual(50);
    }
});
