<?php

namespace App\Service\Mcp\Exports;

use App\Service\Forms\SpreadsheetFormulaGuard;
use App\Service\Forms\SubmissionRowExpander;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JsonValue;
use RuntimeException;
use stdClass;

final readonly class ExportRenderer
{
    public const VERSION = 1;

    public function __construct(private ExportLimits $limits = new ExportLimits())
    {
    }

    public function render(ExportSnapshot $snapshot, ExportFormat $format): RenderedExport
    {
        $value = $snapshot->document();
        if ($format === ExportFormat::Json) {
            return new RenderedExport($format, JsonValue::canonical($value, $this->limits->snapshot()), $this->limits);
        }
        $table = $this->table($value);
        if ($format === ExportFormat::Xlsx) {
            $content = (new XlsxExportCodec($this->limits))->render($table['columns'], $table['rows'], $table['captured_at']);

            return new RenderedExport($format, $content, $this->limits);
        }
        if ($format !== ExportFormat::Csv) {
            throw new ContractViolation(ErrorCode::UnsupportedContract);
        }
        $stream = fopen('php://memory', 'w+b');
        if ($stream === false) {
            throw new RuntimeException('Cannot create the bounded export buffer.');
        }
        try {
            if (fwrite($stream, "\xEF\xBB\xBF") !== 3) {
                throw new RuntimeException('Cannot write the export encoding marker.');
            }
            $this->csv($stream, $table['columns']);
            foreach ($table['rows'] as $row) {
                $row[0] = strlen($row[0]) > 15 ? "'".$row[0] : $row[0];
                $this->csv($stream, $row);
            }
            rewind($stream);
            $content = stream_get_contents($stream, $this->limits->fileBytes + 1);
            if ($content === false) {
                throw new RuntimeException('Cannot read the completed export buffer.');
            }

            return new RenderedExport($format, $content, $this->limits);
        } finally {
            fclose($stream);
        }
    }

    /** @return array{columns: list<string>, rows: list<list<string>>, captured_at: string} */
    private function table(stdClass $value): array
    {
        $roots = [];
        foreach ($value->fields as $id) {
            $roots[] = SubmissionRowExpander::splitColumnId($id)[0] ?? $id;
        }
        $roots = array_values(array_unique($roots));
        $rows = [];
        foreach ($value->rows as $row) {
            $cells = array_column($row->fields, null, 'field_id');
            $values = array_map(function (string $id) use ($cells): string {
                $cell = $cells[$id] ?? null;
                if (! $cell instanceof stdClass) {
                    throw new ContractViolation(ErrorCode::InvalidOutput);
                }

                return JsonValue::canonical($cell, $this->limits->snapshot());
            }, $roots);
            $rows[] = [(string) $row->submission_id, $row->created_at, $row->status, ...$values];
        }

        return ['columns' => ['submission_id', 'created_at', 'status', ...$roots], 'rows' => $rows, 'captured_at' => $value->captured_at];
    }

    private function csv(mixed $stream, array $values): void
    {
        $values = array_map(SpreadsheetFormulaGuard::escape(...), $values);
        if (fputcsv($stream, $values, ',', '"', '', "\r\n") === false) {
            throw new RuntimeException('Cannot write the bounded export row.');
        }
        $position = ftell($stream);
        if ($position === false || $position > $this->limits->fileBytes) {
            throw new ContractViolation(ErrorCode::Limit);
        }
    }
}
