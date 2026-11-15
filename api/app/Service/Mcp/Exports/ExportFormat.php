<?php

namespace App\Service\Mcp\Exports;

enum ExportFormat: string
{
    case Csv = 'csv';
    case Json = 'json';
    case Xlsx = 'xlsx';

    public function mediaType(): string
    {
        return match ($this) {
            self::Csv => 'text/csv',
            self::Json => 'application/json',
            self::Xlsx => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        };
    }
}
