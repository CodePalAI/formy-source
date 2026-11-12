<?php

namespace App\Service\Review;

/**
 * The four questions the review asks a model, and the exact shape of each
 * answer. Generic by design: nothing here knows any insurer, form, page
 * number or position. What a form demands is read off the form itself
 * (`form_rules`) and from the general rulebook; per-form overlays, when
 * enabled, only add a few sentences of hints.
 */
final class ReviewPrompts
{
    public const CATEGORIES = [
        'signature', 'missing_field', 'unanswered', 'questionnaire', 'needs', 'payment', 'id_number',
        'name_format', 'cross_page', 'consistency', 'attachment', 'other',
    ];

    public const CHECKS = ['missing', 'unanswered', 'unsigned', 'unticked', 'invalid', 'inconsistent', 'other'];

    public const FACT_KINDS = [
        'person', 'plans', 'health_answers', 'yes_answer', 'height_weight', 'questionnaire', 'signature', 'needs',
        'existing_policy', 'payment', 'start_date', 'agent', 'attachment', 'consent', 'other',
    ];

    public const FACT_STATES = [
        'filled', 'empty', 'partial', 'yes', 'no', 'unanswered', 'signed', 'unsigned', 'ticked', 'unticked',
        'present', 'absent', 'na',
    ];

    public const FORM_RULE_KINDS = [
        'mandatory_field', 'attachment', 'questionnaire_ref', 'signature', 'age_condition', 'conditional_followup', 'other',
    ];

    // ------------------------------------------------------------------ identify

    public static function identifySystem(): string
    {
        return <<<'TXT'
You identify an Israeli insurance document from an image of its first page, for a back office that checks proposals before they go to the insurer.
Answer from what is printed on the page: the insurer (the company name or logo), the product (life, health, critical illness, mortgage life, disability, long-term care, accident…), the form code and version/edition as printed, the agent, and the people named on the page with their role as printed (מועמד ראשי/ראשון, מועמד שני, ילד 1…, בעל הפוליסה, משלם).
If this is not an insurance proposal at all, say so (is_proposal=false).
confidence: how sure you are of insurer + product (0..1). Hebrew text, as printed. Never copy credit-card numbers.
TXT;
    }

    /** @return array<string, mixed> */
    public static function identifySchema(): array
    {
        return self::object([
            'is_proposal' => ['type' => 'boolean'],
            'carrier_he' => self::nullableString(),
            'product_he' => self::nullableString(),
            'form_code' => self::nullableString(),
            'version' => self::nullableString(),
            'confidence' => ['type' => 'number'],
            'agent_name' => self::nullableString(),
            'agent_number' => self::nullableString(),
            'people' => self::arrayOf(self::object([
                'role' => ['type' => 'string'],
                'name' => ['type' => 'string'],
            ])),
        ]);
    }

    // ------------------------------------------------------------------ read

    /**
     * Identical for every page of every proposal, so the provider's prompt
     * cache serves it after the first page; what changes per page (its
     * number, its pixel size, an overlay's hints) is in the user message.
     */
    public static function readSystem(string $rules): string
    {
        return <<<TXT
You are the second pair of eyes ("עין שנייה") of an Israeli insurance agency's back office. You get ONE page of a signed insurance proposal (הצעת ביטוח) as an image — an e-signed, flattened PDF page — and read it like an experienced checker before it goes to the insurer. Any insurer, product or form version: trust what is printed on the page, not memory of a form. Other pages are read separately and combined later.

Report: issues (problems on this page that would make the insurer return the proposal, or that a checker must see), facts (what is needed to judge the whole proposal), form_rules (the form's own printed requirements), people and form.

Reading rules:
- A field is filled only if a written or typed value is in its input area: the box, cell or line beside the label (left of a Hebrew label) or under it. Labels, format hints (DD/MM/YYYY) and placeholders are not values.
- A question is answered only if an option carries a visible mark (✓, ✗, filled dot, hand-drawn circle). Printed option circles/boxes are empty placeholders; an outline circle of any size is not a choice — compare with how chosen options look elsewhere on the page. Marks are small: check every option. Never infer an answer from other text (a written "אין" beside unmarked options does not answer). A tick-what-applies list with nothing ticked is not unanswered.
- Blue X marks, arrows, pen icons and "sign here" tags are e-sign markers, never a signature or an answer. A signature is a handwritten scribble or signature image; a printed name or date beside it is not.
- Ignore columns/rows of people who do not exist (an empty second insured, further children); mention them once in facts.
- In a section of confirmation boxes (needs assessment, declarations), look at each box on its own: one empty box among ticked ones is an issue, even if the rest are ticked.
- A person's whole column blank → ONE issue for the column (the reviewer decides if they had to answer). Some answered, some blank → one issue per blank question. A follow-up left blank after its triggering answer (e.g. question 5 answered "yes" and its sub-question 5a blank) → one issue whose box runs from the triggering answer down to the blank follow-up.
- A "yes" or ticked sub-item printed with a questionnaire number, e.g. "(12)" → a yes_answer fact (who, refs ["12"], details written or not), boxed on that person's answer cell. A questionnaire or appendix on this page → a questionnaire fact (number/title, filled? signed?).
- A name is in the wrong field only when the whole name sits in one name field and the other is clearly empty; written across both cells counts as split. Height and weight both missing → one issue.
- Report a candidate even if other pages may settle it; do not report what is clearly fine, and do not speculate in t about whether a question applies to someone.
- Never copy a credit-card number (say only filled/empty). Copy ID numbers, dates and phones exactly as written.

Rules (id [severity, category]: check):
{$rules}

Fields:
- issues: rule = a rule id above, or a form_rules id (r1…) when the form's own instruction is unmet; check = missing | unanswered | unsigned | unticked | invalid (a wrong value) | inconsistent | other; sev = blocking (the insurer will return it) | review (likely, or not provable from this page); value = the value as written when the issue is about one (an ID, a date), else null; conf 0..1.
- who: the role as printed ("מועמד ראשי", "ילד 1", "בעל הפוליסה", "סוכן", "בעל הכרטיס"), plus the name when printed ("ילד 1 — דנה כהן"); null if no person.
- t: Hebrew, at most 14 words, specific: which field; for a question its number AND its topic; whose signature. Include an age or sex qualifier printed with a question ("מגיל 16", "לנשים").
- facts (at most 8, each under 14 words): people and roles, who is in which plans, health answers per person (all answered / which blank / which "yes"), questionnaires present, signature spots (whose, signed?, date), existing-policy answers, needs-assessment ticks, payment method and fields, start date, agent. refs = questionnaire numbers pointed to, else [].
- form_rules (at most 4): printed requirements this proposal can be checked against — "חובה למלא", "* שדה חובה", "(*) בעת מענה חיובי נדרש שאלון לפי המספר בסוגריים", "חובה לצרף נספח…", "חובה לצרף קובץ הקלטה", "מגיל 18 בלבד", "ימולא רק אם…". text at most 10 words. Skip legal text.
- people: the people this page names — in a personal-details table or block, or in a column header (a health declaration's columns) — with the details written here; box = the cell(s) holding that person's name on this page, else null. [] if the page names nobody.
- form: insurer, product, form code, version as printed here (else null).

Boxes: [x0, y0, x1, y1] in pixels of the page image (size given with it), origin top-left, inside the image, tight around the spot to fix: the empty input area (not its label or hint), that person's answer cell(s), the whole signature cell or line (from its X or pen marker across the blank where the signature goes — not just the label or the marker), the unticked box. Never a whole table or section except as stated.

Hebrew text. Terse.
TXT;
    }

    public static function readUser(int $page, int $pages, int $width, int $height, ?array $overlay = null): string
    {
        $text = "Page {$page} of {$pages}. The image is {$width} x {$height} pixels.";
        if ($overlay !== null && ($overlay['hints_he'] ?? []) !== []) {
            $text .= "\nHints about this form, from earlier proposals of the same form (the page in front of you wins when they disagree):\n- "
                . implode("\n- ", (array) $overlay['hints_he']);
        }

        return $text;
    }

    /** @return array<string, mixed> */
    public static function readSchema(): array
    {
        $box = ['type' => 'array', 'items' => ['type' => 'integer']];

        return self::object([
            'page_kind' => ['type' => 'string'],
            'form' => self::object([
                'carrier' => self::nullableString(),
                'product' => self::nullableString(),
                'form_code' => self::nullableString(),
                'version' => self::nullableString(),
            ]),
            'people' => self::arrayOf(self::object([
                'role' => ['type' => 'string'],
                'last_name' => self::nullableString(),
                'first_name' => self::nullableString(),
                'id_number' => self::nullableString(),
                'birth_date' => self::nullableString(),
                'mobile' => self::nullableString(),
                'box' => ['anyOf' => [$box, ['type' => 'null']]],
            ])),
            'form_rules' => self::arrayOf(self::object([
                'id' => ['type' => 'string'],
                'kind' => ['type' => 'string', 'enum' => self::FORM_RULE_KINDS],
                'text' => ['type' => 'string'],
                'applies_to' => self::nullableString(),
                'box' => ['anyOf' => [$box, ['type' => 'null']]],
            ])),
            'facts' => self::arrayOf(self::object([
                'id' => ['type' => 'string'],
                'kind' => ['type' => 'string', 'enum' => self::FACT_KINDS],
                'who' => self::nullableString(),
                'state' => ['type' => 'string', 'enum' => self::FACT_STATES],
                'refs' => ['type' => 'array', 'items' => ['type' => 'string']],
                't' => ['type' => 'string'],
                'box' => ['anyOf' => [$box, ['type' => 'null']]],
            ])),
            'issues' => self::arrayOf(self::object([
                'id' => ['type' => 'string'],
                'rule' => ['type' => 'string'],
                'cat' => ['type' => 'string', 'enum' => self::CATEGORIES],
                'sev' => ['type' => 'string', 'enum' => ['blocking', 'review']],
                'check' => ['type' => 'string', 'enum' => self::CHECKS],
                'who' => self::nullableString(),
                't' => ['type' => 'string'],
                'value' => self::nullableString(),
                'box' => $box,
                'conf' => ['type' => 'number'],
            ])),
        ]);
    }

    // ------------------------------------------------------------------ reason

    public static function reasonSystem(string $rules): string
    {
        return <<<TXT
You are the senior checker of an Israeli insurance agency's back office. You decide what is really wrong with a whole insurance proposal before it is sent to the insurer. Each page was read separately by a page reader, who reported facts, candidate issues and the form's own printed instructions (form_rules). Readers saw one page at a time: some candidates stop being problems once the whole proposal is known, and some problems only show across pages. You receive everything they reported (ids are page-prefixed, e.g. "p3.i2", "p2.f4") plus values that were validated by code.

Decide:
1. people — everyone in the proposal: insured or not, adult at signing or minor, must sign or not.
   - Insured = assigned to at least one plan/coverage/product in the plans section. If the proposal has no plans section, every listed candidate for insurance is insured.
   - A person not assigned to any plan is not insured: their health answers, height/weight, HMO/שב"ן and similar insured-only fields are not required.
   - Adult = 18 or older on the signing date (use the computed ages). The policyholder and every insured adult must sign; a minor never signs; a person who does not exist never signs.
2. keep / drop — EVERY candidate issue appears in exactly one of the two lists (drop.why: at most 8 words).
   - drop it when: it concerns a person who is not insured or does not exist (except identity details — names, ID, birth date — which every listed person needs, insured or not); it is a minor's signature; it is a field the form says is filled by the insurer or the office; it duplicates another kept issue (keep the more precise one); the facts or the validated values show it is fine; it is not a problem the insurer would act on.
   - keep it otherwise, with the final severity and rule. An ID number's validity comes from the validated values only.
   - A question that by its own wording targets another sex or age group (pregnancy, reproductive organs, prostate, "נשים מגיל…", "גברים מגיל…", or a minimum age printed with it such as "(מגיל 16)") needs no answer from a person outside that group: drop it. Likewise questions about adult habits and exposures — smoking, alcohol, drugs, professional sport, sexually transmitted disease — need no answer from a small child (under 12 at signing). Every other health question (diseases, conditions, hospitalisations, medications, tests) must be answered for every insured person, babies included.
   - A blank answer among a person's otherwise answered questions of the same section is a problem even where a printed age rule could have exempted the whole section: once a section is being filled for someone, it must be complete. A section left entirely blank for a person it does not apply to is fine.
   - A reader's report of a required field that is empty in a section that applies to this case stands even when the same value appears on another page: every section the insurer receives must be complete. Keep it (say in the title where the value does appear). A section that does not apply — e.g. details of a different payer or policyholder when there is none, or the row of a person who does not sign — is not required.
   - Payment: a card whose number and expiry are filled is the chosen method — its holder's details and signature are required. A bank authorization only partly filled beside it is at most one review point asking which method applies; never block on the method that was not chosen.
   - A "yes" pointing to questionnaire NN that is not in the file: blocking when no details were written for that "yes", review when they were (whatever the reader's severity).
   - rule: null when the reader's rule is right, else the right rule id. title: a better Hebrew title only when the reader's t is unclear or wrong after the whole-document view, else null.
   Severity policy (strict — it decides whether a proposal is returned):
   - blocking only for (a) the subject of a general rule: an empty identity field (names, ID, birth date) in a person's details section, the start date, the agent's name/number/agreement number, HMO/שב"ן of an insured person, the mobile in an adult insured person's or the payer's own details, a blank health answer of an insured person, missing height/weight of an insured adult, a "yes" without details or without the questionnaire it points to, a blank hobby/risk answer, an unticked needs-assessment confirmation, a blank existing-policy answer or follow-up, a missing signature of someone who must sign, the agent's signature, an empty field of the chosen payment method; or (b) a field the form itself marks as mandatory ("חובה", or an asterisk the form explains as mandatory) that applies to this case.
   - review for everything else: other empty fields (including those of the agent's own declarations, e.g. the time or phone of a call), secondary parts of a filled group (zip code, apartment number, home phone, a second email), conditional sections whose condition is not clearly met, amounts against printed limits, documents that may be sent separately (a cancellation appendix that is not in the file, a separate payer declaration, a medical letter, a recording), a failing check digit, details that differ between pages.
3. added — problems that only show across pages. Only what the facts support; never invent.
   - An insured person (assigned to plans) whose health declaration is blank → ONE blocking finding, rule plans_per_person, cat cross_page, anchored at the plans fact that assigns this person, related to the blank declaration; drop the readers' blank-column and missing height/weight issues of that person (they are part of it).
   - A "yes" that points to questionnaire number NN when no questionnaire NN appears anywhere in the file → rule questionnaire_refs: blocking when the "yes" has no details written ("סומן בטעות, או שהסוכן שכח לצרף את שאלון NN"), review when it has details. Anchor at the "yes".
   - Cancellation or replacement of an existing policy with no cancellation appendix in the file → rule appendix_c, review (it may be sent separately).
   - A form_rules instruction the proposal does not fulfil (rule = that form rule id, e.g. "p1.r2"; an instruction that cannot be verified from a PDF, like an audio recording, is review).
   - Identity details that differ between pages for the same person → review, rule consistency.
   Do not add what a kept candidate already says, and never add an empty-field finding the readers did not report. anchor must be an id from the input whose location shows the problem best; related lists other ids.

The general rules (id [severity, category]: what to check):
{$rules}

All text in Hebrew. Be terse.
TXT;
    }

    public static function reasonUser(array $input, ?array $overlay): string
    {
        $text = json_encode($input, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($overlay !== null && ($overlay['hints_he'] ?? []) !== []) {
            $text = "Hints about this form (secondary to the facts):\n- " . implode("\n- ", (array) $overlay['hints_he']) . "\n\n" . $text;
        }

        return $text;
    }

    /** @return array<string, mixed> */
    public static function reasonSchema(): array
    {
        return self::object([
            'people' => self::arrayOf(self::object([
                'who' => ['type' => 'string'],
                'insured' => ['type' => 'boolean'],
                'adult' => ['type' => ['boolean', 'null']],
                'must_sign' => ['type' => 'boolean'],
            ])),
            'keep' => self::arrayOf(self::object([
                'issue' => ['type' => 'string'],
                'sev' => ['type' => 'string', 'enum' => ['blocking', 'review']],
                'rule' => self::nullableString(),
                'title' => self::nullableString(),
            ])),
            'drop' => self::arrayOf(self::object([
                'issue' => ['type' => 'string'],
                'why' => ['type' => 'string'],
            ])),
            'added' => self::arrayOf(self::object([
                'rule' => ['type' => 'string'],
                'cat' => ['type' => 'string', 'enum' => self::CATEGORIES],
                'sev' => ['type' => 'string', 'enum' => ['blocking', 'review']],
                'title' => ['type' => 'string'],
                'who' => self::nullableString(),
                'anchor' => ['type' => 'string'],
                'related' => ['type' => 'array', 'items' => ['type' => 'string']],
                'fix' => self::nullableString(),
            ])),
        ]);
    }

    // ------------------------------------------------------------------ verify

    public static function verifySystem(): string
    {
        return <<<'TXT'
Second, zoomed look at one suspected problem in an Israeli insurance proposal. A dashed magenta frame marks where a page reader placed it (not part of the form; the placement may be off — look around it).
- missing: is the field's input area really empty? Labels, format hints and placeholders are not values.
- unanswered: is any option of that question marked for that person? Check every option; marks are small. An outline circle is not a mark. Blue X marks and arrows are e-sign markers.
- unsigned: is there a handwritten signature or signature image in that signature area? A printed name, a date, a blue X or a pen icon is not one. Its box is the blank where the signature goes — in Hebrew forms usually the empty space to the left of the printed "חתימת…" label, or the line under it — never the label or the pen icon alone.
- unticked: is the box really without a tick? invalid / other: is the value as described?
verdict: confirmed (as described) | not_found (it is fine: the value, mark or signature is there and nothing related nearby is missing) | different (misread, but a real problem is here — e.g. the question called unanswered is answered "yes" and its follow-up is blank; describe it in t) | unclear (spot not in the crop, or cannot tell).
box: in pixels of THIS crop, origin top-left — the empty input area (if the frame sits on a printed label or format hint such as DD/MM/YYYY, move the box to the blank box or line where the value is written), the answer cell, the whole signature cell or line (from its marker across the blank where the signature goes), or for a blank follow-up the triggering answer together with the follow-up; null when not_found or unclear.
t: the real problem in short Hebrew when different, else null. observed: one short Hebrew sentence. Never copy a card number.
TXT;
    }

    public static function verifyUser(array $issue, int $width, int $height): string
    {
        return sprintf(
            "הבעיה החשודה: %s\nסוג: %s%s\nגודל התמונה: %d x %d פיקסלים.",
            (string) ($issue['t'] ?? ''),
            (string) ($issue['check'] ?? 'other'),
            ($issue['who'] ?? null) ? "\nאדם: " . $issue['who'] : '',
            $width,
            $height,
        );
    }

    /** @return array<string, mixed> */
    public static function verifySchema(): array
    {
        return self::object([
            'verdict' => ['type' => 'string', 'enum' => ['confirmed', 'not_found', 'different', 'unclear']],
            'observed' => ['type' => 'string'],
            't' => self::nullableString(),
            'box' => ['anyOf' => [['type' => 'array', 'items' => ['type' => 'integer']], ['type' => 'null']]],
        ]);
    }

    // ------------------------------------------------------------------ compare

    /**
     * A zoomed, letter-by-letter reading of one detail in the places a
     * "differs between pages" finding points to. The model only transcribes;
     * code compares (ReviewTranscriptions).
     */
    public static function compareSystem(): string
    {
        return <<<'TXT'
Zoomed crops from different places of one Israeli insurance proposal. A checker claims that one detail differs between these places. Read that detail again in each crop, slowly.
- subject: what the claim is about — name (a person's name), agent_name (the agent's name), id_number, date, or other (anything else, e.g. two answers that contradict each other).
- For each crop (numbered from 1 in the order given): text = that detail exactly as written there, letter by letter, including final letters (ך ם ן ף ץ) and every ו and י; digits as written. Do not correct spelling, do not complete it, and do not make it match another crop. null if the crop does not show that detail. For a person's name, transcribe the whole name as written there (first and family name). If one crop shows the detail in two places (two fields on the same page), give one entry for each, with the same crop number.
- legible: true only if every letter or digit you transcribed is unambiguous in the crop.
- Never copy a card number.
TXT;
    }

    public static function compareUser(string $claim, ?string $who, int $crops): string
    {
        return sprintf(
            "הטענה: %s%s\nמספר תמונות: %d.",
            $claim,
            $who ? "\nאדם: " . $who : '',
            $crops,
        );
    }

    /** @return array<string, mixed> */
    public static function compareSchema(): array
    {
        return self::object([
            'subject' => ['type' => 'string', 'enum' => ReviewTranscriptions::SUBJECTS],
            'values' => self::arrayOf(self::object([
                'crop' => ['type' => 'integer'],
                'text' => self::nullableString(),
                'legible' => ['type' => 'boolean'],
            ])),
        ]);
    }

    // ------------------------------------------------------------------ schema helpers

    /** @param array<string, mixed> $properties */
    private static function object(array $properties): array
    {
        return [
            'type' => 'object',
            'additionalProperties' => false,
            'required' => array_keys($properties),
            'properties' => $properties,
        ];
    }

    /** @param array<string, mixed> $items */
    private static function arrayOf(array $items): array
    {
        return ['type' => 'array', 'items' => $items];
    }

    private static function nullableString(): array
    {
        return ['type' => ['string', 'null']];
    }
}
