<?php

uses(\Tests\TestCase::class);

use Illuminate\Support\Str;

it('can parse filenames', function () {
    $fileName = 'Notion_app_logo_85e16d7b-58ed-43bc-8dce-7d3ff7d69f41.png';
    $parsedFilename = \App\Service\Storage\StorageFileNameParser::parse($fileName);
    expect($parsedFilename->fileName)->toBe('Notion_app_logo');
    expect($parsedFilename->uuid)->toBe('85e16d7b-58ed-43bc-8dce-7d3ff7d69f41');
    expect($parsedFilename->extension)->toBe('png');
    expect($parsedFilename->getMovedFileName())->toBe($fileName);

    $uuid = Str::uuid()->toString();
    $parsedFilename = \App\Service\Storage\StorageFileNameParser::parse($uuid);
    expect($parsedFilename->uuid)->toBe($uuid);
    expect($parsedFilename->fileName)->toBeNull();
    expect($parsedFilename->extension)->toBeNull();
    expect($parsedFilename->getMovedFileName())->toBe($uuid);

    $randomString = Str::random(20);
    $parsedFilename = \App\Service\Storage\StorageFileNameParser::parse($randomString);
    expect($parsedFilename->fileName)->toBeNull();
    expect($parsedFilename->uuid)->toBeNull();
    expect($parsedFilename->extension)->toBeNull();
    expect($parsedFilename->getMovedFileName())->toBeNull();
});

/**
 * Formy patch: this used to assert `'___85e16d7b-…png'` — i.e. that every
 * Cyrillic character was deleted from the storage key. The input is valid
 * UTF-8, not "non-utf": upstream's ASCII-only allowlist in `S3KeyCleaner`
 * simply erased any script it could not transliterate, which in a Hebrew-first
 * product meant `חוזה שכירות.pdf` was stored as `-.pdf`.
 *
 * The allowlist is now Unicode-aware, so non-Latin scripts survive.
 * `tests/Feature/Forms/HebrewFilenameStorageTest.php` pins the Hebrew side of
 * the same contract, including the characters that must still be stripped.
 */
it('preserves non-Latin scripts while cleaning unsafe characters', function () {
    $fileName = 'Образец_для_заполнения_85e16d7b-58ed-43bc-8dce-7d3ff7d69f41.png';
    $parsedFilename = \App\Service\Storage\StorageFileNameParser::parse($fileName);
    expect($parsedFilename->fileName)->toBe('Образец_для_заполнения');
    expect($parsedFilename->uuid)->toBe('85e16d7b-58ed-43bc-8dce-7d3ff7d69f41');
    expect($parsedFilename->extension)->toBe('png');
    expect($parsedFilename->getMovedFileName())->toBe($fileName);

    // Unsafe characters are still removed, and spaces still collapse to `-`.
    $unsafe = 'отчёт?v=1&x#top 2_85e16d7b-58ed-43bc-8dce-7d3ff7d69f41.png';
    expect(\App\Service\Storage\StorageFileNameParser::parse($unsafe)->getMovedFileName())
        ->toBe('отчётv1xtop-2_85e16d7b-58ed-43bc-8dce-7d3ff7d69f41.png');
});

/**
 * `FormController::uploadAsset()` builds its destination as
 * `assets/forms/<getMovedFileName()>` from an unauthenticated request
 * parameter. `S3KeyCleaner` used to allowlist `/`, so a `../../` name walked
 * out of that prefix and `Storage::move()` overwrote objects belonging to
 * other tenants -- submission files, including signature PNGs.
 *
 * The name is a single object name, never a key path, so no separator may
 * survive. `FilenameUrlEncoder::isPlausibleFilename()` already encoded that
 * rule ("excluding /"); the sanitizer now agrees.
 */
describe('path traversal in storage keys', function () {
    $uuid = '11111111-1111-4111-8111-111111111111';

    it('strips directory traversal from the moved file name', function (string $input) use ($uuid) {
        $moved = \App\Service\Storage\StorageFileNameParser::parse($input)->getMovedFileName();

        expect($moved)->not->toContain('/');
        expect($moved)->not->toContain('\\');
        expect($moved)->not->toContain('..');

        // The value is concatenated onto a fixed prefix, so what actually
        // matters is that the resolved key cannot leave it.
        $resolved = (new \League\Flysystem\WhitespacePathNormalizer())
            ->normalizePath('assets/forms/' . $moved);
        expect($resolved)->toStartWith('assets/forms/');
    })->with([
        "../../forms/999/submissions/pwn_{$uuid}.png",
        "../../tmp/pwn_{$uuid}.png",
        "..\\..\\forms\\999\\pwn_{$uuid}.png",
        "/etc/passwd_{$uuid}.png",
    ]);

    // The extension comes after the upload's UUID: a separator there let
    // basename() cut the UUID away and keep a name the request chose.
    it('refuses an extension that carries a path', function (string $input) {
        expect(\App\Service\Storage\StorageFileNameParser::parse($input)->getMovedFileName())->toBeNull();
    })->with([
        "a_{$uuid}.pn/../../g",
        "x_{$uuid}.pdf/22222222-2222-4222-8222-222222222222",
        "x_{$uuid}.pdf\\other",
    ]);

    it('derives every name it stored exactly as before', function (string $input) {
        $stored = \App\Service\Storage\StorageFileNameParser::parse($input)->getMovedFileName();

        expect($stored)->not->toBeNull()
            ->and(\App\Service\Storage\StorageFileNameParser::parse($stored)->getMovedFileName())->toBe($stored);
    })->with([
        "normal_logo_{$uuid}.png",
        "חוזה שכירות_{$uuid}.pdf",
        "../../tmp/pwn_{$uuid}.png",
        "report.final (2)_{$uuid}.PDF",
        $uuid,
    ]);

    it('still returns ordinary and non-Latin names unchanged', function () use ($uuid) {
        expect(\App\Service\Storage\StorageFileNameParser::parse("normal_logo_{$uuid}.png")->getMovedFileName())
            ->toBe("normal_logo_{$uuid}.png");

        expect(\App\Service\Storage\StorageFileNameParser::parse("חוזה שכירות_{$uuid}.pdf")->getMovedFileName())
            ->toBe("חוזה-שכירות_{$uuid}.pdf");
    });
});

/**
 * B-H03: a form asset's name is the end of the URL the form saves, and the URL
 * spends six characters on every Hebrew letter. Fifty letters of a file name
 * made a logo's URL 309 characters long, which the column it was saved in could
 * not hold.
 */
describe('form asset names', function () {
    $uuid = '11111111-1111-4111-8111-111111111111';

    it('leaves a name that already fits exactly as it was moved', function (string $input) {
        $parser = \App\Service\Storage\StorageFileNameParser::parse($input);

        expect($parser->getAssetFileName('png'))->toBe($parser->getMovedFileName());
    })->with([
        "normal_logo_{$uuid}.png",
        "חוזה שכירות_{$uuid}.pdf",
        "Образец_{$uuid}.png",
        $uuid,
    ]);

    it('cuts a long Hebrew name to fit its URL, on a letter', function () use ($uuid) {
        $long = mb_substr(str_repeat('קלאסית-הגדולה-נובמבר---מבט-אל-העבר--התאמות-', 5), 0, 200);

        $name = \App\Service\Storage\StorageFileNameParser::parse("{$long}_{$uuid}.jpg")->getAssetFileName();
        $readable = mb_substr($name, 0, mb_strlen($name) - mb_strlen("_{$uuid}.jpg"));

        expect($name)->toEndWith("_{$uuid}.jpg")
            ->and(mb_check_encoding($name, 'UTF-8'))->toBeTrue()
            ->and(strlen(rawurlencode($readable)))->toBeLessThanOrEqual(\App\Service\Storage\StorageFileNameParser::ASSET_NAME_MAX_URL_LENGTH)
            ->and($readable)->toBe('קלאסית-הגדולה-נובמבר')
            ->and(str_starts_with($long, $readable))->toBeTrue();
    });

    it('keeps the upload\'s own UUID whatever the extension says', function (string $extension, ?string $fallback, string $expected) use ($uuid) {
        expect(\App\Service\Storage\StorageFileNameParser::parse("logo_{$uuid}.{$extension}")->getAssetFileName($fallback))
            ->toBe(str_replace('{uuid}', $uuid, $expected));
    })->with([
        'a path after the extension' => ['png/22222222-2222-4222-8222-222222222222', 'png', 'logo_{uuid}.png'],
        'a traversal after the extension' => ['pn/../../g', 'png', 'logo_{uuid}.png'],
        'an extension no file has' => [str_repeat('x', 40), 'webp', 'logo_{uuid}.webp'],
        'nothing to fall back on' => ['png/evil', null, '{uuid}'],
        'an ordinary one' => ['JPEG', 'jpg', 'logo_{uuid}.JPEG'],
    ]);

    it('has no asset name without an upload UUID', function () {
        expect(\App\Service\Storage\StorageFileNameParser::parse('logo.png')->getAssetFileName('png'))->toBeNull();
    });
});
