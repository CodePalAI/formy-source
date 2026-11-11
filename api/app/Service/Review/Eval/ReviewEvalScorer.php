<?php

namespace App\Service\Review\Eval;

use App\Service\Review\ReviewAssembler;

/**
 * Grades one review against a golden expectation.
 *
 * An expected finding is *found* when a produced finding is on the same
 * page with a compatible category; it is *hit* when, in addition, the boxes
 * agree (IoU above 0.05, or the produced box's centre inside the expected
 * box padded by 2% of the page). Recall counts the required findings that
 * were hit; the box rate is hits over finds. A valid document must produce
 * no blocking finding at all.
 */
final class ReviewEvalScorer
{
    /** Categories a produced finding may carry for an expected one of the key's category. */
    public const COMPATIBLE = [
        'signature' => ['signature', 'payment'],
        'missing_field' => ['missing_field', 'payment', 'unanswered', 'name_format', 'id_number', 'attachment', 'needs'],
        'unanswered' => ['unanswered', 'missing_field', 'needs', 'questionnaire', 'cross_page'],
        'questionnaire' => ['questionnaire', 'unanswered', 'attachment', 'cross_page'],
        'needs' => ['needs', 'unanswered', 'missing_field'],
        'payment' => ['payment', 'missing_field', 'unanswered'],
        'id_number' => ['id_number', 'missing_field', 'consistency'],
        'name_format' => ['name_format', 'missing_field', 'consistency'],
        'cross_page' => ['cross_page', 'unanswered', 'consistency', 'questionnaire', 'missing_field'],
        'consistency' => ['consistency', 'cross_page', 'id_number', 'name_format'],
        'attachment' => ['attachment', 'questionnaire', 'missing_field'],
        'other' => ReviewEvalScorer::ALL,
    ];

    public const ALL = ['signature', 'missing_field', 'unanswered', 'questionnaire', 'needs', 'payment', 'id_number', 'name_format', 'cross_page', 'consistency', 'attachment', 'other'];

    public static function boxHit(?array $produced, ?array $expected): bool
    {
        if ($produced === null || $expected === null) {
            return false;
        }
        if (ReviewAssembler::iou($produced, $expected) > 0.05) {
            return true;
        }
        $cx = ($produced[0] + $produced[2]) / 2;
        $cy = ($produced[1] + $produced[3]) / 2;

        return $cx >= $expected[0] - 20 && $cx <= $expected[2] + 20 && $cy >= $expected[1] - 20 && $cy <= $expected[3] + 20;
    }

    public static function compatible(string $expected, string $produced): bool
    {
        return in_array($produced, self::COMPATIBLE[$expected] ?? [$expected], true);
    }

    /**
     * @param  array<string, mixed>  $expectation  {expected_verdict, findings[], allowed_review[]}
     * @param  array<string, mixed>  $result  the pipeline's answer
     * @return array<string, mixed>
     */
    public static function score(array $expectation, array $result): array
    {
        $produced = array_values(array_filter((array) ($result['findings'] ?? []), static fn ($f) => ($f['status'] ?? 'open') === 'open'));
        $expected = (array) ($expectation['findings'] ?? []);
        // Every mark a finding puts on the pages: one finding with three places can answer three expectations.
        $marks = [];
        foreach ($produced as $i => $finding) {
            $places = [['page' => $finding['page'] ?? null, 'bbox' => $finding['bbox'] ?? null]];
            foreach ((array) ($finding['locations'] ?? []) as $location) {
                $place = ['page' => $location['page'] ?? null, 'bbox' => $location['bbox'] ?? null];
                if (! in_array($place, $places, true)) {
                    $places[] = $place;
                }
            }
            foreach ($places as $place) {
                $marks[] = $place + ['finding' => $i, 'category' => (string) $finding['category']];
            }
        }
        $usedHit = [];
        $usedFound = [];
        $rows = [];

        // Required first, so an optional expectation never takes a finding a required one needs.
        usort($expected, static fn ($a, $b) => ($b['required'] ?? false) <=> ($a['required'] ?? false));
        foreach ($expected as $exp) {
            $hit = null;
            $found = null;
            $best = null;
            foreach ($marks as $i => $finding) {
                if ((int) ($finding['page'] ?? 0) !== (int) $exp['page'] || ! self::compatible((string) $exp['category'], (string) $finding['category'])) {
                    continue;
                }
                if (! isset($usedHit[$i]) && self::boxHit($finding['bbox'] ?? null, $exp['bbox'])) {
                    // The best of the marks that hit: the same category first, then the most overlap.
                    $rank = [(string) $finding['category'] === (string) $exp['category'] ? 1 : 0, ReviewAssembler::iou($finding['bbox'], $exp['bbox'])];
                    if ($best === null || $rank > $best) {
                        $best = $rank;
                        $hit = $i;
                    }
                }
                if ($found === null && ! isset($usedFound[$i])) {
                    $found = $i;
                }
            }
            if ($hit !== null) {
                $usedHit[$hit] = true;
                $usedFound[$hit] = true;
                $found = $hit;
            } elseif ($found !== null) {
                $usedFound[$found] = true;
            }
            $rows[] = [
                'id' => $exp['id'],
                'required' => (bool) ($exp['required'] ?? false),
                'page' => (int) $exp['page'],
                'title_he' => $exp['title_he'] ?? '',
                'found' => $found !== null,
                'hit' => $hit !== null,
                'by' => $found === null ? null : ($produced[$marks[$found]['finding']]['number'] ?? null),
                'severity_ok' => $found === null ? null : (($produced[$marks[$found]['finding']]['severity'] ?? null) === ($exp['severity'] ?? null)),
                'severity' => $found === null ? null : ($produced[$marks[$found]['finding']]['severity'] ?? null),
            ];
        }

        $required = array_values(array_filter($rows, static fn ($r) => $r['required']));
        $requiredHit = count(array_filter($required, static fn ($r) => $r['hit']));
        $requiredFound = count(array_filter($required, static fn ($r) => $r['found']));
        // Hit, and at the tier it is expected at: a required finding that became a note is lost.
        $requiredTier = count(array_filter($required, static fn ($r) => $r['hit'] && $r['severity_ok']));
        $allFound = count(array_filter($rows, static fn ($r) => $r['found']));
        $allHit = count(array_filter($rows, static fn ($r) => $r['hit']));

        $blocking = array_values(array_filter($produced, static fn ($f) => $f['severity'] === 'blocking'));
        $matchedFindings = [];
        foreach (array_keys($usedFound) as $mark) {
            $matchedFindings[$marks[$mark]['finding']] = true;
        }
        $matched = count($matchedFindings);
        $unmatchedBlocking = array_values(array_filter($blocking, static function ($f) use ($produced, $matchedFindings) {
            $index = array_search($f, $produced, true);

            return ! isset($matchedFindings[$index]);
        }));

        $verdict = (string) ($result['verdict'] ?? '');
        $expectedVerdict = (string) ($expectation['expected_verdict'] ?? '');
        $verdictOk = $expectedVerdict === 'ready_or_review' ? in_array($verdict, ['ready', 'review'], true) : $verdict === $expectedVerdict;
        // A valid document may carry review points only up to what its expectation allows.
        $reviewCount = count(array_filter($produced, static fn ($f) => $f['severity'] === 'review'));

        return [
            'expected' => count($rows),
            'required' => count($required),
            'required_found' => $requiredFound,
            'required_hit' => $requiredHit,
            'required_tier_ok' => $requiredTier,
            'recall' => count($required) > 0 ? $requiredHit / count($required) : null,
            'recall_found' => count($required) > 0 ? $requiredFound / count($required) : null,
            'bbox_rate' => $allFound > 0 ? $allHit / $allFound : null,
            'produced' => count($produced),
            'produced_blocking' => count($blocking),
            'produced_review' => count(array_filter($produced, static fn ($f) => $f['severity'] === 'review')),
            'produced_note' => count(array_filter($produced, static fn ($f) => $f['severity'] === 'note')),
            'precision' => count($produced) > 0 && $expected !== [] ? $matched / count($produced) : null,
            'unmatched_blocking' => count($unmatchedBlocking),
            'review_over_allowed' => $expected === [] ? max(0, $reviewCount - count((array) ($expectation['allowed_review'] ?? []))) : 0,
            'verdict' => $verdict,
            'expected_verdict' => $expectedVerdict,
            'verdict_ok' => $verdictOk,
            'rows' => $rows,
            'unmatched_blocking_titles' => array_map(static fn ($f) => "p{$f['page']} #{$f['number']} {$f['title_he']}", $unmatchedBlocking),
        ];
    }
}
