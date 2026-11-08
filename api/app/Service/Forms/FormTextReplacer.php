<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;

/**
 * Formy — find & replace across the author-visible text of a form.
 *
 * Built for the case a large organisation actually has: hundreds of forms that
 * all carry the same sentence, and one day that sentence changes. Editing them
 * one at a time is not a workflow, it is a project.
 *
 * The service is deliberately pure: it reads a form and either reports what it
 * found or hands back a mutated in-memory model. Persistence, authorisation,
 * version snapshots and progress reporting all live in the caller, so the same
 * traversal serves both the preview and the apply pass and the two can never
 * disagree about what counts as a match.
 *
 * What it does *not* touch is as important as what it does. Field ids, option
 * ids, logic conditions, integration settings, custom code and CSS are all out
 * of scope: those are the wiring of a form, and a text replacement that silently
 * rewires a form is a far worse outcome than one that misses a label.
 */
class FormTextReplacer
{
    /**
     * Form-level attributes a respondent or a reader of the printed page sees.
     *
     * `redirect_url` and `success_cta_url` are excluded on purpose. They are
     * addresses, not prose, and a find & replace that half-rewrites a URL
     * produces a link that still looks plausible and no longer works.
     */
    public const FORM_TEXT_ATTRIBUTES = [
        'title',
        'submit_button_text',
        're_fill_button_text',
        'submitted_text',
        'closed_text',
        'max_submissions_reached_text',
        'editable_submissions_button_text',
        'success_cta_text',
    ];

    /** Per-field keys holding plain text. */
    public const PROPERTY_TEXT_KEYS = [
        'name',
        'placeholder',
        'prefill',
    ];

    /**
     * Per-field keys holding rich text. Replacement inside these skips anything
     * between `<` and `>` so a match can never land in an attribute, a class
     * name or an href.
     */
    public const PROPERTY_HTML_KEYS = [
        'help',
        'content',
    ];

    /** Field types whose `select.options[].name` are labels a reader sees. */
    public const OPTION_BEARING_TYPES = [
        'select',
        'multi_select',
    ];

    /** Characters of context kept either side of a match in a preview snippet. */
    private const SNIPPET_CONTEXT = 40;

    /**
     * Count the matches in a form and describe the first few of them.
     *
     * `$snippetLimit` bounds the work done for a preview over a whole
     * workspace: the count is always exact, the snippets are a sample.
     *
     * @return array{matches:int, snippets:array<int, array{field:string, before:string, match:string, after:string}>}
     */
    public function scan(Form $form, string $search, bool $matchCase = true, int $snippetLimit = 3): array
    {
        $pattern = self::pattern($search, $matchCase);
        $matches = 0;
        $snippets = [];

        foreach ($this->slots($form) as $slot) {
            $found = preg_match_all($pattern, $slot['value'], $hits, PREG_OFFSET_CAPTURE);

            if (! $found) {
                continue;
            }

            $matches += $found;

            foreach ($hits[0] as $hit) {
                if (count($snippets) >= $snippetLimit) {
                    break;
                }

                $snippets[] = $this->snippet($slot['label'], $slot['value'], $hit[1], $hit[0]);
            }
        }

        return ['matches' => $matches, 'snippets' => $snippets];
    }

    /**
     * Replace every match on the given form, in memory.
     *
     * The model is mutated but never saved — the caller decides whether a
     * snapshot is taken first and whether the write happens at all. Returns the
     * number of replacements, so a caller can skip persisting a form that did
     * not change rather than writing an identical row and burning a version
     * slot on it.
     */
    public function apply(Form $form, string $search, string $replacement, bool $matchCase = true): int
    {
        $pattern = self::pattern($search, $matchCase);
        $replaced = 0;

        $rewrite = function (string $value, bool $html) use ($pattern, $replacement, &$replaced): string {
            $count = 0;
            $result = $this->replaceInString($value, $pattern, $replacement, $html, $count);
            $replaced += $count;

            return $result;
        };

        foreach (self::FORM_TEXT_ATTRIBUTES as $attribute) {
            $value = $form->{$attribute};

            if (! is_string($value) || $value === '') {
                continue;
            }

            $rewritten = $rewrite($value, false);

            if ($rewritten !== $value) {
                $form->{$attribute} = $rewritten;
            }
        }

        $properties = $form->properties;

        if (is_array($properties)) {
            $changed = false;

            foreach ($properties as $index => $property) {
                if (! is_array($property)) {
                    continue;
                }

                foreach (self::PROPERTY_TEXT_KEYS as $key) {
                    $value = $property[$key] ?? null;

                    if (! is_string($value) || $value === '') {
                        continue;
                    }

                    $rewritten = $rewrite($value, false);

                    if ($rewritten !== $value) {
                        $properties[$index][$key] = $rewritten;
                        $changed = true;
                    }
                }

                foreach (self::PROPERTY_HTML_KEYS as $key) {
                    $value = $property[$key] ?? null;

                    if (! is_string($value) || $value === '') {
                        continue;
                    }

                    $rewritten = $rewrite($value, true);

                    if ($rewritten !== $value) {
                        $properties[$index][$key] = $rewritten;
                        $changed = true;
                    }
                }

                $type = $property['type'] ?? null;

                if (! in_array($type, self::OPTION_BEARING_TYPES, true)) {
                    continue;
                }

                $options = $property[$type]['options'] ?? null;

                if (! is_array($options)) {
                    continue;
                }

                foreach ($options as $position => $option) {
                    // Only the label. `id` is what submissions and logic
                    // conditions point at, and rewriting it would repoint every
                    // stored answer at an option that no longer exists.
                    if (! is_array($option) || ! isset($option['name']) || ! is_string($option['name'])) {
                        continue;
                    }

                    $rewritten = $rewrite($option['name'], false);

                    if ($rewritten !== $option['name']) {
                        $properties[$index][$type]['options'][$position]['name'] = $rewritten;
                        $changed = true;
                    }
                }
            }

            if ($changed) {
                $form->properties = $properties;
            }
        }

        return $replaced;
    }

    /**
     * Every string on the form this service is willing to read, paired with a
     * label an editor will recognise in a preview list.
     *
     * @return \Generator<int, array{label:string, value:string, html:bool}>
     */
    private function slots(Form $form): \Generator
    {
        foreach (self::FORM_TEXT_ATTRIBUTES as $attribute) {
            $value = $form->{$attribute};

            if (is_string($value) && $value !== '') {
                yield ['label' => $attribute, 'value' => $value, 'html' => false];
            }
        }

        $properties = $form->properties;

        if (! is_array($properties)) {
            return;
        }

        foreach ($properties as $property) {
            if (! is_array($property)) {
                continue;
            }

            $fieldName = is_string($property['name'] ?? null) ? $property['name'] : '';

            foreach (self::PROPERTY_TEXT_KEYS as $key) {
                $value = $property[$key] ?? null;

                if (is_string($value) && $value !== '') {
                    yield ['label' => $this->slotLabel($fieldName, $key), 'value' => $value, 'html' => false];
                }
            }

            foreach (self::PROPERTY_HTML_KEYS as $key) {
                $value = $property[$key] ?? null;

                if (is_string($value) && $value !== '') {
                    yield ['label' => $this->slotLabel($fieldName, $key), 'value' => $value, 'html' => true];
                }
            }

            $type = $property['type'] ?? null;

            if (! in_array($type, self::OPTION_BEARING_TYPES, true)) {
                continue;
            }

            foreach ($property[$type]['options'] ?? [] as $option) {
                if (is_array($option) && isset($option['name']) && is_string($option['name']) && $option['name'] !== '') {
                    yield ['label' => $this->slotLabel($fieldName, 'option'), 'value' => $option['name'], 'html' => false];
                }
            }
        }
    }

    private function slotLabel(string $fieldName, string $key): string
    {
        return $fieldName === '' ? $key : $fieldName . '.' . $key;
    }

    /**
     * Replace inside one string.
     *
     * For rich text the string is first split on tags, and only the segments
     * between them are rewritten. `PREG_DELIM_CAPTURE` keeps the tags in the
     * result, so the markup is reassembled byte-for-byte.
     */
    private function replaceInString(string $value, string $pattern, string $replacement, bool $html, int &$count): string
    {
        $count = 0;

        if (! $html) {
            return preg_replace($pattern, self::escapeReplacement($replacement), $value, -1, $count) ?? $value;
        }

        $segments = preg_split('/(<[^>]*>)/', $value, -1, PREG_SPLIT_DELIM_CAPTURE);

        if ($segments === false) {
            return $value;
        }

        foreach ($segments as $index => $segment) {
            // Odd indices are the captured tags themselves; `str_starts_with`
            // is belt-and-braces for a string that begins with a tag and so
            // opens with an empty segment.
            if (str_starts_with($segment, '<')) {
                continue;
            }

            $segmentCount = 0;
            $segments[$index] = preg_replace(
                $pattern,
                self::escapeReplacement($replacement),
                $segment,
                -1,
                $segmentCount
            ) ?? $segment;
            $count += $segmentCount;
        }

        return implode('', $segments);
    }

    /**
     * Build a context snippet around one match, cut on character boundaries.
     *
     * The offset arrives in bytes from `PREG_OFFSET_CAPTURE`, so the cut is
     * made with `substr` and then repaired with `mb_convert_encoding`; slicing
     * Hebrew by byte count and handing the result to JSON would otherwise
     * produce an invalid sequence at the seam.
     *
     * @return array{field:string, before:string, match:string, after:string}
     */
    private function snippet(string $label, string $value, int $offset, string $match): array
    {
        $beforeStart = max(0, $offset - self::SNIPPET_CONTEXT);
        $before = substr($value, $beforeStart, $offset - $beforeStart);
        $after = substr($value, $offset + strlen($match), self::SNIPPET_CONTEXT);

        return [
            'field' => $label,
            'before' => ($beforeStart > 0 ? '…' : '') . self::repairUtf8($before),
            'match' => $match,
            'after' => self::repairUtf8($after) . (strlen($value) > $offset + strlen($match) + self::SNIPPET_CONTEXT ? '…' : ''),
        ];
    }

    private static function repairUtf8(string $value): string
    {
        return mb_convert_encoding($value, 'UTF-8', 'UTF-8');
    }

    /**
     * `$` and `\` carry meaning in a `preg_replace` replacement, so a literal
     * replacement string has to be escaped or "10$" would silently swallow a
     * back-reference that does not exist.
     */
    private static function escapeReplacement(string $replacement): string
    {
        return str_replace(['\\', '$'], ['\\\\', '\\$'], $replacement);
    }

    /**
     * Literal search, never a regular expression.
     *
     * Exposing regex here would be a sharp edge pointed at a user's entire
     * workspace; `preg_quote` keeps the search box meaning exactly what it says.
     * The `u` modifier is what makes the offsets and case folding correct for
     * Hebrew.
     */
    public static function pattern(string $search, bool $matchCase): string
    {
        return '/' . preg_quote($search, '/') . '/u' . ($matchCase ? '' : 'i');
    }
}
