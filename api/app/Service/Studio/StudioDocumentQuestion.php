<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use App\Models\Workspace;
use App\Service\AI\Prompts\Prompt;
use App\Service\AI\Prompts\Studio\StudioDocumentAnswerPrompt;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\EngineFile;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * "שאלה על טופס": what one or two forms say, answered from their stored text
 * with the quotes it rests on.
 *
 * Code finds the forms (the main document of each, the others named), the
 * model answers from their text with quotes, and code then checks every
 * quote against the form — with the matcher the concordance uses, so quote
 * marks, dashes, spacing, niqqud and line breaks do not count — and drops
 * what it cannot find. A sentence with a number that is in no checked quote,
 * not in the question and not the form's own code is dropped too. The
 * engine places each checked quote on its page.
 */
class StudioDocumentQuestion
{
    /** Characters of a form's text the model reads (about 12k tokens). */
    private const MAX_CHARS = 24_000;

    private const MAX_QUOTES = 8;

    public function __construct(
        private StudioFormResolver $resolver,
        private StudioTextAnalyzer $analyzer,
        private DocsEngineClient $engine,
    ) {
    }

    /**
     * @param  list<string>  $forms  the forms as the person named them
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @param  callable(Prompt, string): array  $call  one structured model call, traced and fitted to the turn
     * @param  callable(string, string, ?string): void  $step
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    public function answer(Workspace $workspace, array $forms, string $request, ?array $selection, array &$trace, callable $call, callable $step, float $deadline): array
    {
        $step('read', 'active', self::he('step_find_form'));
        $found = $this->resolver->resolve($workspace, $forms, $selection['document_ids'] ?? null);
        $trace['documents'] = ['forms' => $forms, 'found' => array_map(static fn (StudioDocument $document) => $document->id, $found['documents'])];

        if ($found['too_many']) {
            return $this->clarify(self::he('which_forms'), $found['ambiguous'][0]['candidates'] ?? array_merge(...array_map(static fn (array $entry) => $entry['candidates'], $found['ambiguous'])) ?: $found['documents'], $request, null);
        }
        if ($found['missing'] !== []) {
            $miss = $found['missing'][0];

            return $this->clarify(
                $miss['near'] === [] ? self::he('form_not_found', ['form' => $miss['form']]) : self::he('form_not_found_near', ['form' => $miss['form']]),
                $miss['near'],
                $request,
                $miss['form'],
            );
        }
        if ($found['ambiguous'] !== []) {
            $entry = $found['ambiguous'][0];

            return $this->clarify(self::he('which_form', ['form' => $entry['form']]), $entry['candidates'], $request, $entry['form']);
        }
        if ($found['documents'] === []) {
            return ['clarify', self::he('which_form_none'), ['question_he' => self::he('which_form_none'), 'options' => []]];
        }

        $documents = $found['documents'];
        $forms = [];
        foreach ($documents as $index => $document) {
            $text = StudioTextAnalyzer::canonical((string) StudioDocumentVersion::query()->whereKey($document->current_version_id)->value('text_excerpt'));
            $forms[] = [
                'id' => 'd' . ($index + 1),
                'label' => StudioFormResolver::label($document),
                'title' => (string) $document->title,
                'text' => mb_substr($text, 0, self::MAX_CHARS),
                'truncated' => mb_strlen($text) > self::MAX_CHARS,
                'length' => mb_strlen($text),
            ];
        }
        $step('read', 'done', self::he('step_read_forms', ['forms' => implode(', ', array_map(static fn (StudioDocument $document) => StudioFormResolver::label($document), $documents))]));

        $step('quotes', 'active', self::he('step_quotes'));
        $feedback = null;
        for ($attempt = 1; $attempt <= 2; $attempt++) {
            $raw = $call(new StudioDocumentAnswerPrompt($request, $forms, $feedback), 'document');
            $checked = $this->check($raw, $forms, $request, $documents);
            $trace['validation'][] = ['call' => 'document', 'attempt' => $attempt, 'dropped_quotes' => $checked['dropped'], 'dropped_sentences' => $checked['dropped_sentences']];

            // Asked once more when most of it could not be checked, or nothing in it rests on a quote.
            $offered = count((array) ($raw['quotes'] ?? []));
            if ($attempt === 1 && ($checked['answer'] === '' || $checked['quotes'] === [] || $checked['dropped'] * 2 > $offered) && $deadline - microtime(true) > 120) {
                $feedback = $offered === 0 && $checked['answer'] !== ''
                    ? 'Your answer rests on no quote from the form. If the form does not say what is asked, write that plainly, naming the form, and quote what it does ask on the subject (what to fill in, sign or hand in), copied exactly.'
                    : 'Most quotes were not found in the forms, or the answer stated numbers no quote holds. Quote only words copied exactly from the forms, and write numbers only inside quotes.';

                continue;
            }

            break;
        }

        $quotes = $this->place($checked['quotes'], $documents, $deadline);
        $step('quotes', 'done', StudioHebrew::trans('studio.chat.step_quotes_done', ['count' => count($quotes)], count($quotes)));

        $notes = [];
        foreach ($documents as $index => $document) {
            if ($forms[$index]['truncated']) {
                $notes[] = self::he('form_truncated', ['form' => StudioFormResolver::label($document), 'percent' => (int) floor(100 * self::MAX_CHARS / max(1, $forms[$index]['length']))]);
            }
            $others = $found['others'][$document->id] ?? [];
            if ($others !== []) {
                $notes[] = trans_choice('studio.chat.form_other_versions', count($others), ['form' => StudioFormResolver::label($document), 'count' => count($others), 'kinds' => self::kinds($others)], 'he');
            }
        }
        if ($checked['dropped'] > 0) {
            $notes[] = trans_choice('studio.chat.quotes_dropped', $checked['dropped'], ['count' => $checked['dropped']], 'he');
        }
        if ($checked['dropped_sentences'] > 0) {
            $notes[] = trans_choice('studio.chat.sentences_dropped', $checked['dropped_sentences'], ['count' => $checked['dropped_sentences']], 'he');
        }
        // An answer no checked quote holds up is said to be just that.
        if ($checked['quotes'] === [] && $checked['answer'] !== '') {
            $notes[] = self::he('no_quote');
        }

        $answer = $checked['answer'] !== '' ? StudioHebrew::straightQuotes(self::readable($checked['answer'])) : self::he('form_no_answer');

        return ['document', $answer, [
            'answer_he' => $answer,
            'documents' => array_map(fn (StudioDocument $document, int $index) => [
                'id' => (string) $document->id,
                // The version the answer read, and its quotes were placed on.
                'version_id' => (string) $document->current_version_id,
                'title' => $document->title,
                'form_code' => $document->form_code,
                'folder' => $document->folder,
                'format' => $document->format,
                'truncated' => $forms[$index]['truncated'],
                'other_versions' => array_map(static fn (StudioDocument $other) => [
                    'id' => (string) $other->id,
                    'title' => $other->title,
                    'folder' => $other->folder,
                    'language' => $other->language,
                    'format' => $other->format,
                ], $found['others'][$document->id] ?? []),
            ], $documents, array_keys($documents)),
            'quotes' => $quotes,
            'dropped_quotes' => $checked['dropped'],
            'notes_he' => $notes,
        ]];
    }

    /**
     * The model's answer, checked: its quotes found in their forms (others
     * dropped, with their [n]), numbered again, and the sentences whose
     * numbers nothing checked holds dropped.
     *
     * @param  list<array{id: string, label: string, title: string, text: string, truncated: bool}>  $forms
     * @param  list<StudioDocument>  $documents
     * @return array{answer: string, quotes: list<array{n: int, form: int, text: string}>, dropped: int, dropped_sentences: int}
     */
    public function check(array $raw, array $forms, string $request, array $documents): array
    {
        $byId = [];
        foreach ($forms as $index => $form) {
            $byId[$form['id']] = $index;
        }

        $kept = [];
        $renumber = [];
        $dropped = 0;
        foreach (array_slice(array_values((array) ($raw['quotes'] ?? [])), 0, self::MAX_QUOTES) as $position => $quote) {
            $text = is_array($quote) ? StudioTextAnalyzer::canonical((string) ($quote['text'] ?? '')) : '';
            $form = is_array($quote) ? ($byId[$quote['form'] ?? ''] ?? null) : null;

            if ($form === null || mb_strlen($text) < 2 || mb_strlen($text) > 400 || ! $this->inText($text, $forms[$form]['text'])) {
                $dropped++;

                continue;
            }

            $kept[] = ['n' => count($kept) + 1, 'form' => $form, 'text' => $text];
            $renumber[$position + 1] = count($kept);
        }
        $dropped += max(0, count((array) ($raw['quotes'] ?? [])) - self::MAX_QUOTES);

        // Markers as the client reads them: " [n]", one per quote kept, in
        // ASCII; "[1, 3]" becomes " [1] [3]", a marker of a dropped quote goes.
        $answer = (string) preg_replace_callback('/\s*\[(\d+(?:\s*,\s*\d+)*)\]/u', static fn (array $match) => implode('', array_map(
            static fn (string $n) => isset($renumber[(int) $n]) ? ' [' . $renumber[(int) $n] . ']' : '',
            preg_split('/\s*,\s*/u', $match[1]) ?: [],
        )), trim((string) ($raw['answer_he'] ?? '')));

        // Numbers may come from the question, a checked quote, or the forms' own codes and titles.
        $grounds = implode("\n", [
            $request,
            ...array_column($kept, 'text'),
            ...array_map(static fn (StudioDocument $document) => $document->form_code . ' ' . $document->title, $documents),
        ]);
        // Sentence by sentence, keeping the line breaks of a list.
        $parts = preg_split('/((?<=[.!?:;])[ \t]+|\n+)/u', $answer, -1, PREG_SPLIT_DELIM_CAPTURE) ?: [];
        $known = self::numbersIn($grounds, withRuns: true);
        $written = '';
        $droppedSentences = 0;
        for ($index = 0; $index < count($parts); $index += 2) {
            $sentence = $parts[$index];
            $separator = $parts[$index + 1] ?? '';
            $unknown = array_diff(self::numbersIn((string) preg_replace('/\[\d+\]/u', '', $sentence)), $known);
            if (array_filter($unknown, static fn (string $number) => strlen($number) >= 2) !== []) {
                $droppedSentences++;

                continue;
            }
            $written .= $sentence . $separator;
        }

        return [
            'answer' => trim((string) preg_replace('/\n{3,}/u', "\n\n", $written)),
            'quotes' => $kept,
            'dropped' => $dropped,
            'dropped_sentences' => $droppedSentences,
        ];
    }

    /**
     * Every number written in a text, as its digits ("02-6709000" and
     * "02 - 670 9000" are both 026709000); with `withRuns`, every run of
     * digits in it too, so a number a quote writes inside a longer one counts.
     *
     * @return list<string>
     */
    private static function numbersIn(string $text, bool $withRuns = false): array
    {
        // A number may be spaced ("02 - 670 9000"), but never across a line.
        preg_match_all('/\d(?:[\d\-.\/\x{2010}-\x{2015}\x{05BE}]|[ \t\x{00A0}](?=[\d\-]))*\d|\d/u', $text, $written);
        $numbers = array_map(static fn (string $number) => (string) preg_replace('/\D/u', '', $number), $written[0]);
        if ($withRuns) {
            preg_match_all('/\d+/u', $text, $runs);
            array_push($numbers, ...$runs[0]);
        }

        return array_values(array_unique($numbers));
    }

    /** Whether a quote is in a form's text, read the way the concordance reads it. */
    private function inText(string $quote, string $text): bool
    {
        return preg_match($this->analyzer->phraseRegex($quote, 'none', false), $text) === 1;
    }

    /**
     * Each checked quote with its page and rectangles, where the engine finds
     * it in time; without them a quote still stands.
     *
     * @param  list<array{n: int, form: int, text: string}>  $quotes
     * @param  list<StudioDocument>  $documents
     * @return list<array<string, mixed>>
     */
    private function place(array $quotes, array $documents, float $deadline): array
    {
        $placed = array_map(static fn (array $quote) => [
            'n' => $quote['n'],
            'document_id' => (string) $documents[$quote['form']]->id,
            // As it reads on screen; looked for on the page as the form's text has it.
            'text' => self::readable($quote['text']),
            'page' => null,
            'rects' => [],
            'page_width_pt' => null,
            'page_height_pt' => null,
        ], $quotes);

        foreach ($documents as $form => $document) {
            $mine = array_keys(array_filter($quotes, static fn (array $quote) => $quote['form'] === $form));
            $left = (int) floor($deadline - microtime(true)) - 10;
            if ($mine === [] || $left < 10 || ! $this->engine->isConfigured() || $document->currentVersion === null) {
                continue;
            }

            // Each quote, then the first words of each longer one: a quote
            // the extraction ran across the cells of a table is not found
            // whole on the page, and its first words still show where it is.
            $phrases = [];
            $quoteOf = [];
            foreach ($mine as $index) {
                $quoteOf[count($phrases)] = $index;
                $phrases[] = $quotes[$index]['text'];
            }
            $whole = count($phrases);
            foreach ($mine as $index) {
                $words = preg_split('/\s+/u', trim($quotes[$index]['text'])) ?: [];
                if (count($words) >= self::LEAD_WORDS + 2) {
                    $quoteOf[count($phrases)] = $index;
                    $phrases[] = implode(' ', array_slice($words, 0, self::LEAD_WORDS));
                }
            }

            try {
                $version = $document->currentVersion()->first();
                $hits = (array) ($this->engine->locate(EngineFile::fromVersion($version), $phrases, min(60, $left))['hits'] ?? []);
            } catch (Throwable $exception) {
                Log::info('Studio quote placement skipped', ['document_id' => $document->id, 'error' => $exception->getMessage()]);

                continue;
            }

            // A quote found whole wins over its first words.
            usort($hits, static fn ($a, $b) => ((int) substr((string) ($a['phrase_key'] ?? ''), 1) >= $whole) <=> ((int) substr((string) ($b['phrase_key'] ?? ''), 1) >= $whole));
            foreach ($hits as $hit) {
                $index = $quoteOf[(int) substr((string) ($hit['phrase_key'] ?? ''), 1)] ?? null;
                if ($index === null || $placed[$index]['page'] !== null) {
                    continue;
                }
                $placed[$index]['page'] = (int) ($hit['page'] ?? 0) ?: null;
                $placed[$index]['rects'] = array_values(array_filter((array) ($hit['rects'] ?? []), 'is_array'));
                $placed[$index]['page_width_pt'] = $hit['page_width_pt'] ?? null;
                $placed[$index]['page_height_pt'] = $hit['page_height_pt'] ?? null;
            }
            $unplaced = count(array_filter($mine, static fn (int $index) => $placed[$index]['page'] === null));
            if ($unplaced > 0) {
                Log::info('Studio quotes not found on the page', ['document_id' => $document->id, 'quotes' => count($mine), 'unplaced' => $unplaced]);
            }
        }

        return $placed;
    }

    /** The words of a long quote looked for on its own when the whole quote is not found. */
    private const LEAD_WORDS = 3;

    /**
     * Forms a person can pick from, each option asking again about that one.
     *
     * @param  list<StudioDocument>  $candidates
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function clarify(string $question, array $candidates, string $request, ?string $named): array
    {
        $options = array_map(static function (StudioDocument $document) use ($request, $named) {
            $label = StudioFormResolver::label($document);
            $message = $named !== null && $named !== '' && str_contains($request, $named)
                ? str_replace($named, $document->form_code ?: $document->title, $request)
                : $request . ' — ' . $label;

            return [
                'label_he' => $document->form_code ? $label . ' – ' . $document->title : $label,
                'patch' => ['message' => $message],
                'count' => null,
                'document_ids' => [(string) $document->id],
            ];
        }, array_slice($candidates, 0, 4));

        return ['clarify', $question, ['question_he' => $question, 'options' => $options]];
    }

    /**
     * What a form's other documents are: "בערבית, קובץ Word".
     *
     * @param  list<StudioDocument>  $others
     */
    public static function kinds(array $others): string
    {
        $kinds = [];
        foreach ($others as $other) {
            $kinds[] = match (true) {
                in_array($other->language, ['ar', 'mixed'], true) => self::he('form_kind_arabic'),
                preg_match('/נגיש/u', (string) $other->folder) === 1 => self::he('form_kind_accessible'),
                in_array($other->format, ['docx', 'doc'], true) => self::he('form_kind_word'),
                default => self::he('form_kind_copy'),
            };
        }

        return implode(', ', array_values(array_unique($kinds)));
    }

    /**
     * Form text as it may be shown: no replacement characters (U+FFFD, where
     * the PDF's text could not be read), and a line to fill in as "___",
     * not twenty underscores.
     */
    public static function readable(string $text): string
    {
        $text = (string) preg_replace('/_{4,}/u', '___', str_replace("\u{FFFD}", '', $text));

        return trim((string) preg_replace('/[ \t]{2,}/u', ' ', $text));
    }

    private static function he(string $key, array $replace = []): string
    {
        return StudioHebrew::trans('studio.chat.' . $key, $replace);
    }
}
