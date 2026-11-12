<?php

namespace Tests\Helpers;

use DOMDocument;
use DOMElement;
use DOMXPath;
use PHPUnit\Framework\Assert;
use ZipArchive;

final class McpXlsxOracle
{
    private const NAMES = [
        '[Content_Types].xml', '_rels/.rels', 'docProps/core.xml',
        'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml',
    ];

    public static function read(string $content): array
    {
        $parts = self::package($content);
        $xml = self::document($parts['xl/worksheets/sheet1.xml']);
        $xpath = new DOMXPath($xml);
        $xpath->registerNamespace('s', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
        Assert::assertSame(0, $xpath->query('//s:f|//s:hyperlink|//s:externalLink|//s:drawing')->length);
        $rows = [];
        foreach ($xpath->query('/s:worksheet/s:sheetData/s:row') as $index => $node) {
            Assert::assertInstanceOf(DOMElement::class, $node);
            Assert::assertSame((string) ($index + 1), $node->getAttribute('r'));
            $row = [];
            foreach ($node->childNodes as $column => $cell) {
                Assert::assertInstanceOf(DOMElement::class, $cell);
                Assert::assertSame('c', $cell->localName);
                Assert::assertSame('inlineStr', $cell->getAttribute('t'));
                $coordinate = '';
                $number = $column;
                do {
                    $coordinate = chr(65 + $number % 26).$coordinate;
                    $number = (int) floor($number / 26) - 1;
                } while ($number >= 0);
                Assert::assertSame($coordinate.($index + 1), $cell->getAttribute('r'));
                Assert::assertSame(1, $xpath->query('s:is/s:t', $cell)->length);
                $text = $xpath->query('s:is/s:t', $cell)->item(0);
                Assert::assertSame('preserve', $text->getAttributeNS('http://www.w3.org/XML/1998/namespace', 'space'));
                $row[] = self::decodeOnce($text->textContent);
            }
            $rows[] = $row;
        }
        $core = new DOMXPath(self::document($parts['docProps/core.xml']));
        $core->registerNamespace('d', 'http://purl.org/dc/terms/');
        $capturedAt = $core->evaluate('string(//d:created)');
        Assert::assertSame($capturedAt, $core->evaluate('string(//d:modified)'));
        $workbook = new DOMXPath(self::document($parts['xl/workbook.xml']));
        $workbook->registerNamespace('s', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
        Assert::assertSame(1, $workbook->query('/s:workbook/s:sheets/s:sheet')->length);
        Assert::assertSame('Submissions', $workbook->evaluate('string(/s:workbook/s:sheets/s:sheet/@name)'));
        foreach (['_rels/.rels', 'xl/_rels/workbook.xml.rels'] as $name) {
            $relationships = self::document($parts[$name])->getElementsByTagName('Relationship');
            $targets = [];
            foreach ($relationships as $relationship) {
                Assert::assertFalse($relationship->hasAttribute('TargetMode'));
                $targets[] = $relationship->getAttribute('Target');
            }
            Assert::assertSame($name === '_rels/.rels' ? ['xl/workbook.xml', 'docProps/core.xml'] : ['worksheets/sheet1.xml'], $targets);
        }

        return ['columns' => array_shift($rows), 'rows' => $rows, 'captured_at' => $capturedAt, 'parts' => $parts];
    }

    public static function package(string $content): array
    {
        $directory = dirname(__DIR__, 2).'/storage/framework/testing/mcp-xlsx-oracle-'.bin2hex(random_bytes(12));
        Assert::assertTrue(mkdir($directory, 0700, true));
        $path = $directory.'/oracle.xlsx';
        $zip = new ZipArchive();
        $opened = false;
        try {
            Assert::assertSame(strlen($content), file_put_contents($path, $content));
            Assert::assertTrue($zip->open($path, ZipArchive::RDONLY | ZipArchive::CHECKCONS));
            $opened = true;
            Assert::assertSame(6, $zip->numFiles);
            Assert::assertSame('', $zip->getArchiveComment());
            $end = unpack('Vmagic/vdisk/vstartDisk/ventries/vtotal/Vbytes/Voffset/vcomment', substr($content, -22));
            Assert::assertSame(0x06054b50, $end['magic']);
            Assert::assertSame([0, 0, 6, 6, 0], [$end['disk'], $end['startDisk'], $end['entries'], $end['total'], $end['comment']]);
            Assert::assertSame(strlen($content) - 22, $end['offset'] + $end['bytes']);
            $offset = 0;
            $centralOffset = $end['offset'];
            $parts = [];
            foreach (self::NAMES as $index => $name) {
                Assert::assertSame($name, $zip->getNameIndex($index));
                $stat = $zip->statIndex($index);
                $xml = $zip->getFromIndex($index);
                Assert::assertSame(ZipArchive::CM_STORE, $stat['comp_method']);
                Assert::assertSame(strlen($xml), $stat['size']);
                Assert::assertSame(crc32($xml), $stat['crc']);
                $local = unpack('Vmagic/vversion/vflags/vmethod/vtime/vdate/Vcrc/Vcompressed/Vsize/vname/vextra', substr($content, $offset, 30));
                Assert::assertSame(0x04034b50, $local['magic']);
                Assert::assertSame([10, 2048, 0, 0, 33, 4], [$local['version'], $local['flags'], $local['method'], $local['time'], $local['date'], $local['extra']]);
                Assert::assertSame(strlen($name), $local['name']);
                Assert::assertSame($name, substr($content, $offset + 30, $local['name']));
                Assert::assertSame("\x53\x56\0\0", substr($content, $offset + 30 + $local['name'], 4));
                Assert::assertSame($xml, substr($content, $offset + 34 + $local['name'], $local['size']));
                Assert::assertSame([crc32($xml), strlen($xml), strlen($xml)], [$local['crc'], $local['compressed'], $local['size']]);
                $central = unpack('Vmagic/vmade/vversion/vflags/vmethod/vtime/vdate/Vcrc/Vcompressed/Vsize/vname/vextra/vcomment/vdisk/vinternal/Vexternal/Voffset', substr($content, $centralOffset, 46));
                Assert::assertSame(0x02014b50, $central['magic']);
                foreach (['version', 'flags', 'method', 'time', 'date', 'crc', 'compressed', 'size', 'name'] as $key) {
                    Assert::assertSame($local[$key], $central[$key]);
                }
                Assert::assertSame([1539, 0, 0, 0, 0, 32, $offset], [$central['made'], $central['extra'], $central['comment'], $central['disk'], $central['internal'], $central['external'], $central['offset']]);
                Assert::assertSame($name, substr($content, $centralOffset + 46, $central['name']));
                $centralOffset += 46 + $central['name'];
                $offset += 34 + $local['name'] + $local['size'];
                $parts[$name] = $xml;
            }
            Assert::assertSame($end['offset'], $offset);
            Assert::assertSame(strlen($content) - 22, $centralOffset);
            Assert::assertSame(726, strlen($content) - array_sum(array_map(strlen(...), $parts)));

            return $parts;
        } finally {
            if ($opened) {
                Assert::assertTrue($zip->close());
            }
            if (file_exists($path)) {
                Assert::assertTrue(unlink($path));
            }
            Assert::assertTrue(rmdir($directory));
        }
    }

    /** Rebuild independently so malformed XML tests retain valid ZIP framing and checksums. */
    public static function archive(array $parts): string
    {
        $content = '';
        $directory = '';
        foreach ($parts as $name => $xml) {
            $offset = strlen($content);
            $size = strlen($xml);
            $crc = crc32($xml);
            $content .= pack('VvvvvvVVVvv', 0x04034b50, 10, 2048, 0, 0, 33, $crc, $size, $size, strlen($name), 4)
                .$name."\x53\x56\0\0".$xml;
            $directory .= pack('VvvvvvvVVVvvvvvVV', 0x02014b50, 1539, 10, 2048, 0, 0, 33, $crc, $size, $size, strlen($name), 0, 0, 0, 0, 32, $offset).$name;
        }

        return $content.$directory.pack('VvvvvVVv', 0x06054b50, 0, 0, count($parts), count($parts), strlen($directory), strlen($content), 0);
    }

    private static function document(string $xml): DOMDocument
    {
        Assert::assertStringNotContainsString('<!', $xml);
        $document = new DOMDocument();
        Assert::assertTrue($document->loadXML($xml, LIBXML_NONET));

        return $document;
    }

    private static function decodeOnce(string $text): string
    {
        $decoded = '';
        for ($offset = 0; $offset < strlen($text);) {
            if (strtolower(substr($text, $offset, 2)) !== '_x' || substr($text, $offset + 6, 1) !== '_'
                || ! ctype_xdigit(substr($text, $offset + 2, 4))) {
                $decoded .= $text[$offset++];
                continue;
            }
            $unit = hexdec(substr($text, $offset + 2, 4));
            $offset += 7;
            if ($unit >= 0xd800 && $unit <= 0xdbff) {
                Assert::assertSame('_x', strtolower(substr($text, $offset, 2)));
                Assert::assertSame('_', substr($text, $offset + 6, 1));
                $low = hexdec(substr($text, $offset + 2, 4));
                Assert::assertGreaterThanOrEqual(0xdc00, $low);
                Assert::assertLessThanOrEqual(0xdfff, $low);
                $unit = 65536 + ($unit - 55296) * 1024 + $low - 56320;
                $offset += 7;
            } else {
                Assert::assertFalse($unit >= 0xdc00 && $unit <= 0xdfff);
            }
            $decoded .= match (true) {
                $unit < 128 => chr($unit),
                $unit < 2048 => chr(192 | ($unit >> 6)).chr(128 | ($unit & 63)),
                $unit < 65536 => chr(224 | ($unit >> 12)).chr(128 | (($unit >> 6) & 63)).chr(128 | ($unit & 63)),
                default => chr(240 | ($unit >> 18)).chr(128 | (($unit >> 12) & 63)).chr(128 | (($unit >> 6) & 63)).chr(128 | ($unit & 63)),
            };
        }

        return $decoded;
    }
}
