<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeContractType;
use Carbon\CarbonImmutable;
use Illuminate\Http\UploadedFile;
use Illuminate\Validation\ValidationException;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Shared\Date as ExcelDate;
use Throwable;

/**
 * Reads a list of new hires: an Excel or CSV file, or a table pasted from
 * Excel (tab separated). Finds the header row by its Hebrew or English column
 * names, proposes which column is which, turns Excel's date serials into
 * dates, and matches the contract-type column to the workspace's contract
 * types. HR confirms the mapping before anything is created (contract §2.7).
 *
 * Nothing is stored and nothing is logged: the sheet holds ID numbers.
 */
class BulkSheetParser
{
    public const MAX_ROWS = 500;

    public const FIELDS = ['full_name', 'id_number', 'phone', 'email', 'contract_type', 'start_date', 'site', 'hourly_rate', 'role'];

    /** Header names per field, normalised (see self::norm). The first matching field wins. */
    private const SYNONYMS = [
        'full_name' => ['שם', 'שם מלא', 'שם העובד', 'שם העובדת', 'שם עובד', 'שם ומשפחה', 'name', 'full name', 'fullname', 'employee', 'employee name'],
        'first_name' => ['שם פרטי', 'פרטי', 'first name', 'firstname', 'first'],
        'last_name' => ['שם משפחה', 'משפחה', 'last name', 'lastname', 'surname', 'family name'],
        'id_number' => ['תז', 'ת ז', 'תעודת זהות', 'מספר זהות', 'מס זהות', 'מספר תז', 'מס תז', 'זהות', 'id', 'id number', 'teudat zehut', 'national id'],
        'phone' => ['טלפון', 'נייד', 'טלפון נייד', 'פלאפון', 'סלולרי', 'סלולר', 'מספר טלפון', 'מס טלפון', 'phone', 'mobile', 'cell', 'phone number', 'mobile phone'],
        'email' => ['מייל', 'דואל', 'דוא ל', 'אימייל', 'אי מייל', 'דואר אלקטרוני', 'כתובת מייל', 'email', 'e mail', 'mail', 'email address'],
        'contract_type' => ['סוג חוזה', 'חוזה', 'סוג העסקה', 'סוג החוזה', 'contract', 'contract type'],
        'role' => ['תפקיד', 'משרה', 'role', 'position', 'job', 'job title'],
        'start_date' => ['תאריך תחילה', 'תאריך התחלה', 'תחילת עבודה', 'תאריך תחילת עבודה', 'תאריך קליטה', 'תחילה', 'start', 'start date', 'starting date'],
        'site' => ['אתר', 'גן', 'שם הגן', 'מקום עבודה', 'מקום העבודה', 'סניף', 'מסגרת', 'site', 'location', 'branch', 'workplace'],
        'hourly_rate' => ['תעריף', 'תעריף לשעה', 'שכר לשעה', 'שכר שעתי', 'שכר', 'rate', 'hourly rate', 'wage'],
    ];

    /**
     * @return array{columns: list<string>, rows: list<list<string>>, mapping: array<string, ?int>, contract_type_matches: array<string, ?int>}
     */
    public function parse(?UploadedFile $file, ?string $text, int $workspaceId): array
    {
        $grid = $file !== null ? $this->readFile($file) : $this->readText((string) $text);
        $grid = array_values(array_filter(array_map(fn (array $row) => array_map(fn ($v) => self::cell($v), $row), $grid), fn (array $row) => implode('', $row) !== ''));
        if ($grid === []) {
            throw ValidationException::withMessages([$file !== null ? 'file' : 'text' => trans('employees.bulk.empty')]);
        }

        [$headerIndex, $mapping] = $this->detectHeader($grid);
        $width = max(array_map('count', $grid));
        if ($headerIndex !== null) {
            $columns = array_map(fn ($i) => $grid[$headerIndex][$i] ?? '', range(0, $width - 1));
            $rows = array_slice($grid, $headerIndex + 1);
        } else {
            $columns = array_map(fn ($i) => trans('employees.bulk.column', ['n' => $i + 1]), range(0, $width - 1));
            $rows = $grid;
            $mapping = $this->guessByContent($rows, $width);
        }
        $rows = array_map(fn (array $row) => array_pad(array_slice($row, 0, $width), $width, ''), $rows);

        if ($rows === []) {
            throw ValidationException::withMessages([$file !== null ? 'file' : 'text' => trans('employees.bulk.empty')]);
        }
        if (count($rows) > self::MAX_ROWS) {
            throw ValidationException::withMessages([$file !== null ? 'file' : 'text' => trans('employees.bulk.too_many_rows', ['max' => self::MAX_ROWS])]);
        }

        // First and last name in two columns: offer one full-name column.
        if (($mapping['full_name'] ?? null) === null && isset($mapping['first_name'], $mapping['last_name'])) {
            $columns[] = trans('employees.attributes.full_name');
            foreach ($rows as $i => $row) {
                $rows[$i][] = trim($row[$mapping['first_name']] . ' ' . $row[$mapping['last_name']]);
            }
            $mapping['full_name'] = count($columns) - 1;
        }
        unset($mapping['first_name'], $mapping['last_name']);

        $rows = $this->normaliseValues($rows, $mapping);

        $out = [];
        foreach (self::FIELDS as $field) {
            $out[$field] = $mapping[$field] ?? null;
        }

        return [
            'columns' => array_values(array_map('strval', $columns)),
            'rows' => $rows,
            'mapping' => $out,
            'contract_type_matches' => $this->matchContractTypes($rows, $out['contract_type'], $workspaceId),
        ];
    }

    /** "dd/mm/yyyy", "d.m.yy", "yyyy-mm-dd" or an Excel serial, as Y-m-d; null when it is none of them. */
    public static function date(?string $value): ?string
    {
        $value = trim((string) $value);
        if ($value === '') {
            return null;
        }
        if (preg_match('/^\d{5}(\.\d+)?$/', $value) && (float) $value > 20000 && (float) $value < 80000) {
            try {
                return CarbonImmutable::instance(ExcelDate::excelToDateTimeObject((float) $value))->toDateString();
            } catch (Throwable) {
                return null;
            }
        }
        if (preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})/', $value, $m)) {
            return checkdate((int) $m[2], (int) $m[3], (int) $m[1]) ? sprintf('%04d-%02d-%02d', $m[1], $m[2], $m[3]) : null;
        }
        if (preg_match('/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/', $value, $m)) {
            $year = strlen($m[3]) === 2 ? 2000 + (int) $m[3] : (int) $m[3];

            return checkdate((int) $m[2], (int) $m[1], $year) ? sprintf('%04d-%02d-%02d', $year, $m[2], $m[1]) : null;
        }

        return null;
    }

    /** @return list<list<mixed>> */
    private function readFile(UploadedFile $file): array
    {
        $ext = strtolower($file->getClientOriginalExtension() ?: (string) $file->guessExtension());
        if ($ext === 'csv' || $ext === 'txt') {
            return $this->readText((string) file_get_contents($file->getRealPath()));
        }

        try {
            $reader = IOFactory::createReader($ext === 'xls' ? 'Xls' : 'Xlsx');
            $reader->setReadDataOnly(true);
            $reader->setReadEmptyCells(false);
            $sheet = $reader->load($file->getRealPath())->getSheet(0);
            $grid = $sheet->toArray(null, true, false, false);
        } catch (Throwable) {
            throw ValidationException::withMessages(['file' => trans('employees.bulk.unreadable')]);
        }

        return array_slice($grid, 0, self::MAX_ROWS + 20);
    }

    /** @return list<list<string>> */
    private function readText(string $text): array
    {
        if (str_starts_with($text, "\xEF\xBB\xBF")) {
            $text = substr($text, 3);
        }
        // Excel on Hebrew Windows saves CSV in Windows-1255.
        if (! mb_check_encoding($text, 'UTF-8')) {
            $converted = @iconv('WINDOWS-1255', 'UTF-8//IGNORE', $text);
            $text = $converted !== false ? $converted : mb_convert_encoding($text, 'UTF-8', 'UTF-8');
        }
        $text = str_replace(["\r\n", "\r"], "\n", trim($text, "\n\r"));
        if ($text === '') {
            return [];
        }

        $lines = explode("\n", $text);
        $first = $lines[0];
        $delimiter = "\t";
        $best = substr_count($first, "\t");
        foreach ([',', ';'] as $candidate) {
            if (substr_count($first, $candidate) > $best) {
                $best = substr_count($first, $candidate);
                $delimiter = $candidate;
            }
        }

        $rows = [];
        foreach (array_slice($lines, 0, self::MAX_ROWS + 20) as $line) {
            $rows[] = str_getcsv($line, $delimiter, '"', '');
        }

        return $rows;
    }

    /**
     * The header is the first of the top five rows naming at least two known
     * columns.
     *
     * @param list<list<string>> $grid
     * @return array{0: ?int, 1: array<string, int>}
     */
    private function detectHeader(array $grid): array
    {
        foreach (array_slice($grid, 0, 5, true) as $index => $row) {
            $mapping = $this->mapHeader($row);
            if (count($mapping) >= 2) {
                return [$index, $mapping];
            }
        }

        return [null, []];
    }

    /** @return array<string, int> */
    private function mapHeader(array $row): array
    {
        $names = array_map(fn ($v) => self::norm((string) $v), $row);
        $mapping = [];
        $used = [];

        // Exact names first, then a header that contains a longer synonym.
        foreach ([true, false] as $exact) {
            foreach (self::SYNONYMS as $field => $synonyms) {
                if (isset($mapping[$field])) {
                    continue;
                }
                foreach ($names as $i => $name) {
                    if ($name === '' || isset($used[$i])) {
                        continue;
                    }
                    foreach ($synonyms as $synonym) {
                        $hit = $exact ? $name === $synonym : (mb_strlen($synonym) >= 3 && str_contains($name, $synonym));
                        if ($hit) {
                            $mapping[$field] = $i;
                            $used[$i] = true;
                            continue 3;
                        }
                    }
                }
            }
        }

        // A "role" column with no contract-type column is the contract type.
        if (! isset($mapping['contract_type']) && isset($mapping['role'])) {
            $mapping['contract_type'] = $mapping['role'];
            unset($mapping['role']);
        }

        return $mapping;
    }

    /**
     * Without a header, recognise ID numbers, phones, emails and dates by
     * their values; the first text column is the name.
     *
     * @return array<string, int>
     */
    private function guessByContent(array $rows, int $width): array
    {
        $sample = array_slice($rows, 0, 20);
        $mapping = [];
        for ($i = 0; $i < $width; $i++) {
            $values = array_values(array_filter(array_map(fn ($r) => (string) ($r[$i] ?? ''), $sample), fn ($v) => $v !== ''));
            if ($values === []) {
                continue;
            }
            $share = fn (callable $test) => count(array_filter($values, $test)) / count($values);
            $field = match (true) {
                $share(fn ($v) => filter_var($v, FILTER_VALIDATE_EMAIL) !== false) >= 0.8 => 'email',
                $share(fn ($v) => IsraeliId::isValid($v) && preg_match('/^\d{5,9}$/', $v)) >= 0.8 => 'id_number',
                $share(fn ($v) => preg_match('/^(\+?972|0)?5\d[\d\- ]{7,9}$/', $v)) >= 0.8 => 'phone',
                $share(fn ($v) => self::date($v) !== null) >= 0.8 => 'start_date',
                $share(fn ($v) => preg_match('/\p{L}/u', $v) === 1) >= 0.8 => isset($mapping['full_name']) ? (isset($mapping['site']) ? null : 'site') : 'full_name',
                default => null,
            };
            if ($field !== null && ! isset($mapping[$field])) {
                $mapping[$field] = $i;
            }
        }

        return $mapping;
    }

    /** Dates as Y-m-d, ID numbers and phones as digits Excel did not shorten. */
    private function normaliseValues(array $rows, array $mapping): array
    {
        foreach ($rows as $r => $row) {
            if (isset($mapping['start_date'])) {
                $i = $mapping['start_date'];
                $rows[$r][$i] = self::date($row[$i]) ?? $row[$i];
            }
            if (isset($mapping['id_number'])) {
                $i = $mapping['id_number'];
                $digits = preg_replace('/\D+/', '', $row[$i]) ?? '';
                if ($digits !== '' && strlen($digits) < 9 && preg_match('/^[\d\s\-]+$/', $row[$i])) {
                    $rows[$r][$i] = str_pad($digits, 9, '0', STR_PAD_LEFT);
                }
            }
            if (isset($mapping['phone'])) {
                $i = $mapping['phone'];
                if (preg_match('/^5\d{8}$/', $row[$i])) {
                    $rows[$r][$i] = '0' . $row[$i];
                }
            }
        }

        return array_values($rows);
    }

    /** @return array<string, ?int> each distinct value → the contract type it names, or null */
    private function matchContractTypes(array $rows, ?int $column, int $workspaceId): array
    {
        if ($column === null) {
            return [];
        }
        $types = EmployeeContractType::query()->where('workspace_id', $workspaceId)->whereNull('archived_at')
            ->orderBy('position')->orderBy('id')->get(['id', 'name', 'role']);

        $out = [];
        foreach ($rows as $row) {
            $value = trim((string) ($row[$column] ?? ''));
            if ($value === '' || array_key_exists($value, $out)) {
                continue;
            }
            $needle = self::norm($value);
            $match = $types->first(fn ($t) => self::norm((string) $t->name) === $needle)
                ?? $types->first(fn ($t) => $t->role !== null && self::norm((string) $t->role) === $needle);
            $out[$value] = $match?->id;
        }

        return $out;
    }

    private static function cell(mixed $value): string
    {
        if ($value === null) {
            return '';
        }
        if (is_float($value) && floor($value) === $value && abs($value) < 1e15) {
            return (string) (int) $value;
        }
        if (is_bool($value)) {
            return $value ? '1' : '0';
        }

        return trim(preg_replace('/\s+/u', ' ', (string) $value) ?? '');
    }

    /** Lower case, no quotes or punctuation (ת"ז → תז, דוא"ל → דואל), single spaces. */
    private static function norm(string $value): string
    {
        $value = mb_strtolower(trim($value));
        $value = preg_replace('/["\'״׳`’]/u', '', $value) ?? $value;
        $value = preg_replace('/[^\p{L}\p{N}]+/u', ' ', $value) ?? $value;

        return trim($value);
    }
}
