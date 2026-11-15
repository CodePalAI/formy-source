<?php

use App\Service\AI\Documents\PdfPageTool;
use Symfony\Component\Process\Process;
use Tests\Helpers\DocumentFixtures;

uses(Tests\TestCase::class);

function documentsTestFile(string $contents): string
{
    $path = tempnam(sys_get_temp_dir(), 'formy-pdf-test-');
    file_put_contents($path, $contents);

    return $path;
}

it('counts the pages of a PDF without any tool installed', function () {
    expect(PdfPageTool::countPagesInBytes(DocumentFixtures::pdf(7)))->toBe(7)
        ->and(PdfPageTool::countPagesInBytes('not a pdf'))->toBeNull();

    $path = documentsTestFile(DocumentFixtures::pdf(3));

    try {
        expect((new PdfPageTool(''))->available())->toBeFalse()
            ->and((new PdfPageTool(''))->pageCount($path))->toBe(3)
            ->and((new PdfPageTool(''))->extract($path, 1, 2))->toBeNull();
    } finally {
        @unlink($path);
    }
});

it('finds the page count inside a compressed object stream', function () {
    $objects = gzcompress('2 0 << /Type /Pages /Kids [3 0 R] /Count 12 >>');
    $pdf = "%PDF-1.5\n5 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length "
        . strlen($objects) . " >>\nstream\n{$objects}endstream\nendobj\n%%EOF\n";

    expect(PdfPageTool::countPagesInBytes($pdf))->toBe(12);
});

describe('with qpdf', function () {
    beforeEach(function () {
        if (! (new PdfPageTool('qpdf'))->available()) {
            $this->markTestSkipped('qpdf is not installed');
        }
    });

    it('counts pages and cuts a range into a PDF of its own', function () {
        $tool = new PdfPageTool('qpdf');
        $path = documentsTestFile(DocumentFixtures::pdf(6));

        try {
            expect($tool->pageCount($path))->toBe(6);

            $cut = $tool->extract($path, 2, 4);
            expect($cut)->toStartWith('%PDF');

            $cutPath = documentsTestFile($cut);
            try {
                // qpdf recompresses the streams it copies; read them back in the clear.
                $clear = new Process(['qpdf', '--qdf', '--object-streams=disable', $cutPath, '-']);
                $clear->run();

                expect($tool->pageCount($cutPath))->toBe(3)
                    ->and($clear->getOutput())->toContain('Question on page 2')
                    ->and($clear->getOutput())->toContain('Question on page 4')
                    ->and($clear->getOutput())->not->toContain('Question on page 1)')
                    ->and($clear->getOutput())->not->toContain('Question on page 5');
            } finally {
                @unlink($cutPath);
            }
        } finally {
            @unlink($path);
        }
    });

    it('declines a file that is not a PDF instead of throwing', function () {
        $tool = new PdfPageTool('qpdf');
        $path = documentsTestFile('plain text, not a document');

        try {
            expect($tool->pageCount($path))->toBeNull()
                ->and($tool->extract($path, 1, 1))->toBeNull();
        } finally {
            @unlink($path);
        }
    });
});
