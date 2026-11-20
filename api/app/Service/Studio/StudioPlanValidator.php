<?php

namespace App\Service\Studio;

/**
 * What is wrong with an annotated plan, in words a model can act on: text it
 * says to change that is not in the selection, two rules changing the same
 * text, a plan that changes nothing. Checked in code, after the counts, so
 * a plan is never accepted on the model's word.
 */
class StudioPlanValidator
{
    /**
     * @param  array<string, mixed>  $plan  an annotated plan
     * @return list<array{rule_id: ?string, find: ?string, kind: string, message: string}>
     */
    /** Whether one of a rule's exceptions is this text, or holds it. */
    private static function excepts(array $exceptions, string $text): bool
    {
        $text = StudioTextAnalyzer::canonical($text);
        foreach ($exceptions as $exception) {
            if (is_string($exception) && $exception !== '' && mb_stripos(StudioTextAnalyzer::canonical($exception), $text) !== false) {
                return true;
            }
        }

        return false;
    }

    public static function problems(array $plan): array
    {
        $problems = [];
        $finds = [];

        foreach ($plan['rules'] ?? [] as $rule) {
            if (! ($rule['enabled'] ?? false)) {
                continue;
            }

            foreach (self::findsOf($rule) as [$find, $occurrences]) {
                if ($occurrences === 0) {
                    $problems[] = [
                        'rule_id' => $rule['id'],
                        'find' => $find,
                        'kind' => 'not_found',
                        'message' => "rule {$rule['id']}: \"{$find}\" does not appear in the selected documents; use only text from the concordance, exactly as written there",
                    ];
                }

                foreach ($finds as [$otherRule, $otherFind, $otherExceptions]) {
                    if ($otherRule === $rule['id']) {
                        continue;
                    }
                    // Not an overlap when the rule with the shorter text leaves
                    // the longer one alone: "בכתב ברור" deleted everywhere
                    // except in the list "מחיקות, בכתב ברור," another rule fixes.
                    if (mb_stripos($otherFind, $find) !== false && self::excepts((array) ($rule['exceptions'] ?? []), $otherFind)) {
                        continue;
                    }
                    if (mb_stripos($find, $otherFind) !== false && self::excepts($otherExceptions, $find)) {
                        continue;
                    }
                    if (mb_stripos($find, $otherFind) !== false || mb_stripos($otherFind, $find) !== false) {
                        $problems[] = [
                            'rule_id' => $rule['id'],
                            'find' => $find,
                            'kind' => 'overlap',
                            'message' => "rules {$otherRule} and {$rule['id']} both change \"" . (mb_strlen($find) <= mb_strlen($otherFind) ? $find : $otherFind) . '"; keep one rule for that text',
                        ];
                    }
                }

                $finds[] = [$rule['id'], $find, (array) ($rule['exceptions'] ?? [])];
            }
        }

        if (! StudioPlan::hasEnabledRules($plan) && ($plan['unsupported'] ?? []) === []) {
            $problems[] = ['rule_id' => null, 'find' => null, 'kind' => 'empty', 'message' => 'the plan has no rule; make at least one, or list what cannot be done under unsupported'];
        }

        return $problems;
    }

    /**
     * Take out what failed for good: rules for text that is not there go to
     * `unsupported` with the honest reason, and the later of two overlapping
     * rules is turned off.
     *
     * @param  array<string, mixed>  $plan
     * @param  list<array{rule_id: ?string, find: ?string, kind: string, message: string}>  $problems
     * @return array<string, mixed>
     */
    public static function settle(array $plan, array $problems): array
    {
        foreach ($problems as $problem) {
            foreach ($plan['rules'] as $index => $rule) {
                if ($rule['id'] !== $problem['rule_id']) {
                    continue;
                }

                if ($problem['kind'] === 'not_found') {
                    $plan['unsupported'][] = [
                        'text_he' => (string) $problem['find'],
                        'reason_he' => StudioHebrew::trans('studio.plan.not_found', ['find' => $problem['find']]),
                        'alternative_he' => null,
                    ];
                    if ($rule['type'] === 'replace_text') {
                        $plan['rules'][$index]['pairs'] = array_values(array_filter($rule['pairs'], static fn (array $pair) => $pair['find'] !== $problem['find']));
                        if ($plan['rules'][$index]['pairs'] !== []) {
                            continue;
                        }
                    }
                    unset($plan['rules'][$index]);
                } elseif ($problem['kind'] === 'overlap') {
                    $plan['rules'][$index]['enabled'] = false;
                    $plan['rules'][$index]['note_he'] = trans('studio.plan.overlap', [], 'he');
                }
            }
        }

        $plan['rules'] = array_values($plan['rules']);

        return $plan;
    }

    /**
     * @return list<array{0: string, 1: int}>
     */
    private static function findsOf(array $rule): array
    {
        return match ($rule['type']) {
            'replace_text' => array_map(static fn (array $pair) => [$pair['find'], (int) ($pair['counts']['occurrences'] ?? 0)], $rule['pairs']),
            'delete_text' => [[$rule['find'], (int) ($rule['counts']['occurrences'] ?? 0)]],
            'rename_entity' => ($rule['language'] ?? 'he') === 'he' ? [[$rule['find'], (int) ($rule['counts']['occurrences'] ?? 0)]] : [],
            default => [],
        };
    }
}
