<?php

namespace App\Service\Studio;

use Illuminate\Support\Str;

/**
 * The plan: what a request compiles into, what people edit, and what the
 * engine executes.
 *
 * Code decides everything a model is not trusted with. The model proposes
 * rules; this class drops anything outside the five rule types, fills the
 * defaults, protects legal phrases, keeps Arabic rules off, and — the rule
 * that matters most — sets every rename's ambiguous replacement to the
 * rule's own `replace`, so no replacement text ever comes from a model.
 *
 * The plan hash covers the executable projection only (enabled rules and the
 * fields the engine reads). Counts and Hebrew summaries can be refreshed
 * without invalidating an approval; anything that changes an output cannot.
 */
class StudioPlan
{
    public const TYPES = ['rename_entity', 'replace_text', 'delete_text', 'insert_text', 'replace_logo', 'insert_line', 'bump_version_label', 'unsupported'];

    /** Rules that change text the person named, matched as the engine will match them. */
    public const TEXT_TYPES = ['replace_text', 'delete_text'];

    /** How a generic text rule matches: as written, after a Hebrew prefix, or a definite name phrase. */
    public const TEXT_MORPHOLOGIES = ['none', 'he_prefixes', 'he_definite_np'];

    public const DELETE_SCOPES = ['span', 'line'];

    public const PLACEMENTS = ['above_footer_code', 'below_header', 'end_of_document'];

    private const MAX_PAIRS = 10;

    public const LEGAL_POLICIES = ['review', 'keep', 'replace'];

    public const AMBIGUOUS_DECISIONS = ['ai', 'replace', 'keep'];

    public const LEGAL_QUESTION_ID = 'legal_contexts';

    private const MAX_RULES = 12;

    private const MAX_LIST = 30;

    /**
     * Turn a model's answer into a plan the rest of the system can trust.
     *
     * @param  array<string, mixed>  $llm
     * @return array<string, mixed>
     */
    public static function fromModel(array $llm): array
    {
        $rules = [];
        $ids = [];

        foreach (array_slice((array) ($llm['rules'] ?? []), 0, self::MAX_RULES) as $index => $rule) {
            if (! is_array($rule)) {
                continue;
            }

            $rule = self::normalizeRule($rule, $index);
            if ($rule === null) {
                continue;
            }

            // Ids are the handle edits refer to; make them unique and stable.
            $id = $rule['id'];
            $suffix = count($rules) + 1;
            while (isset($ids[$id])) {
                $id = 'r' . $suffix++;
            }
            $ids[$id] = true;
            $rule['id'] = $id;

            $rules[] = $rule;
        }

        $questions = [];
        foreach (array_slice(array_values(array_filter((array) ($llm['questions_he'] ?? []), 'is_string')), 0, 3) as $index => $text) {
            $text = self::text($text, 300);
            if ($text !== null) {
                $questions[] = [
                    'id' => 'q' . ($index + 1),
                    'kind' => 'text',
                    'text_he' => $text,
                    'options' => [],
                    'default' => null,
                    'answer' => null,
                    'blocking' => false,
                    'rule_ids' => [],
                ];
            }
        }

        $unsupported = [];
        // What a removal leaves in the forms' Arabic decides their grades: never cut off by the six said.
        $parts = array_filter((array) ($llm['unsupported'] ?? []), 'is_array');
        $left = array_filter($parts, static fn (array $part) => is_array($part['arabic_left'] ?? null));
        foreach ([...array_slice(array_diff_key($parts, $left), 0, 6), ...array_slice($left, 0, 4)] as $part) {
            $text = self::text($part['text_he'] ?? null, 300);
            if ($text !== null) {
                $unsupported[] = [
                    'text_he' => $text,
                    'reason_he' => self::text($part['reason_he'] ?? null, 500) ?? trans('studio.plan.unsupported', [], 'he'),
                    'alternative_he' => self::text($part['alternative_he'] ?? null, 300),
                ] + (is_array($part['document_ids'] ?? null)
                    // The forms it is about, where code found them, to review.
                    ? ['document_ids' => array_values(array_slice(array_filter($part['document_ids'], 'is_string'), 0, (int) config('studio.runs.max_documents', 2000)))]
                    : []) + (is_array($part['arabic_left'] ?? null)
                    // What a removal takes out of the Hebrew and the forms still say in Arabic, for each form's grade.
                    ? ['arabic_left' => [
                        'items' => array_values(array_slice(array_filter((array) ($part['arabic_left']['items'] ?? []), static fn ($item) => is_string($item) && $item !== '' && mb_strlen($item) <= 200), 0, 10)),
                        'phrases' => array_values(array_slice(array_filter((array) ($part['arabic_left']['phrases'] ?? []), static fn ($phrase) => is_string($phrase) && StudioArabic::isArabic($phrase) && mb_strlen($phrase) <= 200), 0, 10)),
                    ]]
                    : []);
            }
        }
        // A model that still answers an impossible part as a rule: it is the
        // same thing, said in the old way.
        foreach ($rules as $index => $rule) {
            if ($rule['type'] === 'unsupported') {
                $unsupported[] = ['text_he' => $rule['summary_he'] !== '' ? $rule['summary_he'] : $rule['note_he'], 'reason_he' => $rule['note_he'], 'alternative_he' => null];
                unset($rules[$index]);
            }
            if (($rule['unsupported'] ?? null) !== null) {
                $unsupported[] = $rule['unsupported'];
                unset($rules[$index]['unsupported']);
            }
        }

        // An engine without the generic rules cannot delete yet: said, not sent.
        if (! config('studio.engine.generic_rules', true)) {
            foreach ($rules as $index => $rule) {
                if ($rule['type'] === 'delete_text') {
                    $unsupported[] = ['text_he' => $rule['find'], 'reason_he' => trans('studio.plan.delete_soon', [], 'he'), 'alternative_he' => null];
                    unset($rules[$index]);
                }
            }
        }

        $plan = [
            'summary_he' => self::text($llm['summary_he'] ?? null, 600) ?? '',
            'rules' => array_values($rules),
            'questions' => $questions,
            'unsupported' => $unsupported,
        ];

        return self::withLegalQuestion($plan);
    }

    /**
     * @return array<string, mixed>|null
     */
    private static function normalizeRule(array $rule, int $index): ?array
    {
        $type = in_array($rule['type'] ?? null, self::TYPES, true) ? $rule['type'] : null;
        if ($type === null) {
            return null;
        }

        $id = is_string($rule['id'] ?? null) && preg_match('/^[a-z0-9_]{1,16}$/i', $rule['id']) ? $rule['id'] : 'r' . ($index + 1);
        $base = [
            'id' => $id,
            'type' => $type,
            'enabled' => (bool) ($rule['enabled'] ?? true),
            'summary_he' => self::text($rule['summary_he'] ?? null, 300) ?? '',
        ];

        switch ($type) {
            case 'rename_entity':
                $find = self::text($rule['find'] ?? null, 200);
                $language = $find !== null && (StudioTextAnalyzer::hasArabic($find) || ($rule['language'] ?? null) === 'ar') ? 'ar' : 'he';
                // An Arabic row may have no replacement yet: it counts, and the person writes one.
                $replace = self::text($rule['replace'] ?? null, 200) ?? ($language === 'ar' ? '' : null);
                if ($find === null || $replace === null || $find === $replace) {
                    return null;
                }

                $morphology = match (true) {
                    // Arabic is matched as the engine matches it, with its proclitics.
                    $language === 'ar' => StudioArabic::MORPHOLOGY,
                    in_array($rule['morphology'] ?? null, StudioMorphology::MORPHOLOGIES, true) => $rule['morphology'],
                    default => StudioMorphology::DEFINITE,
                };

                // The statutory phrases a rename keeps are added where the
                // library is read (StudioPlanAnnotator, StudioProtectedNames).
                $exceptions = self::strings($rule['exceptions'] ?? []);

                $ambiguous = [];
                foreach (array_slice((array) ($rule['ambiguous'] ?? []), 0, 10) as $pattern) {
                    $text = is_array($pattern) ? self::text($pattern['pattern'] ?? null, 120) : self::text($pattern, 120);
                    if ($text === null || $text === $find) {
                        continue;
                    }
                    $ambiguous[] = [
                        'pattern' => $text,
                        'morphology' => is_array($pattern) && in_array($pattern['morphology'] ?? null, StudioMorphology::MORPHOLOGIES, true)
                            ? $pattern['morphology']
                            : (StudioMorphology::splitArticle($text)[0] ? StudioMorphology::DEFINITE : StudioMorphology::BARE),
                        // Never the model's text: the rule's own replacement,
                        // inflected by the engine.
                        'proposed_replace' => $replace,
                        'note_he' => is_array($pattern) ? (self::text($pattern['note_he'] ?? null, 300) ?? '') : '',
                        // A short reference ("המוסד") often has no room for the longer
                        // name: off until a person turns it on.
                        'decision' => 'keep',
                    ];
                }

                $renamed = $base + [
                    'language' => $language,
                    'find' => $find,
                    'replace' => $replace,
                    'morphology' => $morphology,
                    'extra_variants' => array_values(array_filter(self::strings($rule['extra_variants'] ?? []), static fn (string $variant) => $variant !== $find)),
                    'exceptions' => $exceptions,
                    'ambiguous' => $ambiguous,
                    'legal_contexts' => in_array($rule['legal_contexts'] ?? null, self::LEGAL_POLICIES, true) ? $rule['legal_contexts'] : 'review',
                ];

                if ($language === 'ar') {
                    // An Arabic rename the model wrote runs only when someone turns it on
                    // (and the engine writes Arabic); what it says is the annotator's.
                    $renamed['enabled'] = false;
                }

                if ($renamed['summary_he'] === '') {
                    $renamed['summary_he'] = trans('studio.plan.rule_rename', ['find' => $find, 'replace' => $replace], 'he');
                }

                return $renamed;

            case 'replace_text':
                $pairs = [];
                $rawPairs = (array) ($rule['pairs'] ?? []);
                if ($rawPairs === [] && isset($rule['find'], $rule['replace'])) {
                    $rawPairs = [['find' => $rule['find'], 'replace' => $rule['replace']]];
                }
                foreach (array_slice($rawPairs, 0, self::MAX_PAIRS) as $pair) {
                    $find = is_array($pair) ? self::text($pair['find'] ?? null, 200) : null;
                    $replace = is_array($pair) && is_string($pair['replace'] ?? null) ? (self::text($pair['replace'], 200) ?? '') : null;
                    if ($find === null || $replace === null || $find === $replace) {
                        continue;
                    }
                    $pairs[$find] = ['find' => $find, 'replace' => $replace];
                }
                if ($pairs === []) {
                    return null;
                }
                $pairs = array_values($pairs);

                return $base + [
                    'pairs' => $pairs,
                    'morphology' => self::textMorphology($rule['morphology'] ?? null, $pairs[0]['find']),
                    'whole_word' => ($rule['whole_word'] ?? true) !== false,
                    'digits_flexible' => (bool) ($rule['digits_flexible'] ?? self::looksLikeNumber($pairs[0]['find'])),
                    'exceptions' => self::strings($rule['exceptions'] ?? []),
                ];

            case 'delete_text':
                $find = self::text($rule['find'] ?? null, 200);
                if ($find === null) {
                    return null;
                }

                return $base + [
                    'find' => $find,
                    'scope' => in_array($rule['scope'] ?? null, self::DELETE_SCOPES, true) ? $rule['scope'] : 'span',
                    'morphology' => self::textMorphology($rule['morphology'] ?? null, $find),
                    'whole_word' => ($rule['whole_word'] ?? true) !== false,
                    'digits_flexible' => (bool) ($rule['digits_flexible'] ?? self::looksLikeNumber($find)),
                    'exceptions' => self::strings($rule['exceptions'] ?? []),
                ];

            case 'insert_text':
                $text = self::text($rule['text'] ?? null, 300);
                if ($text === null) {
                    return null;
                }

                $inserted = $base + [
                    'text' => $text,
                    'placement' => 'footer',
                    'skip_if_present' => self::text($rule['skip_if_present'] ?? null, 80),
                ];
                if (! in_array($rule['placement'] ?? 'footer', ['footer', 'above_footer_code', 'end_of_document', null], true)) {
                    // Anchored to other text: not yet. Said once, under the plan.
                    $inserted['unsupported'] = [
                        'text_he' => $text,
                        'reason_he' => trans('studio.plan.anchored_insert', [], 'he'),
                        'alternative_he' => trans('studio.plan.anchored_insert_alternative', [], 'he'),
                    ];
                }

                return $inserted;

            case 'replace_logo':
                return $base + [
                    'asset' => self::text($rule['asset'] ?? null, 120) ?? 'studio_asset:new_logo',
                    'match' => self::text($rule['match'] ?? null, 60) ?? 'header_logo',
                    'summary_he' => $base['summary_he'] !== '' ? $base['summary_he'] : trans('studio.plan.rule_logo', [], 'he'),
                ];

            case 'insert_line':
                $text = self::text($rule['text'] ?? null, 300);
                if ($text === null) {
                    return null;
                }

                return array_merge($base, [
                    'text' => $text,
                    'placement' => in_array($rule['placement'] ?? null, self::PLACEMENTS, true) ? $rule['placement'] : 'above_footer_code',
                    'style' => self::text($rule['style'] ?? null, 40) ?? 'match_neighbor',
                    'skip_if_present' => self::text($rule['skip_if_present'] ?? null, 80),
                    'summary_he' => $base['summary_he'] !== '' ? $base['summary_he'] : trans('studio.plan.rule_insert', ['text' => $text], 'he'),
                ]);

            case 'bump_version_label':
                $value = self::versionLabel($rule['value'] ?? null) ?? now()->format('m.Y');

                return array_merge($base, [
                    'value' => $value,
                    'only_if_changed' => (bool) ($rule['only_if_changed'] ?? true),
                    'summary_he' => $base['summary_he'] !== '' ? $base['summary_he'] : trans('studio.plan.rule_bump', ['value' => $value], 'he'),
                ]);

            default:
                return array_merge($base, [
                    'enabled' => false,
                    'note_he' => self::text($rule['note_he'] ?? null, 300) ?? trans('studio.plan.unsupported', [], 'he'),
                ]);
        }
    }

    /**
     * The one question every rename of the organisation's name asks: the
     * statutory name did not change, so legal instruments may need to keep it.
     *
     * @param  array<string, mixed>  $plan
     * @return array<string, mixed>
     */
    public static function withLegalQuestion(array $plan): array
    {
        if (! StudioLegalQuestion::asked()) {
            return self::withoutLegalQuestion($plan);
        }

        $ruleIds = [];
        $name = null;

        foreach ($plan['rules'] ?? [] as $rule) {
            if (($rule['type'] ?? null) === 'rename_entity' && ($rule['language'] ?? 'he') === 'he') {
                $ruleIds[] = $rule['id'];
                $name ??= $rule['find'];
            }
        }

        $questions = array_values(array_filter(
            (array) ($plan['questions'] ?? []),
            static fn (array $question) => ($question['id'] ?? null) !== self::LEGAL_QUESTION_ID,
        ));
        $existing = collect((array) ($plan['questions'] ?? []))->firstWhere('id', self::LEGAL_QUESTION_ID);

        if ($ruleIds !== []) {
            array_unshift($questions, [
                'id' => self::LEGAL_QUESTION_ID,
                'kind' => 'choice',
                'text_he' => $name !== null
                    ? StudioHebrew::trans('studio.plan.legal_question', ['name' => $name])
                    : trans('studio.plan.legal_question_generic', [], 'he'),
                'options' => array_map(static fn (string $policy) => [
                    'value' => $policy,
                    'label_he' => trans('studio.plan.legal_option_' . $policy, [], 'he'),
                ], self::LEGAL_POLICIES),
                'default' => 'review',
                'answer' => is_array($existing) ? ($existing['answer'] ?? null) : null,
                'blocking' => true,
                'rule_ids' => $ruleIds,
            ]);
        }

        $plan['questions'] = $questions;
        $plan['questions_he'] = array_values(array_map(static fn (array $question) => $question['text_he'], $questions));

        return $plan;
    }

    /**
     * A plan with no legal question (R4, the default): every rename changes
     * the name in legal texts too, as anywhere else. A law's name and a
     * protected term are not part of that decision, and stay as they are.
     *
     * @param  array<string, mixed>  $plan
     * @return array<string, mixed>
     */
    private static function withoutLegalQuestion(array $plan): array
    {
        foreach ($plan['rules'] ?? [] as $index => $rule) {
            if (($rule['type'] ?? null) === 'rename_entity') {
                $plan['rules'][$index]['legal_contexts'] = 'replace';
            }
        }
        $plan['questions'] = array_values(array_filter(
            (array) ($plan['questions'] ?? []),
            static fn (array $question) => ($question['id'] ?? null) !== self::LEGAL_QUESTION_ID,
        ));
        $plan['questions_he'] = array_values(array_map(static fn (array $question) => $question['text_he'], $plan['questions']));

        return $plan;
    }

    /**
     * Apply a person's edits: toggles, replacement and inserted text, lists,
     * pattern decisions, and answers. Unknown rule ids and unknown fields are
     * ignored rather than trusted.
     *
     * @param  array<string, mixed>  $plan
     * @param  list<array<string, mixed>>  $rulePatches
     * @param  array<string, mixed>  $answers
     * @return array<string, mixed>
     */
    public static function patch(array $plan, array $rulePatches, array $answers = []): array
    {
        $newText = static fn (?array $rule): ?string => $rule === null ? null
            : (string) json_encode([$rule['replace'] ?? null, array_column((array) ($rule['pairs'] ?? []), 'replace')], JSON_UNESCAPED_UNICODE);
        $before = [];
        foreach ((array) ($plan['rules'] ?? []) as $rule) {
            $before[(string) ($rule['id'] ?? '')] = $newText($rule);
        }
        $patches = [];
        foreach ($rulePatches as $patch) {
            if (is_array($patch) && is_string($patch['id'] ?? null)) {
                $patches[$patch['id']] = $patch;
            }
        }

        foreach ($plan['rules'] as $index => $rule) {
            $patch = $patches[$rule['id']] ?? null;
            if ($patch === null) {
                continue;
            }

            if (array_key_exists('enabled', $patch)) {
                $rule['enabled'] = (bool) $patch['enabled'] && $rule['type'] !== 'unsupported';
            }

            switch ($rule['type']) {
                case 'rename_entity':
                    if (($rule['language'] ?? 'he') === 'ar') {
                        // The Arabic of the new text, as the person writes it; emptied, the row only counts.
                        if (array_key_exists('replace', $patch) && ($patch['replace'] === null || is_string($patch['replace']))) {
                            $replace = self::text($patch['replace'], 200) ?? '';
                            $rule['replace'] = $replace === $rule['find'] ? $rule['replace'] : $replace;
                        }
                    } elseif (($replace = self::text($patch['replace'] ?? null, 200)) !== null) {
                        $rule['replace'] = $replace;
                    }
                    if (array_key_exists('extra_variants', $patch)) {
                        $rule['extra_variants'] = self::strings($patch['extra_variants']);
                    }
                    if (array_key_exists('exceptions', $patch)) {
                        $rule['exceptions'] = self::strings($patch['exceptions']);
                    }
                    if (in_array($patch['legal_contexts'] ?? null, self::LEGAL_POLICIES, true)) {
                        $rule['legal_contexts'] = $patch['legal_contexts'];
                    }
                    $decisions = [];
                    foreach ((array) ($patch['ambiguous'] ?? []) as $decision) {
                        if (is_array($decision) && is_string($decision['pattern'] ?? null) && in_array($decision['decision'] ?? null, self::AMBIGUOUS_DECISIONS, true)) {
                            $decisions[StudioTextAnalyzer::canonical($decision['pattern'])] = $decision['decision'];
                        }
                    }
                    foreach ($rule['ambiguous'] as $position => $pattern) {
                        if (isset($decisions[$pattern['pattern']])) {
                            $rule['ambiguous'][$position]['decision'] = $decisions[$pattern['pattern']];
                        }
                        $rule['ambiguous'][$position]['proposed_replace'] = $rule['replace'];
                    }
                    break;

                case 'replace_text':
                    if (is_array($patch['pairs'] ?? null)) {
                        $edited = self::normalizeRule(['type' => 'replace_text', 'pairs' => $patch['pairs']], 0);
                        if ($edited !== null) {
                            $rule['pairs'] = $edited['pairs'];
                        }
                    }
                    if (array_key_exists('exceptions', $patch)) {
                        $rule['exceptions'] = self::strings($patch['exceptions']);
                    }
                    break;

                case 'delete_text':
                    if (in_array($patch['scope'] ?? null, self::DELETE_SCOPES, true)) {
                        $rule['scope'] = $patch['scope'];
                    }
                    if (array_key_exists('exceptions', $patch)) {
                        $rule['exceptions'] = self::strings($patch['exceptions']);
                    }
                    break;

                case 'insert_text':
                    if (($text = self::text($patch['text'] ?? null, 300)) !== null) {
                        $rule['text'] = $text;
                    }
                    if (array_key_exists('skip_if_present', $patch)) {
                        $rule['skip_if_present'] = self::text($patch['skip_if_present'], 80);
                    }
                    break;

                case 'insert_line':
                    if (($text = self::text($patch['text'] ?? null, 300)) !== null) {
                        $rule['text'] = $text;
                    }
                    if (in_array($patch['placement'] ?? null, self::PLACEMENTS, true)) {
                        $rule['placement'] = $patch['placement'];
                    }
                    if (array_key_exists('skip_if_present', $patch)) {
                        $rule['skip_if_present'] = self::text($patch['skip_if_present'], 80);
                    }
                    break;

                case 'bump_version_label':
                    if (($value = self::versionLabel($patch['value'] ?? null)) !== null) {
                        $rule['value'] = $value;
                    }
                    if (array_key_exists('only_if_changed', $patch)) {
                        $rule['only_if_changed'] = (bool) $patch['only_if_changed'];
                    }
                    break;
            }

            // An Arabic row the engine cannot write, or with no Arabic to write, stays off.
            if (self::arabicLocked($plan, $rule)) {
                $rule['enabled'] = false;
            }

            $plan['rules'][$index] = $rule;
        }

        // An Arabic row follows its Hebrew change: switched with it, and the model's Arabic of
        // the new text taken back when that text changes, for the person to write (their own stays).
        foreach ($plan['rules'] as $index => $rule) {
            $of = $rule['of_rule'] ?? null;
            if (($rule['language'] ?? 'he') !== 'ar' || ! is_string($of) || ! isset($patches[$of]) || isset($patches[$rule['id']])
                || ($hebrew = self::rule($plan, $of)) === null) {
                continue;
            }
            if (array_key_exists('enabled', $patches[$of])) {
                $rule['enabled'] = (bool) ($hebrew['enabled'] ?? false);
            }
            if ($newText($hebrew) !== ($before[$of] ?? null) && trim((string) $rule['replace']) !== ''
                && trim((string) $rule['replace']) === trim((string) ($rule['proposed_replace'] ?? ''))) {
                $rule['replace'] = '';
                $rule['proposed_replace'] = '';
            }
            if (self::arabicLocked($plan, $rule)) {
                $rule['enabled'] = false;
            }
            $plan['rules'][$index] = $rule;
        }

        return self::answer($plan, $answers);
    }

    /**
     * Each Hebrew change of a name or a wording that the library also prints
     * in Arabic gets its own Arabic row, right under it (`of_rule`):
     * the Arabic the library prints (an equivalent code confirmed), and the
     * Arabic of the new text as the model proposes it, which the person
     * edits. No form's Arabic is written by the model: the engine gives each
     * occurrence its proclitics ({@see StudioArabic::inflect()}).
     *
     * `$replaceUnlinked`: a plan a model wrote (the request path) may hold an
     * Arabic rename of its own, unlinked; the row of its Hebrew change is
     * added anyway, and takes its place where the forms print it
     * ({@see withArabicState()}). Without it, an Arabic change the person
     * asked for themselves stands, and no row repeats it.
     *
     * @param  array<string, mixed>  $plan
     * @param  list<array{of: string, language: string, phrase: string, role?: string}>  $equivalents
     * @return array<string, mixed>
     */
    public static function withArabicRows(array $plan, array $equivalents, bool $replaceUnlinked = false): array
    {
        $equivalentOf = static function (string $of, string $role) use ($equivalents): ?array {
            foreach ($equivalents as $equivalent) {
                if (($equivalent['language'] ?? null) === 'ar' && ($equivalent['role'] ?? 'find') === $role
                    && mb_strtolower(StudioTextAnalyzer::canonical((string) ($equivalent['of'] ?? ''))) === mb_strtolower(StudioTextAnalyzer::canonical($of))
                    && self::text($equivalent['phrase'] ?? null, 200) !== null) {
                    return $equivalent;
                }
            }

            return null;
        };
        $arabicOf = static fn (string $of, string $role): ?string => self::text($equivalentOf($of, $role)['phrase'] ?? null, 200);

        $ids = array_flip(array_column((array) ($plan['rules'] ?? []), 'id'));
        $have = [];
        foreach ((array) ($plan['rules'] ?? []) as $rule) {
            if (($rule['type'] ?? null) === 'rename_entity' && ($rule['language'] ?? 'he') === 'ar' && (! $replaceUnlinked || isset($rule['of_rule']))) {
                $have[mb_strtolower((string) $rule['find'])] = true;
            }
        }

        $rules = [];
        foreach ((array) ($plan['rules'] ?? []) as $rule) {
            $rules[] = $rule;
            $pairs = match ($rule['type'] ?? null) {
                'rename_entity' => ($rule['language'] ?? 'he') === 'he' ? [['find' => $rule['find'], 'replace' => $rule['replace']]] : [],
                'replace_text' => (array) ($rule['pairs'] ?? []),
                default => [],
            };
            foreach ($pairs as $pair) {
                $find = $arabicOf((string) $pair['find'], 'find');
                if ($find === null || isset($have[mb_strtolower($find)]) || count($rules) >= self::MAX_RULES + 4) {
                    continue;
                }
                $have[mb_strtolower($find)] = true;
                $id = substr((string) $rule['id'], 0, 13) . 'ar';
                for ($suffix = 2; isset($ids[$id]); $suffix++) {
                    $id = substr((string) $rule['id'], 0, 12) . 'ar' . $suffix;
                }
                $ids[$id] = true;
                $replace = $arabicOf((string) $pair['replace'], 'new_text') ?? '';
                $rules[] = [
                    'id' => $id,
                    'type' => 'rename_entity',
                    // Off where the engine does not write Arabic yet (withArabicState), and while its Hebrew change is.
                    'enabled' => $replace !== '' && $replace !== $find && (bool) ($rule['enabled'] ?? true),
                    'summary_he' => '',
                    'language' => 'ar',
                    'find' => $find,
                    'replace' => $replace === $find ? '' : $replace,
                    'morphology' => StudioArabic::MORPHOLOGY,
                    'extra_variants' => [],
                    'exceptions' => [],
                    'ambiguous' => [],
                    'legal_contexts' => 'replace',
                    'of_rule' => (string) $rule['id'],
                    // The model's Arabic, to tell it from the person's own.
                    'proposed_replace' => $replace === $find ? '' : $replace,
                ] + (($equivalentOf((string) $pair['find'], 'find')['looked_up'] ?? false) === true
                    // Its Arabic name read off the forms by the lookup ({@see StudioArabicLookup}): said so.
                    ? ['looked_up' => true]
                    : []);
            }
        }
        $plan['rules'] = $rules;

        return $plan;
    }

    /**
     * What each Arabic row is now, from its counts and from whether the
     * engine writes Arabic (`arabic_write`, set where the plan is annotated):
     * locked - off, and it cannot be turned on - until the engine writes
     * Arabic and the row has Arabic to write; said in its note. A row of a
     * Hebrew change that no form prints in Arabic is not kept.
     *
     * @param  array<string, mixed>  $plan
     * @return array<string, mixed>
     */
    public static function withArabicState(array $plan): array
    {
        // A row of a Hebrew change the forms print takes the place of an Arabic rename of the
        // same name a model wrote on its own (the request path's «enabled: false»).
        $linked = [];
        foreach ((array) ($plan['rules'] ?? []) as $rule) {
            if (($rule['type'] ?? null) === 'rename_entity' && ($rule['language'] ?? 'he') === 'ar' && isset($rule['of_rule'])
                && (int) ($rule['counts']['occurrences'] ?? 0) > 0) {
                $linked[mb_strtolower(StudioArabic::fold(StudioTextAnalyzer::canonical((string) $rule['find'])))] = true;
            }
        }

        $rules = [];
        foreach ((array) ($plan['rules'] ?? []) as $rule) {
            if (($rule['type'] ?? null) !== 'rename_entity' || ($rule['language'] ?? 'he') !== 'ar') {
                $rules[] = $rule;

                continue;
            }
            $occurrences = (int) ($rule['counts']['occurrences'] ?? 0);
            $documents = (int) ($rule['counts']['documents'] ?? 0);
            if ($occurrences === 0 && isset($rule['of_rule'])) {
                continue;
            }
            // The Arabic of a Hebrew change goes with it, and is off while it is.
            if (isset($rule['of_rule'])) {
                $hebrew = self::rule($plan, (string) $rule['of_rule']);
                if ($hebrew === null) {
                    continue;
                }
                if (! ($hebrew['enabled'] ?? false)) {
                    $rule['enabled'] = false;
                }
            }
            if (! isset($rule['of_rule']) && isset($linked[mb_strtolower(StudioArabic::fold(StudioTextAnalyzer::canonical((string) $rule['find'])))])) {
                continue;
            }

            $rule['locked'] = self::arabicLocked($plan, $rule);
            if ($rule['locked']) {
                $rule['enabled'] = false;
            }
            $where = trans_choice('studio.plan.summary.in_documents', $documents, ['count' => $documents], 'he');
            $proposed = isset($rule['of_rule']) && trim((string) $rule['replace']) === trim((string) ($rule['proposed_replace'] ?? ''));
            $rule['note_he'] = match (true) {
                ! ($plan['arabic_write'] ?? false) => StudioHebrew::trans('studio.plan.arabic_locked', ['documents' => $where], $occurrences),
                trim((string) $rule['replace']) === '' => StudioHebrew::trans('studio.plan.arabic_no_replace', ['documents' => $where], $occurrences),
                // Its Arabic name read off the forms by the lookup, and its new text proposed, until the person writes their own.
                ($rule['looked_up'] ?? false) === true => trans($proposed ? 'studio.plan.arabic_looked_up' : 'studio.plan.arabic_looked_up_find', [], 'he'),
                // Proposed by the model, until the person writes their own.
                $proposed => trans('studio.plan.arabic_proposed', [], 'he'),
                default => null,
            };
            $rules[] = $rule;
        }
        $plan['rules'] = $rules;

        return $plan;
    }

    /**
     * An Arabic row that cannot run: the engine does not write Arabic yet,
     * or the row has no Arabic to write.
     *
     * @param  array<string, mixed>  $plan
     * @param  array<string, mixed>  $rule
     */
    public static function arabicLocked(array $plan, array $rule): bool
    {
        return ($rule['type'] ?? null) === 'rename_entity' && ($rule['language'] ?? 'he') === 'ar'
            && (! ($plan['arabic_write'] ?? false) || trim((string) ($rule['replace'] ?? '')) === '');
    }

    /**
     * Record answers to the plan's questions. The legal-context answer is
     * also written onto every rule it governs, which is what the engine and
     * the disambiguator read.
     *
     * @param  array<string, mixed>  $plan
     * @param  array<string, mixed>  $answers
     * @return array<string, mixed>
     */
    public static function answer(array $plan, array $answers): array
    {
        foreach ($plan['questions'] ?? [] as $index => $question) {
            if (! array_key_exists($question['id'], $answers)) {
                continue;
            }

            $answer = $answers[$question['id']];

            if ($question['kind'] === 'choice') {
                $allowed = array_column($question['options'], 'value');
                if (! in_array($answer, $allowed, true)) {
                    continue;
                }
            } else {
                $answer = self::text($answer, 300);
            }

            $plan['questions'][$index]['answer'] = $answer;

            if ($question['id'] === self::LEGAL_QUESTION_ID && is_string($answer)) {
                foreach ($plan['rules'] as $ruleIndex => $rule) {
                    if (in_array($rule['id'], $question['rule_ids'], true)) {
                        $plan['rules'][$ruleIndex]['legal_contexts'] = $answer;
                    }
                }
            }
        }

        return $plan;
    }

    /**
     * Blocking questions nobody has answered yet.
     *
     * @return list<array<string, mixed>>
     */
    public static function unansweredBlocking(array $plan): array
    {
        return array_values(array_filter(
            (array) ($plan['questions'] ?? []),
            static fn (array $question) => ($question['blocking'] ?? false) && ($question['answer'] ?? null) === null,
        ));
    }

    public static function hasEnabledRules(array $plan): bool
    {
        foreach ($plan['rules'] ?? [] as $rule) {
            if (($rule['enabled'] ?? false) && ($rule['type'] ?? null) !== 'unsupported') {
                return true;
            }
        }

        return false;
    }

    /**
     * What the engine executes: enabled rules, executable fields only.
     *
     * @return array{rules: list<array<string, mixed>>}
     */
    /**
     * A replacement's pairs as the engine is sent them. The engine reads a
     * phrase as written, and Hebrew writes a consonantal ו that opens a word
     * single or doubled once a prefix comes before it ("ועדה", "בוועדה",
     * "לועדה"): a pair whose find opens with one goes out in both spellings,
     * each replacement spelled as the occurrence it replaces.
     *
     * @param  list<array{find: string, replace: string}>  $pairs
     * @return list<array{find: string, replace: string}>
     */
    private static function vavPairs(array $pairs, string $morphology): array
    {
        $out = [];
        foreach ($pairs as $pair) {
            $doubled = in_array($morphology, ['he_prefixes', StudioMorphology::DEFINITE], true) ? StudioMorphology::vavDoubled($pair['find'], $morphology) : null;
            if ($doubled === null) {
                $out[] = ['find' => $pair['find'], 'replace' => $pair['replace']];

                continue;
            }
            $out[] = ['find' => $pair['find'], 'replace' => StudioMorphology::withVav($pair['replace'], $doubled, $morphology)];
            $out[] = ['find' => (string) StudioMorphology::otherVavSpelling($pair['find'], $morphology), 'replace' => StudioMorphology::withVav($pair['replace'], ! $doubled, $morphology)];
        }

        return $out;
    }

    /**
     * Phrases (finds, exceptions) with the other spelling of a consonantal ו
     * that opens one, as {@see vavPairs()}.
     *
     * @param  list<string>  $phrases
     * @return list<string>
     */
    private static function vavPhrases(array $phrases, string $morphology): array
    {
        $out = [];
        foreach ($phrases as $phrase) {
            $out[] = $phrase;
            $other = in_array($morphology, ['he_prefixes', StudioMorphology::DEFINITE], true) ? StudioMorphology::otherVavSpelling((string) $phrase, $morphology) : null;
            if ($other !== null && ! in_array($other, $out, true)) {
                $out[] = $other;
            }
        }

        return array_values(array_unique($out));
    }

    public static function executable(array $plan): array
    {
        $rules = [];

        $generic = (bool) config('studio.engine.generic_rules', true);

        foreach ($plan['rules'] ?? [] as $rule) {
            if (! ($rule['enabled'] ?? false) || ($rule['type'] ?? null) === 'unsupported' || self::arabicLocked($plan, $rule)) {
                continue;
            }

            // An engine without the generic rules (0.4.1) is sent a replacement
            // as literal renames of the exact wordings the plan counted; a
            // deletion waits for it.
            if (! $generic && in_array($rule['type'], self::TEXT_TYPES, true)) {
                array_push($rules, ...self::legacyRenames($rule));

                continue;
            }

            $rules[] = match ($rule['type']) {
                'rename_entity' => [
                    'id' => $rule['id'],
                    'type' => 'rename_entity',
                    'language' => $rule['language'],
                    'find' => $rule['find'],
                    'replace' => $rule['replace'],
                    'morphology' => $rule['morphology'],
                    'extra_variants' => array_values($rule['extra_variants']),
                    'exceptions' => array_values($rule['exceptions']),
                    'ambiguous' => array_values(array_map(static fn (array $pattern) => [
                        'pattern' => $pattern['pattern'],
                        'morphology' => $pattern['morphology'],
                        'proposed_replace' => $rule['replace'],
                        'decision' => $pattern['decision'] ?? 'ai',
                    ], array_values(array_filter($rule['ambiguous'], static fn (array $pattern) => ($pattern['decision'] ?? 'ai') !== 'keep')))),
                    'legal_contexts' => $rule['legal_contexts'],
                ],
                'replace_text' => [
                    'id' => $rule['id'],
                    'type' => 'replace_text',
                    'pairs' => self::vavPairs($rule['pairs'], $rule['morphology']),
                    'morphology' => $rule['morphology'],
                    'whole_word' => $rule['whole_word'],
                    'digits_flexible' => $rule['digits_flexible'],
                    'exceptions' => self::vavPhrases($rule['exceptions'], $rule['morphology']),
                ],
                'delete_text' => [
                    'id' => $rule['id'],
                    'type' => 'delete_text',
                    'find' => $rule['find'],
                    'scope' => $rule['scope'],
                    'morphology' => $rule['morphology'],
                    'whole_word' => $rule['whole_word'],
                    'digits_flexible' => $rule['digits_flexible'],
                    'exceptions' => self::vavPhrases($rule['exceptions'], $rule['morphology']),
                ] + (count($finds = self::vavPhrases([$rule['find']], $rule['morphology'])) > 1 ? ['finds' => $finds] : []),

                // The engine's footer line, under its first name.
                'insert_text' => [
                    'id' => $rule['id'],
                    'type' => 'insert_line',
                    'text' => $rule['text'],
                    'placement' => 'above_footer_code',
                    'style' => 'match_neighbor',
                    'skip_if_present' => $rule['skip_if_present'],
                ],
                'replace_logo' => [
                    'id' => $rule['id'],
                    'type' => 'replace_logo',
                    'asset' => $rule['asset'],
                    'match' => $rule['match'],
                ],
                'insert_line' => [
                    'id' => $rule['id'],
                    'type' => 'insert_line',
                    'text' => $rule['text'],
                    'placement' => $rule['placement'],
                    'style' => $rule['style'],
                    'skip_if_present' => $rule['skip_if_present'],
                ],
                'bump_version_label' => [
                    'id' => $rule['id'],
                    'type' => 'bump_version_label',
                    'value' => $rule['value'],
                    'only_if_changed' => $rule['only_if_changed'],
                ],
            };
        }

        return ['rules' => $rules];
    }

    /**
     * The plan's identity for approval: its executable projection plus a
     * digest of every per-occurrence decision a person has made.
     */
    public static function hash(array $plan): string
    {
        return hash('sha256', json_encode([
            'plan' => self::sortKeys(self::executable($plan)),
            'decisions' => (string) ($plan['decisions_digest'] ?? ''),
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    }

    /**
     * @return list<array<string, mixed>>
     */
    public static function renameRules(array $plan, bool $enabledOnly = true): array
    {
        return array_values(array_filter(
            (array) ($plan['rules'] ?? []),
            static fn (array $rule) => ($rule['type'] ?? null) === 'rename_entity' && (! $enabledOnly || ($rule['enabled'] ?? false)),
        ));
    }

    public static function rule(array $plan, string $id): ?array
    {
        foreach ($plan['rules'] ?? [] as $rule) {
            if (($rule['id'] ?? null) === $id) {
                return $rule;
            }
        }

        return null;
    }

    private static function sortKeys(mixed $value): mixed
    {
        if (! is_array($value)) {
            return $value;
        }

        if (! array_is_list($value)) {
            ksort($value);
        }

        return array_map([self::class, 'sortKeys'], $value);
    }

    /**
     * A replacement as the 0.4.1 engine can run it: one literal rename per
     * wording the plan counted, its own legal policy off. A deletion has no
     * such form, so it is not sent.
     *
     * @return list<array<string, mixed>>
     */
    private static function legacyRenames(array $rule): array
    {
        if ($rule['type'] !== 'replace_text') {
            return [];
        }

        $renames = [];
        foreach ($rule['pairs'] as $position => $pair) {
            $wordings = array_values(array_unique(array_merge(
                [$pair['find']],
                array_column((array) ($pair['variants'] ?? []), 'text'),
            )));
            $renames[] = [
                'id' => $rule['id'] . ($position === 0 ? '' : '_' . ($position + 1)),
                'type' => 'rename_entity',
                'language' => 'he',
                'find' => $wordings[0],
                'replace' => $pair['replace'],
                'morphology' => StudioMorphology::LITERAL,
                'extra_variants' => array_slice($wordings, 1),
                'exceptions' => array_values($rule['exceptions']),
                'ambiguous' => [],
                'legal_contexts' => 'replace',
            ];
        }

        return $renames;
    }

    /** A generic rule's morphology: the model's when valid, else read from the phrase. */
    private static function textMorphology(mixed $morphology, string $find): string
    {
        if ($morphology === 'literal') {
            return 'none';
        }
        if (in_array($morphology, self::TEXT_MORPHOLOGIES, true)) {
            return $morphology;
        }

        return preg_match('/^[\x{05D0}-\x{05EA}]/u', $find) === 1 ? 'he_prefixes' : 'none';
    }

    /** A phone or fax number, a code: mostly digits, at least five of them. */
    public static function looksLikeNumber(string $text): bool
    {
        return preg_match_all('/\d/u', $text) >= 5 && preg_match('/[\x{05D0}-\x{05EA}A-Za-z]/u', $text) !== 1;
    }

    private static function versionLabel(mixed $value): ?string
    {
        if (! is_string($value) || ! preg_match('/^\s*(\d{1,2})[.\/](\d{4})\s*$/', $value, $match)) {
            return null;
        }

        $month = (int) $match[1];

        return $month >= 1 && $month <= 12 ? sprintf('%02d.%s', $month, $match[2]) : null;
    }

    private static function text(mixed $value, int $limit): ?string
    {
        if (! is_string($value)) {
            return null;
        }

        $value = StudioTextAnalyzer::canonical($value);

        return $value === '' ? null : Str::limit($value, $limit, '');
    }

    /**
     * @return list<string>
     */
    private static function strings(mixed $values): array
    {
        $out = [];

        foreach (array_slice(is_array($values) ? $values : [], 0, self::MAX_LIST) as $value) {
            if (($text = self::text($value, 200)) !== null) {
                $out[] = $text;
            }
        }

        return array_values(array_unique($out));
    }
}
