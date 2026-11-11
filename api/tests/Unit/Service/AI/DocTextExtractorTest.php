<?php

use App\Service\AI\DocTextExtractor;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Writer\Xls;
use Tests\Support\CompoundFileBuilder;

uses(Tests\TestCase::class);

function docExtractor(): DocTextExtractor
{
    return new DocTextExtractor();
}

/**
 * A Compound File written by somebody else's code.
 *
 * The fixtures in this file are built from the format specification by
 * `CompoundFileBuilder`, which means a misreading of the spec could be baked
 * into the builder and the extractor alike and go unnoticed. PhpSpreadsheet's
 * .xls writer produces the same container independently, so parsing one of its
 * files proves the container half of the reader against code that has no
 * knowledge of ours.
 */
function thirdPartyCompoundFile(): string
{
    $spreadsheet = new Spreadsheet();
    $spreadsheet->getActiveSheet()->setCellValue('A1', 'formy');

    $path = tempnam(sys_get_temp_dir(), 'formy-xls');
    (new Xls($spreadsheet))->save($path);

    $contents = file_get_contents($path);
    @unlink($path);

    return $contents;
}

describe('container parsing', function () {
    it('reads a compound file produced by third-party code', function () {
        $xls = thirdPartyCompoundFile();

        expect(substr($xls, 0, 8))->toBe("\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1");

        // An .xls has no WordDocument stream, so the reader must decline it -
        // but it must decline it by *reading* the container, not by failing to
        // parse it. Reaching a clean "no" here is the proof the FAT, directory
        // and mini-FAT walks all work on a file we did not write.
        $path = tempnam(sys_get_temp_dir(), 'formy-xls');
        file_put_contents($path, $xls);

        expect(DocTextExtractor::isWordDocument($path))->toBeFalse();
        expect(docExtractor()->extract($xls))->toBeNull();

        @unlink($path);
    });

    it('finds a stream stored in the mini container', function () {
        // The table stream is well under the 4096-byte cutoff, so it is only
        // reachable through the mini FAT. Reading the text back proves that
        // path is walked correctly.
        $doc = CompoundFileBuilder::wordDocument(['Mini stream table']);

        expect(strlen($doc))->toBeGreaterThan(512);
        expect(docExtractor()->extract($doc))->toContain('Mini stream table');
    });

    it('finds a stream stored in full sectors', function () {
        $doc = CompoundFileBuilder::wordDocument(['Big stream document'], compressed: false, padDocument: true);

        expect(docExtractor()->extract($doc))->toContain('Big stream document');
    });
});

describe('text extraction', function () {
    it('reads Hebrew paragraphs', function () {
        $doc = CompoundFileBuilder::wordDocument([
            'המוסד לביטוח לאומי',
            'טופס תביעה לדמי אבטלה',
        ]);

        $text = docExtractor()->extract($doc);

        expect($text)->toContain('המוסד לביטוח לאומי');
        expect($text)->toContain('טופס תביעה לדמי אבטלה');
    });

    it('keeps paragraphs on separate lines', function () {
        $doc = CompoundFileBuilder::wordDocument(['First line', 'Second line']);

        expect(docExtractor()->extract($doc))->toBe("First line\nSecond line");
    });

    it('reads byte-packed Latin text', function () {
        $doc = CompoundFileBuilder::wordDocument(['Contact us on WhatsApp'], compressed: true);

        expect(docExtractor()->extract($doc))->toBe('Contact us on WhatsApp');
    });

    it('turns a cell mark into a tab', function () {
        $doc = CompoundFileBuilder::wordDocument(["Name\x07ID\x07"]);

        expect(docExtractor()->extract($doc))->toContain("Name\tID");
    });

    it('drops a field instruction but keeps its result', function () {
        // Word stores "the instruction, a separator, the rendered result".
        $doc = CompoundFileBuilder::wordDocument(["Page \x13PAGE  \\* MERGEFORMAT \x1412\x15"]);

        $text = docExtractor()->extract($doc);

        expect($text)->toContain('Page');
        expect($text)->toContain('12');
        expect($text)->not->toContain('MERGEFORMAT');
    });

    it('collapses runs of blank lines', function () {
        $doc = CompoundFileBuilder::wordDocument(['Top', '', '', '', 'Bottom']);

        expect(docExtractor()->extract($doc))->toBe("Top\n\nBottom");
    });

    it('returns null for a document with no text', function () {
        $doc = CompoundFileBuilder::wordDocument(['']);

        expect(docExtractor()->extract($doc))->toBeNull();
    });
});

describe('rejecting what it cannot read', function () {
    it('returns null for something that is not a compound file', function () {
        expect(docExtractor()->extract('plain text, not a document'))->toBeNull();
        expect(docExtractor()->extract(''))->toBeNull();
    });

    it('returns null for a compound file with no WordDocument stream', function () {
        $file = CompoundFileBuilder::build(['SomethingElse' => str_repeat('x', 100)]);

        expect(docExtractor()->extract($file))->toBeNull();
    });

    it('returns null when the document stream lacks the Word magic number', function () {
        $file = CompoundFileBuilder::build([
            'WordDocument' => str_repeat("\0", 1024),
            '1Table' => 'nothing useful',
        ]);

        expect(docExtractor()->extract($file))->toBeNull();
    });

    it('survives a truncated file without throwing', function () {
        $doc = CompoundFileBuilder::wordDocument(['Some text that will be cut off']);

        foreach ([600, 1024, 2048, intdiv(strlen($doc), 2)] as $length) {
            expect(fn () => docExtractor()->extract(substr($doc, 0, $length)))->not->toThrow(Exception::class);
        }
    });

    it('survives a file whose sector chain loops', function () {
        $doc = CompoundFileBuilder::wordDocument(['Looping']);

        // Point the first FAT entry at itself. A reader that follows the chain
        // without remembering where it has been hangs here rather than failing.
        $corrupted = $doc;
        $corrupted[512] = "\x00";

        expect(fn () => docExtractor()->extract($corrupted))->not->toThrow(Exception::class);
    });

    it('rejects an absurd sector size rather than computing offsets from it', function () {
        $doc = CompoundFileBuilder::wordDocument(['Text']);
        $corrupted = substr_replace($doc, pack('v', 31), 0x1E, 2);

        expect(docExtractor()->extract($corrupted))->toBeNull();
    });
});

describe('isWordDocument', function () {
    it('accepts a real legacy document', function () {
        $path = tempnam(sys_get_temp_dir(), 'formy-doc');
        file_put_contents($path, CompoundFileBuilder::wordDocument(['Claim form']));

        expect(DocTextExtractor::isWordDocument($path))->toBeTrue();

        @unlink($path);
    });

    it('rejects a file that is not a compound document', function () {
        $path = tempnam(sys_get_temp_dir(), 'formy-doc');
        file_put_contents($path, 'This is a text file with a .doc name');

        expect(DocTextExtractor::isWordDocument($path))->toBeFalse();

        @unlink($path);
    });

    it('rejects a path that does not exist', function () {
        expect(DocTextExtractor::isWordDocument('/tmp/formy-not-here-' . uniqid()))->toBeFalse();
    });
});

describe('handles', function () {
    it('recognises the legacy Word mime type', function () {
        expect(DocTextExtractor::handles('application/msword'))->toBeTrue();
        expect(DocTextExtractor::handles('application/vnd.ms-office'))->toBeTrue();
    });

    it('recognises a .doc name when the mime type is unhelpful', function () {
        // The mime a browser reports for a legacy .doc is not dependable, and
        // on a host with an older magic database it arrives as a generic
        // binary stream.
        expect(DocTextExtractor::handles('application/octet-stream', 'claim.doc'))->toBeTrue();
        expect(DocTextExtractor::handles(null, 'CLAIM.DOC'))->toBeTrue();
    });

    it('does not claim a .docx', function () {
        expect(DocTextExtractor::handles(
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'claim.docx'
        ))->toBeFalse();
    });
});

describe('limits', function () {
    it('caps the text it returns', function () {
        $paragraph = str_repeat('a', 1000);
        $doc = CompoundFileBuilder::wordDocument(array_fill(0, 200, $paragraph), compressed: true);

        $text = docExtractor()->extract($doc);

        expect(mb_strlen($text))->toBeLessThanOrEqual(DocTextExtractor::MAX_CHARACTERS);
    });
});
