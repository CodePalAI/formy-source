<?php

use App\Service\Storage\ImageMetadataStripper;

// A phone photo carries where it was taken. Formy keeps the picture and drops
// the rest: ID-card photos go to a form's owner, and form assets are public.

function stripperJpeg(): string
{
    $image = imagecreatetruecolor(8, 6);
    imagefilledrectangle($image, 0, 0, 7, 5, imagecolorallocate($image, 200, 30, 30));
    ob_start();
    imagejpeg($image, null, 90);

    return (string) ob_get_clean();
}

/** EXIF with Orientation and a GPS-looking ASCII tag, big or little endian. */
function stripperExif(int $orientation, bool $littleEndian = false): string
{
    $s = fn (int $v) => pack($littleEndian ? 'v' : 'n', $v);
    $l = fn (int $v) => pack($littleEndian ? 'V' : 'N', $v);
    $secret = "GPS 32.0853N 34.7818E\0";
    $ifd = $s(2)
        .$s(0x0112).$s(3).$l(1).$s($orientation)."\0\0"
        .$s(0x010E).$s(2).$l(strlen($secret)).$l(8 + 2 + 24 + 4)
        .$l(0)
        .$secret;
    $payload = "Exif\0\0".($littleEndian ? 'II' : 'MM').$s(42).$l(8).$ifd;

    return "\xFF\xE1".pack('n', strlen($payload) + 2).$payload;
}

function stripperInsertAfterSoi(string $jpeg, string ...$segments): string
{
    return substr($jpeg, 0, 2).implode('', $segments).substr($jpeg, 2);
}

beforeEach(function () {
    if (! function_exists('imagecreatetruecolor')) {
        $this->markTestSkipped('GD is not available.');
    }
});

it('drops EXIF, XMP and comments from a JPEG and keeps the picture', function (bool $littleEndian) {
    $xmpPayload = "http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>GPSLatitude 32,5N</x:xmpmeta>";
    $xmp = "\xFF\xE1".pack('n', strlen($xmpPayload) + 2).$xmpPayload;
    $comment = "\xFF\xFE".pack('n', 2 + 12).'owner: Dana!';
    $original = stripperInsertAfterSoi(stripperJpeg(), stripperExif(1, $littleEndian), $xmp, $comment);

    $stripped = (new ImageMetadataStripper())->strip($original, 'image/jpeg');

    expect($stripped)->not->toContain('GPS')
        ->not->toContain('xmpmeta')
        ->not->toContain('Dana')
        ->not->toContain('Exif')
        ->and(strlen($stripped))->toBeLessThan(strlen($original))
        ->and(imagecreatefromstring($stripped))->not->toBeFalse()
        ->and(getimagesizefromstring($stripped))->toMatchArray([0 => 8, 1 => 6]);
})->with(['big endian' => [false], 'little endian' => [true]]);

it('keeps a JPEG upright by carrying its orientation alone', function () {
    $original = stripperInsertAfterSoi(stripperJpeg(), stripperExif(6, true));

    $stripped = (new ImageMetadataStripper())->strip($original, 'image/jpeg');

    expect($stripped)->not->toContain('GPS')
        ->toContain("Exif\0\0MM")
        ->and(imagecreatefromstring($stripped))->not->toBeFalse();
    if (function_exists('exif_read_data')) {
        $exif = exif_read_data('data://image/jpeg;base64,'.base64_encode($stripped));
        expect($exif['Orientation'] ?? null)->toBe(6)
            ->and($exif)->not->toHaveKey('ImageDescription');
    }
});

it('drops text and EXIF chunks from a PNG', function () {
    $image = imagecreatetruecolor(4, 4);
    ob_start();
    imagepng($image);
    $png = (string) ob_get_clean();
    $chunk = fn (string $type, string $data) => pack('N', strlen($data)).$type.$data.pack('N', crc32($type.$data));
    $withText = substr($png, 0, 33).$chunk('tEXt', "Comment\0taken at 32.0853N").$chunk('eXIf', 'MM*fake').substr($png, 33);

    $stripped = (new ImageMetadataStripper())->strip($withText, 'image/png');

    expect($stripped)->toBe($png)
        ->and(imagecreatefromstring($stripped))->not->toBeFalse();
});

it('leaves what it cannot read with certainty unchanged', function (string $contents, string $mime) {
    expect((new ImageMetadataStripper())->strip($contents, $mime))->toBe($contents);
})->with([
    'truncated jpeg' => ["\xFF\xD8\xFF\xE1\x00\xFFExif", 'image/jpeg'],
    'not a jpeg' => ['GIF89a....', 'image/jpeg'],
    'truncated png' => ["\x89PNG\r\n\x1A\n\x00\x00\x00\x0DIHDR", 'image/png'],
    'a pdf' => ['%PDF-1.7 GPS', 'application/pdf'],
]);
