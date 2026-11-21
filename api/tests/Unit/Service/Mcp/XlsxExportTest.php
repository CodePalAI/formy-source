<?php

use App\Service\Mcp\Exports\ExportFormat;
use App\Service\Mcp\Exports\ExportLimits;
use App\Service\Mcp\Exports\RenderedExport;
use App\Service\Mcp\Exports\XlsxExportCodec;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JsonValue;
use Symfony\Component\Process\Process;
use Tests\Helpers\McpSafeFixtures as F;
use Tests\Helpers\McpXlsxOracle as Oracle;

function xlsxTable(string $value): array
{
    return [['submission_id', 'created_at', 'status', 'name'], [['9007199254740991', F::TIME, 'completed', $value]]];
}

function xlsxProbe(string $code, array $environment = [], array $phpOptions = [], ?string $input = null): array
{
    $process = new Process([PHP_BINARY, '-d', 'memory_limit=64M', ...$phpOptions, '-r', $code], dirname(__DIR__, 4), $environment, timeout: 30);
    $process->setInput($input);
    $process->run();
    expect($process->isSuccessful())->toBeTrue($process->getErrorOutput())
        ->and($process->getErrorOutput())->toBe('');

    return json_decode($process->getOutput(), true, 64, JSON_THROW_ON_ERROR);
}

it('writes only the six closed inline-string parts verified by an independent ZIP and XML oracle', function () {
    [$columns, $rows] = xlsxTable('ordinary');
    $content = (new XlsxExportCodec())->render($columns, $rows, F::TIME);
    $decoded = Oracle::read($content);
    expect($decoded['columns'])->toBe($columns)
        ->and($decoded['rows'])->toBe($rows)
        ->and($decoded['captured_at'])->toBe(F::TIME)
        ->and(Oracle::archive($decoded['parts']))->toBe($content)
        ->and(mb_check_encoding($content, 'UTF-8'))->toBeFalse();
    $file = new RenderedExport(ExportFormat::Xlsx, $content);
    expect($file->bytes)->toBe(strlen($content))
        ->and($file->digest)->toBe(hash('sha256', $content));
});

it('is readable as ordinary string data by the installed spreadsheet reader without calling its writer', function () {
    [$columns, $rows] = xlsxTable('=1+1');
    $rows[] = ['124', F::TIME, 'completed', "e\u{0301} \u{05e9}\u{05dc}\u{05d5}\u{05dd}"];
    $content = (new XlsxExportCodec())->render($columns, $rows, F::TIME);
    $directory = dirname(__DIR__, 4).'/storage/framework/testing/mcp-xlsx-reader-'.bin2hex(random_bytes(12));
    expect(mkdir($directory, 0700, true))->toBeTrue();
    $path = $directory.'/ordinary.xlsx';
    $book = null;
    try {
        expect(file_put_contents($path, $content))->toBe(strlen($content));
        $reader = new \PhpOffice\PhpSpreadsheet\Reader\Xlsx();
        $reader->setReadDataOnly(true);
        $book = $reader->load($path);
        expect($book->getSheetCount())->toBe(1)
            ->and($book->getActiveSheet()->getTitle())->toBe('Submissions')
            ->and($book->getActiveSheet()->toArray(null, false, false, false))->toBe([$columns, ...$rows])
            ->and($book->getActiveSheet()->getCell('D2')->isFormula())->toBeFalse();
    } finally {
        $book?->disconnectWorksheets();
        if (is_file($path)) {
            expect(unlink($path))->toBeTrue();
        }
        expect(rmdir($directory))->toBeTrue();
    }
});

it('preserves escaped literals, controls, noncharacters, Unicode and formula-like strings exactly once', function () {
    $noncharacters = '';
    foreach (range(0xfdd0, 0xfdef) as $codepoint) {
        $noncharacters .= mb_chr($codepoint);
    }
    foreach (range(0, 16) as $plane) {
        $noncharacters .= mb_chr(($plane << 16) | 0xfffe).mb_chr(($plane << 16) | 0xffff);
    }
    $values = [
        '=1+1', '+cmd|\' /C calc\'!A0', '-1+2', '@SUM(A1:A2)',
        'HYPERLINK("https://example.test","label")', 'https://example.test/path',
        "\u{feff} \t=1+1", " leading \t trailing  ", "CR\rLF\nCRLF\r\n",
        implode('', array_map(chr(...), range(0, 31))),
        '_x0000_ _XfFfF_ _xD800__xDC00_ _x005F_x0008_ _x005F__x0008_',
        '&amp; &lt; &#13; <tag> "quoted" \'single\'',
        "\u{05E9}\u{05DC}\u{05D5}\u{05DD} e\u{0301} \u{1F642} \u{202E}",
        $noncharacters, '', '000123', '999999999999999999999999999999.000001',
    ];
    $columns = ['submission_id', 'created_at', 'status', 'name'];
    $rows = array_map(fn (string $value): array => ['123', F::TIME, 'completed', $value], $values);
    $content = (new XlsxExportCodec())->render($columns, $rows, F::TIME);
    $decoded = Oracle::read($content);
    expect($decoded['rows'])->toBe($rows)
        ->and($decoded['parts']['xl/worksheets/sheet1.xml'])->toContain('_x005F_x0000_', '_xD83F__xDFFE_', '&amp;amp;')
        ->not->toContain('<f>', '<hyperlink', '<externalLink');
});

it('keeps canonical typed JSON presence, nulls, booleans, decimal precision and nested repeaters intact', function () {
    $cells = [
        (object) ['kind' => 'missing'],
        (object) ['kind' => 'scalar', 'present' => true, 'value' => null],
        (object) ['kind' => 'boolean', 'value' => false],
        (object) ['kind' => 'number', 'value' => 123],
        (object) ['kind' => 'decimal', 'value' => '999999999999999999.999999'],
        (object) ['kind' => 'text', 'value' => "00012\0\r\n_x0008_"],
        (object) ['kind' => 'list', 'value' => ['0001', true, null, (object) []]],
        (object) ['kind' => 'repeater', 'rows' => [(object) ['index' => 0, 'fields' => [(object) [
            'field_id' => 'lines::old', 'value' => (object) ['kind' => 'redacted'],
        ]]]]],
    ];
    $rows = array_map(fn (stdClass $value): array => ['123', F::TIME, 'completed', JsonValue::canonical($value)], $cells);
    $content = (new XlsxExportCodec())->render(['submission_id', 'created_at', 'status', 'name'], $rows, F::TIME);
    $decoded = Oracle::read($content);
    expect($decoded['rows'])->toBe($rows);
    foreach ($decoded['rows'] as $index => $row) {
        expect(json_decode($row[3], false, 32, JSON_THROW_ON_ERROR))->toEqual($cells[$index]);
    }
});

it('enforces decoded UTF16 limits without truncating BMP or supplementary strings', function (string $valid, string $invalid) {
    [$columns, $rows] = xlsxTable($valid);
    $codec = new XlsxExportCodec();
    $file = $codec->render($columns, $rows, F::TIME);
    expect(Oracle::read($file)['rows'][0][3])->toBe($valid);
    $rows[0][3] = $invalid;
    try {
        $codec->render($columns, $rows, F::TIME);
        test()->fail('An over-limit cell was accepted.');
    } catch (ContractViolation $failure) {
        expect($failure->errorCode)->toBe(ErrorCode::Limit);
    }
})->with([
    'BMP' => [str_repeat('a', 32767), str_repeat('a', 32768)],
    'supplementary' => [str_repeat("\u{1f642}", 16383).'a', str_repeat("\u{1f642}", 16384)],
]);

it('charges fixed parts, XML expansion and exact ZIP overhead at the unchanged file cap', function () {
    [$columns, $rows] = xlsxTable('initial');
    $codec = new XlsxExportCodec();
    $bytes = strlen($codec->render($columns, $rows, F::TIME));
    $exact = new XlsxExportCodec(new ExportLimits(fileBytes: $bytes));
    expect(strlen($exact->render($columns, $rows, F::TIME)))->toBe($bytes);
    $rows[0][3] .= 'a';
    expect(fn () => $exact->render($columns, $rows, F::TIME))->toThrow(ContractViolation::class);
    expect(fn () => (new XlsxExportCodec(new ExportLimits(fileBytes: 1)))->render($columns, [], F::TIME))
        ->toThrow(ContractViolation::class);
    $rows = [
        ['123', F::TIME, 'completed', str_repeat('&', 32767)],
        ['124', F::TIME, 'completed', str_repeat('&', 32767)],
    ];
    expect(fn () => $codec->render($columns, $rows, F::TIME))->toThrow(ContractViolation::class);
    $parts = Oracle::read($codec->render(...[...xlsxTable(str_repeat("\0", 32767)), F::TIME]))['parts'];
    expect(strlen($parts['xl/worksheets/sheet1.xml']))->toBeGreaterThan(32767 * 7)
        ->and(array_sum(array_map(strlen(...), $parts)))->toBeLessThanOrEqual(261418);
});

it('bounds rows and columns including headers and preserves empty captures', function () {
    $codec = new XlsxExportCodec();
    $columns = ['submission_id', 'created_at', 'status', ...array_map(fn ($n) => 'field'.$n, range(1, 100))];
    $empty = Oracle::read($codec->render($columns, [], F::TIME));
    expect($empty['columns'])->toBe($columns)->and($empty['rows'])->toBe([]);
    expect(fn () => $codec->render([...$columns, 'excess'], [], F::TIME))->toThrow(ContractViolation::class);
    [$columns, $rows] = xlsxTable('');
    $rows = array_fill(0, 500, $rows[0]);
    expect(Oracle::read($codec->render($columns, $rows, F::TIME))['rows'])->toHaveCount(500);
    $rows[] = $rows[0];
    expect(fn () => $codec->render($columns, $rows, F::TIME))->toThrow(ContractViolation::class);
});

it('admits exactly 262144 complete STORE bytes and rejects the next byte without truncation', function () {
    $codec = new XlsxExportCodec();
    [$columns, $one] = xlsxTable('');
    $rows = array_fill(0, 8, $one[0]);
    $remaining = 262144 - strlen($codec->render($columns, $rows, F::TIME));
    foreach ($rows as &$row) {
        $bytes = min(32767, $remaining);
        $row[3] = str_repeat('a', $bytes);
        $remaining -= $bytes;
    }
    unset($row);
    expect($remaining)->toBe(0);
    $content = $codec->render($columns, $rows, F::TIME);
    expect(strlen($content))->toBe(262144)
        ->and(Oracle::read($content)['rows'])->toBe($rows);
    $rows[7][3] .= 'a';
    expect(fn () => $codec->render($columns, $rows, F::TIME))->toThrow(ContractViolation::class);
});

it('rejects invalid UTF8 and malformed projected input without coercion', function (array $columns, array $rows, string $time) {
    expect(fn () => (new XlsxExportCodec())->render($columns, $rows, $time))->toThrow(ContractViolation::class);
})->with([
    'invalid utf8' => [...xlsxTable("\xc3\x28"), F::TIME],
    'surrogate' => [...xlsxTable("\xed\xa0\x80"), F::TIME],
    'wrong header' => [['name', 'created_at', 'status', 'name'], [], F::TIME],
    'duplicate root' => [['submission_id', 'created_at', 'status', 'name', 'name'], [], F::TIME],
    'missing cell' => [['submission_id', 'created_at', 'status', 'name'], [['1', F::TIME, 'completed']], F::TIME],
    'coercion' => [['submission_id', 'created_at', 'status', 'name'], [[1, F::TIME, 'completed', false]], F::TIME],
    'invalid capture' => [...xlsxTable('valid'), '2026-02-30T12:00:00Z'],
]);

it('rejects binary metadata tampering with disclosure-safe errors and retains text UTF8 guards', function () {
    $codec = new XlsxExportCodec();
    $content = $codec->render(...[...xlsxTable('PRIVATE_XLSX_CANARY'), F::TIME]);
    $central = strpos($content, "PK\x01\x02");
    $bad = ['not a workbook', "PK\3\4".str_repeat("\0", 100), substr($content, 0, -1), $content.'trailing'];
    foreach ([4, 6, 8, 10, 12, 14, 18, 22, 26, 28, 30, $central + 8, $central + 16, $central + 42, strlen($content) - 2] as $offset) {
        $value = $content;
        $value[$offset] = chr(ord($value[$offset]) ^ 1);
        $bad[] = $value;
    }
    $parts = Oracle::package($content);
    $parts['xl/vbaProject.bin'] = 'macro';
    $bad[] = Oracle::archive($parts);
    $bad[] = Oracle::archive(array_reverse(array_slice($parts, 0, 6, true), true));
    foreach ($bad as $value) {
        try {
            new RenderedExport(ExportFormat::Xlsx, $value);
            test()->fail('A malformed XLSX file was accepted.');
        } catch (OperationException $failure) {
            expect($failure->failure)->toBe(OperationFailure::PayloadUnavailable)
                ->and($failure->getMessage())->not->toContain('PRIVATE_XLSX_CANARY', 'PK', '<worksheet');
        }
    }
    foreach ([ExportFormat::Csv, ExportFormat::Json] as $format) {
        expect(fn () => new RenderedExport($format, $content))->toThrow(ContractViolation::class)
            ->and(fn () => new RenderedExport($format, "\xff"))->toThrow(ContractViolation::class);
    }
});

it('rejects active or noncanonical XML even with independently valid STORE checksums', function (string $part, string $search, string $replacement) {
    $codec = new XlsxExportCodec();
    $parts = Oracle::package($codec->render(...[...xlsxTable('ordinary'), F::TIME]));
    expect($parts[$part])->toContain($search);
    $parts[$part] = str_replace($search, $replacement, $parts[$part]);
    $content = Oracle::archive($parts);
    expect(Oracle::package($content))->toBe($parts);
    expect(fn () => $codec->assertValid($content))->toThrow(OperationException::class);
})->with([
    'formula' => ['xl/worksheets/sheet1.xml', '<is><t xml:space="preserve">ordinary</t></is>', '<f>HYPERLINK("https://example.test")</f>'],
    'numeric cell' => ['xl/worksheets/sheet1.xml', 't="inlineStr"', 't="n"'],
    'coordinate' => ['xl/worksheets/sheet1.xml', 'r="A1"', 'r="B1"'],
    'entity' => ['xl/worksheets/sheet1.xml', '<worksheet', '<!DOCTYPE worksheet [<!ENTITY x SYSTEM "file:///forbidden">]><worksheet'],
    'processing instruction' => ['xl/worksheets/sheet1.xml', '<sheetData>', '<?outside data?><sheetData>'],
    'comment' => ['xl/worksheets/sheet1.xml', '<sheetData>', '<sheetData><!-- extra -->'],
    'unknown element' => ['xl/worksheets/sheet1.xml', '</worksheet>', '<drawing r:id="bad"/></worksheet>'],
    'unpaired escape' => ['xl/worksheets/sheet1.xml', '>ordinary<', '>_xD800_<'],
    'unprotected escape' => ['xl/worksheets/sheet1.xml', '>ordinary<', '>_x0061_<'],
    'external target' => ['xl/_rels/workbook.xml.rels', 'Target="worksheets/sheet1.xml"', 'Target="https://example.test" TargetMode="External"'],
    'macro type' => ['[Content_Types].xml', 'spreadsheetml.sheet.main+xml', 'ms-excel.sheet.macroEnabled.main+xml'],
    'new name' => ['xl/workbook.xml', 'name="Submissions"', 'name="Changed"'],
    'different modified time' => ['docProps/core.xml', '</dcterms:modified>', 'extra</dcterms:modified>'],
]);

it('rejects nested grammar and oversized text before accumulating repeated decoded payloads', function (string $kind, int $decodedBudget) {
    $codec = new XlsxExportCodec();
    $text = str_repeat('v', 32000);
    [$columns, $rows] = xlsxTable($text);
    if ($kind === 'text') {
        $rows = array_fill(0, 6, $rows[0]);
    }
    $valid = $codec->render($columns, $rows, F::TIME);
    $parts = Oracle::package($valid);
    $xml = $parts['xl/worksheets/sheet1.xml'];
    $xml = match ($kind) {
        'rows' => str_replace(
            ['<sheetData>', '</sheetData>'],
            ['<sheetData>'.str_repeat('<row r="1">', 128), str_repeat('</row>', 128).'</sheetData>'],
            $xml,
        ),
        'cells' => str_replace(
            ['<c r="D2" t="inlineStr">', $text.'</t></is></c>'],
            [str_repeat('<c r="D2" t="inlineStr">', 32), $text.'</t></is>'.str_repeat('</c>', 32)],
            $xml,
        ),
        'text' => str_replace($text, str_repeat('v', 40000), $xml),
    };
    $parts['xl/worksheets/sheet1.xml'] = $xml;
    $malformed = Oracle::archive($parts);
    expect(strlen($malformed))->toBeLessThanOrEqual(262144)
        ->and(Oracle::package($malformed))->toBe($parts);
    $probe = $codec->render(...[...xlsxTable('probe'), F::TIME]);
    $result = xlsxProbe(<<<'PHP'
        namespace App\Service\Mcp\Exports {
            function preg_replace_callback($pattern, $callback, $subject) {
                if (str_starts_with($pattern, '/_x(')) {
                    $GLOBALS['xlsx_decoded_bytes'] += strlen($subject);
                }
                return \preg_replace_callback($pattern, $callback, $subject);
            }
        }
        namespace {
            require 'vendor/autoload.php';
            $input = json_decode(stream_get_contents(STDIN), true, 8, JSON_THROW_ON_ERROR);
            $codec = new App\Service\Mcp\Exports\XlsxExportCodec();
            $GLOBALS['xlsx_decoded_bytes'] = 0;
            $codec->assertValid(base64_decode($input['probe'], true));
            $observed = $GLOBALS['xlsx_decoded_bytes'];
            $GLOBALS['xlsx_decoded_bytes'] = 0;
            try {
                $codec->assertValid(base64_decode($input['body'], true));
                throw new RuntimeException('Malformed grammar was accepted.');
            } catch (App\Service\Mcp\Operations\OperationException $failure) {
                echo json_encode([
                    'observed' => $observed, 'decoded_bytes' => $GLOBALS['xlsx_decoded_bytes'],
                    'failure' => $failure->failure->value,
                ]);
            }
        }
        PHP, input: json_encode(['body' => base64_encode($malformed), 'probe' => base64_encode($probe)], JSON_THROW_ON_ERROR));
    expect($result['observed'])->toBeGreaterThan(0)
        ->and($result['failure'])->toBe('payload_unavailable')
        ->and($result['decoded_bytes'])->toBeLessThanOrEqual($decodedBudget);
})->with(['nested rows' => ['rows', 0], 'nested cells' => ['cells', 100], 'oversized text' => ['text', 41000]]);

it('does not require the encoder to validate retained binary or old text exports', function () {
    $content = (new XlsxExportCodec())->render(...[...xlsxTable('retained'), F::TIME]);
    $result = xlsxProbe(<<<'PHP'
        require 'vendor/autoload.php';
        Tests\Helpers\McpExports::disableXlsxEncoder();
        $codec = new App\Service\Mcp\Exports\XlsxExportCodec();
        $body = base64_decode(getenv('MCP_XLSX_BODY'), true);
        $file = new App\Service\Mcp\Exports\RenderedExport(App\Service\Mcp\Exports\ExportFormat::Xlsx, $body);
        foreach (['csv' => "header\r\n", 'json' => '{}'] as $format => $text) {
            new App\Service\Mcp\Exports\RenderedExport(App\Service\Mcp\Exports\ExportFormat::from($format), $text);
        }
        try {
            $codec->render(['submission_id', 'created_at', 'status', 'name'], [], '2026-04-02T12:00:00Z');
            throw new RuntimeException('Missing encoder was accepted.');
        } catch (App\Service\Mcp\Operations\OperationException $failure) {
            echo json_encode(['available' => $codec::available(), 'failure' => $failure->failure->value, 'digest' => $file->digest]);
        }
        PHP, ['MCP_XLSX_BODY' => base64_encode($content)]);
    expect($result)->toBe(['available' => false, 'failure' => 'not_configured', 'digest' => hash('sha256', $content)]);
});

it('fails binary decoding explicitly when a required decoder function is disabled without affecting text', function () {
    $content = (new XlsxExportCodec())->render(...[...xlsxTable('retained'), F::TIME]);
    $result = xlsxProbe(<<<'PHP'
        foreach (require 'vendor/composer/autoload_files.php' as $id => $path) {
            if (str_contains($path, '/symfony/polyfill-mbstring/')) {
                $GLOBALS['__composer_autoload_files'][$id] = true;
            }
        }
        require 'vendor/autoload.php';
        if (function_exists('mb_chr')) { throw new RuntimeException('Decoder fault was not installed.'); }
        foreach (['csv' => "header\r\n", 'json' => '{}'] as $format => $text) {
            new App\Service\Mcp\Exports\RenderedExport(App\Service\Mcp\Exports\ExportFormat::from($format), $text);
        }
        try {
            new App\Service\Mcp\Exports\RenderedExport(
                App\Service\Mcp\Exports\ExportFormat::Xlsx, base64_decode(getenv('MCP_XLSX_BODY'), true)
            );
            throw new RuntimeException('Missing decoder was accepted.');
        } catch (App\Service\Mcp\Operations\OperationException $failure) {
            echo json_encode(['available' => App\Service\Mcp\Exports\XlsxExportCodec::available(), 'failure' => $failure->failure->value]);
        }
        PHP, ['MCP_XLSX_BODY' => base64_encode($content)], ['-d', 'disable_functions=mb_chr']);
    expect($result)->toBe(['available' => false, 'failure' => 'not_configured']);
});

it('reproduces exact bytes across real clock ticks, timezones, locales and hostile spreadsheet globals', function () {
    $code = <<<'PHP'
        require 'vendor/autoload.php';
        date_default_timezone_set(getenv('MCP_XLSX_ZONE'));
        if (setlocale(LC_ALL, getenv('MCP_XLSX_LOCALE')) === false) { throw new RuntimeException('Locale unavailable.'); }
        $cache = Mockery::mock(Psr\SimpleCache\CacheInterface::class);
        PhpOffice\PhpSpreadsheet\Settings::setCache($cache);
        PhpOffice\PhpSpreadsheet\Calculation\Functions::setReturnDateType('E');
        $debug = PhpOffice\PhpSpreadsheet\Calculation\Calculation::getInstance()->getDebugLog();
        $debug->setWriteDebugLog(true);
        $codec = new App\Service\Mcp\Exports\XlsxExportCodec();
        $columns = ['submission_id', 'created_at', 'status', 'name'];
        $rows = [['9007199254740991', '2026-04-02T12:00:00Z', 'completed', 'literal _x0008_ &amp;']];
        $before = array_keys(get_resources('stream'));
        $content = $codec->render($columns, $rows, '2026-04-02T12:00:00Z');
        $rows[0][3] = str_repeat('x', 32768);
        try { $codec->render($columns, $rows, '2026-04-02T12:00:00Z'); }
        catch (App\Service\Mcp\Schemas\ContractViolation $failure) {
            if ($failure->errorCode !== App\Service\Mcp\Schemas\ErrorCode::Limit) { throw $failure; }
        }
        echo json_encode([
            'content' => base64_encode($content), 'digest' => hash('sha256', $content),
            'clock' => microtime(true), 'streams' => $before === array_keys(get_resources('stream')),
            'cache' => $cache === PhpOffice\PhpSpreadsheet\Settings::getCache(),
            'date_type' => PhpOffice\PhpSpreadsheet\Calculation\Functions::getReturnDateType(),
            'debug' => $debug->getWriteDebugLog(), 'peak' => memory_get_peak_usage(true),
        ]);
        Mockery::close();
        PHP;
    $first = xlsxProbe($code, ['MCP_XLSX_ZONE' => 'UTC', 'MCP_XLSX_LOCALE' => 'C']);
    usleep(2100000);
    $second = xlsxProbe($code, ['MCP_XLSX_ZONE' => 'Pacific/Auckland', 'MCP_XLSX_LOCALE' => 'en_US.UTF-8']);
    expect($second['clock'] - $first['clock'])->toBeGreaterThan(2)
        ->and($second['digest'])->toBe($first['digest'])
        ->and($second['content'])->toBe($first['content']);
    foreach ([$first, $second] as $result) {
        expect($result['streams'])->toBeTrue()->and($result['cache'])->toBeTrue()
            ->and($result['date_type'])->toBe('E')->and($result['debug'])->toBeTrue()
            ->and($result['peak'])->toBeLessThan(64 * 1024 * 1024);
    }
});

it('closes every owned memory stream when ZIP output fails before or during finalization', function (int $write) {
    $result = xlsxProbe(<<<'PHP'
        namespace ZipStream {
            function fwrite($stream, $bytes) {
                foreach (get_resources('stream') as $id => $active) {
                    if (! in_array($id, $GLOBALS['xlsx_baseline'], true)) {
                        $GLOBALS['xlsx_uris'][] = stream_get_meta_data($active)['uri'];
                    }
                }
                if (++$GLOBALS['xlsx_writes'] === (int) getenv('MCP_XLSX_FAIL_WRITE')) {
                    throw new \RuntimeException('Injected ZIP write failure.');
                }
                return \fwrite($stream, $bytes);
            }
        }
        namespace {
            require 'vendor/autoload.php';
            $GLOBALS['xlsx_writes'] = 0;
            $GLOBALS['xlsx_uris'] = [];
            $before = array_keys(get_resources('stream'));
            $GLOBALS['xlsx_baseline'] = $before;
            try {
                (new App\Service\Mcp\Exports\XlsxExportCodec())->render(
                    ['submission_id', 'created_at', 'status', 'name'], [], '2026-04-02T12:00:00Z'
                );
                throw new RuntimeException('The write failure was not exercised.');
            } catch (RuntimeException $failure) {
                echo json_encode([
                    'failure' => $failure->getMessage(), 'streams' => $before === array_keys(get_resources('stream')),
                    'memory_only' => array_values(array_unique($GLOBALS['xlsx_uris'])) === ['php://memory'],
                ]);
            }
        }
        PHP, ['MCP_XLSX_FAIL_WRITE' => (string) $write]);
    expect($result)->toBe(['failure' => 'Injected ZIP write failure.', 'streams' => true, 'memory_only' => true]);
})->with([1, 2, 12, 13, 19]);
