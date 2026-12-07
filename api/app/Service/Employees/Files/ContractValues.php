<?php

namespace App\Service\Employees\Files;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeContractType;
use App\Models\Employees\EmployeeSettings;
use App\Service\Employees\CasePresenter;

/**
 * The values a contract shows for one hire (§2.16): what goes into each spot
 * on the page images, and into the labelled blanks of a text-only (DOCX)
 * contract.
 */
final class ContractValues
{
    public const KEYS = ['full_name', 'id_number', 'role', 'hourly_rate', 'start_date', 'site', 'org_name', 'today'];

    /** Labels per key, as they appear before a blank in Hebrew contracts. Order matters: specific first. */
    private const LABELS = [
        'full_name' => 'שם\s+העובד(?:\/ת|ת)?|שם\s+מלא',
        'id_number' => 'מספר\s+זהות|מס[\'׳]?\s+זהות|תעודת\s+זהות|ת\.?\s?ז\.?|ת["״]ז',
        'role' => 'תפקיד',
        'hourly_rate' => 'שכר\s+לשעה|שכר\s+שעתי|תעריף(?:\s+לשעה)?',
        'start_date' => 'תאריך\s+תחילת(?:\s+ה?עבודה|\s+ה?העסקה)?|תחילת\s+ה?עבודה|תחילת\s+ה?העסקה',
        'site' => 'מקום\s+ה?עבודה|אתר\s+ה?עבודה',
        'org_name' => 'שם\s+המעסיק|המעסיק|שם\s+הארגון',
        'today' => 'תאריך(?:\s+החתימה)?',
    ];

    /** @return array<string, string> key => printed value (only keys that have one) */
    public static function for(EmployeeCase $case, ?EmployeeContractType $type = null, ?string $orgName = null): array
    {
        $type ??= $case->contractType;
        if ($orgName === null) {
            $settings = EmployeeSettings::query()->where('workspace_id', $case->workspace_id)->first();
            $orgName = CasePresenter::orgName($case->workspace, $settings);
        }

        $values = [
            'full_name' => $case->full_name,
            'id_number' => $case->id_number,
            'role' => $case->role,
            'hourly_rate' => Formats::money($case->hourly_rate ?? $type?->hourly_rate),
            'start_date' => Formats::date($case->start_date),
            'site' => $case->site,
            'org_name' => $orgName,
            'today' => Formats::date(now()),
        ];
        foreach (is_array($case->extra) ? $case->extra : [] as $key => $value) {
            if (is_string($key) && preg_match('/^[A-Za-z0-9_\-]{1,64}$/', $key) && is_scalar($value) && (string) $value !== '') {
                $values['extra.' . $key] = mb_substr((string) $value, 0, 200);
            }
        }

        return array_filter(array_map(fn ($v) => $v === null ? null : trim((string) $v), $values), fn ($v) => $v !== null && $v !== '');
    }

    /**
     * The contract type's spots, cleaned, each with its value (empty when the
     * hire has none).
     *
     * @return list<array{key: string, label: string, page: int, x: float, y: float, w: float, h: float, value: string}>
     */
    public static function spots(EmployeeContractType $type, array $values): array
    {
        $out = [];
        foreach (is_array($type->fields) ? $type->fields : [] as $spot) {
            $spot = self::spot($spot);
            if ($spot !== null) {
                $out[] = $spot + ['value' => $values[$spot['key']] ?? ''];
            }
        }

        return $out;
    }

    /** A Spot from any input, or null: a known key, a page, fractions inside the page. */
    public static function spot(mixed $spot): ?array
    {
        if (! is_array($spot)) {
            return null;
        }
        $key = is_string($spot['key'] ?? null) ? $spot['key'] : '';
        if (! in_array($key, self::KEYS, true) && ! preg_match('/^extra\.[A-Za-z0-9_\-]{1,64}$/', $key)) {
            return null;
        }
        $fraction = fn (mixed $v) => is_numeric($v) ? max(0.0, min(1.0, round((float) $v, 5))) : null;
        [$x, $y, $w, $h] = [$fraction($spot['x'] ?? null), $fraction($spot['y'] ?? null), $fraction($spot['w'] ?? null), $fraction($spot['h'] ?? null)];
        $page = (int) ($spot['page'] ?? 0);
        if ($page < 1 || $x === null || $y === null || ! $w || ! $h) {
            return null;
        }

        return [
            'key' => $key,
            'label' => mb_substr(is_string($spot['label'] ?? null) ? trim($spot['label']) : '', 0, 80),
            'page' => $page,
            'x' => $x,
            'y' => $y,
            'w' => min($w, 1 - $x),
            'h' => min($h, 1 - $y),
        ];
    }

    /**
     * A text-only contract with the values written into its labelled blanks
     * ("שם העובד/ת: ______" becomes "שם העובד/ת: ישראל ישראלי").
     */
    public static function text(?string $text, array $values): ?string
    {
        if ($text === null || trim($text) === '') {
            return null;
        }

        foreach (self::LABELS as $key => $label) {
            if (! isset($values[$key])) {
                continue;
            }
            $value = $values[$key];
            $text = preg_replace_callback(
                '/(?<![\p{L}])(' . $label . ')(\s*[:：]?\s*)(?:_{3,}|\.{4,}|…{2,})/u',
                fn (array $m) => $m[1] . $m[2] . $value,
                $text,
                1,
            ) ?? $text;
        }

        return $text;
    }
}
