<?php

namespace App\Service\Mcp\Exports;

use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use DateTimeImmutable;
use DOMDocument;
use DOMElement;
use DOMNode;
use RuntimeException;
use ZipStream\CompressionMethod;
use ZipStream\ZipStream;

final readonly class XlsxExportCodec
{
    private const DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    private const SHEET_NAMESPACE = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    private const RELATIONSHIPS = 'http://schemas.openxmlformats.org/package/2006/relationships';
    private const DOCUMENT_RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    private const CORE_OPEN = '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"'
        .' xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">';
    private const CREATED_OPEN = '<dcterms:created xsi:type="dcterms:W3CDTF">';
    private const SHEET_OPEN = '<worksheet xmlns="'.self::SHEET_NAMESPACE.'"><sheetData>';
    private const SHEET_CLOSE = '</sheetData></worksheet>';
    private const ZIP_OVERHEAD = 726;
    private const PARTS = [
        '[Content_Types].xml', '_rels/.rels', 'docProps/core.xml',
        'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml',
    ];
    private const ESCAPED_CHARACTERS = '/[\x{0000}-\x{0008}\x{000B}-\x{001F}\x{FDD0}-\x{FDEF}'
        .'\x{FFFE}\x{FFFF}\x{1FFFE}\x{1FFFF}\x{2FFFE}\x{2FFFF}\x{3FFFE}\x{3FFFF}'
        .'\x{4FFFE}\x{4FFFF}\x{5FFFE}\x{5FFFF}\x{6FFFE}\x{6FFFF}\x{7FFFE}\x{7FFFF}'
        .'\x{8FFFE}\x{8FFFF}\x{9FFFE}\x{9FFFF}\x{AFFFE}\x{AFFFF}\x{BFFFE}\x{BFFFF}'
        .'\x{CFFFE}\x{CFFFF}\x{DFFFE}\x{DFFFF}\x{EFFFE}\x{EFFFF}\x{FFFFE}\x{FFFFF}\x{10FFFE}\x{10FFFF}]/u';

    public function __construct(private ExportLimits $limits = new ExportLimits())
    {
    }

    public static function available(): bool
    {
        return self::decoderAvailable()
            && class_exists(ZipStream::class)
            && enum_exists(CompressionMethod::class)
            && method_exists(ZipStream::class, 'addFileFromStream');
    }

    /**
     * @param list<string> $columns
     * @param list<list<string>> $rows
     */
    public function render(
        #[\SensitiveParameter] array $columns,
        #[\SensitiveParameter] array $rows,
        string $capturedAt,
    ): string {
        if (! self::available()) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $parts = $this->parts($columns, $rows, $capturedAt);
        $expectedBytes = self::ZIP_OVERHEAD + array_sum(array_map(strlen(...), $parts));
        $output = self::memory();
        try {
            $zip = new ZipStream(
                outputStream: $output,
                defaultCompressionMethod: CompressionMethod::STORE,
                defaultEnableZeroHeader: false,
                enableZip64: false,
                sendHttpHeaders: false,
                flushOutput: false,
                comment: '',
            );
            foreach ($parts as $name => $xml) {
                $input = self::memory();
                try {
                    if (fwrite($input, $xml) !== strlen($xml) || ! rewind($input)) {
                        throw new RuntimeException('Cannot write the bounded XLSX input buffer.');
                    }
                    $zip->addFileFromStream(
                        fileName: $name,
                        stream: $input,
                        compressionMethod: CompressionMethod::STORE,
                        lastModificationDateTime: new DateTimeImmutable('1980-01-01T00:00:00+00:00'),
                        exactSize: strlen($xml),
                        enableZeroHeader: false,
                        comment: '',
                    );
                } finally {
                    fclose($input);
                }
                $position = ftell($output);
                self::assertProfile($position !== false && $position <= $expectedBytes);
            }
            self::assertProfile($zip->finish() === $expectedBytes && ftell($output) === $expectedBytes);
            if (! rewind($output)) {
                throw new RuntimeException('Cannot rewind the bounded XLSX output buffer.');
            }
            $content = stream_get_contents($output, $this->limits->fileBytes + 1);
            if ($content === false) {
                throw new RuntimeException('Cannot read the bounded XLSX output buffer.');
            }
            self::assertProfile(strlen($content) === $expectedBytes);
            $this->assertValid($content);

            return $content;
        } finally {
            fclose($output);
        }
    }

    public function assertValid(#[\SensitiveParameter] string $content): void
    {
        if (! self::decoderAvailable()) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        self::assertProfile(strlen($content) <= $this->limits->fileBytes);
        $parts = $this->archive($content);
        $capturedAt = substr($parts['docProps/core.xml'], strlen(self::DECLARATION.self::CORE_OPEN.self::CREATED_OPEN), 20);
        $xml = $parts['xl/worksheets/sheet1.xml'];
        self::assertProfile(
            str_starts_with($xml, self::DECLARATION.self::SHEET_OPEN)
            && ! str_contains(substr($xml, strlen(self::DECLARATION)), '<?')
            && ! str_contains($xml, '<!'),
        );
        $document = new DOMDocument();
        self::assertProfile($document->loadXML($xml, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING));
        $worksheet = self::element($document->documentElement, 'worksheet');
        $nodes = self::onlyChild($worksheet, 'sheetData')->childNodes;
        self::assertProfile($nodes->length >= 1 && $nodes->length <= $this->limits->rows + 1);
        $rows = [];
        $remainingTextBytes = $this->limits->fileBytes;
        foreach ($nodes as $node) {
            $row = self::element($node, 'row');
            $cells = $row->childNodes;
            self::assertProfile($cells->length >= 4 && $cells->length <= 103);
            self::assertProfile($rows === [] || $cells->length === count($rows[0]));
            $values = [];
            foreach ($cells as $node) {
                $cell = self::element($node, 'c');
                $text = self::onlyChild(self::onlyChild($cell, 'is'), 't');
                self::assertProfile($text->childNodes->length <= 1);
                self::assertProfile($text->firstChild === null || $text->firstChild->nodeType === XML_TEXT_NODE);
                $encoded = $text->textContent;
                $bytes = strlen($encoded);
                self::assertProfile($bytes <= $remainingTextBytes);
                $remainingTextBytes -= $bytes;
                $value = self::decode($encoded);
                self::assertProfile(strlen($value) <= $bytes && strlen(mb_convert_encoding($value, 'UTF-16BE', 'UTF-8')) <= 65534);
                $values[] = $value;
            }
            $rows[] = $values;
        }
        $columns = array_shift($rows);
        try {
            // Exact profile comparison rejects extra XML, attributes, active content and reordered coordinates.
            self::assertProfile($parts === $this->parts($columns, $rows, $capturedAt));
        } catch (ContractViolation) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
    }

    private static function element(?DOMNode $node, string $name): DOMElement
    {
        self::assertProfile($node instanceof DOMElement && $node->tagName === $name && $node->namespaceURI === self::SHEET_NAMESPACE);

        return $node;
    }

    private static function onlyChild(DOMElement $parent, string $name): DOMElement
    {
        self::assertProfile($parent->childNodes->length === 1);

        return self::element($parent->firstChild, $name);
    }

    private static function decoderAvailable(): bool
    {
        return PHP_INT_SIZE === 8 && class_exists(DOMDocument::class)
            && function_exists('mb_check_encoding') && function_exists('mb_convert_encoding')
            && function_exists('mb_chr');
    }

    private function parts(array $columns, array $rows, string $capturedAt): array
    {
        if (! array_is_list($columns) || ! array_is_list($rows)
            || array_slice($columns, 0, 3) !== ['submission_id', 'created_at', 'status']
            || count($columns) < 4) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }
        if (count($columns) > 103 || count($rows) > $this->limits->rows) {
            throw new ContractViolation(ErrorCode::Limit);
        }
        $validator = new SchemaValidator();
        $validator->validate(Scalars::timestamp(), $capturedAt, ErrorCode::InvalidOutput);
        $roots = array_slice($columns, 3);
        foreach ($roots as $root) {
            $validator->validate(Scalars::reference(), $root, ErrorCode::InvalidOutput);
        }
        if (count(array_unique($roots)) !== count($roots)) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }
        $parts = [
            self::PARTS[0] => self::DECLARATION
                .'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                .'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                .'<Default Extension="xml" ContentType="application/xml"/>'
                .'<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
                .'<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
                .'<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
                .'</Types>',
            self::PARTS[1] => self::DECLARATION.'<Relationships xmlns="'.self::RELATIONSHIPS.'">'
                .'<Relationship Id="rId1" Type="'.self::DOCUMENT_RELATIONSHIPS.'/officeDocument" Target="xl/workbook.xml"/>'
                .'<Relationship Id="rId2" Type="'.self::RELATIONSHIPS.'/metadata/core-properties" Target="docProps/core.xml"/>'
                .'</Relationships>',
            self::PARTS[2] => self::DECLARATION.self::CORE_OPEN.self::CREATED_OPEN.$capturedAt.'</dcterms:created>'
                .'<dcterms:modified xsi:type="dcterms:W3CDTF">'.$capturedAt.'</dcterms:modified></cp:coreProperties>',
            self::PARTS[3] => self::DECLARATION.'<workbook xmlns="'.self::SHEET_NAMESPACE.'" xmlns:r="'.self::DOCUMENT_RELATIONSHIPS.'">'
                .'<sheets><sheet name="Submissions" sheetId="1" r:id="rId1"/></sheets></workbook>',
            self::PARTS[4] => self::DECLARATION.'<Relationships xmlns="'.self::RELATIONSHIPS.'">'
                .'<Relationship Id="rId1" Type="'.self::DOCUMENT_RELATIONSHIPS.'/worksheet" Target="worksheets/sheet1.xml"/>'
                .'</Relationships>',
        ];
        $budget = $this->limits->fileBytes - self::ZIP_OVERHEAD - array_sum(array_map(strlen(...), $parts));
        $sheet = '';
        $this->append($sheet, self::DECLARATION.self::SHEET_OPEN, $budget - strlen(self::SHEET_CLOSE));
        $this->row($sheet, $columns, 1, $budget);
        foreach ($rows as $index => $values) {
            if (! is_array($values) || ! array_is_list($values) || count($values) !== count($columns)) {
                throw new ContractViolation(ErrorCode::InvalidOutput);
            }
            $this->row($sheet, $values, $index + 2, $budget);
        }
        $this->append($sheet, self::SHEET_CLOSE, $budget);
        $parts[self::PARTS[5]] = $sheet;

        return $parts;
    }

    private function row(string &$sheet, array $values, int $number, int $budget): void
    {
        $budget -= strlen(self::SHEET_CLOSE);
        $this->append($sheet, '<row r="'.$number.'">', $budget - 6);
        foreach ($values as $index => $value) {
            if (! is_string($value) || ! mb_check_encoding($value, 'UTF-8')) {
                throw new ContractViolation(ErrorCode::InvalidOutput);
            }
            if (strlen($value) > $this->limits->fileBytes || strlen(mb_convert_encoding($value, 'UTF-16BE', 'UTF-8')) > 65534) {
                throw new ContractViolation(ErrorCode::Limit);
            }
            $column = '';
            for ($position = $index + 1; $position > 0; $position = intdiv($position - 1, 26)) {
                $column = chr(65 + ($position - 1) % 26).$column;
            }
            $this->append(
                $sheet,
                '<c r="'.$column.$number.'" t="inlineStr"><is><t xml:space="preserve">'
                    .self::encode($value).'</t></is></c>',
                $budget - 6,
            );
        }
        $this->append($sheet, '</row>', $budget);
    }

    private function append(string &$buffer, string $part, int $budget): void
    {
        if (strlen($buffer) + strlen($part) > $budget) {
            throw new ContractViolation(ErrorCode::Limit);
        }
        $buffer .= $part;
    }

    private static function encode(string $value): string
    {
        $value = preg_replace('/_(?=x[0-9a-f]{4}_)/i', '_x005F_', $value);
        $value = preg_replace_callback(self::ESCAPED_CHARACTERS, static function (array $match): string {
            $units = unpack('n*', mb_convert_encoding($match[0], 'UTF-16BE', 'UTF-8'));

            return implode('', array_map(static fn (int $unit): string => sprintf('_x%04X_', $unit), $units));
        }, $value);

        return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }

    private static function decode(string $value): string
    {
        // Consume surrogate pairs or single escapes once; an escaped literal underscore is never rescanned.
        return preg_replace_callback('/_x(d[89ab][0-9a-f]{2})__x(d[c-f][0-9a-f]{2})_|_x([0-9a-f]{4})_/i', static function (array $match): string {
            if ($match[1] !== '') {
                $codepoint = 0x10000 + ((hexdec($match[1]) - 0xd800) << 10) + hexdec($match[2]) - 0xdc00;
            } else {
                $codepoint = hexdec($match[3]);
                self::assertProfile($codepoint < 0xd800 || $codepoint > 0xdfff);
            }

            return mb_chr($codepoint, 'UTF-8');
        }, $value);
    }

    private function archive(string $content): array
    {
        $offset = 0;
        $central = '';
        $parts = [];
        foreach (self::PARTS as $name) {
            self::assertProfile($offset + 30 <= strlen($content));
            $sizes = unpack('Vcrc/Vcompressed/Vplain', substr($content, $offset + 14, 12));
            $size = $sizes['plain'];
            self::assertProfile($size === $sizes['compressed'] && $size <= $this->limits->fileBytes);
            $local = pack('VvvvVVVVvv', 0x04034b50, 10, 0x0800, 0, 0x00210000, $sizes['crc'], $size, $size, strlen($name), 4)
                .$name.pack('vv', 0x5653, 0);
            self::assertProfile(substr($content, $offset, strlen($local)) === $local);
            $xml = substr($content, $offset + strlen($local), $size);
            self::assertProfile(strlen($xml) === $size && unpack('N', hash('crc32b', $xml, true))[1] === $sizes['crc']);
            $parts[$name] = $xml;
            $central .= pack('VvvvvVVVVvvvvvVV', 0x02014b50, 0x0603, 10, 0x0800, 0, 0x00210000, $sizes['crc'], $size, $size, strlen($name), 0, 0, 0, 0, 32, $offset).$name;
            $offset += strlen($local) + $size;
        }
        $end = pack('VvvvvVVv', 0x06054b50, 0, 0, 6, 6, strlen($central), $offset, 0);
        self::assertProfile(substr($content, $offset) === $central.$end);

        return $parts;
    }

    private static function assertProfile(bool $valid): void
    {
        if (! $valid) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
    }

    private static function memory(): mixed
    {
        $stream = fopen('php://memory', 'w+b');
        if ($stream === false) {
            throw new RuntimeException('Cannot create the bounded XLSX buffer.');
        }

        return $stream;
    }
}
