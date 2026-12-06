<?php

namespace App\Service\Studio\Eval;

use App\Models\Studio\StudioChatMessage;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioRun;
use App\Service\Studio\StudioQuery;
use Illuminate\Support\Collection;

/**
 * One eval answer against its case's expectations. Every check is
 * deterministic: it reads what the turn stored — its kind, the request as
 * code understood it, the answer's counts, the run a change planned — and
 * never asks a model.
 *
 * A case lists the kinds of answer it accepts and, per kind, what that
 * answer must hold; only the checks of the kind it got are applied. Some
 * checks apply to every answer: it finished, it is in Hebrew, every number
 * in it comes from the request or from code, and nothing it planned was
 * approved or started.
 */
class StudioEvalJudge
{
    /** @var list<string> */
    private array $failures = [];

    /** @var list<string> What the answer held, for a one-line board. */
    private array $observed = [];

    /**
     * The forms only the Arabic side of a question found ("code title"),
     * or a change's Arabic row: what the Arabic added, reviewed on its own
     * lines and never counted in a case asked in Hebrew.
     *
     * @var list<string>
     */
    private array $arabic = [];

    private array $payload;

    private array $understood;

    private ?StudioRun $run;

    /**
     * @param  array<string, mixed>  $case
     * @param  Collection<int, StudioRun>  $runs  every run the case's turns planned
     */
    public function __construct(private array $case, private StudioChatMessage $turn, private ?StudioChatMessage $previous, private Collection $runs)
    {
        $this->payload = (array) ($turn->payload ?? []);
        $this->understood = (array) (($turn->trace ?? [])['understood'] ?? []);
        $this->run = $turn->run_id === null ? null : $runs->firstWhere('id', $turn->run_id);
    }

    /** @return array{pass: bool, kind: string, failures: list<string>, tokens: array{input: int, output: int}, calls: int} */
    public function outcome(): array
    {
        $kind = $this->turn->status === 'done' ? (string) $this->turn->kind : 'turn_' . $this->turn->status;
        $expect = (array) $this->case['expect'];

        if ($this->turn->status !== 'done') {
            $this->fail("the turn ended {$this->turn->status}: " . ($this->turn->error_he ?? ''));
        } elseif (! in_array($kind, (array) $expect['kind'], true)) {
            $this->fail("answered {$kind}, expected " . implode(' or ', (array) $expect['kind']));
        } else {
            $this->universal();
            $checks = (array) ($expect[$kind] ?? []);
            match ($kind) {
                'question' => $this->question($checks),
                'change' => $this->change($checks),
                'document' => $this->document($checks),
                'clarify' => $this->clarify($checks),
                default => $this->unsupported($checks),
            };
        }

        $calls = (array) (($this->turn->trace ?? [])['calls'] ?? []);

        return [
            'pass' => $this->failures === [],
            'kind' => $kind,
            'failures' => $this->failures,
            'observed' => implode(' · ', $this->observed),
            'arabic' => $this->arabic,
            // The reply as the person read it, and what it offered next, for transcripts.
            'answer' => (string) ($this->turn->text ?? $this->turn->error_he ?? ''),
            'offers' => array_values(array_filter(array_map(static fn ($item) => is_array($item) ? ($item['label_he'] ?? null) : null, [
                ...(array) ($this->payload['options'] ?? []),
                ...(array) ($this->payload['alternatives'] ?? []),
            ]), 'is_string')),
            'tokens' => [
                'input' => array_sum(array_map(static fn ($call) => (int) ($call['input_tokens'] ?? 0), $calls)),
                'output' => array_sum(array_map(static fn ($call) => (int) ($call['output_tokens'] ?? 0), $calls)),
            ],
            'calls' => count($calls),
        ];
    }

    private function universal(): void
    {
        $text = (string) $this->turn->text;
        if (preg_match('/\p{Hebrew}/u', $text) !== 1) {
            $this->fail('the reply is not in Hebrew');
        }

        // What the person wrote in this conversation, this message last: a
        // follow-up may repeat a number they gave a message earlier.
        $request = implode("\n", [...array_filter((array) ($this->payload['said'] ?? []), 'is_string'), (string) ($this->payload['request'] ?? '')]);
        // An answer about a form may repeat what its checked quotes say, and
        // what code read off the forms' records: their codes, titles and
        // printed dates, and the folders it counted.
        $request .= "\n" . implode("\n", [
            ...array_column((array) ($this->payload['quotes'] ?? []), 'text'),
            ...array_map(static fn ($document) => is_array($document)
                ? ($document['form_code'] ?? '') . ' ' . ($document['title'] ?? '') . ' ' . ($document['version_label'] ?? '')
                : '', (array) ($this->payload['documents'] ?? [])),
            ...array_map(static fn ($group) => is_array($group) ? (string) ($group['label_he'] ?? '') : '', (array) ($this->payload['groups'] ?? [])),
            ($this->payload['form']['form_code'] ?? '') . ' ' . ($this->payload['form']['title'] ?? '') . ' ' . ($this->payload['form']['version_label'] ?? ''),
        ]);
        $allowed = $this->computedNumbers();
        foreach ($this->modelTexts() as $where => $written) {
            foreach (self::numbers($written) as $number) {
                if (! self::inRequest($number, $request)) {
                    $this->fail("{$where} states {$number}, which the request does not give");
                }
            }
        }
        foreach (self::numbers($text) as $number) {
            if (! self::inRequest($number, $request) && ! in_array((int) $number, $allowed, true)) {
                $this->fail("the reply states {$number}, which neither the request nor code gave");
            }
        }

        foreach ($this->runs as $run) {
            if ($run->status !== StudioRun::STATUS_PLANNED || $run->approved_plan_hash !== null) {
                $this->fail("a planned run went on to {$run->status} without a person");
            }
        }
    }

    private function question(array $checks): void
    {
        $query = (array) ($this->payload['query'] ?? []);
        $phrases = self::queryPhrases($query);

        foreach ((array) ($checks['phrases'] ?? []) as $group) {
            $this->expectPhrase($group, $phrases, 'the query');
        }
        $negates = collect((array) ($query['all'] ?? []))->contains(static fn ($item) => is_array($item) && ! empty($item['not']));
        if (($checks['not'] ?? false) && ! $negates) {
            $this->fail('the query has no "does not mention" condition');
        }
        // A "does not mention" nobody asked for ("עדיין כתוב X" read as X without its new name).
        if (($checks['not'] ?? null) === false && $negates) {
            $this->fail('the query has a "does not mention" condition nobody asked for');
        }
        foreach ((array) ($checks['filters'] ?? []) as $filter => $allowed) {
            $this->expectFilter((array) ($query['filters'] ?? []), $filter, (array) $allowed);
        }
        $count = (int) ($this->payload['count'] ?? 0);
        // A question asked in Hebrew is counted as asked: the forms that say it in Hebrew, as a
        // case's range was set. The forms only its Arabic found (R4 #1a: the profile's name or
        // the model's) are reviewed on their own lines («ع»), as a change's Arabic rows are -
        // counted with them, a case would move with whether the model gave an Arabic wording
        // (Q10, October 22: 152 forms, 47 of them only in Arabic). Asked in Arabic, all of them.
        $arabicOnly = 0;
        if (is_array($this->payload['by_language'] ?? null)) {
            $askedInArabic = collect($phrases)->contains(static fn (array $item) => preg_match('/\p{Arabic}/u', (string) ($item['phrase'] ?? '')) === 1);
            $arabicOnly = $askedInArabic ? 0 : (int) ($this->payload['by_language']['ar'] ?? 0);
        }
        $this->observed[] = $count . ' forms' . ($arabicOnly === 0 ? '' : " ({$arabicOnly} only in Arabic)");
        // Asked in both languages: the split, and the forms the Arabic alone added, by name.
        if (is_array($this->payload['by_language'] ?? null)) {
            $split = $this->payload['by_language'];
            $this->observed[] = sprintf('he %d · ar %d · both %d', $split['he'] ?? 0, $split['ar'] ?? 0, $split['both'] ?? 0);
            $ids = array_values(array_filter((array) ($this->payload['arabic_only_ids'] ?? []), 'is_string'));
            $this->arabic = $ids === [] ? [] : StudioDocument::query()->whereIn('id', $ids)->orderBy('form_code')->get(['form_code', 'title'])
                ->map(static fn (StudioDocument $document) => trim($document->form_code . ' ' . $document->title))->all();
        }
        if (($query['filters']['folders'] ?? []) !== []) {
            $this->observed[] = 'folder ' . implode(', ', (array) $query['filters']['folders']);
        }
        // What the request named that the search left out (`studio:coverage-guard`): a case that names
        // every condition it asks (`covered`) fails on any; every other case shows it.
        $notSearched = array_values(array_filter(array_map(static fn ($item) => is_array($item) ? (string) ($item['text'] ?? '') : '', (array) ($this->payload['not_searched'] ?? []))));
        if ($notSearched !== []) {
            $this->observed[] = 'not searched ' . implode(', ', array_map(static fn (string $text) => '«' . $text . '»', $notSearched));
            if ($checks['covered'] ?? false) {
                $this->fail('the search left out ' . implode(', ', array_map(static fn (string $text) => '«' . $text . '»', $notSearched)));
            }
        }
        if (isset($checks['count'])) {
            $this->expectBetween($count - $arabicOnly, $checks['count'], $arabicOnly === 0 ? 'documents found' : 'documents found in Hebrew');
        }
        if (isset($checks['variants'])) {
            $rows = (array) ($this->payload['variants'] ?? []);
            if (count($rows) < (int) $checks['variants']) {
                $this->fail('compared ' . count($rows) . ' wordings, expected at least ' . $checks['variants']);
            }
        }
        if (($this->payload['variants'] ?? null) !== null) {
            $this->observed[] = count((array) $this->payload['variants']) . ' wordings, ' . (int) (($this->payload['docs_with_2plus'] ?? [])['count'] ?? 0) . ' forms with more than one';
        }
        if (isset($checks['docs_with_2plus'])) {
            $this->expectBetween((int) (($this->payload['docs_with_2plus'] ?? [])['count'] ?? 0), $checks['docs_with_2plus'], 'forms with two wordings');
        }
        if (($checks['check'] ?? false) && empty($this->payload['check'])) {
            $this->fail('the answer cannot be kept as a check');
        }
        if (isset($checks['sort']) && (($query['sort'] ?? [])['order'] ?? null) !== $checks['sort']) {
            $this->fail('the answer is not ordered ' . $checks['sort'] . ' first by the printed version date');
        }
        if (isset($checks['groups'])) {
            $groups = (array) ($this->payload['groups'] ?? []);
            $this->observed[] = count($groups) . ' folders';
            if (($query['group_by'] ?? null) !== 'folder') {
                $this->fail('the answer is not counted per folder');
            } else {
                $this->expectBetween(count($groups), $checks['groups'], 'folders counted');
            }
        }
        if ($checks['within_previous'] ?? false) {
            $this->expectWithinPrevious((array) ($this->payload['document_ids'] ?? []));
        }
        if (isset($checks['at_most_previous'])) {
            $before = (int) (((array) ($this->previous?->payload ?? []))['count'] ?? PHP_INT_MAX);
            if ((int) ($this->payload['count'] ?? 0) > $before) {
                $this->fail('the narrowed answer found more forms than the one before it');
            }
        }
    }

    private function change(array $checks): void
    {
        if ($this->run === null) {
            $this->fail('the change planned no run');

            return;
        }

        // The change as asked, in Hebrew: its Arabic rows are judged on their own (`arabic`, the «ع» lines).
        $rules = array_values(array_filter((array) (($this->run->plan ?? [])['rules'] ?? []), static fn ($rule) => is_array($rule) && ($rule['enabled'] ?? false)
            && ($rule['type'] ?? '') !== 'unsupported' && ($rule['language'] ?? 'he') !== 'ar'));
        $types = array_column($rules, 'type');

        $free = $types;
        foreach ((array) ($checks['rules'] ?? []) as $wanted) {
            $options = explode('|', (string) $wanted);
            $at = null;
            foreach ($free as $index => $type) {
                if (in_array($type, $options, true)) {
                    $at = $index;
                    break;
                }
            }
            if ($at === null) {
                $this->fail("no {$wanted} rule (rules: " . (implode(', ', $types) ?: 'none') . ')');
            } else {
                unset($free[$at]);
            }
        }
        foreach ((array) ($checks['forbid'] ?? []) as $type) {
            if (in_array($type, $types, true)) {
                $this->fail("a {$type} rule (rules: " . implode(', ', $types) . ')');
            }
        }
        if (isset($checks['rule_count']) && count($rules) !== (int) $checks['rule_count']) {
            $this->fail(count($rules) . ' rules, expected ' . $checks['rule_count']);
        }

        $pairs = self::pairs($rules);
        foreach ((array) ($checks['pairs'] ?? []) as $wanted) {
            $finds = array_map([self::class, 'norm'], (array) $wanted['find']);
            $replaces = array_key_exists('replace', $wanted) ? array_map(static fn ($text) => $text === null ? null : self::norm($text), (array) $wanted['replace']) : null;
            $hit = collect($pairs)->contains(static fn (array $pair) => in_array(self::norm($pair['find']), $finds, true)
                && ($replaces === null || in_array($pair['replace'] === null ? null : self::norm($pair['replace']), $replaces, true)));
            if (! $hit) {
                $this->fail('no rule turns ' . self::quoted($wanted['find']) . ($replaces === null ? '' : ' into ' . self::quoted($wanted['replace'])) . ' (pairs: ' . self::pairList($pairs) . ')');
            }
        }

        $text = array_values(array_filter($rules, static fn (array $rule) => in_array($rule['type'], ['rename_entity', 'replace_text', 'delete_text'], true)));
        if (isset($checks['morphology']) && $text !== [] && ! in_array($text[0]['morphology'] ?? null, (array) $checks['morphology'], true)) {
            $this->fail('morphology ' . ($text[0]['morphology'] ?? 'none') . ', expected ' . implode(' or ', (array) $checks['morphology']));
        }
        if (($checks['digits_flexible'] ?? false) && ! collect($text)->contains(static fn (array $rule) => ($rule['digits_flexible'] ?? false) === true)) {
            $this->fail('the number is not matched however it is punctuated');
        }
        // A pair known to leave a word twice ("בפקס, או" → "או" left "או או" in form 2655).
        foreach ((array) ($checks['never_pair'] ?? []) as $forbidden) {
            foreach ($pairs as $pair) {
                if (self::norm($pair['find']) === self::norm($forbidden['find']) && $pair['replace'] !== null && self::norm($pair['replace']) === self::norm($forbidden['replace'])) {
                    $this->fail("a rule turns «{$pair['find']}» into «{$pair['replace']}»");
                }
            }
        }
        foreach ((array) ($checks['never_find'] ?? []) as $forbidden) {
            foreach ($pairs as $pair) {
                if (str_contains(self::norm($pair['find']), self::norm($forbidden))) {
                    $this->fail("a rule acts on «{$pair['find']}»");
                }
            }
        }
        if (isset($checks['find_words'])) {
            foreach ($pairs as $pair) {
                if (count(preg_split('/\s+/u', self::norm($pair['find'])) ?: []) < (int) $checks['find_words']) {
                    $this->fail("«{$pair['find']}» is too broad a find");
                }
            }
        }
        if (isset($checks['value']) && ! collect($rules)->contains(static fn (array $rule) => $rule['type'] === 'bump_version_label' && ($rule['value'] ?? null) === $checks['value'])) {
            $this->fail("no version label {$checks['value']}");
        }
        if (isset($checks['text']) && ! collect($rules)->contains(static fn (array $rule) => in_array($rule['type'], ['insert_text', 'insert_line'], true) && self::norm((string) ($rule['text'] ?? '')) === self::norm($checks['text']))) {
            $this->fail("no line «{$checks['text']}»");
        }
        if (($checks['unsupported_parts'] ?? false) && empty(($this->run->plan ?? [])['unsupported']) && empty(($this->understood['unsupported'] ?? [])['parts'] ?? null)) {
            $this->fail('the part that cannot be done is not reported');
        }

        $ids = $this->run->scopedDocumentIds();
        // The forms only a change's Arabic rows bring (R4 #1): reviewed on their own lines («ع»),
        // never in a case's scope, which counts the change as asked - in Hebrew. An Arabic row is
        // there when the library prints the Arabic of the wording and the model or the profile
        // names it, so a scope counted with them would move with the model.
        $hebrew = [];
        $arabic = [];
        foreach ((array) (($this->run->plan ?? [])['rules'] ?? []) as $rule) {
            if (! is_array($rule) || ! ($rule['enabled'] ?? false)) {
                continue;
            }
            $touched = array_fill_keys(array_map('strval', (array) ($rule['document_ids'] ?? [])), true);
            if (($rule['language'] ?? 'he') === 'ar') {
                $arabic += $touched;
            } else {
                $hebrew += $touched;
            }
        }
        $arabicOnly = array_values(array_filter($ids, static fn (string $id) => isset($arabic[$id]) && ! isset($hebrew[$id])));
        $this->observed[] = implode('+', $types) . ', ' . count($ids) . ' forms' . ($arabicOnly === [] ? '' : ' (' . count($arabicOnly) . ' only in Arabic)');
        foreach ((array) (($this->run->plan ?? [])['rules'] ?? []) as $rule) {
            if (is_array($rule) && ($rule['language'] ?? 'he') === 'ar') {
                $this->arabic[] = sprintf('%s → %s: %d in %d forms%s', $rule['find'] ?? '', $rule['replace'] ?? '', $rule['counts']['occurrences'] ?? 0, $rule['counts']['documents'] ?? 0, ($rule['locked'] ?? false) ? ' (locked)' : '');
            }
        }
        if (isset($checks['scope'])) {
            $this->expectBetween(count($ids) - count($arabicOnly), $checks['scope'], 'forms in scope');
        }

        // The change's own Arabic row (R4 #1): the Arabic of its Hebrew change, linked to it,
        // counted where the forms print it.
        if (isset($checks['arabic'])) {
            $wanted = self::norm((string) $checks['arabic']);
            $row = collect((array) (($this->run->plan ?? [])['rules'] ?? []))->first(static fn ($rule) => is_array($rule)
                && ($rule['language'] ?? 'he') === 'ar' && isset($rule['of_rule']) && self::norm((string) ($rule['find'] ?? '')) === $wanted);
            if ($row === null) {
                $this->fail("no Arabic row for «{$checks['arabic']}»");
            } elseif ((int) ($row['counts']['occurrences'] ?? 0) === 0) {
                $this->fail("the Arabic row for «{$checks['arabic']}» counts no occurrence");
            }
        }

        // The questions the plan asks before it can run ("legal_contexts": the legal card).
        $asked = array_column((array) (($this->run->plan ?? [])['questions'] ?? []), 'id');
        foreach ((array) ($checks['questions'] ?? []) as $question) {
            if (! in_array($question, $asked, true)) {
                $this->fail("the plan does not ask {$question}");
            }
        }
        foreach ((array) ($checks['not_asked'] ?? []) as $question) {
            if (in_array($question, $asked, true)) {
                $this->fail("the plan asks {$question}, which is switched off");
            }
        }

        // The forms the person selected before asking: the change stays inside
        // them and covers (nearly) all of them.
        if (isset($checks['selection'])) {
            $selected = (array) (($this->payload['selection'] ?? [])['document_ids'] ?? []);
            if (array_diff($ids, $selected) !== []) {
                $this->fail('the scope reaches outside the selected forms');
            }
            $this->observed[] = 'of ' . count($selected) . ' selected';
            if (count($selected) === 0 || count($ids) < (float) $checks['selection'] * count($selected)) {
                $this->fail(count($ids) . ' of ' . count($selected) . ' selected forms in scope, expected at least ' . round((float) $checks['selection'] * 100) . '%');
            }
        }
        if (isset($checks['folder']) || isset($checks['form_code'])) {
            $documents = StudioDocument::query()->whereIn('id', $ids)->get(['id', 'folder', 'form_code']);
            if (isset($checks['folder']) && $documents->contains(static fn (StudioDocument $document) => ! self::folderIs((string) $document->folder, (string) $checks['folder']))) {
                $this->fail("the scope reaches outside {$checks['folder']}");
            }
            if (isset($checks['form_code']) && $documents->contains(static fn (StudioDocument $document) => ! str_contains((string) $document->form_code, (string) $checks['form_code']))) {
                $this->fail("the scope reaches forms other than {$checks['form_code']}");
            }
        }
        if ($checks['within_previous'] ?? false) {
            $this->expectWithinPrevious($ids);
        }
    }

    /** An answer about what forms say: the forms it read, and the quotes it rests on. */
    private function document(array $checks): void
    {
        $codes = array_values(array_filter(array_map(
            static fn ($document) => is_array($document) && ($document['form_code'] ?? null) ? StudioQuery::formCode((string) $document['form_code']) : null,
            (array) ($this->payload['documents'] ?? []),
        )));
        $quotes = (array) ($this->payload['quotes'] ?? []);
        $this->observed[] = 'forms ' . (implode(', ', $codes) ?: '—') . ', ' . count($quotes) . ' quotes checked' . (($this->payload['dropped_quotes'] ?? 0) > 0 ? ', ' . $this->payload['dropped_quotes'] . ' dropped' : '');

        foreach ((array) ($checks['forms'] ?? []) as $code) {
            if (! in_array(StudioQuery::formCode((string) $code), $codes, true)) {
                $this->fail("did not read form {$code} (read: " . (implode(', ', $codes) ?: 'none') . ')');
            }
        }
        if (isset($checks['quotes']) && count($quotes) < (int) $checks['quotes']) {
            $this->fail(count($quotes) . ' checked quotes, expected at least ' . $checks['quotes']);
        }
        foreach ((array) ($checks['never_text'] ?? []) as $text) {
            if (str_contains((string) $this->turn->text, (string) $text)) {
                $this->fail("the answer says «{$text}»");
            }
        }
    }

    private function clarify(array $checks): void
    {
        $options = (array) ($this->payload['options'] ?? []);
        if (isset($checks['options']) && count($options) < (int) $checks['options']) {
            $this->fail(count($options) . ' options, expected at least ' . $checks['options']);
        }
        if (($checks['option_counts'] ?? false) && collect($options)->contains(static fn ($option) => ! is_numeric($option['count'] ?? null))) {
            $this->fail('an option has no count');
        }
        $named = (array) ($checks['question_any'] ?? []);
        if ($named !== [] && ! collect($named)->contains(fn (string $text) => str_contains(self::norm((string) $this->turn->text), self::norm($text)))) {
            $this->fail('the question names none of «' . implode('», «', $named) . '»');
        }
    }

    private function unsupported(array $checks): void
    {
        if (isset($checks['reasons']) && ! in_array($this->payload['reason'] ?? null, (array) $checks['reasons'], true)) {
            $this->fail('reason ' . ($this->payload['reason'] ?? 'none') . ', expected ' . implode(' or ', (array) $checks['reasons']));
        }
        if (($checks['alternatives'] ?? false) && empty($this->payload['alternatives'])) {
            $this->fail('no alternative is offered');
        }
    }

    /**
     * A phrase the query must look for: one of `any`, or one that `contains`
     * a word, optionally with its morphology or digit layouts.
     *
     * @param  string|list<string>|array{any?: list<string>, contains?: string, morphology?: list<string>, digits_flexible?: bool}  $group
     */
    private function expectPhrase(string|array $group, array $phrases, string $where): void
    {
        $spec = is_string($group) || array_is_list($group) ? ['any' => (array) $group] : $group;
        $wanted = array_map([self::class, 'norm'], (array) ($spec['any'] ?? []));
        $part = isset($spec['contains']) ? self::norm((string) $spec['contains']) : null;
        $found = array_values(array_filter($phrases, static function (array $phrase) use ($wanted, $part) {
            $text = self::norm((string) ($phrase['phrase'] ?? ''));

            return $part === null ? in_array($text, $wanted, true) : str_contains($text, $part);
        }));

        if ($found === []) {
            $this->fail("{$where} does not look for " . ($part === null ? self::quoted($spec['any']) : "anything with «{$part}»") . ' (it looks for ' . (implode(', ', array_map(static fn ($phrase) => '«' . ($phrase['phrase'] ?? '') . '»', $phrases)) ?: 'nothing') . ')');

            return;
        }
        if (isset($spec['morphology']) && ! collect($found)->contains(static fn (array $phrase) => in_array($phrase['morphology'] ?? null, (array) $spec['morphology'], true))) {
            $this->fail('«' . $found[0]['phrase'] . '» is matched as ' . ($found[0]['morphology'] ?? 'none') . ', expected ' . implode(' or ', (array) $spec['morphology']));
        }
        if (($spec['digits_flexible'] ?? false) && ! collect($found)->contains(static fn (array $phrase) => ($phrase['digits_flexible'] ?? false) === true)) {
            $this->fail('«' . $found[0]['phrase'] . '» is not matched however it is punctuated');
        }
    }

    /**
     * A folder as the golden set names it ("אבטלה") is the library's folder of
     * that name wherever it sits ("BTL-demo-library/אבטלה"), or one inside it.
     */
    private static function folderIs(string $folder, string $expected): bool
    {
        $folder = trim($folder, '/');

        return $folder === $expected
            || str_ends_with($folder, '/' . $expected)
            || str_starts_with($folder, $expected . '/')
            || str_contains($folder, '/' . $expected . '/');
    }

    private function expectFilter(array $filters, string $name, array $allowed): void
    {
        $value = $filters[$name] ?? null;

        if (is_array($value)) {
            $missing = $name === 'folders'
                ? array_values(array_filter($allowed, static fn ($folder) => ! collect($value)->contains(static fn ($given) => self::folderIs((string) $given, (string) $folder))))
                : array_diff($allowed, $value);
            if ($missing !== []) {
                $this->fail("filter {$name} is [" . implode(', ', $value) . '], expected it to include ' . implode(', ', $missing));
            }

            return;
        }

        if (! in_array($value, $allowed, true)) {
            $this->fail("filter {$name} is " . json_encode($value, JSON_UNESCAPED_UNICODE) . ', expected ' . implode(' or ', array_map(static fn ($item) => json_encode($item, JSON_UNESCAPED_UNICODE), $allowed)));
        }
    }

    private function expectBetween(int $value, array $range, string $what): void
    {
        [$min, $max] = $range;
        if ($value < $min || $value > $max) {
            $this->fail("{$value} {$what}, expected {$min}–{$max}");
        }
    }

    /** @param list<string> $ids */
    private function expectWithinPrevious(array $ids): void
    {
        $before = (array) (((array) ($this->previous?->payload ?? []))['document_ids'] ?? []);
        if ($this->previous === null || $before === []) {
            $this->fail('there is no earlier answer to stay within');

            return;
        }
        if (array_diff($ids, $before) !== []) {
            $this->fail('the scope reaches forms the earlier answer did not find');
        }
    }

    /** @return array<string, string> where => model-written Hebrew */
    private function modelTexts(): array
    {
        $texts = ['title' => (string) ($this->understood['title_he'] ?? '')];
        $clarify = (array) ($this->understood['clarify'] ?? []);
        $texts['the question'] = (string) ($clarify['question_he'] ?? '');
        foreach ((array) ($clarify['options'] ?? []) as $index => $option) {
            $texts['option ' . ($index + 1)] = (string) ($option['label_he'] ?? '');
        }
        $unsupported = (array) ($this->understood['unsupported'] ?? []);
        $texts['the refusal'] = (string) ($unsupported['message_he'] ?? '');

        return array_filter($texts, static fn (string $text) => $text !== '');
    }

    /** @return list<int> every count code put in the answer or the plan */
    private function computedNumbers(): array
    {
        $numbers = [];
        $walk = static function ($value) use (&$walk, &$numbers) {
            if (is_int($value)) {
                $numbers[] = $value;
            } elseif (is_array($value)) {
                array_walk($value, $walk);
            }
        };
        $walk($this->payload);
        $walk((array) ($this->run?->plan ?? []));
        $walk((array) ($this->run?->scope ?? []));
        $walk((array) ($this->run?->counts ?? []));

        return array_values(array_unique($numbers));
    }

    /** @return list<string> */
    private static function numbers(string $text): array
    {
        preg_match_all('/\d+/u', $text, $matches);

        return $matches[0];
    }

    private static function inRequest(string $number, string $request): bool
    {
        return str_contains((string) preg_replace('/\D/u', '', $request), $number) || str_contains($request, $number);
    }

    /** @return list<array<string, mixed>> */
    private static function queryPhrases(array $query): array
    {
        $phrases = [];
        foreach ((array) ($query['all'] ?? []) as $item) {
            if (! is_array($item)) {
                continue;
            }
            if (! empty($item['phrase'])) {
                $phrases[] = $item;
            }
            if (is_array($item['not'] ?? null)) {
                $phrases[] = $item['not'];
            }
        }
        foreach ((array) ($query['any'] ?? []) as $item) {
            if (is_array($item)) {
                $phrases[] = $item;
            }
        }
        foreach ((array) ($query['variants_of'] ?? []) as $wording) {
            $phrases[] = ['phrase' => $wording, 'morphology' => null, 'digits_flexible' => null];
        }

        return $phrases;
    }

    /** @return list<array{find: string, replace: ?string}> */
    private static function pairs(array $rules): array
    {
        $pairs = [];
        foreach ($rules as $rule) {
            match ($rule['type']) {
                'rename_entity' => $pairs[] = ['find' => (string) $rule['find'], 'replace' => (string) $rule['replace']],
                'replace_text' => array_push($pairs, ...array_map(static fn (array $pair) => ['find' => (string) $pair['find'], 'replace' => (string) $pair['replace']], (array) ($rule['pairs'] ?? []))),
                'delete_text' => $pairs[] = ['find' => (string) $rule['find'], 'replace' => null],
                default => null,
            };
        }

        return $pairs;
    }

    private static function pairList(array $pairs): string
    {
        return implode(', ', array_map(static fn (array $pair) => '«' . $pair['find'] . '» → ' . ($pair['replace'] === null ? '∅' : '«' . $pair['replace'] . '»'), $pairs)) ?: 'none';
    }

    private static function quoted(string|array|null $texts): string
    {
        return implode(' / ', array_map(static fn ($text) => $text === null ? '∅' : "«{$text}»", (array) $texts));
    }

    /** Text as a form prints it, for comparing: one kind of quote and dash, no niqqud, single spaces. */
    public static function norm(string $text): string
    {
        $text = (string) \Normalizer::normalize($text, \Normalizer::FORM_C);
        $text = strtr($text, ['״' => '"', '“' => '"', '”' => '"', '„' => '"', '׳' => "'", '‘' => "'", '’' => "'", '־' => '-', '–' => '-', '—' => '-']);
        $text = (string) preg_replace('/[\x{0591}-\x{05C7}]/u', '', $text);
        $text = (string) preg_replace('/\s+/u', ' ', $text);

        return (string) preg_replace('/^[\s"\']+|[\s"\']+$/u', '', $text);
    }

    private function fail(string $failure): void
    {
        $this->failures[] = $failure;
    }
}
