<?php

namespace App\Service\AI;

use RuntimeException;
use ZipArchive;

/**
 * Formy — pull the readable text out of a .docx.
 *
 * Organisations that keep a library of printable forms rarely keep it in one
 * format: the same set is half PDF and half Word, and a form reader that only
 * accepts PDF asks them to convert hundreds of files by hand before they can
 * start. This closes that gap.
 *
 * A .docx is a ZIP of XML, so the text is reachable without a document library
 * — no new Composer dependency, and nothing here executes anything from the
 * archive. The extraction is deliberately shallow: the model is reading this
 * for *content*, not layout, so paragraph boundaries are preserved and
 * everything else (styling, revision marks, numbering definitions) is dropped.
 *
 * Headers and footers are included, and that is not incidental. A standing
 * instruction like "פנו אלינו בוואטסאפ" almost always lives in the footer of
 * every page, which is exactly the text an organisation later wants to find,
 * replace, or have recognised in the first place.
 */
class DocxTextExtractor
{
    public const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    /**
     * Legacy binary Word. Recognised only so it can be refused with an answer
     * ("Save As .docx") instead of a generic "unsupported file" — the format is
     * an undocumented compound binary, and a partial, silently wrong read of a
     * government form is worse than a clear refusal.
     */
    public const LEGACY_DOC_MIME = 'application/msword';

    /**
     * Ceiling on extracted characters.
     *
     * A form is a page or two of text; a document that expands past this is
     * either a manual or a mis-detected file, and either way the excess would
     * only be paid for in prompt tokens and then truncated by the model.
     */
    public const MAX_CHARACTERS = 120_000;

    public static function handles(string $mimeType): bool
    {
        return $mimeType === self::MIME;
    }

    /**
     * Whether a file on disk is genuinely a Word document.
     *
     * This exists because mime detection is not reliable here: a .docx *is* a
     * ZIP, and `finfo` on a host whose magic database predates the OOXML rules
     * reports exactly that. Validating on the reported mime type would reject
     * real Word documents on some deployments and not others.
     *
     * Opening the archive is both stronger and more honest — `word/document.xml`
     * is the part the extractor actually needs, so a file that passes this
     * check is a file that can be read.
     */
    public static function isWordDocument(string $path): bool
    {
        $zip = new ZipArchive();

        if ($zip->open($path, ZipArchive::RDONLY) !== true) {
            return false;
        }

        try {
            return $zip->locateName('word/document.xml') !== false;
        } finally {
            $zip->close();
        }
    }

    /**
     * @throws RuntimeException when the archive cannot be opened or holds no
     *                          document part — both mean this is not a .docx,
     *                          whatever the upload claimed.
     */
    public function extract(string $contents): string
    {
        $temporaryPath = tempnam(sys_get_temp_dir(), 'formy-docx-');

        if ($temporaryPath === false) {
            throw new RuntimeException('Cannot buffer the uploaded document.');
        }

        try {
            file_put_contents($temporaryPath, $contents);

            $zip = new ZipArchive();

            if ($zip->open($temporaryPath) !== true) {
                throw new RuntimeException('The uploaded document could not be opened.');
            }

            try {
                $body = $this->readPart($zip, 'word/document.xml');

                if ($body === null) {
                    throw new RuntimeException('The uploaded document contains no readable content.');
                }

                $sections = [$this->textFromXml($body)];

                foreach ($this->peripheralParts($zip) as $part) {
                    $xml = $this->readPart($zip, $part);

                    if ($xml === null) {
                        continue;
                    }

                    $text = $this->textFromXml($xml);

                    if ($text !== '') {
                        $sections[] = $text;
                    }
                }

                $text = trim(implode("\n", array_filter($sections, fn (string $section) => $section !== '')));

                if ($text === '') {
                    throw new RuntimeException('The uploaded document contains no readable text.');
                }

                return mb_substr($text, 0, self::MAX_CHARACTERS);
            } finally {
                $zip->close();
            }
        } finally {
            @unlink($temporaryPath);
        }
    }

    /**
     * Header and footer parts, in the order Word numbers them.
     *
     * Listed by scanning the archive rather than guessed, because a document
     * with different first-page and even-page headers has several of each and
     * the numbering is not contiguous.
     *
     * @return array<int, string>
     */
    private function peripheralParts(ZipArchive $zip): array
    {
        $parts = [];

        for ($index = 0; $index < $zip->numFiles; $index++) {
            $name = $zip->getNameIndex($index);

            if (! is_string($name)) {
                continue;
            }

            if (preg_match('#^word/(header|footer)\d*\.xml$#', $name) === 1) {
                $parts[] = $name;
            }
        }

        sort($parts);

        return $parts;
    }

    private function readPart(ZipArchive $zip, string $name): ?string
    {
        $contents = $zip->getFromName($name);

        return is_string($contents) && $contents !== '' ? $contents : null;
    }

    /**
     * Turn one WordprocessingML part into plain text.
     *
     * Done with string replacement before tag stripping rather than a DOM walk:
     * the structural elements that matter here are few and flat, and the
     * alternative is loading arbitrary uploaded XML into a parser.
     * `w:p` ends a paragraph, `w:br` and `w:cr` end a line, `w:tab` is a gap,
     * and `w:instrText` is field-code machinery (page numbers, merge fields)
     * that is not prose and must not be mistaken for it.
     */
    private function textFromXml(string $xml): string
    {
        // Field instruction runs first, so their contents go with the tags.
        $xml = preg_replace('#<w:instrText[^>]*>.*?</w:instrText>#su', '', $xml) ?? $xml;
        $xml = preg_replace('#<w:tab\b[^>]*/?>#u', ' ', $xml) ?? $xml;
        $xml = preg_replace('#<w:(br|cr)\b[^>]*/?>#u', "\n", $xml) ?? $xml;
        $xml = preg_replace('#</w:p>#u', "\n", $xml) ?? $xml;
        // A table cell boundary reads as a column gap, not a line break.
        $xml = preg_replace('#</w:tc>#u', "\t", $xml) ?? $xml;
        $xml = preg_replace('#</w:tr>#u', "\n", $xml) ?? $xml;

        $text = strip_tags($xml);
        $text = html_entity_decode($text, ENT_QUOTES | ENT_XML1, 'UTF-8');

        // Collapse the whitespace the markup left behind without losing the
        // paragraph structure: spaces and tabs within a line, blank runs
        // between them.
        $text = preg_replace('/[ \t]+/u', ' ', $text) ?? $text;
        $text = preg_replace('/ *\n[ \n]*/u', "\n", $text) ?? $text;

        return trim($text);
    }
}
