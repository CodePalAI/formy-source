<?php

declare(strict_types=1);

/*
| Formy — reading the text out of a .docx.
|
| An organisation with a library of printable forms keeps them half in PDF and
| half in Word. Accepting only PDF asks them to convert hundreds of files by
| hand before they can start, so the AI form reader learned to read .docx too.
|
| The fixtures here are built in-test with `ZipArchive`, so the suite carries no
| binary and the shape under test is visible in the test itself.
*/

use App\Service\AI\DocxTextExtractor;

uses(Tests\TestCase::class);

/**
 * Build a minimal but genuine .docx: a ZIP whose `word/document.xml` is
 * WordprocessingML, plus whatever header/footer parts the caller wants.
 *
 * @param  array<string, string>  $extraParts
 */
function docxFixture(string $documentXml, array $extraParts = []): string
{
    $path = tempnam(sys_get_temp_dir(), 'formy-docx-fixture-');
    $zip = new ZipArchive();
    $zip->open($path, ZipArchive::OVERWRITE);
    $zip->addFromString('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
    $zip->addFromString('word/document.xml', $documentXml);

    foreach ($extraParts as $name => $contents) {
        $zip->addFromString($name, $contents);
    }

    $zip->close();

    $bytes = file_get_contents($path);
    @unlink($path);

    return $bytes;
}

function docxParagraphs(string ...$paragraphs): string
{
    $body = '';

    foreach ($paragraphs as $paragraph) {
        $body .= '<w:p><w:r><w:t>' . $paragraph . '</w:t></w:r></w:p>';
    }

    return '<?xml version="1.0"?><w:document xmlns:w="x"><w:body>' . $body . '</w:body></w:document>';
}

it('recognises only the modern Word mime type', function () {
    expect(DocxTextExtractor::handles(DocxTextExtractor::MIME))->toBeTrue()
        ->and(DocxTextExtractor::handles(DocxTextExtractor::LEGACY_DOC_MIME))->toBeFalse()
        ->and(DocxTextExtractor::handles('application/pdf'))->toBeFalse();
});

it('identifies a word document by opening it, not by what it claims to be', function () {
    $docxPath = tempnam(sys_get_temp_dir(), 'formy-is-docx-');
    file_put_contents($docxPath, docxFixture(docxParagraphs('טופס')));

    $zipPath = tempnam(sys_get_temp_dir(), 'formy-is-zip-');
    $zip = new ZipArchive();
    $zip->open($zipPath, ZipArchive::OVERWRITE);
    $zip->addFromString('notes.txt', 'hello');
    $zip->close();

    $plainPath = tempnam(sys_get_temp_dir(), 'formy-is-plain-');
    file_put_contents($plainPath, 'not an archive at all');

    expect(DocxTextExtractor::isWordDocument($docxPath))->toBeTrue()
        ->and(DocxTextExtractor::isWordDocument($zipPath))->toBeFalse()
        ->and(DocxTextExtractor::isWordDocument($plainPath))->toBeFalse()
        ->and(DocxTextExtractor::isWordDocument('/tmp/formy-does-not-exist'))->toBeFalse();

    @unlink($docxPath);
    @unlink($zipPath);
    @unlink($plainPath);
});

it('reads hebrew paragraphs in order', function () {
    $docx = docxFixture(docxParagraphs('טופס תביעה לדמי לידה', 'המוסד לביטוח לאומי', 'שם מלא:'));

    expect((new DocxTextExtractor())->extract($docx))
        ->toBe("טופס תביעה לדמי לידה\nהמוסד לביטוח לאומי\nשם מלא:");
});

it('includes headers and footers, where the standing instructions live', function () {
    $docx = docxFixture(docxParagraphs('גוף הטופס'), [
        'word/header1.xml' => docxParagraphs('המוסד לביטוח לאומי'),
        'word/footer1.xml' => docxParagraphs('פנו אלינו בוואטסאפ 03-1234567'),
        'word/footer2.xml' => docxParagraphs('עמוד'),
    ]);

    $text = (new DocxTextExtractor())->extract($docx);

    expect($text)->toContain('גוף הטופס')
        ->and($text)->toContain('המוסד לביטוח לאומי')
        ->and($text)->toContain('פנו אלינו בוואטסאפ 03-1234567')
        ->and($text)->toContain('עמוד');
});

it('turns breaks and tabs into readable spacing', function () {
    $xml = '<?xml version="1.0"?><w:document xmlns:w="x"><w:body>'
        . '<w:p><w:r><w:t>שורה א</w:t><w:br/><w:t>שורה ב</w:t></w:r></w:p>'
        . '<w:p><w:r><w:t>שם</w:t><w:tab/><w:t>ערך</w:t></w:r></w:p>'
        . '</w:body></w:document>';

    expect((new DocxTextExtractor())->extract(docxFixture($xml)))
        ->toBe("שורה א\nשורה ב\nשם ערך");
});

it('drops field-code machinery instead of reading it as prose', function () {
    $xml = '<?xml version="1.0"?><w:document xmlns:w="x"><w:body>'
        . '<w:p><w:r><w:instrText> PAGE \\* MERGEFORMAT </w:instrText></w:r>'
        . '<w:r><w:t>סעיף 1</w:t></w:r></w:p>'
        . '</w:body></w:document>';

    $text = (new DocxTextExtractor())->extract(docxFixture($xml));

    expect($text)->toBe('סעיף 1')->and($text)->not->toContain('MERGEFORMAT');
});

it('decodes xml entities back into the characters an author typed', function () {
    $docx = docxFixture(docxParagraphs('&#1513;&#1500;&#1493;&#1501; &amp; &quot;שלום&quot;'));

    expect((new DocxTextExtractor())->extract($docx))->toBe('שלום & "שלום"');
});

it('caps the extracted text rather than paying for a manual in prompt tokens', function () {
    $docx = docxFixture(docxParagraphs(str_repeat('א', DocxTextExtractor::MAX_CHARACTERS + 5_000)));

    expect(mb_strlen((new DocxTextExtractor())->extract($docx)))
        ->toBe(DocxTextExtractor::MAX_CHARACTERS);
});

it('refuses a file that is not a zip at all', function () {
    (new DocxTextExtractor())->extract('%PDF-1.4 this is not a word document');
})->throws(RuntimeException::class, 'could not be opened');

it('refuses a zip with no word document part', function () {
    $path = tempnam(sys_get_temp_dir(), 'formy-not-docx-');
    $zip = new ZipArchive();
    $zip->open($path, ZipArchive::OVERWRITE);
    $zip->addFromString('readme.txt', 'hello');
    $zip->close();
    $bytes = file_get_contents($path);
    @unlink($path);

    (new DocxTextExtractor())->extract($bytes);
})->throws(RuntimeException::class, 'no readable content');

it('refuses a document whose body is styling and nothing else', function () {
    $xml = '<?xml version="1.0"?><w:document xmlns:w="x"><w:body><w:p><w:pPr><w:jc w:val="right"/></w:pPr></w:p></w:body></w:document>';

    (new DocxTextExtractor())->extract(docxFixture($xml));
})->throws(RuntimeException::class, 'no readable text');
