<?php

namespace App\Service\Review;

use Carbon\CarbonImmutable;

/**
 * The people of a proposal, gathered from every page the readers saw.
 *
 * Roles arrive as printed ("מועמד ראשי", "ילד 2", "בעל הפוליסה/המועמד
 * הראשי") and are normalised to primary | second | child (with its number)
 * | policyholder | payer | other, so the same person read on three pages is
 * one person here. ID numbers stay in memory only: what is stored is a
 * masked form, the validation result and a keyed hash for search.
 */
final class ReviewPeople
{
    private const ORDINALS = ['ראשון' => 1, 'ראשונה' => 1, 'שני' => 2, 'שנייה' => 2, 'שניה' => 2, 'שלישי' => 3, 'שלישית' => 3, 'רביעי' => 4, 'רביעית' => 4, 'חמישי' => 5];

    /** @return array{role: string, index: int} */
    public static function role(?string $printed): array
    {
        $text = trim((string) $printed);
        if ($text === '') {
            return ['role' => 'other', 'index' => 0];
        }
        if (preg_match('/ילד|ילדה|קטין|בן\/בת/u', $text)) {
            if (preg_match('/(\d+)/', $text, $m)) {
                return ['role' => 'child', 'index' => (int) $m[1]];
            }
            foreach (self::ORDINALS as $word => $number) {
                if (mb_strpos($text, $word) !== false) {
                    return ['role' => 'child', 'index' => $number];
                }
            }

            return ['role' => 'child', 'index' => 1];
        }
        if (preg_match('/ראשי|ראשון|ראשונה|מועמד\s*1\b|מבוטח\s*1\b|מועמד\s*מס[\'׳]?\s*1/u', $text)) {
            return ['role' => 'primary', 'index' => 1];
        }
        if (preg_match('/שני|שנייה|שניה|מועמד\s*2\b|מבוטח\s*2\b|בן\/בת זוג|בן זוג|בת זוג/u', $text)) {
            return ['role' => 'second', 'index' => 2];
        }
        if (preg_match('/בעל(?:ת)?\s*ה?פוליסה|מבקש/u', $text)) {
            return ['role' => 'policyholder', 'index' => 0];
        }
        if (preg_match('/משלם|בעל(?:ת)?\s*ה?כרטיס|בעל(?:ת)?\s*ה?חשבון/u', $text)) {
            return ['role' => 'payer', 'index' => 0];
        }
        if (preg_match('/סוכן/u', $text)) {
            return ['role' => 'agent', 'index' => 0];
        }

        return ['role' => 'other', 'index' => 0];
    }

    public static function key(string $role, int $index): string
    {
        return $role === 'child' ? "child{$index}" : $role;
    }

    public static function roleHe(string $role, int $index): string
    {
        return match ($role) {
            'primary' => 'מועמד ראשי',
            'second' => 'מועמד שני',
            'child' => "ילד {$index}",
            'policyholder' => 'בעל הפוליסה',
            'payer' => 'משלם',
            default => 'אחר',
        };
    }

    /**
     * Everyone the readers listed, merged by role; the first non-empty value
     * of each field wins, in page order.
     *
     * @param  array<int, list<array<string, mixed>>>  $byPage  page => reader people
     * @return array<string, array<string, mixed>>  key => person
     */
    public static function merge(array $byPage): array
    {
        ksort($byPage);
        $people = [];
        foreach ($byPage as $page => $list) {
            foreach ($list as $person) {
                ['role' => $role, 'index' => $index] = self::role($person['role'] ?? null);
                if ($role === 'agent') {
                    continue;
                }
                $first = self::clean($person['first_name'] ?? null);
                $last = self::clean($person['last_name'] ?? null);
                $id = self::clean($person['id_number'] ?? null);
                $birth = self::clean($person['birth_date'] ?? null);
                $mobile = self::clean($person['mobile'] ?? null);
                if ($first === null && $last === null && $id === null && $birth === null) {
                    continue;
                }
                $key = $role === 'other' ? 'other:' . ($first ?? '') . ($last ?? '') : self::key($role, $index);
                $current = $people[$key] ?? [
                    'role' => $role, 'index' => $index, 'printed_role' => (string) ($person['role'] ?? ''),
                    'first_name' => null, 'last_name' => null, 'id_number' => null, 'birth_date' => null, 'mobile' => null,
                    'pages' => [],
                ];
                // A name is taken as the pair one reading gave: a first name from one
                // page and a family name from another build a name nobody wrote. A
                // reading with both replaces one that had only half.
                $hasPair = $first !== null && $last !== null;
                $hadNone = $current['first_name'] === null && $current['last_name'] === null;
                $hadPair = $current['first_name'] !== null && $current['last_name'] !== null;
                if ($hadNone || ($hasPair && ! $hadPair)) {
                    $current['first_name'] = $first;
                    $current['last_name'] = $last;
                }
                $current['id_number'] ??= $id;
                $current['birth_date'] ??= $birth;
                $current['mobile'] ??= $mobile;
                $current['pages'][] = (int) $page;
                $current['ids_seen'][] = $id;
                $people[$key] = $current;
            }
        }

        return $people;
    }

    /**
     * The full name a person is shown by: first name, then family name. A
     * whole name written into one field (a common slip) is shown once.
     */
    public static function name(array $person): string
    {
        $first = trim((string) ($person['first_name'] ?? ''));
        $last = trim((string) ($person['last_name'] ?? ''));
        if ($first !== '' && $last !== '') {
            if (in_array($first, preg_split('/\s+/u', $last) ?: [], true)) {
                return $last;
            }
            if (in_array($last, preg_split('/\s+/u', $first) ?: [], true)) {
                return $first;
            }
        }

        return trim($first . ' ' . $last);
    }

    /**
     * The facts code can establish about each person, handed to the
     * reasoner as "validated values" and kept (masked) with the document.
     *
     * @param  array<string, array<string, mixed>>  $people
     * @return array<string, array<string, mixed>>
     */
    public static function validate(array $people, ?CarbonImmutable $signedOn): array
    {
        $out = [];
        foreach ($people as $key => $person) {
            $id = ReviewValidators::israeliId($person['id_number'] ?? null);
            $birth = ReviewValidators::parseDate($person['birth_date'] ?? null);
            $age = ReviewValidators::ageAt($birth, $signedOn ?? CarbonImmutable::now());
            $distinctIds = array_values(array_unique(array_filter(array_map(
                static fn ($raw) => preg_replace('/\D+/', '', (string) $raw) ?: null,
                (array) ($person['ids_seen'] ?? []),
            ))));
            $out[$key] = [
                'key' => $key,
                'role' => $person['role'],
                'index' => $person['index'],
                'role_he' => self::roleHe($person['role'], (int) $person['index']),
                'printed_role' => $person['printed_role'] ?? '',
                'name' => self::name($person),
                'id_status' => $id['status'],
                'id_digits' => strlen($id['digits']),
                'id_masked' => ReviewValidators::maskId($person['id_number'] ?? null),
                'id_hash' => ReviewValidators::idHash($person['id_number'] ?? null),
                'ids_differ' => count($distinctIds) > 1,
                'birth_date' => $birth?->toDateString(),
                'birth_date_raw_present' => ($person['birth_date'] ?? null) !== null,
                'age' => $age,
                'adult' => $age === null ? null : $age >= 18,
                'mobile_status' => ReviewValidators::mobile($person['mobile'] ?? null),
            ];
        }

        return $out;
    }

    /**
     * The day the proposal was signed: the date most signed signature spots
     * carry. Null when no signature fact has a date.
     *
     * @param  list<array<string, mixed>>  $facts
     */
    public static function signingDate(array $facts): ?CarbonImmutable
    {
        $counts = [];
        foreach ($facts as $fact) {
            if (($fact['kind'] ?? null) !== 'signature' || ($fact['state'] ?? null) !== 'signed') {
                continue;
            }
            if (preg_match_all('/\d{1,2}\s*[\/.\-]\s*\d{1,2}\s*[\/.\-]\s*\d{2,4}/', (string) ($fact['t'] ?? ''), $m)) {
                foreach ($m[0] as $raw) {
                    $date = ReviewValidators::parseDate($raw);
                    if ($date !== null && $date->year >= 2000 && $date->lessThanOrEqualTo(now()->addYears(2))) {
                        $counts[$date->toDateString()] = ($counts[$date->toDateString()] ?? 0) + 1;
                    }
                }
            }
        }
        if ($counts === []) {
            return null;
        }
        // The date most signatures carry; the latest among equals.
        uksort($counts, static fn (string $a, string $b) => [$counts[$b], $b] <=> [$counts[$a], $a]);

        return CarbonImmutable::parse(array_key_first($counts));
    }

    private static function clean(mixed $value): ?string
    {
        $text = trim((string) ($value ?? ''));

        return $text === '' || in_array($text, ['-', '—', 'null', 'ריק'], true) ? null : $text;
    }
}
