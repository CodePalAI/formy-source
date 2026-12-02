<?php

namespace App\Service\Studio;

/**
 * The Hebrew a person reads before approving a plan — "הבנתי: …" and one
 * line per rule — written here from the plan itself, never by a model. What
 * is approved is exactly what is described, and every number in it is a
 * count the annotator made.
 */
class StudioPlanSummary
{
    /**
     * @param  array<string, mixed>  $plan  an annotated plan
     * @return array<string, mixed>
     */
    public static function render(array $plan): array
    {
        $actions = [];

        foreach ($plan['rules'] ?? [] as $index => $rule) {
            $action = self::action($rule);
            if ($action === null) {
                continue;
            }

            // A locked Arabic row's numbers are in its note: it changes nothing.
            $counts = ($rule['locked'] ?? false) ? null : self::counts($rule);
            $plan['rules'][$index]['summary_he'] = $counts === null ? $action . '.' : "{$action} — {$counts}.";

            if (($rule['enabled'] ?? false) && ! StudioPlan::arabicLocked($plan, $rule)) {
                $actions[] = $action;
            }
        }

        $lead = $actions === []
            ? self::t('none')
            : self::t('lead', ['changes' => self::join($actions)]);

        if (($plan['unsupported'] ?? []) !== []) {
            $lead .= ' ' . self::t('unsupported_note');
        }

        $plan['summary_he'] = $lead;

        return $plan;
    }

    /** What a rule does, in the infinitive ('להחליף את "א" ב"ב"'). */
    public static function action(array $rule): ?string
    {
        return match ($rule['type'] ?? null) {
            'rename_entity' => match (true) {
                ($rule['language'] ?? 'he') !== 'ar' => self::t('rename', ['find' => $rule['find'], 'replace' => $rule['replace']]),
                trim((string) $rule['replace']) === '' => self::t('arabic_found', ['find' => $rule['find']]),
                default => self::t('rename_ar', ['find' => $rule['find'], 'replace' => $rule['replace']]),
            },
            'replace_text' => count($rule['pairs']) === 1
                ? self::t('replace', ['find' => $rule['pairs'][0]['find'], 'replace' => $rule['pairs'][0]['replace']])
                : self::t('replace_many', ['pairs' => implode('; ', array_map(
                    static fn (array $pair) => StudioHebrew::quote((string) $pair['find']) . ' ← ' . StudioHebrew::quote((string) $pair['replace']),
                    $rule['pairs'],
                ))]),
            'delete_text' => self::t($rule['scope'] === 'line' ? 'delete_line' : 'delete_span', ['find' => $rule['find']]),
            'insert_text', 'insert_line' => self::t('insert', ['text' => $rule['text']]),
            'replace_logo' => self::t('logo'),
            'bump_version_label' => self::t(($rule['only_if_changed'] ?? true) ? 'bump_changed' : 'bump', ['value' => $rule['value']]),
            default => null,
        };
    }

    private static function counts(array $rule): ?string
    {
        $counts = $rule['counts'] ?? null;

        if (is_array($counts) && isset($counts['occurrences'])) {
            $occurrences = (int) $counts['occurrences'];
            $documents = (int) ($counts['documents'] ?? 0);

            return $occurrences === 0
                ? self::t('none_found')
                : self::t('counts', [
                    'occurrences' => trans_choice('studio.plan.summary.occurrences', $occurrences, ['count' => $occurrences], 'he'),
                    'documents' => trans_choice('studio.plan.summary.in_documents', $documents, ['count' => $documents], 'he'),
                ]);
        }

        $documents = $counts['documents'] ?? $rule['documents'] ?? null;

        return is_numeric($documents) ? trans_choice('studio.plan.summary.documents', (int) $documents, ['documents' => (int) $documents], 'he') : null;
    }

    /**
     * "א, ב ו־ג" — the conjunction joins the last action's verb.
     *
     * @param  list<string>  $actions
     */
    private static function join(array $actions): string
    {
        if (count($actions) === 1) {
            return $actions[0];
        }

        $last = array_pop($actions);

        return implode(', ', $actions) . ' ו' . $last;
    }

    private static function t(string $key, array $replace = []): string
    {
        return StudioHebrew::trans('studio.plan.summary.' . $key, $replace);
    }
}
