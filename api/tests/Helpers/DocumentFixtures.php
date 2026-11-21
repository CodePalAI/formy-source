<?php

namespace Tests\Helpers;

/**
 * Documents built in the test itself, so the suite carries no binaries and
 * the shape under test is visible where it is used.
 */
final class DocumentFixtures
{
    /**
     * A small but real PDF with one line of text on each page:
     * "Question on page N".
     */
    public static function pdf(int $pages): string
    {
        $objects = [1 => '<< /Type /Catalog /Pages 2 0 R >>'];
        $kids = [];

        for ($page = 0; $page < $pages; $page++) {
            $kids[] = (3 + $page * 2) . ' 0 R';
        }

        $objects[2] = '<< /Type /Pages /Kids [' . implode(' ', $kids) . '] /Count ' . $pages . ' >>';

        for ($page = 0; $page < $pages; $page++) {
            $pageObject = 3 + $page * 2;
            $contentObject = $pageObject + 1;
            $stream = 'BT /F1 18 Tf 72 720 Td (Question on page ' . ($page + 1) . ') Tj ET';
            $objects[$pageObject] = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {$contentObject} 0 R"
                . ' /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>';
            $objects[$contentObject] = '<< /Length ' . strlen($stream) . " >>\nstream\n{$stream}\nendstream";
        }

        $pdf = "%PDF-1.4\n";
        $offsets = [];

        foreach ($objects as $number => $body) {
            $offsets[$number] = strlen($pdf);
            $pdf .= "{$number} 0 obj\n{$body}\nendobj\n";
        }

        $xref = strlen($pdf);
        $size = count($objects) + 1;
        $pdf .= "xref\n0 {$size}\n0000000000 65535 f \n";

        foreach ($offsets as $offset) {
            $pdf .= sprintf("%010d 00000 n \n", $offset);
        }

        return $pdf . "trailer\n<< /Size {$size} /Root 1 0 R >>\nstartxref\n{$xref}\n%%EOF\n";
    }

    /**
     * A screenshot-shaped image: a row of dark "text" every 90px, 50px tall,
     * with 40px of blank space under each - the way a web form lays out its
     * questions.
     */
    public static function screenshot(int $width, int $height, string $format = 'png'): string
    {
        $image = imagecreatetruecolor($width, $height);
        $white = imagecolorallocate($image, 255, 255, 255);
        $ink = imagecolorallocate($image, 30, 30, 30);
        imagefilledrectangle($image, 0, 0, $width - 1, $height - 1, $white);

        for ($top = 20; $top < $height - 60; $top += 90) {
            for ($x = 10; $x < $width - 10; $x += 7) {
                imagefilledrectangle($image, $x, $top, $x + 3, $top + 49, $ink);
            }
        }

        ob_start();
        match ($format) {
            'jpeg' => imagejpeg($image, null, 90),
            'webp' => imagewebp($image, null, 90),
            default => imagepng($image),
        };
        $bytes = (string) ob_get_clean();
        imagedestroy($image);

        return $bytes;
    }

    /**
     * A minimal but genuine .docx holding one paragraph per argument.
     */
    public static function docx(string ...$paragraphs): string
    {
        $body = '';

        foreach ($paragraphs as $paragraph) {
            $body .= '<w:p><w:r><w:t>' . htmlspecialchars($paragraph, ENT_XML1) . '</w:t></w:r></w:p>';
        }

        $path = tempnam(sys_get_temp_dir(), 'formy-docx-fixture-');
        $zip = new \ZipArchive();
        $zip->open($path, \ZipArchive::OVERWRITE);
        $zip->addFromString('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
        $zip->addFromString('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="x"><w:body>' . $body . '</w:body></w:document>');
        $zip->close();

        $bytes = (string) file_get_contents($path);
        @unlink($path);

        return $bytes;
    }
}
