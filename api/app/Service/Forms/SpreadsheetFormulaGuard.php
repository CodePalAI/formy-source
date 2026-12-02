<?php

namespace App\Service\Forms;

use InvalidArgumentException;

final class SpreadsheetFormulaGuard
{
    public static function escape(string $value, bool $preserveNumeric = false): string
    {
        if (! mb_check_encoding($value, 'UTF-8')) {
            throw new InvalidArgumentException('Spreadsheet text must be valid UTF-8.');
        }
        if ($value === '' || ($preserveNumeric && is_numeric($value))) {
            return $value;
        }
        $controlPrefix = preg_match('/\A[\x00-\x1f\x7f]/D', $value) === 1;
        $formula = preg_match('/\A[\s\p{Z}\p{Cf}\x00-\x1f\x7f]*[=+\-@]/u', $value) === 1;

        return $controlPrefix || $formula ? "'".$value : $value;
    }
}
