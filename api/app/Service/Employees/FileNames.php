<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeDocumentType;

/**
 * Download names: `{מפתוח}_{שם מסמך}_{שם עובד}_{ת"ז}.pdf`, and one ZIP folder
 * per category, `{מפתוח} {שם מסמך}`. Characters a file system refuses are
 * dropped; Hebrew is kept, and the quote of a Hebrew acronym becomes ״.
 */
final class FileNames
{
    public static function clean(string $part): string
    {
        // ת"ז keeps its meaning: an ASCII quote inside a Hebrew acronym becomes
        // the gershayim, which every file system accepts.
        $part = preg_replace('/(?<=\p{Hebrew})"(?=\p{Hebrew})/u', '״', $part) ?? '';
        $part = preg_replace('/[\/\\\\:*?"<>|\x00-\x1F]+/u', ' ', $part) ?? '';
        $part = preg_replace('/\s+/u', ' ', $part) ?? '';

        return trim($part, " .\t");
    }

    public static function document(EmployeeDocumentType $type, EmployeeCase $case, string $extension = 'pdf'): string
    {
        $parts = array_filter([
            (string) $type->index_number,
            self::clean($type->name),
            self::clean($case->full_name),
            (string) $case->id_number,
        ], fn ($p) => $p !== '');

        return implode('_', $parts) . '.' . $extension;
    }

    public static function summary(EmployeeCase $case): string
    {
        return implode('_', array_filter(['סיכום קליטה', self::clean($case->full_name), (string) $case->id_number], fn ($p) => $p !== '')) . '.pdf';
    }

    public static function folder(EmployeeDocumentType $type): string
    {
        return $type->index_number . ' ' . self::clean($type->name);
    }

    public static function archive(EmployeeCase $case): string
    {
        return implode('_', array_filter(['תיק עובד', self::clean($case->full_name), (string) $case->id_number], fn ($p) => $p !== '')) . '.zip';
    }
}
