<?php

namespace App\Service\AI\DocumentText;

use App\Service\AI\DocTextExtractor;
use App\Service\AI\DocxTextExtractor;
use RuntimeException;
use ZipArchive;

final class DocumentTextExtractors
{
    private const PART_MAX_BYTES = 20_000_000;
    private const ZIP_TOTAL_MAX_BYTES = 80_000_000;
    private const MAX_UNITS = 50;
    private const MAX_ROWS = 5_000;
    private const MAX_CELLS = 100_000;
    private const MAX_CHARACTERS = DocxTextExtractor::MAX_CHARACTERS;

    /**
     * @return array<string, array{mime: string, kind: string, description: string, family: string}>
     */
    public static function formats(): array
    {
        return [
            'docx' => ['mime' => DocxTextExtractor::MIME, 'kind' => 'text document', 'description' => 'extracted in reading order', 'family' => 'docx'],
            'doc' => ['mime' => DocTextExtractor::MIME, 'kind' => 'text document', 'description' => 'extracted from the legacy Word file in reading order', 'family' => 'doc'],
            'xlsx' => ['mime' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'kind' => 'spreadsheet', 'description' => 'extracted sheet by sheet; each row is one line and cells are separated by " | "', 'family' => 'xlsx'],
            'ods' => ['mime' => 'application/vnd.oasis.opendocument.spreadsheet', 'kind' => 'spreadsheet', 'description' => 'extracted sheet by sheet; each row is one line and cells are separated by " | "', 'family' => 'ods'],
            'csv' => ['mime' => 'text/csv', 'kind' => 'spreadsheet', 'description' => 'extracted row by row; cells are separated by " | "', 'family' => 'csv'],
            'tsv' => ['mime' => 'text/tab-separated-values', 'kind' => 'spreadsheet', 'description' => 'extracted row by row; cells are separated by " | "', 'family' => 'tsv'],
            'pptx' => ['mime' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'kind' => 'presentation', 'description' => 'extracted slide by slide, with one "Slide N" heading per slide', 'family' => 'pptx'],
            'odp' => ['mime' => 'application/vnd.oasis.opendocument.presentation', 'kind' => 'presentation', 'description' => 'extracted slide by slide', 'family' => 'odp'],
            'odt' => ['mime' => 'application/vnd.oasis.opendocument.text', 'kind' => 'text document', 'description' => 'extracted in reading order', 'family' => 'odt'],
            'rtf' => ['mime' => 'application/rtf', 'kind' => 'text document', 'description' => 'extracted in reading order from the RTF markup', 'family' => 'rtf'],
            'txt' => ['mime' => 'text/plain', 'kind' => 'text document', 'description' => 'read as plain text', 'family' => 'txt'],
            'md' => ['mime' => 'text/markdown', 'kind' => 'text document', 'description' => 'read as Markdown text', 'family' => 'md'],
            'markdown' => ['mime' => 'text/markdown', 'kind' => 'text document', 'description' => 'read as Markdown text', 'family' => 'md'],
            'html' => ['mime' => 'text/html', 'kind' => 'web page', 'description' => 'extracted from the visible page text', 'family' => 'html'],
            'htm' => ['mime' => 'text/html', 'kind' => 'web page', 'description' => 'extracted from the visible page text', 'family' => 'html'],
        ];
    }

    /**
     * @return list<string>
     */
    public static function supportedMimes(): array
    {
        return array_values(array_unique(array_column(self::formats(), 'mime')));
    }

    /**
     * @return list<string>
     */
    public static function supportedExtensions(): array
    {
        return array_keys(self::formats());
    }

    public static function acceptsExtension(string $extension): bool
    {
        return isset(self::formats()[strtolower($extension)]);
    }

    public static function canonicalMimeForFile(string $path, string $fileName): ?string
    {
        $format = self::validFormatForFile($path, $fileName);

        return $format['mime'] ?? null;
    }

    public static function canonicalMimeForContents(string $contents, string $fileName): ?string
    {
        $path = tempnam(sys_get_temp_dir(), 'formy-document-check-');

        if ($path === false) {
            return null;
        }

        try {
            file_put_contents($path, $contents);

            return self::canonicalMimeForFile($path, $fileName);
        } finally {
            @unlink($path);
        }
    }

    public static function formatForMime(string $mimeType, ?string $fileName = null): ?array
    {
        $extension = self::extension($fileName ?? '');

        if ($extension !== null && isset(self::formats()[$extension])) {
            return self::formats()[$extension] + ['extension' => $extension];
        }

        foreach (self::formats() as $ext => $format) {
            if ($format['mime'] === $mimeType) {
                return $format + ['extension' => $ext];
            }
        }

        return null;
    }

    public static function validFormatForFile(string $path, string $fileName): ?array
    {
        $extension = self::extension($fileName);

        if ($extension === null || ! isset(self::formats()[$extension])) {
            return null;
        }

        return self::isStructurallyValid($path, $fileName)
            ? self::formats()[$extension] + ['extension' => $extension]
            : null;
    }

    public static function isStructurallyValid(string $path, string $fileName): bool
    {
        $extension = self::extension($fileName);

        if ($extension === null || ! isset(self::formats()[$extension]) || ! is_file($path)) {
            return false;
        }

        return match (self::formats()[$extension]['family']) {
            'docx' => DocxTextExtractor::isWordDocument($path),
            'doc' => DocTextExtractor::isWordDocument($path),
            'xlsx' => self::zipHasSafePart($path, 'xl/workbook.xml')
                && self::zipHasSafePartPrefix($path, 'xl/worksheets/sheet', '.xml'),
            'ods', 'odp', 'odt' => self::zipHasSafePart($path, 'content.xml'),
            'pptx' => self::zipHasSafePartPrefix($path, 'ppt/slides/slide', '.xml'),
            'csv', 'tsv', 'txt', 'md', 'html', 'rtf' => self::extractFromPath($path, $extension) !== '',
            default => false,
        };
    }

    public static function extract(string $contents, string $mimeType, string $fileName): ?ExtractedDocumentText
    {
        $format = self::formatForMime($mimeType, $fileName);

        if ($format === null) {
            return null;
        }

        $text = match ($format['family']) {
            'docx' => (new DocxTextExtractor())->extract($contents),
            'doc' => (new DocTextExtractor())->extract($contents),
            'xlsx' => self::xlsx($contents),
            'ods' => self::openDocumentSpreadsheet($contents),
            'csv' => self::delimited(TextEncoding::decode($contents), ','),
            'tsv' => self::delimited(TextEncoding::decode($contents), "\t"),
            'pptx' => self::pptx($contents),
            'odp' => self::openDocumentPresentation($contents),
            'odt' => self::openDocumentText($contents),
            'rtf' => self::rtf($contents),
            'txt', 'md' => self::plainText($contents),
            'html' => self::html($contents),
        };

        if (! is_string($text) || trim($text) === '') {
            throw new RuntimeException('The uploaded document contains no readable text.');
        }

        return new ExtractedDocumentText(self::cap($text), $format['kind'], $format['description']);
    }

    private static function extractFromPath(string $path, string $extension): string
    {
        $contents = @file_get_contents($path, false, null, 0, self::PART_MAX_BYTES + 1);

        if (! is_string($contents) || $contents === '' || strlen($contents) > self::PART_MAX_BYTES) {
            return '';
        }

        try {
            return match (self::formats()[$extension]['family']) {
                'csv' => self::delimited(TextEncoding::decode($contents), ','),
                'tsv' => self::delimited(TextEncoding::decode($contents), "\t"),
                'rtf' => self::rtf($contents),
                'html' => self::html($contents),
                'txt', 'md' => self::plainText($contents),
                default => '',
            };
        } catch (\Throwable) {
            return '';
        }
    }

    private static function extension(string $fileName): ?string
    {
        $extension = strtolower(pathinfo($fileName, PATHINFO_EXTENSION));

        return $extension === '' ? null : $extension;
    }

    private static function zipHasSafePart(string $path, string $part): bool
    {
        $zip = new ZipArchive();

        if ($zip->open($path, ZipArchive::RDONLY) !== true) {
            return false;
        }

        try {
            return self::partAllowed($zip, $part);
        } finally {
            $zip->close();
        }
    }

    private static function zipHasSafePartPrefix(string $path, string $prefix, string $suffix): bool
    {
        $zip = new ZipArchive();

        if ($zip->open($path, ZipArchive::RDONLY) !== true) {
            return false;
        }

        try {
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $name = $zip->getNameIndex($i);
                if (is_string($name) && str_starts_with($name, $prefix) && str_ends_with($name, $suffix)
                    && self::partAllowed($zip, $name)) {
                    return true;
                }
            }

            return false;
        } finally {
            $zip->close();
        }
    }

    private static function openZipFromContents(string $contents): ZipArchive
    {
        $path = tempnam(sys_get_temp_dir(), 'formy-document-text-');

        if ($path === false || file_put_contents($path, $contents) === false) {
            throw new RuntimeException('Cannot buffer the uploaded document.');
        }

        $zip = new ZipArchive();

        if ($zip->open($path, ZipArchive::RDONLY) !== true) {
            @unlink($path);
            throw new RuntimeException('The uploaded document could not be opened.');
        }

        @unlink($path);

        return $zip;
    }

    private static function readPart(ZipArchive $zip, string $name): string
    {
        if (! self::partAllowed($zip, $name)) {
            throw new RuntimeException('The uploaded document is too large to read safely.');
        }

        $contents = $zip->getFromName($name);

        if (! is_string($contents)) {
            throw new RuntimeException('The uploaded document contains no readable content.');
        }

        return $contents;
    }

    private static function partAllowed(ZipArchive $zip, string $name): bool
    {
        $stat = $zip->statName($name);

        return is_array($stat)
            && ($stat['size'] ?? self::PART_MAX_BYTES + 1) >= 0
            && ($stat['size'] ?? self::PART_MAX_BYTES + 1) <= self::PART_MAX_BYTES;
    }

    private static function enforceZipTotal(ZipArchive $zip, array $parts): void
    {
        $total = 0;

        foreach ($parts as $part) {
            $stat = $zip->statName($part);
            $total += (int) ($stat['size'] ?? self::ZIP_TOTAL_MAX_BYTES + 1);

            if ($total > self::ZIP_TOTAL_MAX_BYTES) {
                throw new RuntimeException('The uploaded document is too large to read safely.');
            }
        }
    }

    private static function xlsx(string $contents): string
    {
        $zip = self::openZipFromContents($contents);

        try {
            $workbook = self::readPart($zip, 'xl/workbook.xml');
            $rels = self::partAllowed($zip, 'xl/_rels/workbook.xml.rels')
                ? self::readPart($zip, 'xl/_rels/workbook.xml.rels')
                : '';
            $shared = self::partAllowed($zip, 'xl/sharedStrings.xml')
                ? self::sharedStrings(self::readPart($zip, 'xl/sharedStrings.xml'))
                : [];
            // A sheet the workbook names but the package lacks is skipped
            // rather than failing the whole file.
            $sheets = array_values(array_filter(
                array_slice(self::workbookSheets($workbook, $rels), 0, self::MAX_UNITS),
                fn (array $sheet) => $zip->locateName($sheet['path']) !== false,
            ));
            self::enforceZipTotal($zip, array_map(fn (array $sheet) => $sheet['path'], $sheets));

            $sections = [];
            foreach ($sheets as $number => $sheet) {
                $rows = self::xlsxRows(self::readPart($zip, $sheet['path']), $shared);

                if ($rows !== '') {
                    $sections[] = 'Sheet ' . ($number + 1) . ': ' . $sheet['name'] . "\n" . $rows;
                }
            }

            return self::cap(implode("\n\n", $sections));
        } finally {
            $zip->close();
        }
    }

    private static function workbookSheets(string $workbook, string $rels): array
    {
        $targets = [];
        if ($rels !== '') {
            preg_match_all('/<Relationship\b[^>]*>/i', $rels, $matches);
            foreach ($matches[0] ?? [] as $tag) {
                $id = self::xmlAttr($tag, 'Id');
                $target = self::xmlAttr($tag, 'Target');
                if ($id !== null && $target !== null) {
                    // Relative to xl/ ("worksheets/sheet1.xml"), or absolute
                    // from the package root ("/xl/worksheets/sheet1.xml"), as
                    // some exporters write it.
                    $targets[$id] = str_starts_with($target, '/')
                        ? ltrim($target, '/')
                        : 'xl/' . (preg_replace('#^(\./)+#', '', $target) ?? $target);
                }
            }
        }

        preg_match_all('/<sheet\b[^>]*>/i', $workbook, $matches);
        $sheets = [];
        foreach ($matches[0] ?? [] as $index => $tag) {
            $rid = self::xmlAttr($tag, 'r:id');
            $name = self::xmlText(self::xmlAttr($tag, 'name') ?? 'Sheet ' . ($index + 1));
            $path = $rid !== null && isset($targets[$rid]) ? $targets[$rid] : 'xl/worksheets/sheet' . ($index + 1) . '.xml';
            $sheets[] = ['name' => $name, 'path' => $path];
        }

        return $sheets;
    }

    private static function sharedStrings(string $xml): array
    {
        preg_match_all('#<si\b[^>]*>(.*?)</si>#su', $xml, $matches);
        $strings = [];

        foreach ($matches[1] ?? [] as $si) {
            $strings[] = self::textRuns($si, 't');
        }

        return $strings;
    }

    private static function xlsxRows(string $xml, array $sharedStrings): string
    {
        // Empty rows and cells are written self-closing (`<c r="B2" s="3"/>`),
        // which Excel does for every formatted blank cell. Matched as such,
        // they are not allowed to swallow the next cell's content.
        preg_match_all('#<row\b[^>]*?(?:/>|>(.*?)</row>)#su', $xml, $rows);
        $lines = [];
        $cellCount = 0;

        foreach (array_slice($rows[1] ?? [], 0, self::MAX_ROWS) as $row) {
            if ($row === '') {
                continue;
            }
            preg_match_all('#<c\b([^>]*?)(?:/>|>(.*?)</c>)#su', $row, $cells, PREG_SET_ORDER);
            $values = [];

            foreach ($cells as $cell) {
                if (++$cellCount > self::MAX_CELLS) {
                    break 2;
                }

                $type = self::xmlAttr($cell[1], 't');
                $body = $cell[2] ?? '';
                $value = '';

                if ($type === 's' && preg_match('#<v[^>]*>(.*?)</v>#su', $body, $match) === 1) {
                    $value = $sharedStrings[(int) trim($match[1])] ?? '';
                } elseif ($type === 'inlineStr') {
                    $value = self::textRuns($body, 't');
                } elseif (preg_match('#<v[^>]*>(.*?)</v>#su', $body, $match) === 1) {
                    $value = html_entity_decode(strip_tags($match[1]), ENT_QUOTES | ENT_XML1, 'UTF-8');
                }

                $values[] = trim($value);
            }

            while ($values !== [] && end($values) === '') {
                array_pop($values);
            }
            if ($values !== []) {
                $lines[] = implode(' | ', $values);
            }
        }

        return implode("\n", $lines);
    }

    private static function openDocumentSpreadsheet(string $contents): string
    {
        $xml = self::zipContentXml($contents);
        preg_match_all('#<table:table\b([^>]*)>(.*?)</table:table>#su', $xml, $tables, PREG_SET_ORDER);
        $sections = [];

        foreach (array_slice($tables, 0, self::MAX_UNITS) as $index => $table) {
            $name = self::xmlText(self::xmlAttr($table[1], 'table:name') ?? 'Sheet ' . ($index + 1));
            $rows = self::openDocumentRows($table[2]);
            if ($rows !== '') {
                $sections[] = 'Sheet ' . ($index + 1) . ': ' . $name . "\n" . $rows;
            }
        }

        return self::cap(implode("\n\n", $sections));
    }

    private static function openDocumentRows(string $xml): string
    {
        // Blank cells are self-closing and usually carry a repeat count
        // (`<table:table-cell table:number-columns-repeated="1020"/>`); they
        // must neither swallow the next cell nor multiply its value.
        preg_match_all('#<table:table-row\b[^>]*?(?:/>|>(.*?)</table:table-row>)#su', $xml, $rows);
        $lines = [];
        $cellCount = 0;

        foreach (array_slice($rows[1] ?? [], 0, self::MAX_ROWS) as $row) {
            if ($row === '') {
                continue;
            }
            preg_match_all('#<table:(?:covered-)?table-cell\b([^>]*?)(?:/>|>(.*?)</table:(?:covered-)?table-cell>)#su', $row, $cells, PREG_SET_ORDER);
            $values = [];

            foreach ($cells as $cell) {
                if (++$cellCount > self::MAX_CELLS) {
                    break 2;
                }

                $value = trim(self::openDocumentInlineText($cell[2] ?? ''));
                $repeat = $value === ''
                    ? 1
                    : min(50, max(1, (int) (self::xmlAttr($cell[1], 'table:number-columns-repeated') ?? 1)));

                for ($i = 0; $i < $repeat; $i++) {
                    $values[] = $value;
                }
            }

            while ($values !== [] && end($values) === '') {
                array_pop($values);
            }
            if ($values !== []) {
                $lines[] = implode(' | ', $values);
            }
        }

        return implode("\n", $lines);
    }

    private static function openDocumentPresentation(string $contents): string
    {
        $xml = self::zipContentXml($contents);
        preg_match_all('#<draw:page\b([^>]*)>(.*?)</draw:page>#su', $xml, $pages, PREG_SET_ORDER);
        $sections = [];

        foreach (array_slice($pages, 0, self::MAX_UNITS) as $index => $page) {
            $name = self::xmlText(self::xmlAttr($page[1], 'draw:name') ?? 'Slide ' . ($index + 1));
            $text = self::openDocumentBlockText($page[2]);
            if ($text !== '') {
                $sections[] = 'Slide ' . ($index + 1) . ($name !== '' ? ': ' . $name : '') . "\n" . $text;
            }
        }

        return self::cap(implode("\n\n", $sections));
    }

    private static function openDocumentText(string $contents): string
    {
        return self::cap(self::openDocumentBlockText(self::zipContentXml($contents)));
    }

    private static function zipContentXml(string $contents): string
    {
        $zip = self::openZipFromContents($contents);

        try {
            return self::readPart($zip, 'content.xml');
        } finally {
            $zip->close();
        }
    }

    private static function openDocumentBlockText(string $xml): string
    {
        $xml = preg_replace('#<text:line-break\b[^>]*/?>#u', "\n", $xml) ?? $xml;
        $xml = preg_replace('#<text:tab\b[^>]*/?>#u', "\t", $xml) ?? $xml;
        $xml = preg_replace('#</text:(p|h|list-item)>#u', "\n", $xml) ?? $xml;
        $xml = preg_replace('#</table:table-cell>#u', "\t", $xml) ?? $xml;
        $xml = preg_replace('#</table:table-row>#u', "\n", $xml) ?? $xml;

        return self::tidyXmlText($xml);
    }

    private static function openDocumentInlineText(string $xml): string
    {
        return preg_replace('/[ \t]+/u', ' ', str_replace("\n", ' ', self::openDocumentBlockText($xml))) ?? '';
    }

    private static function pptx(string $contents): string
    {
        $zip = self::openZipFromContents($contents);

        try {
            $slides = [];
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $name = $zip->getNameIndex($i);
                if (is_string($name) && preg_match('#^ppt/slides/slide(\d+)\.xml$#', $name, $match) === 1) {
                    $slides[(int) $match[1]] = $name;
                }
            }

            ksort($slides);
            $slides = array_slice($slides, 0, self::MAX_UNITS, true);
            self::enforceZipTotal($zip, array_values($slides));
            $sections = [];

            foreach ($slides as $number => $part) {
                $text = self::pptxSlideText(self::readPart($zip, $part));
                if ($text !== '') {
                    $sections[] = "Slide {$number}\n" . $text;
                }
            }

            return self::cap(implode("\n\n", $sections));
        } finally {
            $zip->close();
        }
    }

    private static function pptxSlideText(string $xml): string
    {
        preg_match_all('#<a:p\b[^>]*>(.*?)</a:p>#su', $xml, $paragraphs);
        $lines = [];

        foreach ($paragraphs[1] ?? [] as $paragraph) {
            $line = trim(self::textRuns($paragraph, 't'));
            if ($line !== '') {
                $lines[] = $line;
            }
        }

        return implode("\n", $lines);
    }

    private static function delimited(string $text, string $delimiter): string
    {
        $stream = fopen('php://temp', 'r+');
        fwrite($stream, $text);
        rewind($stream);

        $lines = [];
        $rows = 0;
        while (($row = fgetcsv($stream, 0, $delimiter)) !== false && $rows++ < self::MAX_ROWS) {
            $values = array_map(static fn ($value) => trim((string) $value), $row);
            if (count(array_filter($values, fn (string $value) => $value !== '')) > 0) {
                $lines[] = implode(' | ', $values);
            }
        }

        fclose($stream);

        return self::cap(implode("\n", $lines));
    }

    private static function plainText(string $contents): string
    {
        return self::cap(trim(TextEncoding::decode($contents)));
    }

    private static function html(string $contents): string
    {
        $html = TextEncoding::htmlDecode($contents);
        $html = preg_replace('#<(script|style|head)\b[^>]*>.*?</\1>#isu', '', $html) ?? $html;
        $html = preg_replace('#<br\b[^>]*\/?>#iu', "\n", $html) ?? $html;
        $html = preg_replace('#</?(tr|li|p|div|section|article|header|footer|h[1-6]|ul|ol|table)\b[^>]*>#iu', "\n", $html) ?? $html;
        $html = preg_replace('#</t[dh]>#iu', "\t", $html) ?? $html;

        return self::cap(self::tidyXmlText($html));
    }

    private static function rtf(string $contents): string
    {
        $state = ['ignorable' => false, 'uc' => 1, 'codepage' => 1252];
        $stack = [];
        $text = '';
        $length = strlen($contents);
        $skip = 0;

        for ($i = 0; $i < $length; $i++) {
            $char = $contents[$i];

            if ($char === '{') {
                $stack[] = $state;
                continue;
            }

            if ($char === '}') {
                $state = array_pop($stack) ?? ['ignorable' => false, 'uc' => 1, 'codepage' => 1252];
                continue;
            }

            if ($char === '\\') {
                if ($i + 1 >= $length) {
                    continue;
                }

                $next = $contents[++$i];

                if ($next === "'") {
                    $hex = substr($contents, $i + 1, 2);
                    if (preg_match('/^[0-9a-f]{2}$/i', $hex) === 1) {
                        if ($skip > 0) {
                            $skip--;
                        } elseif (! $state['ignorable']) {
                            $text .= TextEncoding::codepageByteToUtf8(hexdec($hex), (int) $state['codepage']);
                        }
                        $i += 2;
                    }
                    continue;
                }

                if (in_array($next, ['\\', '{', '}'], true)) {
                    if ($skip > 0) {
                        $skip--;
                    } elseif (! $state['ignorable']) {
                        $text .= $next;
                    }
                    continue;
                }

                if ($next === '*') {
                    $state['ignorable'] = true;
                    continue;
                }

                if (preg_match('/[a-zA-Z]/', $next) !== 1) {
                    continue;
                }

                $word = $next;
                while ($i + 1 < $length && preg_match('/[a-zA-Z]/', $contents[$i + 1]) === 1) {
                    $word .= $contents[++$i];
                }

                $sign = 1;
                if ($i + 1 < $length && $contents[$i + 1] === '-') {
                    $sign = -1;
                    $i++;
                }

                $number = '';
                while ($i + 1 < $length && preg_match('/\d/', $contents[$i + 1]) === 1) {
                    $number .= $contents[++$i];
                }

                if ($i + 1 < $length && $contents[$i + 1] === ' ') {
                    $i++;
                }

                $param = $number === '' ? null : $sign * (int) $number;

                if (in_array($word, ['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object'], true)) {
                    $state['ignorable'] = true;
                    continue;
                }

                if ($word === 'uc' && $param !== null) {
                    $state['uc'] = max(0, $param);
                    continue;
                }

                if ($word === 'ansicpg' && $param !== null) {
                    $state['codepage'] = $param;
                    continue;
                }

                if ($state['ignorable']) {
                    continue;
                }

                if ($word === 'u' && $param !== null) {
                    $codepoint = $param < 0 ? $param + 65536 : $param;
                    $text .= mb_chr($codepoint, 'UTF-8');
                    $skip = (int) $state['uc'];
                    continue;
                }

                $text .= match ($word) {
                    'par', 'line' => "\n",
                    'tab' => "\t",
                    'cell' => ' | ',
                    'row' => "\n",
                    default => '',
                };

                continue;
            }

            if ($skip > 0) {
                $skip--;
                continue;
            }

            if (! $state['ignorable']) {
                $text .= ord($char) < 0x80 ? $char : TextEncoding::codepageByteToUtf8(ord($char), (int) $state['codepage']);
            }
        }

        return self::cap(self::tidyText($text));
    }

    private static function textRuns(string $xml, string $tag): string
    {
        $name = preg_quote($tag, '#');
        preg_match_all('#<(?:[a-z]+:)?' . $name . '\b[^>]*?(?:/>|>(.*?)</(?:[a-z]+:)?' . $name . '>)#su', $xml, $matches);

        return self::xmlText(implode('', $matches[1] ?? []));
    }

    private static function tidyXmlText(string $xml): string
    {
        return self::tidyText(html_entity_decode(strip_tags($xml), ENT_QUOTES | ENT_XML1 | ENT_HTML5, 'UTF-8'));
    }

    private static function tidyText(string $text): string
    {
        $text = str_replace("\r", "\n", $text);
        $text = preg_replace('/[ \t\x{00A0}]+/u', ' ', $text) ?? $text;
        $text = preg_replace('/ *\n[ \n]*/u', "\n", $text) ?? $text;

        return trim($text);
    }

    private static function xmlText(string $text): string
    {
        return html_entity_decode($text, ENT_QUOTES | ENT_XML1, 'UTF-8');
    }

    private static function xmlAttr(string $tag, string $name): ?string
    {
        return preg_match('/\b' . preg_quote($name, '/') . '\s*=\s*(["\'])(.*?)\1/s', $tag, $match) === 1
            ? html_entity_decode($match[2], ENT_QUOTES | ENT_XML1, 'UTF-8')
            : null;
    }

    private static function cap(string $text): string
    {
        return mb_substr(self::tidyText($text), 0, self::MAX_CHARACTERS);
    }
}
