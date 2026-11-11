<?php

namespace App\Service\Employees\Files;

/**
 * Proposes a contract type from a contract file: its name, the role and the
 * hourly rate, plus the spots the browser found. Hebrew patterns first
 * ("40 ₪ לשעה", "שכר שעתי: 45 ש״ח", "תפקיד: מדריך/ה"); the model fills only
 * what the patterns missed, when AI is available. HR always reviews the
 * proposal before the type is used.
 */
class ContractReader
{
    private const MIN_RATE = 20;

    private const MAX_RATE = 999;

    private const SHEKEL = '(?:₪|ש"ח|ש״ח|ש\'\'ח|שח|ש\.ח\.?|שקלים(?:\s+חדשים)?|ש"ח\s+ברוטו|nis|ils)';

    private const SHEKEL_REVERSED = '(?:₪|ח"ש)';

    private const PER_HOUR = '(?:ברוטו\s+)?(?:לשעה|לכל\s+שעה|לכל\s+שעת\s+עבודה|לשעת\s+עבודה|בשעה|לש[\'׳]?)';

    public function __construct(private AiPageReader $ai)
    {
    }

    /**
     * @param  list<array<string, mixed>>  $spots  the browser's proposals, cleaned here
     * @return array{name: ?string, role: ?string, hourly_rate: ?float, confidence: float, spots: list<array<string, mixed>>}
     */
    public function read(?string $text, ?string $fileName, int $workspaceId, array $spots = []): array
    {
        $text = is_string($text) ? $text : '';
        $title = self::title($text);
        $proposal = [
            'name' => $title ?? self::nameFromFile($fileName),
            'role' => self::role($text),
            'hourly_rate' => self::rate($text),
        ];
        $confidence = ($title !== null ? 0.3 : ($proposal['name'] !== null ? 0.15 : 0))
            + ($proposal['role'] !== null ? 0.3 : 0)
            + ($proposal['hourly_rate'] !== null ? 0.35 : 0);

        if (($proposal['role'] === null || $proposal['hourly_rate'] === null || $title === null) && trim($text) !== '') {
            $read = $this->ai->readContract($text, $workspaceId);
            if ($read !== null) {
                $gained = 0.0;
                if ($title === null && $read['name'] !== null) {
                    $proposal['name'] = $read['name'];
                    $gained += 0.25;
                }
                if ($proposal['role'] === null && $read['role'] !== null) {
                    $proposal['role'] = $read['role'];
                    $gained += 0.25;
                }
                if ($proposal['hourly_rate'] === null && $read['hourly_rate'] !== null && $read['hourly_rate'] >= self::MIN_RATE) {
                    $proposal['hourly_rate'] = $read['hourly_rate'];
                    $gained += 0.3;
                }
                $confidence += $gained * max(0.5, $read['confidence']);
            }
        }

        $cleanSpots = [];
        foreach ($spots as $spot) {
            $clean = ContractValues::spot($spot);
            if ($clean !== null && count($cleanSpots) < 60) {
                $cleanSpots[] = $clean;
            }
        }

        return $proposal + [
            'confidence' => round(min(0.95, $confidence), 2),
            'spots' => $cleanSpots,
        ];
    }

    /** The hourly rate in shekels, from the first plausible mention. */
    public static function rate(?string $text): ?float
    {
        $text = self::normalize((string) $text);
        if ($text === '') {
            return null;
        }
        $number = '(\d{2,3}(?:[.,]\d{1,2})?)';
        $patterns = [
            // 40 ₪ לשעה · 40 ש"ח ברוטו לשעה · 40.50 שקלים לשעה
            '/' . $number . '\s*' . self::SHEKEL . '\s*' . self::PER_HOUR . '/u',
            // ₪40 לשעה · ש"ח 40 לשעה
            '/' . self::SHEKEL . '\s*' . $number . '\s*' . self::PER_HOUR . '/u',
            // שכר שעתי: 45 ₪ · שכר לשעה בסך 45 ש"ח · תעריף שעתי 45
            '/(?:שכר|תעריף|תשלום)\s*(?:שעתי|לשעה|בשעה|לשעת\s+עבודה)\s*(?:בסך|של|בגובה|יעמוד\s+על|:|-|–)?\s*(?:בסך\s+)?' . self::SHEKEL . '?\s*' . $number . '(?!\d)/u',
            // 40 לשעה (no currency)
            '/(?<![\d.,])' . $number . '\s*' . '(?:לשעה|לשעת\s+עבודה)/u',
            // Visual-order text from some PDFs: "הלשל ₪ 40"
            '/(?:העשל|הדובע\s+תעשל)\s*' . self::SHEKEL_REVERSED . '?\s*' . $number . '/u',
        ];

        foreach ($patterns as $pattern) {
            if (preg_match_all($pattern . 'i', $text, $matches)) {
                foreach ($matches[1] as $raw) {
                    $value = (float) str_replace(',', '.', $raw);
                    if ($value >= self::MIN_RATE && $value <= self::MAX_RATE) {
                        return round($value, 2);
                    }
                }
            }
        }

        return null;
    }

    /** The job title written after "תפקיד" or "בתפקיד", when it is filled in. */
    public static function role(?string $text): ?string
    {
        $text = self::normalize((string) $text);
        $patterns = [
            '/(?:^|\s)(?:ה?תפקיד|בתפקיד|לתפקיד)\s*(?::|-|–)\s*([^\n:;,.()_]{2,60})/u',
            '/(?:יועסק|תועסק|יועסק\/ת|מועסק\/ת|מועסק|תועסק\/י)\s+(?:בתפקיד|כ)\s*([^\n:;,.()_]{2,60})/u',
            '/(?:^|\s)בתפקיד\s+([^\n:;,.()_]{2,40})/u',
        ];
        foreach ($patterns as $pattern) {
            if (preg_match($pattern, $text, $m)) {
                $role = trim(preg_replace('/\s+(?:החל|מיום|בהיקף|במשרה|בשכר|תמורת|ב[-־]?\d).*$/u', '', $m[1]) ?? '');
                $role = preg_replace('/^[\s\-–"\'״]+|[\s\-–"\'״]+$/u', '', $role) ?? '';
                $words = preg_split('/\s+/u', $role) ?: [];
                if ($role !== '' && mb_strlen($role) >= 2 && count($words) <= 6 && ! preg_match('/^_+$|^\d+$/u', $role)) {
                    return mb_substr($role, 0, 120);
                }
            }
        }

        return null;
    }

    /** The contract's own title ("הסכם העסקה – מדריכי צהרונים"), if it opens with one. */
    public static function title(?string $text): ?string
    {
        $lines = preg_split('/\R/u', (string) $text) ?: [];
        foreach (array_slice($lines, 0, 12) as $line) {
            $line = trim(preg_replace('/\s+/u', ' ', $line) ?? '');
            if ($line !== '' && mb_strlen($line) <= 90 && preg_match('/(הסכם|חוזה)\s+(ה?עסקה|ה?עבודה|אישי|שירות)/u', $line)) {
                return mb_substr(preg_replace('/^[\s\-–:]+|[\s\-–:]+$/u', '', $line) ?? $line, 0, 120);
            }
        }

        return null;
    }

    /** "Contract_Afterschool-2026.pdf" -> "Contract Afterschool 2026". */
    public static function nameFromFile(?string $fileName): ?string
    {
        if ($fileName === null || trim($fileName) === '') {
            return null;
        }
        $name = pathinfo(FileIngestor::cleanName($fileName), PATHINFO_FILENAME);
        $name = trim(preg_replace('/[_\-.]+/u', ' ', $name) ?? '');
        $name = trim(preg_replace('/\s+/u', ' ', $name) ?? '');

        return $name === '' ? null : mb_substr($name, 0, 120);
    }

    private static function normalize(string $text): string
    {
        $text = strtr($text, ['״' => '"', '׳' => "'", '“' => '"', '”' => '"', '„' => '"', '’' => "'", "\u{00A0}" => ' ', "\u{200F}" => '', "\u{200E}" => '']);

        return trim(preg_replace('/[ \t]+/u', ' ', $text) ?? '');
    }
}
