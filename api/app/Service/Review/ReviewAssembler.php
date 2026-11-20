<?php

namespace App\Service\Review;

/**
 * Turns what the readers, the reasoner, the verifier and the validators said
 * into the document's answer: numbered findings pinned to pages, the
 * checklist, the people, the form, the verdict and the texts.
 *
 * Everything that can be decided by code is decided here, after the model:
 * an ID number's validity, a box that has to stay on its page, a duplicate,
 * a finding a zoomed look disproved, a page that could not be read. When a
 * stage failed, the answer says so — it never reads as a clean pass.
 */
class ReviewAssembler
{
    /** Questions only adults answer: habits and exposures, sexual and reproductive health. */
    private const ADULT_ONLY = '/עישון|סיגר|אלכוהול|משקה|סמים|קנאביס|ספורט מקצועני|ספורט מקצועי|ספורט תחרותי|הריון|הריונ|רבייה|פוריות|מין והרבייה|מחלות מין|ערמונית|גינקולוג|נשים בלבד|גברים בלבד/u';

    private const CATEGORY_RULES = [
        'signature' => 'signatures',
        'missing_field' => 'mandatory_marked',
        'unanswered' => 'health_all_answered',
        'questionnaire' => 'questionnaire_refs',
        'needs' => 'needs_assessment',
        'payment' => 'payment',
        'id_number' => 'id_number',
        'name_format' => 'person_name',
        'cross_page' => 'plans_per_person',
        'consistency' => 'consistency',
        'attachment' => 'form_instructions',
        'other' => 'form_instructions',
    ];

    /**
     * The tier of each kind of finding the rules do not block, in one place.
     * Calibrated on proposals the customer itself marks valid (2026-10-20):
     * those must read "מוכן להגשה", so what they carry is a note. Review is
     * left for what a person must settle before submitting.
     */
    public const TIERS = [
        // An ID number whose 9 digits fail only the check digit (a missing or short one blocks).
        'id_checksum' => 'note',
        // A name or ID that differs between pages, even when a zoomed reading confirms it.
        'differs_between_pages' => 'note',
        // A document the proposal refers to and the file lacks, once its triggering answer is
        // answered or detailed: נספח ג׳, a numbered questionnaire, a payer declaration, a recording.
        // A "yes" with no detail at all and an unanswered question still block.
        'document_missing' => 'note',
        // The extended health declaration a form requires above its printed age limit.
        'age_declaration' => 'review',
        // Which payment method applies, beside a chosen and complete one.
        'payment_method' => 'note',
        // A name left blank where a health declaration repeats it, for a person named elsewhere.
        'repeated_name' => 'note',
        // An instruction of the form the PDF cannot show fulfilled.
        'form_instruction' => 'review',
        // A page or the cross-check that did not complete: never read as a pass.
        'system' => 'review',
        'other' => 'note',
    ];

    public function __construct(private ReviewRulebook $rulebook)
    {
    }

    /**
     * @param  array<int, array<string, mixed>>  $reads  page => normalised reader answer
     * @param  list<int>  $failedPages
     * @param  array<string, array<string, mixed>>  $people  validated people (ReviewPeople::validate)
     * @param  array<string, mixed>|null  $reason  the reasoner's answer, null when it failed
     * @param  array<string, array<string, mixed>>  $verifications  issue id => {verdict, observed, box}
     * @param  array<string, mixed>|null  $identify
     * @param  array{key: string, he: string}|null  $textCarrier
     * @param  array<string, mixed>|null  $overlay
     * @param  array<string, array<string, mixed>>  $comparisons  draft key => ReviewTranscriptions::judge() + subject
     * @return array<string, mixed>
     */
    public function assemble(
        int $pageCount,
        array $reads,
        array $failedPages,
        array $people,
        ?array $reason,
        array $verifications,
        ?array $identify,
        ?array $textCarrier,
        ?array $overlay,
        array $comparisons = [],
    ): array {
        [$issues, $facts, $formRules] = self::index($reads);
        $notes = $reason === null ? ['reason_failed'] : [];
        $drafts = $this->drafts($issues, $facts, $formRules, $people, $reason, $verifications);

        // 3. A zoomed look disproves, confirms or sharpens.
        foreach ($drafts as $key => $draft) {
            $check = $verifications[$key] ?? null;
            if ($check === null) {
                continue;
            }
            if ($check['verdict'] === 'not_found') {
                unset($drafts[$key]);

                continue;
            }
            $drafts[$key]['verification'] = ['verdict' => $check['verdict'], 'observed' => $check['observed'] ?? null];
            if (in_array($check['verdict'], ['confirmed', 'different'], true)) {
                // A second look that found the real problem in place of the misread one
                // replaces the title; either way the spot is confirmed at zoom.
                $drafts[$key]['verified'] = true;
                if ($check['verdict'] === 'different' && ($check['t'] ?? null) !== null) {
                    $drafts[$key]['title'] = $check['t'];
                }
                if (($check['box'] ?? null) !== null && self::takeSharperBox($drafts[$key]['bbox'], $check['box'])) {
                    $drafts[$key]['bbox'] = $check['box'];
                }
            }
        }

        // 3b. A detail said to differ between pages, read again letter by letter
        // in each place: the same (or a common misread) goes; a confirmed
        // difference stays, verified.
        foreach ($drafts as $key => $draft) {
            if ($draft['category'] !== 'consistency') {
                continue;
            }
            $compared = $comparisons['drafts'][$key] ?? self::groupFor($draft, $comparisons['groups'] ?? []);
            $drafts[$key]['subject'] = self::subjectOf($draft, $compared['subject'] ?? null);
            if ($compared === null) {
                continue;
            }
            if (in_array($compared['verdict'], ['same', 'misread'], true)) {
                unset($drafts[$key]);

                continue;
            }
            $drafts[$key]['compared'] = $compared['verdict'];
            if ($compared['verdict'] === 'mismatch') {
                $drafts[$key]['verified'] = true;
                $drafts[$key]['verification'] = ['verdict' => 'confirmed', 'observed' => self::comparedText($drafts[$key]['subject'], $compared['values'] ?? [])];
            }
        }

        // 4. Pages nobody could read are said out loud, never skipped.
        foreach ($failedPages as $page) {
            $drafts['unread:' . $page] = [
                'key' => 'unread:' . $page, 'source' => 'system', 'page' => $page, 'bbox' => null,
                'rule' => 'form_instructions', 'form_rule' => null, 'severity' => 'review', 'category' => 'other',
                'check' => 'other', 'title' => "עמוד {$page} לא נקרא — יש לבדוק אותו ידנית", 'who' => null, 'value' => null,
                'confidence' => 1.0, 'related' => [], 'fix' => 'לעבור על העמוד בעין, או להריץ את הבדיקה שוב.',
            ];
        }
        if ($reason === null && $issues !== []) {
            $drafts['unreasoned'] = [
                'key' => 'unreasoned', 'source' => 'system', 'page' => null, 'bbox' => null, 'rule' => 'consistency',
                'form_rule' => null, 'severity' => 'review', 'category' => 'other', 'check' => 'other',
                'title' => 'הבדיקה הצולבת בין העמודים לא הושלמה — חלק מהממצאים אולי אינם חלים על המקרה',
                'who' => null, 'value' => null, 'confidence' => 1.0, 'related' => [],
                'fix' => 'להריץ את הבדיקה שוב, או לעבור על הממצאים בעין.',
            ];
        }

        foreach ($drafts as $key => $draft) {
            if ($draft['severity'] === 'blocking' && self::repeatedName($draft, $reads, $facts, $people)) {
                $drafts[$key]['policy'] = 'repeated_name';
            }
            $drafts[$key]['severity'] = self::tier($drafts[$key]);
        }

        $partial = $failedPages !== [] || $reason === null;
        $findings = $this->finalize(self::mergeAlike($this->dedupe(array_values($drafts))), $formRules);
        $checks = $this->checks($findings, $facts, $formRules, $people, $partial);
        $open = array_values(array_filter($findings, static fn ($f) => $f['status'] === 'open'));
        $blocking = count(array_filter($open, static fn ($f) => $f['severity'] === 'blocking'));
        $review = count(array_filter($open, static fn ($f) => $f['severity'] === 'review'));
        $noteCount = count(array_filter($open, static fn ($f) => $f['severity'] === 'note'));
        // Notes never decide: only what blocks or must be confirmed does.
        $verdict = $blocking > 0 ? 'blocked' : ($review > 0 ? 'review' : 'ready');
        $passed = count(array_filter($checks, static fn ($c) => $c['status'] === 'pass' && ! str_starts_with($c['rule_id'], 'form:')));

        $peopleOut = $this->people($people, $reason);
        $form = $this->form($reads, $identify, $textCarrier, $overlay);
        $agent = $this->agent($identify, $facts);

        return [
            'findings' => $findings,
            'checks' => $checks,
            'people' => $peopleOut,
            'form' => $form,
            'agent' => $agent,
            'verdict' => $verdict,
            'verdict_he' => ReviewSummarizer::verdictSentence($verdict, $blocking, $review, $noteCount),
            'counts' => ['blocking' => $blocking, 'review' => $review, 'note' => $noteCount, 'passed' => $passed, 'dismissed' => 0],
            'summary_he' => ReviewSummarizer::summary($verdict, $open, $passed, $form, $peopleOut, $partial),
            'agent_message_he' => ReviewSummarizer::agentMessage($open, $form, $peopleOut, $agent),
            'partial' => $partial,
            'notes' => $notes,
        ];
    }

    /**
     * The places a "differs between pages" finding points to, for a zoomed
     * second reading of the detail in each (at most three places each).
     *
     * @param  array<int, array<string, mixed>>  $reads
     * @param  array<string, array<string, mixed>>  $people
     * @return array<string, array{claim: string, who: string|null, places: list<array{page: int, bbox: list<int>}>}>
     */
    public function consistencyTargets(array $reads, array $people, ?array $reason, array $groups = []): array
    {
        [$issues, $facts, $formRules] = self::index($reads);
        $targets = [];
        foreach ($this->drafts($issues, $facts, $formRules, $people, $reason) as $key => $draft) {
            if ($draft['category'] !== 'consistency' || $draft['page'] === null || $draft['bbox'] === null || self::groupFor($draft, $groups) !== null) {
                continue;
            }
            $places = [['page' => (int) $draft['page'], 'bbox' => $draft['bbox']]];
            // Where the detail is written elsewhere: the person's name cell or the
            // agent's details on other pages first, then the places the reasoner related.
            $elsewhere = self::occurrences($reads, $facts, self::subjectOf($draft, null), $draft['who']);
            $related = array_map(static fn (array $place) => ['page' => (int) $place['page'], 'bbox' => $place['bbox']], $draft['related']);
            foreach (array_merge($elsewhere, $related) as $place) {
                if (count($places) >= 3) {
                    break;
                }
                $duplicate = false;
                foreach ($places as $taken) {
                    $duplicate = $duplicate || ($taken['page'] === $place['page'] && self::iou($taken['bbox'], $place['bbox']) > 0.3);
                }
                if ($place['bbox'] !== null && ! $duplicate) {
                    $places[] = $place;
                }
            }
            // Only a claim about a name, an ID or the agent, across pages, waits for a reading
            // now; anything else stays a note unless an early reading settled it.
            $subject = self::subjectOf($draft, null);
            if (! in_array($subject, ['name', 'id', 'agent'], true) || count(array_unique(array_column($places, 'page'))) < 2) {
                continue;
            }
            $targets[$key] = ['claim' => $draft['title'], 'who' => $draft['who'], 'places' => $places];
        }

        return $targets;
    }

    /**
     * The places a person's name (or ID) or the agent's details are written,
     * across pages: the readers' name cells and the agent facts.
     *
     * @return list<array{page: int, bbox: list<int|float>}>
     */
    private static function occurrences(array $reads, array $facts, string $subject, ?string $who): array
    {
        $places = [];
        if ($subject === 'agent') {
            foreach ($facts as $fact) {
                if ($fact['kind'] === 'agent' && $fact['box'] !== null) {
                    $places[] = ['page' => (int) $fact['page'], 'bbox' => $fact['box']];
                }
            }

            return $places;
        }
        if (! in_array($subject, ['name', 'id'], true) || $who === null || trim($who) === '') {
            return [];
        }
        $wanted = ReviewPeople::role($who);
        if ($wanted['role'] === 'other') {
            return [];
        }
        foreach ($reads as $page => $read) {
            foreach ((array) $read['people'] as $person) {
                $role = ReviewPeople::role((string) ($person['role'] ?? ''));
                if (($person['box'] ?? null) !== null && $role['role'] === $wanted['role'] && $role['index'] === $wanted['index']) {
                    $places[] = ['page' => (int) $page, 'bbox' => $person['box']];
                }
            }
        }

        return $places;
    }

    /**
     * Names, ID numbers, the agent's name and signing dates the page readers
     * read differently on different pages: each a detail to read again,
     * letter by letter, in up to three of its places (one per reading).
     *
     * @param  array<int, array<string, mixed>>  $reads
     * @return array<string, array<string, mixed>>  key => {claim, who, places, margin, person, kind, read}
     */
    public static function identityGroups(array $reads): array
    {
        $seen = [];
        foreach ($reads as $page => $read) {
            foreach ((array) $read['people'] as $person) {
                if (! is_array($person['box'] ?? null)) {
                    continue;
                }
                $printed = (string) ($person['role'] ?? '');
                $name = trim(implode(' ', array_filter([trim((string) ($person['first_name'] ?? '')), trim((string) ($person['last_name'] ?? ''))])));
                if (preg_match('/סוכן/u', $printed)) {
                    if ($name !== '') {
                        $seen['agent']['agent'][] = ['page' => (int) $page, 'bbox' => $person['box'], 'value' => $name];
                    }

                    continue;
                }
                $role = ReviewPeople::role($printed);
                if ($role['role'] === 'other') {
                    continue;
                }
                $who = $role['role'] . ':' . $role['index'];
                if ($name !== '') {
                    $seen[$who]['name'][] = ['page' => (int) $page, 'bbox' => $person['box'], 'value' => $name];
                }
                $digits = (string) preg_replace('/\D/', '', (string) ($person['id_number'] ?? ''));
                if (strlen($digits) >= 6) {
                    $seen[$who]['id'][] = ['page' => (int) $page, 'bbox' => $person['box'], 'value' => $digits];
                }
            }
            foreach ((array) $read['facts'] as $fact) {
                if (($fact['box'] ?? null) === null) {
                    continue;
                }
                if ($fact['kind'] === 'agent' && preg_match('/[—\-]\s*(\S.+)$/u', (string) ($fact['who'] ?? ''), $m)) {
                    $seen['agent']['agent'][] = ['page' => (int) $page, 'bbox' => $fact['box'], 'value' => trim($m[1])];
                } elseif ($fact['kind'] === 'signature' && preg_match('/\d{1,2}\s*[\/.]\s*\d{1,2}\s*[\/.]\s*\d{2,4}/', (string) $fact['t'], $m)) {
                    $seen['dates']['date'][] = ['page' => (int) $page, 'bbox' => $fact['box'], 'value' => $m[0]];
                }
            }
        }

        $subjects = ['name' => 'name', 'id' => 'id_number', 'agent' => 'name', 'date' => 'date'];
        $groups = [];
        foreach ($seen as $who => $kinds) {
            foreach ($kinds as $kind => $list) {
                if (count(array_unique(array_column($list, 'page'))) < 2) {
                    continue;
                }
                $readings = [];
                foreach ($list as $occurrence) {
                    $readings[ReviewTranscriptions::normal($subjects[$kind], $occurrence['value'])][] = $occurrence;
                }
                if (count($readings) < 2) {
                    continue;
                }
                $places = [];
                $read = [];
                foreach ($readings as $occurrences) {
                    if (count($places) >= 3) {
                        break;
                    }
                    $places[] = ['page' => $occurrences[0]['page'], 'bbox' => $occurrences[0]['bbox']];
                    $read[] = $occurrences[0]['value'];
                }
                [$role, $index] = array_pad(explode(':', $who), 2, '0');
                $roleHe = in_array($who, ['agent', 'dates'], true) ? null : ReviewPeople::roleHe($role, (int) $index);
                $groups["{$who}|{$kind}"] = [
                    'claim' => match ($kind) {
                        'name' => "שם {$roleHe}, כפי שהוא כתוב בכל מקום",
                        'id' => "מספר הזהות של {$roleHe}, כפי שהוא כתוב בכל מקום",
                        'agent' => 'שם הסוכן, כפי שהוא כתוב בכל מקום',
                        default => 'תאריך החתימה, כפי שהוא כתוב בכל מקום',
                    },
                    'who' => $roleHe,
                    'places' => $places,
                    'margin' => $kind === 'id' ? 80 : 30,
                    'person' => $who,
                    'kind' => $kind,
                    'read' => $read,
                ];
            }
        }

        return $groups;
    }

    /**
     * The early zoomed reading that settles a "differs between pages"
     * finding: the same kind of detail, of the person the finding names (by
     * role, or by a name in its words). Null when none covers it.
     *
     * @param  array<string, array<string, mixed>>  $groups  identityGroups() keys => judged reading + {person, kind, read}
     * @return array{verdict: string, values: list<string>, subject: string}|null
     */
    private static function groupFor(array $draft, array $groups): ?array
    {
        $kind = self::subjectOf($draft, null);
        $candidates = array_filter($groups, static fn (array $group) => ($group['kind'] ?? null) === $kind);
        if ($candidates === []) {
            return null;
        }
        $role = $draft['who'] ? ReviewPeople::role((string) $draft['who']) : ['role' => 'other', 'index' => 0];
        $byPerson = $role['role'] === 'other' ? [] : array_filter($candidates, static fn (array $g) => $g['person'] === $role['role'] . ':' . $role['index']);
        $title = (string) $draft['title'];
        $byName = array_filter($candidates, static function (array $group) use ($title): bool {
            foreach ((array) $group['read'] as $value) {
                foreach (preg_split('/\s+/u', (string) $value) ?: [] as $word) {
                    if (mb_strlen($word) >= 3 && mb_strpos($title, $word) !== false) {
                        return true;
                    }
                }
            }

            return false;
        });
        $picked = $byPerson ?: $byName ?: (in_array($kind, ['agent', 'date'], true) ? $candidates : []);
        if ($picked === []) {
            return null;
        }
        $verdicts = array_column($picked, 'verdict');
        $verdict = match (true) {
            in_array('mismatch', $verdicts, true) => 'mismatch',
            in_array('unverified', $verdicts, true) => 'unverified',
            in_array('misread', $verdicts, true) => 'misread',
            default => 'same',
        };
        $first = reset($picked);

        return ['verdict' => $verdict, 'values' => array_slice(array_merge(...array_map(static fn ($g) => (array) $g['values'], array_values($picked))), 0, 3), 'subject' => (string) ($first['subject'] ?? 'other')];
    }

    /** @return array{0: array<string, array<string, mixed>>, 1: array<string, array<string, mixed>>, 2: array<string, array<string, mixed>>} */
    private static function index(array $reads): array
    {
        $issues = $facts = $formRules = [];
        foreach ($reads as $page => $read) {
            foreach ($read['issues'] as $issue) {
                $issues[$issue['id']] = $issue + ['page' => $page];
            }
            foreach ($read['facts'] as $fact) {
                $facts[$fact['id']] = $fact + ['page' => $page];
            }
            foreach ($read['form_rules'] as $rule) {
                $formRules[$rule['id']] = $rule + ['page' => $page];
            }
        }

        return [$issues, $facts, $formRules];
    }

    /**
     * The candidates: what the reasoner kept of the readers' issues (all of
     * them, when it could not run), then what only shows across pages.
     *
     * @return array<string, array<string, mixed>>  key => draft
     */
    private function drafts(array $issues, array $facts, array $formRules, array $people, ?array $reason, array $verifications = []): array
    {
        $drafts = [];
        $keep = $drop = [];
        foreach ((array) ($reason['keep'] ?? []) as $decision) {
            $keep[(string) $decision['issue']] = $decision;
        }
        foreach ((array) ($reason['drop'] ?? []) as $decision) {
            $drop[(string) $decision['issue']] = $decision;
        }

        foreach ($issues as $id => $issue) {
            $why = (string) ($drop[$id]['why'] ?? '');
            if (isset($drop[$id]) && ! isset($keep[$id]) && ! $this->sticky($issue, $why, $people) && ! self::zoomOutranks($issue, $why, $verifications[$id] ?? null)) {
                continue;
            }
            if ($this->notForThisPerson($issue, $people)) {
                continue;
            }
            $decision = $keep[$id] ?? null;
            $severity = $decision['sev'] ?? $issue['sev'];
            if ($reason !== null && $decision === null) {
                // Neither kept nor dropped: shown, but never as more than a review point.
                $severity = 'review';
            }
            $rule = $this->ruleFor($decision['rule'] ?? null, $issue['rule'] ?? null, $issue['cat'], $formRules);
            if (($issue['check'] ?? '') === 'unsigned') {
                // A missing signature is a signature finding, whatever section it sits in.
                $issue['cat'] = 'signature';
            } elseif (in_array($issue['check'] ?? '', ['missing', 'invalid'], true) && in_array($issue['cat'], ['payment', 'missing_field', 'other'], true)
                && preg_match('/זהות|ת["״\.]?ז\b/u', (string) $issue['t'])) {
                // So is a missing or wrong ID number: graded by its digits wherever it sits.
                $issue['cat'] = 'id_number';
            }
            $draft = [
                'key' => $id,
                'source' => 'reader',
                'page' => (int) $issue['page'],
                'bbox' => $issue['box'],
                'rule' => $rule['id'],
                'form_rule' => $rule['form_rule'],
                'severity' => $severity,
                'category' => $issue['cat'],
                'check' => $issue['check'],
                'title' => self::text($decision['title'] ?? null) ?? self::text($issue['t']) ?? '',
                'who' => self::text($issue['who'] ?? null),
                'value' => $issue['value'] ?? null,
                'confidence' => (float) ($issue['conf'] ?? 0.8),
                'related' => [],
                'fix' => null,
            ];
            $draft = $this->applyIdValidation($draft);
            if ($draft !== null) {
                $draft = self::applySeverityPolicy($draft);
                if ($draft['severity'] === 'blocking' && $this->childOfUnknownAge($issue, $people)) {
                    $draft['severity'] = 'review';
                }
                $drafts[$id] = $draft;
            }
        }

        // 2. What only shows across pages.
        foreach ((array) ($reason['added'] ?? []) as $index => $added) {
            $anchor = $this->resolve((string) ($added['anchor'] ?? ''), $issues, $facts, $formRules);
            $related = [];
            foreach ((array) ($added['related'] ?? []) as $ref) {
                $place = $this->resolve((string) $ref, $issues, $facts, $formRules);
                if ($place !== null && $place['bbox'] !== null) {
                    $related[] = ['page' => $place['page'], 'bbox' => $place['bbox'], 'label_he' => mb_substr($place['label'], 0, 160)];
                }
            }
            if ($anchor === null && $related !== []) {
                $anchor = ['page' => $related[0]['page'], 'bbox' => $related[0]['bbox'], 'label' => $related[0]['label_he']];
                array_shift($related);
            }
            $rule = $this->ruleFor((string) ($added['rule'] ?? ''), null, (string) ($added['cat'] ?? 'other'), $formRules);
            $drafts['added:' . $index] = [
                'key' => 'added:' . $index,
                'source' => 'reasoner',
                'page' => $anchor['page'] ?? null,
                'bbox' => $anchor['bbox'] ?? null,
                'rule' => $rule['id'],
                'form_rule' => $rule['form_rule'],
                'severity' => (string) ($added['sev'] ?? 'review'),
                'category' => (string) ($added['cat'] ?? 'other'),
                'check' => 'other',
                'title' => self::text($added['title'] ?? null) ?? '',
                'who' => self::text($added['who'] ?? null),
                'value' => null,
                'confidence' => 0.85,
                'related' => $related,
                'fix' => self::text($added['fix'] ?? null),
            ];
            $drafts['added:' . $index] = self::applySeverityPolicy($drafts['added:' . $index]);
        }

        return $drafts;
    }

    /**
     * A zoomed look outranks a whole-document guess about whether a spot is
     * filled: an issue the reasoner dropped because it believed the value or
     * signature is there stays when the zoom confirmed the spot is empty. A
     * drop about whom it applies to (not insured, a minor, not required, a
     * duplicate) stands.
     */
    private static function zoomOutranks(array $issue, string $why, ?array $verification): bool
    {
        return ($verification['verdict'] ?? null) === 'confirmed'
            && in_array($issue['check'] ?? '', ['missing', 'unsigned', 'unanswered', 'unticked'], true)
            && (bool) preg_match('/קיים|קיימת|מופיע|נמצא|ממולא|מולא|חתום|חתומה|סומן|סומנה/u', $why)
            && ! preg_match('/כפיל|זהה ל|מבוטח|קטין|ילד|נדרש|נדרשת|חל |חלה|רלוונט|duplicate/u', $why);
    }

    /**
     * Identity and form-header fields every proposal carries — the start
     * date, birth dates, ID numbers, the agent's numbers, an adult's mobile —
     * are required whoever the person is (insured or only the policyholder),
     * so a reader's report of one stands even when the reasoner would drop
     * it; only a duplicate goes. An ID number is still graded by its digits.
     */
    private function sticky(array $issue, string $why, array $people): bool
    {
        if (! in_array($issue['check'] ?? '', ['missing', 'invalid'], true) || preg_match('/כפיל|זהה ל|duplicate/u', $why)) {
            return false;
        }
        // Only when the reader's words say it is that field: a rule id alone
        // can be a reader's guess for some other empty box.
        $words = [
            'start_date' => '/תחיל/u',
            'birth_date' => '/לידה/u',
            'agent_details' => '/סוכן|הסכם|סוכנות/u',
            'id_number' => '/זהות|ת["״\.]?ז/u',
        ][$issue['rule'] ?? ''] ?? null;
        if ($words !== null) {
            return (bool) preg_match($words, (string) ($issue['t'] ?? ''));
        }
        // A mobile number the form asks an adult for (the payer, the
        // policyholder, an insured adult) — never a minor's, which some forms forbid.
        if (($issue['rule'] ?? '') === 'contact' && ($issue['check'] ?? '') === 'missing' && preg_match('/נייד|טלפון/u', (string) ($issue['t'] ?? ''))) {
            $adult = self::personFor((string) ($issue['who'] ?? ''), $people)['adult'] ?? null;

            return $adult !== false;
        }

        return false;
    }

    /**
     * Questions that cannot apply to this person by what they ask: a
     * minimum age printed with the question above the person's age at
     * signing, or adult habits and exposures (smoking, alcohol, drugs,
     * professional sport, sexual and reproductive health, pregnancy) for a
     * child under 12. Decided by code so it does not depend on the model's
     * mood, and narrow so a real blank on a general health question — which
     * a baby must answer like anyone — is never excused.
     *
     * @param  array<string, array<string, mixed>>  $people
     */
    private function notForThisPerson(array $issue, array $people): bool
    {
        if (! in_array($issue['check'] ?? '', ['unanswered', 'missing'], true) || ($issue['who'] ?? null) === null) {
            return false;
        }
        $age = self::personFor((string) $issue['who'], $people)['age'] ?? null;
        if ($age === null) {
            return false;
        }
        $text = (string) ($issue['t'] ?? '');
        if (preg_match('/(?:מגיל|מעל גיל|מעל לגיל|from age)\s*(\d{1,2})/u', $text, $m) && $age < (int) $m[1]) {
            return true;
        }

        return $age < 12 && (bool) preg_match(self::ADULT_ONLY, $text);
    }

    /**
     * A child whose age the file does not give, and a blank on a question
     * only adults answer: whether it applies turns on the missing birth date
     * (itself a finding), so the blank is a review point, never a block.
     *
     * @param  array<string, array<string, mixed>>  $people
     */
    private function childOfUnknownAge(array $issue, array $people): bool
    {
        if (! in_array($issue['check'] ?? '', ['unanswered', 'missing'], true) || ($issue['who'] ?? null) === null) {
            return false;
        }
        $person = self::personFor((string) $issue['who'], $people);
        $role = $person['role'] ?? ReviewPeople::role((string) $issue['who'])['role'];

        $text = (string) ($issue['t'] ?? '');

        // An adult-only question, or one printed with a minimum age ("מגיל 16").
        return $role === 'child' && ($person['age'] ?? null) === null
            && ((bool) preg_match(self::ADULT_ONLY, $text) || (bool) preg_match('/(?:מגיל|מעל גיל|מעל לגיל|from age)\s*\d{1,2}/u', $text));
    }

    /**
     * The person an issue is about: by the role as printed, or — when a
     * reader named a column by the wrong role — by the name it gives.
     *
     * @param  array<string, array<string, mixed>>  $people
     * @return array<string, mixed>|null
     */
    private static function personFor(string $who, array $people): ?array
    {
        ['role' => $role, 'index' => $index] = ReviewPeople::role($who);
        $byRole = $people[ReviewPeople::key($role, $index)] ?? null;
        // The person of the printed role, when the words also name them: the
        // same name under another role (a reader's slip) does not take it over.
        $roleName = trim((string) ($byRole['name'] ?? ''));
        if ($byRole !== null && $roleName !== '' && mb_strpos($who, $roleName) !== false) {
            return $byRole;
        }
        foreach ($people as $person) {
            $name = trim((string) ($person['name'] ?? ''));
            $first = explode(' ', $name)[0] ?? '';
            if ($name !== '' && (mb_strpos($who, $name) !== false || (mb_strlen($first) >= 3 && mb_strpos($who, $first) !== false))) {
                if ($byRole === null || $byRole['key'] !== $person['key']) {
                    return $person;
                }
            }
        }

        return $byRole;
    }

    /**
     * What may block, decided by code where the rulebook decides it: a
     * cancellation appendix missing from the file and details that differ
     * between pages are review points (they may be sent or settled
     * separately); a requirement only a form instruction states blocks only
     * when the form calls it mandatory ("חובה") and it is not a document
     * that may be sent on its own. The charge day of a payment is a review
     * point: the rule asks for the method and its details, not the day.
     */
    private static function applySeverityPolicy(array $draft): array
    {
        if ($draft['severity'] !== 'blocking') {
            return $draft;
        }
        if (in_array($draft['rule'], ['appendix_c', 'consistency'], true)) {
            $draft['severity'] = 'review';
        } elseif ($draft['rule'] === 'form_instructions') {
            // A document the form demands (a questionnaire, a declaration, a
            // recording) may travel separately from the proposal file.
            $text = (string) ($draft['form_rule']['text'] ?? '');
            $kind = (string) ($draft['form_rule']['kind'] ?? '');
            $document = $kind === 'attachment' || in_array($draft['category'], ['attachment', 'questionnaire'], true)
                || preg_match('/שאלון|נספח|הצהרת|מסמך|הקלטה|אישור רפואי|מכתב/u', $text . ' ' . $draft['title']);
            if (! preg_match('/חובה|חייב/u', $text) || $document) {
                $draft['severity'] = 'review';
            }
        } elseif ($draft['category'] === 'payment' && preg_match('/(?:מועד|יום|תאריך)\s+(?:ה)?(?:חיוב|גבי)/u', $draft['title'])) {
            // The day of the month to charge is a preference the insurer
            // defaults; the payment rule asks for the method and its details.
            $draft['severity'] = 'review';
        }

        return $draft;
    }

    /**
     * Whether the zoomed look's box replaces the reader's. A box the zoomed
     * look moved elsewhere is a correction and wins; one inside the reader's
     * box wins only when it is much tighter — a reader's box a few times
     * larger was usually drawn that wide on purpose (an answer together with
     * the follow-up it left blank).
     *
     * @param  list<int>|null  $reader
     * @param  list<int>  $zoomed
     */
    private static function takeSharperBox(?array $reader, array $zoomed): bool
    {
        if ($reader === null) {
            return true;
        }
        $inside = $zoomed[0] >= $reader[0] - 4 && $zoomed[1] >= $reader[1] - 4 && $zoomed[2] <= $reader[2] + 4 && $zoomed[3] <= $reader[3] + 4;
        if (! $inside) {
            return true;
        }
        $readerArea = max(1, ($reader[2] - $reader[0]) * ($reader[3] - $reader[1]));
        $zoomedArea = max(1, ($zoomed[2] - $zoomed[0]) * ($zoomed[3] - $zoomed[1]));

        return $readerArea / $zoomedArea > 6;
    }

    /**
     * An ID number finding is graded by its digits, not by the model: not 9
     * digits (or none) blocks; 9 digits with a wrong check digit is a note
     * (TIERS: id_checksum); a valid number was misread as a problem and goes.
     */
    private function applyIdValidation(array $draft): ?array
    {
        if ($draft['category'] !== 'id_number' || ! in_array($draft['check'], ['invalid', 'missing'], true)) {
            return $draft;
        }
        $value = $draft['value'];
        if ($draft['check'] === 'missing' && ($value === null || trim((string) $value) === '')) {
            $draft['severity'] = 'blocking';

            return $draft;
        }
        $status = ReviewValidators::israeliId($value)['status'];

        return match ($status) {
            'ok' => null,
            'checksum' => ['severity' => 'review', 'validated' => 'checksum'] + $draft,
            'length', 'missing' => ['severity' => 'blocking', 'validated' => $status] + $draft,
            default => $draft,
        };
    }

    /**
     * @return array{id: string, form_rule: array<string, mixed>|null}
     */
    private function ruleFor(?string $decided, ?string $read, string $category, array $formRules): array
    {
        foreach ([$decided, $read] as $candidate) {
            $candidate = trim((string) $candidate);
            if ($candidate === '') {
                continue;
            }
            if ($this->rulebook->has($candidate)) {
                return ['id' => $candidate, 'form_rule' => null];
            }
            if (isset($formRules[$candidate])) {
                return ['id' => 'form_instructions', 'form_rule' => $formRules[$candidate]];
            }
        }

        return ['id' => self::CATEGORY_RULES[$category] ?? 'form_instructions', 'form_rule' => null];
    }

    /** @return array{page: int, bbox: list<int>|null, label: string}|null */
    private function resolve(string $ref, array $issues, array $facts, array $formRules): ?array
    {
        $item = $issues[$ref] ?? $facts[$ref] ?? $formRules[$ref] ?? null;
        if ($item === null) {
            return null;
        }

        return ['page' => (int) $item['page'], 'bbox' => $item['box'] ?? null, 'label' => (string) ($item['t'] ?? $item['text'] ?? '')];
    }

    /**
     * Two findings on the same spot saying the same kind of thing are one:
     * the stronger severity, the verified box, the clearer title.
     *
     * @param  list<array<string, mixed>>  $drafts
     * @return list<array<string, mixed>>
     */
    private function dedupe(array $drafts): array
    {
        $out = [];
        foreach ($drafts as $draft) {
            $merged = false;
            foreach ($out as $i => $kept) {
                if ($kept['page'] !== $draft['page'] || $kept['bbox'] === null || $draft['bbox'] === null) {
                    continue;
                }
                $sameKind = $kept['category'] === $draft['category'] || $kept['rule'] === $draft['rule'];
                if ($sameKind && self::iou($kept['bbox'], $draft['bbox']) > 0.5) {
                    if ($draft['severity'] === 'blocking' && $kept['severity'] !== 'blocking') {
                        $out[$i]['severity'] = 'blocking';
                    }
                    if (($draft['verified'] ?? false) && ! ($kept['verified'] ?? false)) {
                        $out[$i]['verified'] = true;
                        $out[$i]['bbox'] = $draft['bbox'];
                        $out[$i]['verification'] = $draft['verification'] ?? null;
                    }
                    $out[$i]['related'] = array_merge($kept['related'], $draft['related']);
                    $merged = true;
                    break;
                }
            }
            if (! $merged) {
                $out[] = $draft;
            }
        }

        return $out;
    }

    /**
     * What a "differs between pages" finding is about, from the zoomed
     * reading when there is one, else from its words.
     */
    private static function subjectOf(array $draft, ?string $read): string
    {
        $subject = match ($read) {
            'agent_name' => 'agent',
            'id_number' => 'id',
            'name', 'date', 'other' => $read,
            default => null,
        };
        if ($subject !== null) {
            return $subject;
        }
        $title = (string) $draft['title'];

        return match (true) {
            (bool) preg_match('/סוכן/u', $title) && (bool) preg_match('/שם|שמות/u', $title) => 'agent',
            (bool) preg_match('/זהות|ת["״\.]?ז/u', $title) => 'id',
            (bool) preg_match('/תאריך|תאריכי/u', $title) => 'date',
            (bool) preg_match('/שם|שמות|במקום/u', $title) => 'name',
            default => 'other',
        };
    }

    /** What the zoomed reading saw, in one line; ID numbers masked. */
    private static function comparedText(string $subject, array $values): ?string
    {
        if ($values === []) {
            return null;
        }
        $shown = array_map(static fn (string $value) => $subject === 'id' ? ReviewValidators::maskId($value) : '«' . mb_substr($value, 0, 40) . '»', array_slice($values, 0, 3));

        return 'בהגדלה: ' . implode(' · ', $shown);
    }

    /**
     * The tier a finding lands in: blocking is the rules' say, except a name
     * left blank where a health declaration repeats it; everything else by
     * its kind (TIERS). A note never changes the verdict.
     */
    private static function tier(array $draft): string
    {
        if (($draft['policy'] ?? null) === 'repeated_name') {
            return self::TIERS['repeated_name'];
        }
        if ($draft['severity'] === 'blocking') {
            return 'blocking';
        }

        return self::TIERS[self::policyOf($draft)];
    }

    /** The kind of a finding that does not block, as TIERS knows it. */
    public static function policyOf(array $draft): string
    {
        if (($draft['source'] ?? null) === 'system') {
            return 'system';
        }

        return match (true) {
            ($draft['policy'] ?? null) === 'repeated_name' => 'repeated_name',
            $draft['category'] === 'consistency' => 'differs_between_pages',
            ($draft['validated'] ?? null) === 'checksum' => 'id_checksum',
            self::ageDeclaration($draft) => 'age_declaration',
            in_array($draft['rule'], ['appendix_c', 'questionnaire_refs'], true),
            in_array($draft['category'], ['questionnaire', 'attachment'], true) => 'document_missing',
            $draft['category'] === 'payment' => 'payment_method',
            $draft['rule'] === 'form_instructions' => in_array($draft['check'], ['missing', 'unanswered', 'unticked', 'unsigned'], true)
                || in_array($draft['category'], ['missing_field', 'unanswered', 'needs'], true) ? 'other' : 'form_instruction',
            default => 'other',
        };
    }

    /**
     * A declaration or questionnaire the form requires from a printed age on
     * ("שאלון בריאות מורחב מעל גיל 55"): by the instruction or the finding's words.
     */
    private static function ageDeclaration(array $draft): bool
    {
        if (! in_array($draft['category'], ['attachment', 'questionnaire'], true)) {
            return false;
        }
        $text = implode(' ', [(string) $draft['title'], (string) ($draft['form_rule']['text'] ?? ''), (string) ($draft['fix'] ?? '')]);

        return (bool) preg_match('/הצהר|שאלון/u', $text)
            && (bool) preg_match('/(?<!\p{L})(?:מגיל|גיל|לגיל|בן|בת)\s*\d{2}(?!\d)/u', $text);
    }

    /**
     * A name left blank in a health declaration, for a person whose name is
     * written on another page and whose details are not on this one: the
     * declaration's names row repeats who the person is, so the blank is a
     * note. An empty name in a person's details section, their answers,
     * height and weight and signature are untouched.
     *
     * @param  array<int, array<string, mixed>>  $reads
     * @param  array<string, array<string, mixed>>  $facts
     * @param  array<string, array<string, mixed>>  $people
     */
    private static function repeatedName(array $draft, array $reads, array $facts, array $people): bool
    {
        $page = $draft['page'] ?? null;
        if ($page === null || $draft['who'] === null || ! in_array($draft['category'], ['missing_field', 'name_format', 'cross_page', 'other'], true)
            || ! in_array($draft['check'], ['missing', 'other', 'inconsistent'], true)) {
            return false;
        }
        $title = (string) $draft['title'];
        if (! preg_match('/(?<!\p{L})(?:ה|ו|ב)?(?:שם|שמו|שמה|שמות)(?!\p{L})/u', $title)
            || preg_match('/זהות|ת["״׳\'.]?ז|חתימ|תאריך|לידה|גובה|משקל|תשוב|נענ|שאלה|שאלון|סימון|סומן|טלפון|נייד|כתובת|תוכני|תכני|קופ|שב["״׳]?ן|סוכן|משלם|כרטיס|בנק|חשבון/u', $title)) {
            return false;
        }
        $health = (bool) preg_match('/בריאות|רפואי/u', (string) ($reads[$page]['page_kind'] ?? ''));
        foreach ($facts as $fact) {
            if ((int) $fact['page'] === (int) $page && in_array($fact['kind'], ['health_answers', 'yes_answer', 'height_weight'], true)) {
                $health = true;
                break;
            }
        }
        if (! $health) {
            return false;
        }
        $person = self::personFor((string) $draft['who'], $people);
        if ($person === null || ! in_array($person['role'] ?? null, ['primary', 'second', 'child'], true)) {
            return false;
        }
        $same = static fn (array $read) => ReviewPeople::role($read['role'] ?? null) === ['role' => $person['role'], 'index' => (int) $person['index']];
        $namedElsewhere = false;
        foreach ($reads as $number => $read) {
            foreach ((array) ($read['people'] ?? []) as $printed) {
                if (! $same($printed)) {
                    continue;
                }
                $named = trim((string) ($printed['first_name'] ?? '') . (string) ($printed['last_name'] ?? '')) !== '';
                if ((int) $number === (int) $page && (trim((string) ($printed['id_number'] ?? '')) !== '' || trim((string) ($printed['birth_date'] ?? '')) !== '')) {
                    // This page holds the person's details: an empty name here blocks.
                    return false;
                }
                if ((int) $number !== (int) $page && $named) {
                    $namedElsewhere = true;
                }
            }
        }

        return $namedElsewhere;
    }

    /**
     * Review points and notes of the same rule and the same fix are one
     * finding with several places: three ID numbers failing their check
     * digit are one finding with three marks. Blocking findings stay one
     * per place: each is a separate thing to fix before submitting.
     *
     * @param  list<array<string, mixed>>  $drafts
     * @return list<array<string, mixed>>
     */
    private static function mergeAlike(array $drafts): array
    {
        $groups = [];
        foreach ($drafts as $i => $draft) {
            if (! in_array($draft['severity'], ['review', 'note'], true) || $draft['source'] === 'system' || $draft['page'] === null || $draft['bbox'] === null) {
                continue;
            }
            $groups[self::mergeKey($draft)][] = $i;
        }
        foreach ($groups as $key => $indexes) {
            if (count($indexes) < 2) {
                continue;
            }
            usort($indexes, static fn (int $a, int $b) => [$drafts[$a]['page'], $drafts[$a]['bbox'][1], -$drafts[$a]['bbox'][2]] <=> [$drafts[$b]['page'], $drafts[$b]['bbox'][1], -$drafts[$b]['bbox'][2]]);
            $keep = array_shift($indexes);
            $locations = [self::location($drafts[$keep])];
            $people = array_filter([$drafts[$keep]['who']]);
            foreach ($indexes as $other) {
                $locations[] = self::location($drafts[$other]);
                $people[] = $drafts[$other]['who'];
                $drafts[$keep]['related'] = array_merge($drafts[$keep]['related'], $drafts[$other]['related']);
                $drafts[$keep]['verified'] = ($drafts[$keep]['verified'] ?? false) || ($drafts[$other]['verified'] ?? false);
                $drafts[$keep]['confidence'] = max((float) $drafts[$keep]['confidence'], (float) $drafts[$other]['confidence']);
                unset($drafts[$other]);
            }
            $drafts[$keep]['locations'] = $locations;
            $drafts[$keep]['title'] = self::mergedTitle($key, $drafts[$keep]['title'], $locations);
            $people = array_values(array_unique(array_filter(array_map(static fn ($p) => $p === null ? null : trim((string) $p), $people))));
            $drafts[$keep]['who'] = $people === [] ? null : implode(' · ', array_slice($people, 0, 3)) . (count($people) > 3 ? ' ועוד' : '');
        }

        return array_values($drafts);
    }

    private static function mergeKey(array $draft): string
    {
        if ($draft['category'] === 'consistency') {
            // Names, IDs and the agent's name that differ between pages are one
            // thing to settle with the agent; dates and contradicting answers another.
            $identity = in_array($draft['subject'] ?? 'other', ['name', 'id', 'agent'], true);

            return $draft['severity'] . '|consistency|' . ($identity ? 'identity' : ($draft['subject'] ?? 'other'));
        }
        if (($draft['validated'] ?? null) === 'checksum') {
            return $draft['severity'] . '|id_checksum';
        }
        $fix = mb_strtolower(trim((string) preg_replace('/[\s\p{P}]+/u', ' ', (string) ($draft['fix'] ?? ''))));

        return $draft['severity'] . '|' . $draft['rule'] . '|' . $draft['category'] . '|' . $fix;
    }

    /** @return array{page: int, bbox: list<int|float>, label_he: string} */
    private static function location(array $draft): array
    {
        $label = trim(implode(' — ', array_filter([(string) $draft['title'], $draft['who'] ? (string) $draft['who'] : null])));

        return ['page' => (int) $draft['page'], 'bbox' => $draft['bbox'], 'label_he' => mb_substr($label, 0, 160)];
    }

    /** @param list<array<string, mixed>> $locations */
    private static function mergedTitle(string $key, string $first, array $locations): string
    {
        $count = count($locations);
        $pages = array_values(array_unique(array_map(static fn ($l) => (int) $l['page'], $locations)));
        sort($pages);
        $where = count($pages) === 1 ? "עמ' {$pages[0]}" : "עמ' " . implode(', ', $pages);

        return match (true) {
            str_ends_with($key, '|consistency|identity') => "שמות או מספרי זהות שאינם זהים בין העמודים ({$where})",
            str_ends_with($key, '|consistency|date') => "תאריכים שונים בין העמודים ({$where})",
            str_ends_with($key, '|id_checksum') => "ספרת הביקורת אינה תקינה ב־{$count} מספרי זהות ({$where})",
            default => rtrim($first, '. ') . ($count === 2 ? ' (ועוד מקום אחד)' : ' (ועוד ' . ($count - 1) . ' מקומות)'),
        };
    }

    /**
     * Rule texts attached, boxes made safe, reading order numbered: page by
     * page, top to bottom, right to left.
     *
     * @param  list<array<string, mixed>>  $drafts
     * @return list<array<string, mixed>>
     */
    private function finalize(array $drafts, array $formRules): array
    {
        usort($drafts, static function (array $a, array $b): int {
            // Blocking and review findings are numbered first, notes after them.
            $na = $a['severity'] === 'note' ? 1 : 0;
            $nb = $b['severity'] === 'note' ? 1 : 0;
            if ($na !== $nb) {
                return $na <=> $nb;
            }
            $pa = $a['page'] ?? 0;
            $pb = $b['page'] ?? 0;
            if ($pa !== $pb) {
                return $pa <=> $pb;
            }
            $ya = $a['bbox'][1] ?? -1;
            $yb = $b['bbox'][1] ?? -1;
            if (abs($ya - $yb) > 12) {
                return $ya <=> $yb;
            }

            return ($b['bbox'][2] ?? 0) <=> ($a['bbox'][2] ?? 0);
        });

        $findings = [];
        foreach ($drafts as $index => $draft) {
            $rule = $this->rulebook->rule($draft['rule']) ?? $this->rulebook->rule('form_instructions');
            $detail = (string) ($rule['why_he'] ?? '');
            if ($draft['form_rule'] !== null) {
                $detail = 'הטופס עצמו מורה: «' . mb_substr((string) $draft['form_rule']['text'], 0, 240) . '». ' . $detail;
            }
            if (($draft['validated'] ?? null) === 'checksum') {
                $detail = 'המספר כולל 9 ספרות אבל ספרת הביקורת שלו אינה תקינה — ייתכן שנפלה טעות בהקלדה. ' . $detail;
            }
            $findings[] = [
                'key' => $draft['key'],
                'number' => $index + 1,
                'rule_id' => $draft['rule'],
                'severity' => in_array($draft['severity'], ['blocking', 'review', 'note'], true) ? $draft['severity'] : 'review',
                'category' => in_array($draft['category'], ReviewPrompts::CATEGORIES, true) ? $draft['category'] : 'other',
                'title_he' => mb_substr(ReviewValidators::redactCards($draft['title']), 0, 480),
                'detail_he' => ReviewValidators::redactCards(trim($detail)),
                'fix_he' => ReviewValidators::redactCards((string) ($draft['fix'] ?? $rule['fix_he'] ?? '')),
                'owner' => (string) ($rule['owner'] ?? 'agent'),
                'person_he' => $draft['who'] === null ? null : mb_substr(ReviewValidators::redactCards($draft['who']), 0, 250),
                'section_he' => $draft['form_rule'] !== null ? 'הוראות הטופס' : ($rule['section_he'] ?? null),
                'page' => $draft['page'],
                'bbox' => $draft['bbox'] === null ? null : self::safeBox($draft['bbox']),
                'locations' => count($draft['locations'] ?? []) > 1 ? array_map(static fn (array $l) => [
                    'page' => (int) $l['page'], 'bbox' => self::safeBox($l['bbox']), 'label_he' => ReviewValidators::redactCards((string) $l['label_he']),
                ], $draft['locations']) : null,
                'related' => array_map(static fn (array $r) => ['page' => $r['page'], 'bbox' => self::safeBox($r['bbox']), 'label_he' => ReviewValidators::redactCards((string) $r['label_he'])], $draft['related']),
                'verified' => (bool) ($draft['verified'] ?? false),
                'verification' => $draft['verification'] ?? null,
                'confidence' => round((float) $draft['confidence'], 2),
                'source' => $draft['source'],
                'form_rule_id' => $draft['form_rule']['id'] ?? null,
                'status' => 'open',
            ];
        }

        return $findings;
    }

    /**
     * Every general rule with its status, then the form's own instructions.
     *
     * A rule with an open finding fails (blocking) or needs review; a rule
     * the readers saw evidence of on the pages passes, with a count where
     * one says something ("12 חתימות נבדקו"); a rule nothing in the file
     * touches does not apply. Decided by code from the facts, so the list
     * a person trusts a clean result by is never a model's say-so.
     *
     * @param  list<array<string, mixed>>  $findings
     * @param  array<string, array<string, mixed>>  $facts
     * @param  array<string, array<string, mixed>>  $people
     * @return list<array<string, mixed>>
     */
    private function checks(array $findings, array $facts, array $formRules, array $people, bool $partial): array
    {
        $kinds = [];
        foreach ($facts as $fact) {
            $kinds[$fact['kind']][] = $fact;
        }
        $text = static function (array $list): string {
            return implode(' ', array_map(static fn ($f) => (string) ($f['t'] ?? ''), $list));
        };
        $all = $text(array_values($facts));
        $signatures = $kinds['signature'] ?? [];
        $signed = count(array_filter($signatures, static fn ($f) => $f['state'] === 'signed'));
        $yes = $kinds['yes_answer'] ?? [];
        $refs = array_values(array_filter($yes, static fn ($f) => ($f['refs'] ?? []) !== []));
        $named = count(array_filter($people, static fn ($p) => ($p['name'] ?? '') !== ''));
        $health = $kinds['health_answers'] ?? [];

        $evidence = [
            'start_date' => [isset($kinds['start_date']), ''],
            'agent_details' => [isset($kinds['agent']), ''],
            'person_name' => [$named > 0, $named > 0 ? "{$named} אנשים" : ''],
            'id_number' => [$people !== [], ''],
            'birth_date' => [$people !== [], ''],
            'contact' => [$people !== [], ''],
            'hmo_shaban' => [(bool) preg_match('/קופ[הת״"]|שב["״]?ן/u', $all), ''],
            'plans_per_person' => [isset($kinds['plans']), ''],
            'height_weight' => [isset($kinds['height_weight']) || (bool) preg_match('/גובה|משקל/u', $text($health)), ''],
            'health_all_answered' => [$health !== [], $health === [] ? '' : count($health) . ' הצהרות נקראו'],
            'health_yes_details' => [$yes !== [], $yes === [] ? '' : count($yes) . ' תשובות "כן"'],
            'questionnaire_refs' => [$refs !== [], ''],
            'questionnaire_complete' => [isset($kinds['questionnaire']), ''],
            'hobbies_risk' => [(bool) preg_match('/תחביב|ספורט|אורח חיים/u', $all), ''],
            'needs_assessment' => [isset($kinds['needs']), ''],
            'existing_policies' => [isset($kinds['existing_policy']), ''],
            'appendix_c' => [(bool) preg_match('/ביטול|החלפ/u', $text($kinds['existing_policy'] ?? [])), ''],
            'signatures' => [$signatures !== [], $signatures === [] ? '' : "{$signed} מתוך " . count($signatures) . ' מקומות חתימה חתומים'],
            'agent_signature' => [(bool) preg_match('/סוכן/u', $text($signatures)) || isset($kinds['agent']), ''],
            'payment' => [isset($kinds['payment']), ''],
            'mandatory_marked' => [true, ''],
            'form_instructions' => [$formRules !== [], $formRules === [] ? '' : count($formRules) . ' הוראות נקראו מהטופס'],
            'consistency' => [$people !== [], ''],
        ];

        $checks = [];
        foreach ($this->rulebook->rules() as $id => $rule) {
            $mine = array_values(array_filter($findings, static fn ($f) => $f['rule_id'] === $id && $f['status'] === 'open'));
            // A note never fails a check; it is mentioned beside a pass.
            $decisive = array_values(array_filter($mine, static fn ($f) => $f['severity'] !== 'note'));
            [$seen, $note] = $evidence[$id] ?? [true, ''];
            $status = $seen ? 'pass' : 'na';
            if (array_filter($decisive, static fn ($f) => $f['severity'] === 'blocking') !== []) {
                $status = 'fail';
            } elseif ($decisive !== []) {
                $status = 'review';
            } elseif ($mine !== []) {
                $status = 'pass';
                $note = 'עבר, עם הערה';
            } elseif ($partial && $status === 'pass') {
                // Part of the file was not read or not reasoned over: nothing is claimed as passed.
                $status = 'review';
                $note = 'הבדיקה לא הושלמה במלואה';
            }
            $checks[] = [
                'rule_id' => $id,
                'section_he' => $rule['section_he'],
                'title_he' => $rule['title_he'],
                'status' => $status,
                'note_he' => $note,
                'finding_ids' => array_map(static fn ($f) => $f['key'], $mine),
            ];
        }

        foreach ($formRules as $id => $rule) {
            $mine = array_values(array_filter($findings, static fn ($f) => $f['status'] === 'open' && ($f['form_rule_id'] ?? null) === $id));
            $decisive = array_values(array_filter($mine, static fn ($f) => $f['severity'] !== 'note'));
            $checks[] = [
                'rule_id' => 'form:' . $id,
                'section_he' => 'הוראות הטופס',
                'title_he' => mb_substr(ReviewValidators::redactCards((string) $rule['text']), 0, 240),
                'status' => $decisive === [] ? 'pass' : (array_filter($decisive, static fn ($f) => $f['severity'] === 'blocking') !== [] ? 'fail' : 'review'),
                'note_he' => (string) ($rule['applies_to'] ?? ''),
                'finding_ids' => array_map(static fn ($f) => $f['key'], $mine),
                'page' => $rule['page'],
            ];
        }

        return $checks;
    }

    /** @return list<array<string, mixed>> */
    private function people(array $people, ?array $reason): array
    {
        $status = [];
        foreach ((array) ($reason['people'] ?? []) as $row) {
            ['role' => $role, 'index' => $index] = ReviewPeople::role((string) $row['who']);
            $status[ReviewPeople::key($role, $index)] = $row;
        }

        $out = [];
        foreach ($people as $key => $person) {
            $said = $status[$key] ?? null;
            $out[] = [
                'role' => $person['role'],
                'index' => $person['index'],
                'role_he' => $person['role_he'],
                'name' => $person['name'],
                'id_masked' => $person['id_masked'],
                'id_status' => $person['id_status'],
                'birth_date' => $person['birth_date'],
                'age' => $person['age'],
                'insured' => $said['insured'] ?? null,
                'adult' => $said['adult'] ?? $person['adult'],
                'must_sign' => $said['must_sign'] ?? null,
            ];
        }
        usort($out, static fn ($a, $b) => self::roleOrder($a) <=> self::roleOrder($b));

        return $out;
    }

    private static function roleOrder(array $person): int
    {
        return match ($person['role']) {
            'policyholder' => 0,
            'primary' => 1,
            'second' => 2,
            'child' => 10 + (int) $person['index'],
            'payer' => 30,
            default => 40,
        };
    }

    /** @return array<string, mixed> */
    private function form(array $reads, ?array $identify, ?array $textCarrier, ?array $overlay): array
    {
        $first = static function (string $field) use ($reads): ?string {
            ksort($reads);
            foreach ($reads as $read) {
                $value = trim((string) ($read['form'][$field] ?? ''));
                if ($value !== '') {
                    return $value;
                }
            }

            return null;
        };

        $carrierHe = self::text($identify['carrier_he'] ?? null) ?? $first('carrier') ?? ($textCarrier['he'] ?? null);
        $carrierKey = ReviewFingerprint::carrierKeyFor($carrierHe) ?? ($textCarrier['key'] ?? null);
        if ($carrierKey !== null) {
            foreach ((array) config('review.carriers', []) as $known) {
                if ($known['key'] === $carrierKey) {
                    $carrierHe = $known['he'];
                }
            }
        }
        $confidence = (float) ($identify['confidence'] ?? ($carrierKey !== null ? 0.6 : 0.3));
        if ($carrierKey !== null && $textCarrier !== null && $textCarrier['key'] === $carrierKey) {
            $confidence = max($confidence, 0.9);
        }
        if ($carrierKey === null) {
            $confidence = min($confidence, 0.5);
        }

        return [
            'carrier_key' => $carrierKey,
            'carrier_he' => $carrierHe,
            'product_he' => self::text($identify['product_he'] ?? null) ?? $first('product'),
            'form_code' => self::text($identify['form_code'] ?? null) ?? $first('form_code'),
            'version' => self::text($identify['version'] ?? null) ?? $first('version'),
            'rulebook' => $overlay['id'] ?? 'generic',
            'overlay_title_he' => $overlay['title_he'] ?? null,
            'known' => $carrierKey !== null && $confidence >= 0.6,
            'confidence' => round(min(1.0, max(0.0, $confidence)), 2),
            'is_proposal' => $identify['is_proposal'] ?? null,
        ];
    }

    /** @return array{name: ?string, number: ?string} */
    private function agent(?array $identify, array $facts): array
    {
        $name = self::text($identify['agent_name'] ?? null);
        $number = self::text($identify['agent_number'] ?? null);
        if ($number === null || $name === null) {
            foreach ($facts as $fact) {
                if (($fact['kind'] ?? null) !== 'agent') {
                    continue;
                }
                if ($number === null && preg_match('/(\d{3,})/', (string) $fact['t'], $m)) {
                    $number = $m[1];
                }
            }
        }

        return ['name' => $name, 'number' => $number === null ? null : preg_replace('/\D+/', '', $number)];
    }

    // ------------------------------------------------------------------ helpers

    private static function text(mixed $value): ?string
    {
        $text = trim((string) ($value ?? ''));

        return $text === '' ? null : $text;
    }

    /** @param list<int|float> $box */
    public static function safeBox(array $box): array
    {
        $box = array_map(static fn ($v) => (int) round((float) $v), array_pad(array_slice($box, 0, 4), 4, 0));
        [$x0, $y0, $x1, $y1] = [min($box[0], $box[2]), min($box[1], $box[3]), max($box[0], $box[2]), max($box[1], $box[3])];
        [$x0, $y0, $x1, $y1] = [max(0, min(1000, $x0)), max(0, min(1000, $y0)), max(0, min(1000, $x1)), max(0, min(1000, $y1))];
        if ($x1 - $x0 < 8) {
            $cx = intdiv($x0 + $x1, 2);
            [$x0, $x1] = [max(0, $cx - 4), min(1000, $cx + 4)];
        }
        if ($y1 - $y0 < 6) {
            $cy = intdiv($y0 + $y1, 2);
            [$y0, $y1] = [max(0, $cy - 3), min(1000, $cy + 3)];
        }

        return [$x0, $y0, $x1, $y1];
    }

    /** @param list<int> $a @param list<int> $b */
    public static function iou(array $a, array $b): float
    {
        $ix = max(0, min($a[2], $b[2]) - max($a[0], $b[0]));
        $iy = max(0, min($a[3], $b[3]) - max($a[1], $b[1]));
        $inter = $ix * $iy;
        $union = ($a[2] - $a[0]) * ($a[3] - $a[1]) + ($b[2] - $b[0]) * ($b[3] - $b[1]) - $inter;

        return $union > 0 ? $inter / $union : 0.0;
    }
}
