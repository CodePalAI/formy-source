<?php

namespace App\Service\Review;

/**
 * The words staff and agents read: the verdict sentence, the two-to-three
 * sentence summary, and the message to the agent.
 *
 * Written from the findings by code, not by a model: every sentence is
 * something the findings say, nothing is invented, and nothing in it can
 * carry an ID or a card number (the findings never hold either).
 */
final class ReviewSummarizer
{
    private const THEMES = [
        'signature' => 'חתימות חסרות',
        'missing_field' => 'שדות חובה ריקים',
        'unanswered' => 'שאלות שלא נענו',
        'questionnaire' => 'שאלונים שלא צורפו',
        'needs' => 'אישורי התאמת צרכים',
        'payment' => 'פרטי תשלום',
        'id_number' => 'מספרי זהות',
        'name_format' => 'שמות בשדות הלא נכונים',
        'cross_page' => 'אי-התאמה בין עמודים',
        'consistency' => 'פרטים סותרים',
        'attachment' => 'מסמכים שחסר לצרף',
        'other' => 'נקודות נוספות',
    ];

    /** The verdict as a sentence, the way the strip and the queue show it. Notes never change it. */
    public static function verdictSentence(string $verdict, int $blocking, int $review, int $notes = 0): string
    {
        return match ($verdict) {
            'blocked' => $blocking === 1 ? 'לא להגשה — דבר אחד לתקן' : "לא להגשה — {$blocking} דברים לתקן",
            'review' => $review === 1 ? 'לבדיקה לפני הגשה — נקודה אחת' : "לבדיקה לפני הגשה — {$review} נקודות",
            default => match (true) {
                $notes === 1 => 'מוכן להגשה · הערה אחת',
                $notes > 1 => "מוכן להגשה · {$notes} הערות",
                default => 'מוכן להגשה',
            },
        };
    }

    /**
     * @param  list<array<string, mixed>>  $findings  open findings
     * @param  array<string, mixed>  $form
     * @param  list<array<string, mixed>>  $people
     */
    public static function summary(string $verdict, array $findings, int $passed, array $form, array $people, bool $partial = false): string
    {
        [$blocking, $review, $notes] = self::split($findings);
        $proposal = self::proposal($form, $people);

        $sentences = [];
        if ($verdict === 'blocked') {
            $sentences[] = sprintf(
                'ה%s לא מוכנה להגשה: %s%s.',
                $proposal,
                self::many(count($blocking), 'ליקוי חוסם אחד', 'ליקויים חוסמים'),
                $review === [] ? '' : ' ועוד ' . self::many(count($review), 'נקודה אחת לבדיקה', 'נקודות לבדיקה')
            );
            $sentences[] = 'העיקר: ' . self::themes($blocking) . '.';
        } elseif ($verdict === 'review') {
            $sentences[] = sprintf(
                'ב%s לא נמצאו ליקויים חוסמים, אבל יש %s לפני ההגשה.',
                $proposal,
                self::many(count($review), 'נקודה אחת לבדיקה', 'נקודות לבדיקה')
            );
            $sentences[] = 'לבדוק: ' . self::themes($review) . '.';
        } else {
            $sentences[] = sprintf('ה%s נראית מוכנה להגשה: לא נמצאו ליקויים.', $proposal);
        }
        if ($notes !== []) {
            $sentences[] = count($notes) === 1 ? 'יש הערה אחת, שאינה מעכבת את ההגשה.' : 'יש ' . count($notes) . ' הערות, שאינן מעכבות את ההגשה.';
        }
        if ($passed > 0) {
            $sentences[] = self::many($passed, 'בדיקה אחת עברה', 'בדיקות עברו') . '.';
        }
        if ($partial) {
            $sentences[] = 'חלק מהבדיקה לא הושלם — ראו את ההערה בראש הרשימה.';
        }

        return implode(' ', $sentences);
    }

    /**
     * The message for the agent: what to fix, page by page, in the order
     * the pages run. Names only — never an ID or a card number.
     *
     * @param  list<array<string, mixed>>  $findings  open findings, numbered
     * @param  array<string, mixed>  $form
     * @param  list<array<string, mixed>>  $people
     * @param  array<string, mixed>  $agent
     */
    public static function agentMessage(array $findings, array $form, array $people, array $agent): string
    {
        // Notes stay with the office: the message asks only for what must change or be confirmed.
        [$blocking, $review] = self::split($findings);
        $name = trim((string) ($agent['name'] ?? ''));
        $greeting = $name !== '' ? 'שלום ' . explode(' ', $name)[0] . ',' : 'שלום,';
        $proposal = self::proposal($form, $people);

        if ($blocking === [] && $review === []) {
            return "{$greeting}\nה{$proposal} נבדקה ונמצאה מוכנה להגשה. תודה!";
        }

        $lines = [$greeting];
        if ($blocking !== []) {
            $lines[] = sprintf(
                'ב%s %s לפני שנוכל להגיש:',
                $proposal,
                count($blocking) === 1 ? 'יש דבר אחד שצריך להשלים' : 'יש ' . count($blocking) . ' דברים שצריך להשלים'
            );
            array_push($lines, ...self::byPage($blocking));
        }
        if ($review !== []) {
            $lines[] = '';
            $lines[] = $blocking === [] ? sprintf('ב%s יש כמה דברים לבדוק לפני ההגשה:', $proposal) : 'ועוד לבדיקה:';
            array_push($lines, ...self::byPage($review));
        }
        $lines[] = '';
        $lines[] = 'תודה!';

        return implode("\n", $lines);
    }

    /** @return array{0: list<array<string, mixed>>, 1: list<array<string, mixed>>, 2: list<array<string, mixed>>} */
    private static function split(array $findings): array
    {
        return [
            array_values(array_filter($findings, static fn ($f) => ($f['severity'] ?? '') === 'blocking')),
            array_values(array_filter($findings, static fn ($f) => ($f['severity'] ?? '') === 'review')),
            array_values(array_filter($findings, static fn ($f) => ($f['severity'] ?? '') === 'note')),
        ];
    }

    /** @param list<array<string, mixed>> $findings */
    private static function byPage(array $findings): array
    {
        $lines = [];
        $page = false;
        foreach ($findings as $finding) {
            if ($finding['page'] !== $page) {
                $page = $finding['page'];
                $lines[] = '';
                $lines[] = $page ? "עמ' {$page}:" : 'כללי:';
            }
            $title = rtrim(trim((string) $finding['title_he']), '.');
            $fix = rtrim(trim((string) ($finding['fix_he'] ?? '')), '.');
            $lines[] = '• ' . $title . ($fix !== '' ? ' — ' . $fix : '');
        }

        return $lines;
    }

    /**
     * "הצעה לביטוח בריאות של מנורה מבטחים עבור ישראל ישראלי", without its
     * article, so a caller writes "ה…" or "ב…" in front of it.
     */
    private static function proposal(array $form, array $people): string
    {
        $product = trim((string) ($form['product_he'] ?? ''));
        $product = trim((string) preg_replace('/^(?:ה?הצעה\s+)?(?:ל(?=ביטוח))?/u', '', $product));
        $carrier = trim((string) ($form['carrier_he'] ?? ''));
        $label = 'הצעה' . ($product !== '' ? ' ל' . $product : '') . ($carrier !== '' ? ' של ' . $carrier : '');
        foreach ($people as $person) {
            if (in_array($person['role'] ?? null, ['primary', 'policyholder'], true) && trim((string) ($person['name'] ?? '')) !== '') {
                return $label . ' עבור ' . trim((string) $person['name']);
            }
        }

        return $label;
    }

    /** The kinds of problem, most frequent first: "חתימות חסרות (2), שדות חובה ריקים". */
    private static function themes(array $findings): string
    {
        $counts = [];
        foreach ($findings as $finding) {
            $label = self::THEMES[$finding['category'] ?? 'other'] ?? self::THEMES['other'];
            $counts[$label] = ($counts[$label] ?? 0) + 1;
        }
        arsort($counts);
        $parts = [];
        foreach (array_slice($counts, 0, 4, true) as $label => $count) {
            $parts[] = $count > 1 ? "{$label} ({$count})" : $label;
        }

        return implode(', ', $parts);
    }

    private static function many(int $n, string $one, string $many): string
    {
        return $n === 1 ? $one : "{$n} {$many}";
    }
}
