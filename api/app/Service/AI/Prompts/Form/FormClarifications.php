<?php

namespace App\Service\AI\Prompts\Form;

use App\Service\AI\HebrewUserCopyGuard;

/**
 * The decisions the generator made on the author's behalf, and had to guess at.
 *
 * A generated form is full of judgements nobody was asked about: whether a
 * quote needs a signature, whether a total includes VAT, whether a health
 * questionnaire needs a consent clause. Today those are made silently and
 * discovered later — or not at all. Roughly a fifth of everything ever
 * generated in production was a second attempt at the same form within half an
 * hour, which is what guessing silently costs.
 *
 * The questions ride in the *same* completion as the blueprint rather than a
 * pass of their own. That is what makes them free: the model has already
 * reasoned about the form, so reporting what it was unsure about costs a few
 * hundred output tokens and no extra request. It also makes the uncertainty
 * real — the model is describing a form it has actually written, not imagining
 * one it might.
 *
 * Nothing here is a gate. The form is complete before a single question is
 * shown, every question arrives pre-answered with its recommended option, and
 * an author who reads none of them is no worse off than before this existed.
 */
final class FormClarifications
{
    /**
     * Three, and frequently zero.
     *
     * The clarification-dialogue literature is consistent that a third round of
     * questions is where users stop answering and start leaving. This is one
     * screen rather than three rounds, which is a materially safer shape, but
     * the ceiling stays low for the same underlying reason: past the third
     * decision the author is no longer reviewing, they are filling in a form
     * about their form.
     */
    public const MAX_QUESTIONS = 3;

    /**
     * Two is the fewest that is a choice at all; beyond four the card list stops
     * being glanceable and starts being read, which is the point at which a
     * business owner skips it.
     */
    public const MIN_OPTIONS = 2;
    public const MAX_OPTIONS = 4;

    /** Long enough to name a decision, short enough to sit in a chip. */
    public const MAX_HEADER_CHARS = 12;

    public const KIND_CHOICE = 'choice';
    /** Answered by picking a picture, not a label — cover images. */
    public const KIND_IMAGE = 'image';
    /** Answered by uploading a file — a logo, a price list, existing paperwork. */
    public const KIND_UPLOAD = 'upload';

    public const KINDS = [self::KIND_CHOICE, self::KIND_IMAGE, self::KIND_UPLOAD];

    /**
     * The response schema fragment.
     *
     * `maxItems` is enforced by the API in strict mode, but every bound here is
     * re-checked in {@see self::sanitize()} anyway: a question list is not worth
     * failing a finished form over, so the repair path has to be able to stand
     * on its own.
     */
    public static function schema(): array
    {
        return [
            'type' => 'array',
            'maxItems' => self::MAX_QUESTIONS,
            'description' => 'Decisions you had to make for the author because the description did not settle them. Return an empty array when the description settled everything — that is the correct answer for a detailed brief, and far better than inventing a question to fill the space.',
            'items' => [
                'type' => 'object',
                'required' => ['header', 'question', 'kind', 'multi_select', 'media_query', 'media_query_en', 'options'],
                'additionalProperties' => false,
                'properties' => [
                    'header' => [
                        'type' => 'string',
                        'description' => 'Two or three Hebrew words naming the decision, at most ' . self::MAX_HEADER_CHARS . ' characters. Shown as a heading above the choice. e.g. "חתימה", "סכום כולל", "תמונת נושא".',
                    ],
                    'question' => [
                        'type' => 'string',
                        'description' => 'The decision, put to the form owner in one plain Hebrew sentence. Speak about their business, never about the form software: "האם הלקוח צריך לחתום על ההצעה?" — never "האם להוסיף שדה signature?". No field types, no English, no jargon.',
                    ],
                    'kind' => [
                        'type' => 'string',
                        'enum' => self::KINDS,
                        'description' => 'How it is answered. "choice" for a decision between written options. "image" when the answer is a picture (a cover image) — the interface shows a photo picker alongside the options. "upload" when the answer is a file the owner already has (a logo, a price list).',
                    ],
                    'multi_select' => [
                        'type' => 'boolean',
                        'description' => 'True when several options can be chosen together ("which of these do you also collect?"). False for a decision between mutually exclusive answers, which is the usual case.',
                    ],
                    'media_query' => [
                        'type' => ['string', 'null'],
                        'description' => 'For kind "image" only: a short Hebrew search phrase for stock photography that suits this business, e.g. "מצלמות אבטחה" or "סטודיו כושר". Null for every other kind.',
                    ],
                    'media_query_en' => [
                        'type' => ['string', 'null'],
                        'description' => 'The same search phrase in English. The photo library holds roughly twice as many results for English, so both are sent. Null for every other kind.',
                    ],
                    'options' => [
                        'type' => 'array',
                        'minItems' => self::MIN_OPTIONS,
                        'maxItems' => self::MAX_OPTIONS,
                        'description' => 'The answers, best first. Exactly one carries recommended=true, unless multi_select is true, in which case every option that should start already chosen carries it.',
                        'items' => [
                            'type' => 'object',
                            'required' => ['label', 'description', 'recommended', 'instruction', 'undo_instruction'],
                            'additionalProperties' => false,
                            'properties' => [
                                'label' => [
                                    'type' => 'string',
                                    'description' => 'The answer in one to five Hebrew words, e.g. "כן, עם חתימה דיגיטלית".',
                                ],
                                'description' => [
                                    'type' => 'string',
                                    'description' => 'One short Hebrew sentence saying what this choice means for the owner or the person filling the form — the consequence, never the mechanism. "כל לקוח יחתום ישירות במסך לפני השליחה." Never "מוסיף שדה מסוג signature".',
                                ],
                                'recommended' => [
                                    'type' => 'boolean',
                                    'description' => 'The answer you already built into the form. Exactly one option per question must set this (or one or more when multi_select is true). It is what the form already does, so choosing it changes nothing — and it is what is applied automatically for owners who asked not to be asked.',
                                ],
                                'instruction' => [
                                    'type' => ['string', 'null'],
                                    'description' => 'Null on the recommended option, because the form already reflects it and choosing it must change nothing. On every other option, a Hebrew instruction describing the change to make to the finished form if the owner picks it, written the way the owner would ask for it: "הסר את שדה החתימה ואת סעיף ההסכמה". These are collected and applied in one pass, so write each one to stand alone.',
                                ],
                                'undo_instruction' => [
                                    'type' => ['string', 'null'],
                                    'description' => 'Only for an option that starts ticked on a multi_select question — null everywhere else, including on every single-choice question. A ticked option describes something the form already has, so the owner unticking it means "take it out": this is the Hebrew instruction that does that, e.g. "הסר את שדה הטלפון". Without it, unticking is a request nothing can carry out.',
                                ],
                            ],
                        ],
                    ],
                ],
            ],
        ];
    }

    /**
     * The section of the generation prompt that governs what gets asked.
     *
     * Question quality is a policy problem, not a formatting one, so most of
     * this is about what *not* to ask. Two failure modes cost far more than a
     * missing question: interrogating an author who already wrote a detailed
     * specification, and burning one of three slots on something the editor
     * makes obvious.
     */
    public static function promptGuidance(): string
    {
        $max = self::MAX_QUESTIONS;

        return <<<EOD
        Clarifications — the decisions you had to guess at:

        Build the complete form first, as instructed above. Then, separately, report up to {$max}
        decisions you made on the author's behalf that they might reasonably have made differently.
        The form is finished and usable either way; these refine it, they never block it.

        How many to ask depends entirely on how much the description settled. Judge it first:

        - A SHORT or VAGUE description — a sentence or two, a trade and a purpose, no field list —
          left you guessing at almost everything you just built. Report 2 or 3 of those guesses.
          Returning none here is the wrong answer: you invented a whole form from one line, and
          pretending otherwise leaves the author to discover your choices by reading the result.
          "טופס הצעת מחיר לחתימת לקוח" is nine words and implies a dozen decisions — whether the
          quote itemises and totals itself, whether the customer signs on screen, whether an ID
          number is needed. Ask about the ones that matter most.

        - A DETAILED description — one that lists its own fields, sections or wording — has already
          answered these. Report NONE. The author has told you what they want; going back to them
          with questions about it is the worst outcome this feature can produce, and an empty array
          is the correct, expected and complete answer. A description transcribed from a scanned
          document is always in this group. Only break this if the description omits something
          load-bearing that the form genuinely cannot work without — not merely something you could
          imagine configuring differently.

        - Anything in between: one or two, about whatever it genuinely left open.

        Do not fill the budget. {$max} is a ceiling, not a target, and the number of questions
        should fall to zero as the description gets more complete. If the only things left to ask
        are small, ask nothing.

        Ask about something only when all of these hold:
        - The description did not settle it, and you had to choose.
        - A different answer would produce a materially different form.
        - Getting it wrong is expensive to discover later, or invisible in the editor.

        Never ask when:
        - The description already answered it, however briefly.
        - The editor makes it obvious and it takes one click to change — colours, fonts, the order
          of two fields, a button label. Never spend a question on these.
        - You are only seeking reassurance ("is this what you wanted?"). Every question must have a
          different form behind each answer.
        - It is a setting on ONE field rather than a decision about the form. This is the most
          common mistake, so it is worth naming exactly: which file types an upload accepts, how
          long an answer may be, whether a notes box is one line or several, what a placeholder
          says, whether one particular field is required. All of these are one click away in the
          editor and none of them is worth a question. A clarification is about what the form is
          for and what it collects — not about how one of its boxes is configured.
        - It is about emails or notifications — who is told about a submission, or whether the
          person filling it in gets a copy. Those are set up once the form is saved, and an answer
          given here could not change them.
        - It is about spam, bots or a captcha. That question is asked for you, in the product's own
          words, whenever it needs asking. Asking it yourself only produces it twice.

        What is worth asking about, drawn from what this product's authors actually build:
        - Signature and consent: whenever the form's purpose is to agree, approve, consent or engage
          — an agreement, a quote for a customer to accept, a health declaration, a waiver — and the
          description does not say whether it is signed, that is a real gap and worth one question.
          It is the single most common thing this product's authors add afterwards. Do not ask it of
          a form that is only collecting details.
        - Money: whether a quote or order should total itself up, and whether the total includes VAT.
        - Health questions: whether a treatment or training form needs a full health questionnaire,
          which is a long section nobody wants added by surprise.
        - Scoring: whether a quiz or survey should score its answers and show a result at the end.
        - Capacity: whether registration should close after a number of places.
        - Identity: whether an ID number is needed, which is intrusive when it is not.
        - A cover image at the top of the form, when the business is visual.
        - The owner's logo, when the form stands in for the business.

        Write for someone who runs a business and has never configured software. Every question is
        about their work: "האם הלקוח צריך לחתום על ההצעה?", not "האם להוסיף שדה חתימה?". Every
        option says what it means for them, not what it does to the JSON.

        Exactly one option per question is `recommended` — the one you already built into the form.
        Its `instruction` is null, because choosing it must change nothing. Every other option
        carries the Hebrew instruction that would make its change to the finished form.

        On a multi_select question every option that starts ticked also needs an
        `undo_instruction`: it describes something the form already has, so unticking it means the
        owner wants it taken out. Leave `undo_instruction` null on every single-choice question and
        on any option that does not start ticked.

        Order questions by how much the answer matters.
        EOD;
    }

    /**
     * Bring the model's questions within the bounds the interface can render,
     * and drop the ones that cannot be repaired.
     *
     * Nothing in here throws. A clarification list is an accessory to a form
     * that has already been generated and paid for, and failing that form over
     * a malformed question — or an English option label — would trade something
     * valuable for something optional.
     *
     * @param  mixed  $raw  the model's `clarifications` value, unvalidated
     * @return list<array<string, mixed>>
     */
    public static function sanitize(mixed $raw): array
    {
        if (! is_array($raw)) {
            return [];
        }

        $clean = [];

        foreach ($raw as $candidate) {
            if (count($clean) >= self::MAX_QUESTIONS) {
                break;
            }

            $question = self::sanitizeQuestion($candidate);

            if ($question !== null) {
                $clean[] = $question;
            }
        }

        return $clean;
    }

    /**
     * @return array<string, mixed>|null null when the question cannot be shown
     */
    private static function sanitizeQuestion(mixed $candidate): ?array
    {
        if (! is_array($candidate)) {
            return null;
        }

        $question = trim((string) ($candidate['question'] ?? ''));
        $header = trim((string) ($candidate['header'] ?? ''));

        if ($question === '' || $header === '') {
            return null;
        }

        // An English question is dropped rather than repaired: there is no
        // Hebrew default to fall back on the way there is for a button label,
        // and a question the author cannot read is worse than no question.
        if (HebrewUserCopyGuard::isUntranslatedEnglish($question) || HebrewUserCopyGuard::isUntranslatedEnglish($header)) {
            return null;
        }

        $kind = (string) ($candidate['kind'] ?? self::KIND_CHOICE);
        if (! in_array($kind, self::KINDS, true)) {
            $kind = self::KIND_CHOICE;
        }

        $multiSelect = (bool) ($candidate['multi_select'] ?? false);
        $options = self::sanitizeOptions($candidate['options'] ?? null, $multiSelect);

        if ($options === null) {
            return null;
        }

        // Every option leaving the form exactly as it is means the question
        // cannot change anything, whichever way it is answered.
        if (! collect($options)->contains(fn (array $option): bool => $option['instruction'] !== null)) {
            return null;
        }

        return [
            'header' => self::truncate($header, self::MAX_HEADER_CHARS),
            'question' => $question,
            'kind' => $kind,
            'multi_select' => $multiSelect,
            'media_query' => $kind === self::KIND_IMAGE ? self::nullableString($candidate['media_query'] ?? null) : null,
            'media_query_en' => $kind === self::KIND_IMAGE ? self::nullableString($candidate['media_query_en'] ?? null) : null,
            'options' => $options,
        ];
    }

    /**
     * @return list<array<string, mixed>>|null null when too few options survive
     */
    private static function sanitizeOptions(mixed $raw, bool $multiSelect): ?array
    {
        if (! is_array($raw)) {
            return null;
        }

        $options = [];

        foreach ($raw as $candidate) {
            if (count($options) >= self::MAX_OPTIONS) {
                break;
            }

            if (! is_array($candidate)) {
                continue;
            }

            $label = trim((string) ($candidate['label'] ?? ''));

            if ($label === '' || HebrewUserCopyGuard::isUntranslatedEnglish($label)) {
                continue;
            }

            $description = trim((string) ($candidate['description'] ?? ''));

            $options[] = [
                'label' => $label,
                // A missing consequence is survivable — the label still reads —
                // so it is emptied rather than costing the whole question.
                'description' => HebrewUserCopyGuard::isUntranslatedEnglish($description) ? '' : $description,
                'recommended' => (bool) ($candidate['recommended'] ?? false),
                'instruction' => self::nullableString($candidate['instruction'] ?? null),
                // Only meaningful on a ticked-by-default multi-select answer,
                // where unticking means "take this back out".
                'undo_instruction' => $multiSelect
                    ? self::nullableString($candidate['undo_instruction'] ?? null)
                    : null,
            ];
        }

        if (count($options) < self::MIN_OPTIONS) {
            return null;
        }

        return self::repairRecommended($options, $multiSelect);
    }

    /**
     * Guarantee the recommended answer the interface and the automatic mode both
     * depend on.
     *
     * "Exactly one option is recommended" cannot be stated in JSON Schema, so
     * strict mode will happily return a question with none or with three. Both
     * are repaired rather than rejected: the automatic mode has to have exactly
     * one answer to apply, and the badge has to have exactly one home, but
     * neither is worth discarding a good question over.
     *
     * The first option is promoted when the model names none, because it is
     * asked to order options best-first.
     *
     * @param  list<array<string, mixed>>  $options
     * @return list<array<string, mixed>>
     */
    private static function repairRecommended(array $options, bool $multiSelect): array
    {
        $recommended = array_keys(array_filter($options, fn (array $option): bool => $option['recommended']));

        if ($multiSelect) {
            // Several pre-ticked answers are the point of a multi-select, so only
            // the "none at all" case needs a hand.
            if ($recommended === []) {
                $options[0]['recommended'] = true;
                $recommended = [0];
            }

            // The same no-op rule the single-select branch enforces below, and
            // for the same reason: a ticked-by-default answer describes what the
            // form already does, so re-applying its instruction would ask for
            // work that has been done. Without this, ticking any *other* option
            // re-sends "add a phone field" for a form that already has one.
            foreach ($recommended as $index) {
                $options[$index]['instruction'] = null;
            }

            return array_values($options);
        }

        $keep = $recommended[0] ?? 0;

        foreach (array_keys($options) as $index) {
            $options[$index]['recommended'] = $index === $keep;
        }

        // Choosing the recommended answer must be a no-op, whatever the model
        // attached to it: the form already reflects it, so re-applying an
        // instruction would undo the thing it describes.
        $options[$keep]['instruction'] = null;

        // Nothing can be "unticked" when exactly one answer stands, so an undo
        // here would only be an instruction nobody can reach.
        foreach (array_keys($options) as $index) {
            $options[$index]['undo_instruction'] = null;
        }

        return array_values($options);
    }

    private static function nullableString(mixed $value): ?string
    {
        if (! is_string($value)) {
            return null;
        }

        $trimmed = trim($value);

        return $trimmed === '' ? null : $trimmed;
    }

    /**
     * Shorten a header to fit its chip without breaking the last word.
     *
     * The model is told to stay within the limit and mostly does, so this runs
     * rarely — which is exactly why the naive version survived: a hard cut at
     * character 12 turns "אישור תשלומים" into "אישור תשלומי" and "פרטי יצירת
     * קשר" into "פרטי יצירת ק". Hebrew has no visible ellipsis convention here
     * and the chip has no room for one, so the honest repair is to drop the
     * word that does not fit rather than to publish half of it.
     *
     * A single word longer than the limit has no boundary to fall back to. It
     * is cut, because an empty chip is worse than a clipped one.
     */
    private static function truncate(string $value, int $limit): string
    {
        if (mb_strlen($value) <= $limit) {
            return $value;
        }

        $slice = mb_substr($value, 0, $limit);

        // The last word survived intact in two cases: the slice itself ended on
        // a space, or the very next character is one. Checking only the latter
        // throws away a whole complete word — "חתימת הלקוח והטכנאי" was cut to
        // "חתימת" instead of "חתימת הלקוח".
        if (str_ends_with($slice, ' ') || mb_substr($value, $limit, 1) === ' ') {
            return rtrim($slice);
        }

        $lastSpace = mb_strrpos($slice, ' ');

        return $lastSpace === false ? $slice : rtrim(mb_substr($slice, 0, $lastSpace));
    }
}
