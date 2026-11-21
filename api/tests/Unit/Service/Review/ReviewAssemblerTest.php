<?php

use App\Service\Review\Eval\ReviewEvalScorer;
use App\Service\Review\ReviewAssembler;
use App\Service\Review\ReviewPeople;
use App\Service\Review\ReviewPipeline;
use App\Service\Review\ReviewRulebook;
use Tests\Helpers\ReviewFakes;

uses(\Tests\TestCase::class);

/**
 * The code that turns readings, the reasoner's decisions and zoomed checks
 * into the answer: what may block, what stays, where a pin goes.
 */
function reviewAssemble(array $reads, ?array $reason, array $verifications = [], array $people = [], array $failed = [], array $comparisons = []): array
{
    $normalised = [];
    foreach ($reads as $page => $read) {
        $normalised[$page] = ReviewPipeline::normaliseRead($read, $page, 1000, 1000);
    }

    return (new ReviewAssembler(new ReviewRulebook()))->assemble(
        count($reads) + count($failed),
        $normalised,
        $failed,
        $people,
        $reason,
        $verifications,
        null,
        null,
        null,
        $comparisons,
    );
}

it('numbers findings page by page, top to bottom, right to left', function () {
    $answer = reviewAssemble([
        1 => ReviewFakes::read([
            ['t' => 'שדה שמאלי', 'box' => [100, 500, 200, 520]],
            ['t' => 'שדה ימני', 'box' => [700, 505, 800, 525]],
            ['t' => 'שדה עליון', 'box' => [400, 100, 500, 120]],
        ]),
        2 => ReviewFakes::read([['t' => 'בעמוד שני', 'box' => [400, 50, 500, 70]]]),
    ], ['people' => [], 'keep' => [
        ['issue' => 'p1.i1', 'sev' => 'blocking', 'rule' => null, 'title' => null],
        ['issue' => 'p1.i2', 'sev' => 'blocking', 'rule' => null, 'title' => null],
        ['issue' => 'p1.i3', 'sev' => 'blocking', 'rule' => null, 'title' => null],
        ['issue' => 'p2.i1', 'sev' => 'review', 'rule' => null, 'title' => null],
    ], 'drop' => [], 'added' => []]);

    // A blank the reasoner would not block on is a note: numbered after the rest, never deciding.
    expect(array_column($answer['findings'], 'title_he'))->toBe(['שדה עליון', 'שדה ימני', 'שדה שמאלי', 'בעמוד שני'])
        ->and(array_column($answer['findings'], 'number'))->toBe([1, 2, 3, 4])
        ->and($answer['verdict'])->toBe('blocked')
        ->and($answer['counts'])->toMatchArray(['blocking' => 3, 'review' => 0, 'note' => 1]);
});

it('drops what the reasoner drops, but keeps identity fields every proposal needs', function () {
    $answer = reviewAssemble([1 => ReviewFakes::read([
        ['t' => 'קופת חולים חסרה', 'rule' => 'hmo_shaban'],
        ['t' => 'תאריך תחילת ביטוח חסר', 'rule' => 'start_date', 'box' => [400, 50, 500, 70]],
        ['t' => 'קוד פנימי חסר', 'rule' => 'agent_details', 'box' => [100, 50, 200, 70]],
    ])], ['people' => [], 'keep' => [], 'drop' => [
        ['issue' => 'p1.i1', 'why' => 'לא מבוטח'],
        ['issue' => 'p1.i2', 'why' => 'מופיע בעמוד אחר'],
        ['issue' => 'p1.i3', 'why' => 'ממולא על ידי החברה'],
    ], 'added' => []]);

    // The start date stays; an "agent detail" whose words are not about the agent goes.
    expect(array_column($answer['findings'], 'title_he'))->toBe(['תאריך תחילת ביטוח חסר']);
});

it('grades ID findings by their digits, not by the model', function () {
    $answer = reviewAssemble([1 => ReviewFakes::read([
        ['t' => 'מספר זהות שגוי', 'rule' => 'id_number', 'cat' => 'id_number', 'check' => 'invalid', 'value' => '123456782', 'box' => [100, 100, 200, 120]],
        ['t' => 'מספר זהות שגוי', 'rule' => 'id_number', 'cat' => 'id_number', 'check' => 'invalid', 'value' => '123456789', 'box' => [100, 200, 200, 220]],
        ['t' => 'מספר זהות קצר', 'rule' => 'id_number', 'cat' => 'id_number', 'check' => 'invalid', 'value' => '12345678', 'sev' => 'review', 'box' => [100, 300, 200, 320]],
    ])], null);

    $byBox = collect($answer['findings'])->filter(fn ($f) => $f['bbox'] !== null)->keyBy(fn ($f) => $f['bbox'][1]);
    expect($byBox->has(100))->toBeFalse()             // a valid ID was misread as a problem
        ->and($byBox[200]['severity'])->toBe('note') // 9 digits, wrong check digit
        ->and($byBox[300]['severity'])->toBe('blocking'); // not 9 digits
});

it('never lets a missing appendix, a difference between pages, or a document the form demands block', function () {
    $answer = reviewAssemble([1 => ReviewFakes::read([
        ['t' => 'נספח ביטול לא צורף', 'rule' => 'appendix_c', 'cat' => 'attachment'],
        ['t' => 'השם שונה בין העמודים', 'rule' => 'consistency', 'cat' => 'consistency', 'box' => [100, 300, 200, 320]],
    ])], ['people' => [], 'keep' => [
        ['issue' => 'p1.i1', 'sev' => 'blocking', 'rule' => null, 'title' => null],
        ['issue' => 'p1.i2', 'sev' => 'blocking', 'rule' => null, 'title' => null],
    ], 'drop' => [], 'added' => []]);

    // The appendix and a difference between pages are notes: the proposal is ready.
    $bySeverity = collect($answer['findings'])->pluck('severity', 'title_he');
    expect($bySeverity['נספח ביטול לא צורף'])->toBe('note')
        ->and($bySeverity['השם שונה בין העמודים'])->toBe('note')
        ->and($answer['verdict'])->toBe('ready');
});

it('excuses only questions that cannot apply to a small child', function () {
    $people = ReviewPeople::validate(ReviewPeople::merge([1 => [
        ['role' => 'ילד 1', 'first_name' => 'דנה', 'last_name' => 'כהן', 'id_number' => null, 'birth_date' => '01/01/2025', 'mobile' => null],
    ]]), ReviewPeople::signingDate([['kind' => 'signature', 'state' => 'signed', 't' => 'חתום 14/06/2026']]));

    $answer = reviewAssemble([1 => ReviewFakes::read([
        ['t' => 'שאלה 2, צריכת אלכוהול, לא נענתה', 'check' => 'unanswered', 'cat' => 'unanswered', 'who' => 'ילד 1', 'box' => [100, 100, 150, 120]],
        ['t' => 'שאלה 24, ספורט (מגיל 16), לא נענתה', 'check' => 'unanswered', 'cat' => 'unanswered', 'who' => 'ילד 1', 'box' => [100, 200, 150, 220]],
        ['t' => 'שאלה 4, מחלות עור, לא נענתה', 'check' => 'unanswered', 'cat' => 'unanswered', 'who' => 'ילד 1 — דנה כהן', 'box' => [100, 300, 150, 320]],
    ])], null, [], $people);

    expect(array_column($answer['findings'], 'title_he'))->toContain('שאלה 4, מחלות עור, לא נענתה')
        ->and(array_column($answer['findings'], 'title_he'))->not->toContain('שאלה 2, צריכת אלכוהול, לא נענתה')
        ->and(array_column($answer['findings'], 'title_he'))->not->toContain('שאלה 24, ספורט (מגיל 16), לא נענתה');
});

it('keeps an adult-only blank for a child of unknown age as a note, not a block', function () {
    // The child's birth date is missing: whether the alcohol question applies turns on it.
    $people = ReviewPeople::validate(ReviewPeople::merge([1 => [
        ['role' => 'ילד 1', 'first_name' => 'דנה', 'last_name' => 'כהן', 'id_number' => null, 'birth_date' => null, 'mobile' => null],
    ]]), null);

    $answer = reviewAssemble([1 => ReviewFakes::read([
        ['t' => 'שאלה 2, צריכת אלכוהול, לא נענתה', 'check' => 'unanswered', 'cat' => 'unanswered', 'who' => 'ילד 1', 'box' => [100, 100, 150, 120]],
        ['t' => 'שאלה 4, מחלות עור, לא נענתה', 'check' => 'unanswered', 'cat' => 'unanswered', 'who' => 'ילד 1', 'box' => [100, 300, 150, 320]],
    ])], null, [], $people);

    $byTitle = collect($answer['findings'])->keyBy('title_he');
    expect($byTitle['שאלה 2, צריכת אלכוהול, לא נענתה']['severity'])->toBe('note')
        ->and($byTitle['שאלה 4, מחלות עור, לא נענתה']['severity'])->toBe('blocking');
});

it('treats the charge day of a payment as a note, and the card details as blocking', function () {
    $answer = reviewAssemble([1 => ReviewFakes::read([
        ['t' => 'לא נבחר מועד חיוב: 1 או 10 לחודש', 'rule' => 'payment', 'cat' => 'payment', 'box' => [100, 100, 300, 120]],
        ['t' => 'חסר תוקף כרטיס האשראי', 'rule' => 'payment', 'cat' => 'payment', 'box' => [100, 200, 300, 220]],
    ])], null);

    $byTitle = collect($answer['findings'])->keyBy('title_he');
    expect($byTitle['לא נבחר מועד חיוב: 1 או 10 לחודש']['severity'])->toBe('note')
        ->and($byTitle['חסר תוקף כרטיס האשראי']['severity'])->toBe('blocking');
});

it('takes a zoomed box that moved, keeps a deliberately wide one, and drops a disproved claim', function () {
    $answer = reviewAssemble([1 => ReviewFakes::read([
        ['t' => 'חתימה חסרה', 'check' => 'unsigned', 'cat' => 'signature', 'box' => [500, 800, 600, 830]],
        ['t' => 'שאלת המשך ריקה', 'check' => 'unanswered', 'cat' => 'unanswered', 'box' => [800, 400, 900, 500]],
        ['t' => 'שדה ריק', 'check' => 'missing', 'box' => [100, 100, 200, 120]],
    ])], null, [
        'p1.i1' => ['verdict' => 'confirmed', 'observed' => 'ריק', 'box' => [380, 800, 480, 835]],
        'p1.i2' => ['verdict' => 'confirmed', 'observed' => 'ריק', 'box' => [830, 450, 880, 500]],
        'p1.i3' => ['verdict' => 'not_found', 'observed' => 'יש ערך', 'box' => null],
    ]);

    $byTitle = collect($answer['findings'])->keyBy('title_he');
    expect($byTitle['חתימה חסרה']['bbox'])->toBe([380, 800, 480, 835])
        ->and($byTitle['חתימה חסרה']['verified'])->toBeTrue()
        ->and($byTitle['שאלת המשך ריקה']['bbox'])->toBe([800, 400, 900, 500])
        ->and($byTitle->has('שדה ריק'))->toBeFalse();
});

it('never reads as a clean pass when a page or the reasoning failed', function () {
    $answer = reviewAssemble([1 => ReviewFakes::read()], null, [], [], [2]);

    expect($answer['partial'])->toBeTrue()
        ->and($answer['verdict'])->not->toBe('ready')
        ->and(collect($answer['findings'])->pluck('title_he')->implode(' '))->toContain('עמוד 2 לא נקרא')
        ->and(collect($answer['checks'])->firstWhere('rule_id', 'mandatory_marked')['status'])->not->toBe('pass');
});

it('anchors a cross-page finding where the reasoner points, with its related places', function () {
    $answer = reviewAssemble([
        1 => ReviewFakes::read([], [['id' => 'f1', 'kind' => 'plans', 'who' => 'מועמד ראשי', 'state' => 'ticked', 'refs' => [], 't' => 'סומן לתוכניות', 'box' => [550, 260, 590, 430]]]),
        2 => ReviewFakes::read([['t' => 'עמודה ריקה', 'check' => 'unanswered', 'cat' => 'unanswered', 'box' => [290, 230, 340, 940]]]),
    ], ['people' => [], 'keep' => [], 'drop' => [['issue' => 'p2.i1', 'why' => 'חלק מהממצא הצולב']], 'added' => [[
        'rule' => 'plans_per_person', 'cat' => 'cross_page', 'sev' => 'blocking', 'title' => 'המועמד הראשי צורף לתוכניות אך הצהרת הבריאות שלו ריקה',
        'who' => 'מועמד ראשי', 'anchor' => 'p1.f1', 'related' => ['p2.i1'], 'fix' => null,
    ]]]);

    expect($answer['findings'])->toHaveCount(1)
        ->and($answer['findings'][0]['page'])->toBe(1)
        ->and($answer['findings'][0]['bbox'])->toBe([550, 260, 590, 430])
        ->and($answer['findings'][0]['related'][0]['page'])->toBe(2);
});

it('scores a review: recall on required findings, boxes, and silence on valid proposals', function () {
    $expectation = ['expected_verdict' => 'blocked', 'findings' => [
        ['id' => 'X1', 'page' => 1, 'bbox' => [460, 160, 550, 180], 'category' => 'missing_field', 'severity' => 'blocking', 'required' => true],
        ['id' => 'X2', 'page' => 2, 'bbox' => [100, 100, 200, 120], 'category' => 'signature', 'severity' => 'blocking', 'required' => true],
    ]];
    $result = ['verdict' => 'blocked', 'findings' => [
        ['number' => 1, 'page' => 1, 'bbox' => [450, 150, 560, 185], 'category' => 'missing_field', 'severity' => 'blocking', 'status' => 'open', 'title_he' => 'א'],
        ['number' => 2, 'page' => 2, 'bbox' => [600, 600, 700, 620], 'category' => 'signature', 'severity' => 'blocking', 'status' => 'open', 'title_he' => 'ב'],
    ]];

    $score = ReviewEvalScorer::score($expectation, $result);
    expect($score['required_hit'])->toBe(1)
        ->and($score['required_found'])->toBe(2)
        ->and($score['verdict_ok'])->toBeTrue()
        ->and(ReviewEvalScorer::score(['expected_verdict' => 'ready_or_review', 'findings' => []], $result)['produced_blocking'])->toBe(2);
});

it('reports ID numbers failing their check digit as one finding with a mark on each', function () {
    $answer = reviewAssemble([
        1 => ReviewFakes::read([['t' => 'ספרת ביקורת שגויה', 'rule' => 'id_number', 'cat' => 'id_number', 'check' => 'invalid', 'value' => '123456789', 'box' => [100, 200, 200, 220]]]),
        3 => ReviewFakes::read([['t' => 'ספרת ביקורת שגויה בהרשאה', 'rule' => 'id_number', 'cat' => 'id_number', 'check' => 'invalid', 'value' => '0123456789', 'box' => [100, 500, 200, 520]]]),
        4 => ReviewFakes::read([['t' => 'מספר אחר שגוי', 'rule' => 'id_number', 'cat' => 'id_number', 'check' => 'invalid', 'value' => '111111111', 'box' => [100, 500, 200, 520]]]),
    ], null);

    $ids = collect($answer['findings'])->where('category', 'id_number')->values();
    expect($ids)->toHaveCount(1)
        ->and($ids[0]['severity'])->toBe('note')
        ->and($ids[0]['page'])->toBe(1)
        ->and(array_column($ids[0]['locations'], 'page'))->toBe([1, 3, 4])
        ->and($ids[0]['title_he'])->toBe("ספרת הביקורת אינה תקינה ב־3 מספרי זהות (עמ' 1, 3, 4)");
});

it('reads a detail said to differ between pages again: a misread goes, a confirmed difference stays', function () {
    $reads = [
        1 => ReviewFakes::read([
            ['t' => 'שם הסוכן שונה: יוסי דגר לעומת יוסי זגר', 'rule' => 'consistency', 'cat' => 'consistency', 'check' => 'inconsistent', 'box' => [100, 100, 300, 120]],
            ['t' => 'שם המועמד בהצהרה הוא אבי במקום ישראל', 'rule' => 'consistency', 'cat' => 'consistency', 'check' => 'inconsistent', 'box' => [100, 300, 300, 320]],
            ['t' => 'שם הילד בעמוד 3 הוא נעם במקום נועם', 'rule' => 'consistency', 'cat' => 'consistency', 'check' => 'inconsistent', 'box' => [100, 500, 300, 520]],
            ['t' => 'תאריך החתימה שונה בין העמודים', 'rule' => 'consistency', 'cat' => 'consistency', 'check' => 'inconsistent', 'box' => [100, 700, 300, 720]],
        ]),
    ];
    $comparisons = [
        'p1.i1' => ['subject' => 'agent_name'] + \App\Service\Review\ReviewTranscriptions::judge('name', [['text' => 'יוסי זגר', 'legible' => false], ['text' => 'יוסי דגר', 'legible' => true]]),
        'p1.i2' => ['subject' => 'name'] + \App\Service\Review\ReviewTranscriptions::judge('name', [['text' => 'אבי מזרחי', 'legible' => true], ['text' => 'ישראל ישראלי', 'legible' => true]]),
        'p1.i3' => ['subject' => 'name'] + \App\Service\Review\ReviewTranscriptions::judge('name', [['text' => 'נעם לוי', 'legible' => false], ['text' => 'נועם לוי', 'legible' => true]]),
        'p1.i4' => ['subject' => 'date'] + \App\Service\Review\ReviewTranscriptions::judge('date', [['text' => '30/09/2026', 'legible' => true], ['text' => '8.10.26', 'legible' => true]]),
    ];

    $answer = reviewAssemble($reads, null, [], [], [], ['drafts' => $comparisons]);
    $byTitle = collect($answer['findings'])->keyBy('title_he');

    expect($byTitle->has('שם הסוכן שונה: יוסי דגר לעומת יוסי זגר'))->toBeFalse()   // ד/ז, not sure: a misread
        ->and($byTitle->has('שם הילד בעמוד 3 הוא נעם במקום נועם'))->toBeFalse()  // a ו written or not
        ->and($byTitle['שם המועמד בהצהרה הוא אבי במקום ישראל']['severity'])->toBe('note')       // confirmed at zoom, still a note
        ->and($byTitle['שם המועמד בהצהרה הוא אבי במקום ישראל']['verified'])->toBeTrue()
        ->and($byTitle['שם המועמד בהצהרה הוא אבי במקום ישראל']['observed_he'] ?? $byTitle['שם המועמד בהצהרה הוא אבי במקום ישראל']['verification']['observed'])->toContain('«אבי מזרחי»')
        ->and($byTitle['תאריך החתימה שונה בין העמודים']['severity'])->toBe('note');      // dates differ: a note
});

it('judges transcriptions by code: same, a common misread, or a real difference', function () {
    $judge = fn (string $subject, array $texts, bool $legible = false) => \App\Service\Review\ReviewTranscriptions::judge(
        $subject,
        array_map(static fn ($t) => ['text' => $t, 'legible' => $legible], $texts),
    )['verdict'];

    expect($judge('name', ['גלן לוי', 'גלן לוי']))->toBe('same')
        ->and($judge('name', ['ישראל ישראלי', 'ישראלי ישראל']))->toBe('same')      // the same words, swapped
        ->and($judge('name', ['גלי לוי', 'גלן לוי']))->toBe('misread')             // י / ן
        ->and($judge('name', ['גלי לוי', 'גלן לוי'], true))->toBe('mismatch')      // both legible: it is written so
        ->and($judge('name', ['יוסי דגר', 'יוסי דהן']))->toBe('mismatch')
        ->and($judge('name', ['אבי', 'דניאל']))->toBe('mismatch')
        ->and($judge('id_number', ['012345678', '12345678']))->toBe('same')
        ->and($judge('id_number', ['123456789', '123456782']))->toBe('mismatch')
        ->and($judge('date', ['01/07/2026', '1.7.26']))->toBe('same')
        ->and($judge('name', ['גלן לוי']))->toBe('unverified');
});

it('makes a proposal with only notes ready to submit, and says how many notes it has', function () {
    $answer = reviewAssemble([1 => ReviewFakes::read([
        ['t' => 'חסר מיקוד בכתובת', 'rule' => 'contact', 'cat' => 'missing_field', 'sev' => 'review', 'box' => [100, 100, 200, 120]],
        ['t' => 'חסר מספר דירה בכתובת', 'rule' => 'contact', 'cat' => 'missing_field', 'sev' => 'review', 'box' => [300, 100, 400, 120]],
    ])], ['people' => [], 'keep' => [
        ['issue' => 'p1.i1', 'sev' => 'review', 'rule' => null, 'title' => null],
        ['issue' => 'p1.i2', 'sev' => 'review', 'rule' => null, 'title' => null],
    ], 'drop' => [], 'added' => []]);

    expect($answer['verdict'])->toBe('ready')
        ->and($answer['verdict_he'])->toBe('מוכן להגשה · הערה אחת')
        ->and($answer['findings'])->toHaveCount(1)                     // one rule, one fix: one note, two marks
        ->and($answer['findings'][0]['severity'])->toBe('note')
        ->and($answer['findings'][0]['locations'])->toHaveCount(2)
        ->and($answer['agent_message_he'])->toContain('מוכנה להגשה');
});

it('reads again, beside the reasoner, a name the page readers read differently, and settles the finding with it', function () {
    $reads = [];
    foreach ([1 => ['ישראל', 'ישראלי'], 3 => ['אבי', null]] as $page => [$first, $last]) {
        $reads[$page] = ReviewPipeline::normaliseRead(ReviewFakes::read([], [], [
            ['role' => 'מועמד ראשי', 'first_name' => $first, 'last_name' => $last, 'id_number' => null, 'birth_date' => null, 'mobile' => null, 'box' => [100, 100, 300, 120]],
        ]), $page, 1000, 1000);
    }
    $groups = ReviewAssembler::identityGroups($reads);
    expect(array_keys($groups))->toBe(['primary:1|name'])
        ->and($groups['primary:1|name']['places'])->toHaveCount(2);

    // The reasoner's finding names the person by role; the early reading confirmed the names differ.
    $judged = \App\Service\Review\ReviewTranscriptions::judge('name', [['text' => 'ישראל ישראלי', 'legible' => true], ['text' => 'אבי', 'legible' => true]]);
    $answer = reviewAssemble(
        [3 => ReviewFakes::read([], [], [])],
        ['people' => [], 'keep' => [], 'drop' => [], 'added' => [
            ['rule' => 'consistency', 'cat' => 'consistency', 'sev' => 'review', 'title' => 'שם המועמד בהצהרה הוא אבי במקום ישראל ישראלי', 'who' => 'מועמד ראשי', 'anchor' => '', 'related' => [], 'fix' => null],
        ]],
        [],
        [],
        [],
        ['groups' => ['primary:1|name' => $judged + ['subject' => 'name'] + array_intersect_key($groups['primary:1|name'], ['person' => 1, 'kind' => 1, 'read' => 1])]],
    );

    expect($answer['findings'])->toHaveCount(1)
        ->and($answer['findings'][0]['severity'])->toBe('note')
        ->and($answer['findings'][0]['verified'])->toBeTrue();
});

it('keeps a blank the zoom confirmed when the reasoner thought it was filled, but not one it said does not apply', function () {
    $answer = reviewAssemble([8 => ReviewFakes::read([
        ['t' => 'תא חתימת בעל הכרטיס ריק', 'rule' => 'payment', 'cat' => 'signature', 'check' => 'unsigned', 'box' => [40, 340, 270, 390]],
        ['t' => 'חסרה חתימת ילד 1', 'rule' => 'signatures', 'cat' => 'signature', 'check' => 'unsigned', 'box' => [40, 600, 270, 650]],
    ])], ['people' => [], 'keep' => [], 'drop' => [
        ['issue' => 'p8.i1', 'why' => 'חתימה קיימת באזור הכרטיס, מחוץ לתא'],
        ['issue' => 'p8.i2', 'why' => 'קטין אינו חותם'],
    ], 'added' => []], [
        'p8.i1' => ['verdict' => 'confirmed', 'observed' => 'בתא מופיע X בלבד', 'box' => null],
        'p8.i2' => ['verdict' => 'confirmed', 'observed' => 'ריק', 'box' => null],
    ]);

    expect(array_column($answer['findings'], 'title_he'))->toBe(['תא חתימת בעל הכרטיס ריק']);
});

it('treats which payment method applies, beside a chosen complete one, as a note, and still blocks an empty field of it', function () {
    $answer = reviewAssemble([7 => ReviewFakes::read([
        ['t' => 'אשראי נבחר, אך מולאה גם הרשאה בנקאית חלקית', 'rule' => 'payment', 'cat' => 'payment', 'check' => 'inconsistent', 'sev' => 'review', 'box' => [100, 600, 400, 640]],
        ['t' => 'האשראי מלא וחתום, אך מופיעים גם פרטי בעל חשבון אחר', 'rule' => 'payment', 'cat' => 'payment', 'check' => 'inconsistent', 'sev' => 'review', 'box' => [100, 300, 400, 340]],
        ['t' => 'תוקף הכרטיס חסר', 'rule' => 'payment', 'cat' => 'payment', 'check' => 'missing', 'sev' => 'blocking', 'box' => [500, 300, 700, 340]],
    ])], ['people' => [], 'keep' => [
        ['issue' => 'p7.i1', 'sev' => 'review', 'rule' => null, 'title' => null],
        ['issue' => 'p7.i2', 'sev' => 'review', 'rule' => null, 'title' => null],
        ['issue' => 'p7.i3', 'sev' => 'blocking', 'rule' => null, 'title' => null],
    ], 'drop' => [], 'added' => []]);

    $severities = collect($answer['findings'])->countBy('severity')->all();
    expect($severities)->toBe(['blocking' => 1, 'note' => 1])
        ->and(collect($answer['findings'])->firstWhere('severity', 'blocking')['title_he'])->toBe('תוקף הכרטיס חסר')
        ->and(collect($answer['findings'])->firstWhere('severity', 'note')['locations'])->toHaveCount(2);
});

it('makes every finding of a proposal the customer marks valid a note, except an age-limited declaration', function () {
    $answer = reviewAssemble([
        1 => ReviewFakes::read([
            ['t' => 'נבחר ביטול באמצעות הסוכן; נדרש נספח ג׳', 'rule' => 'appendix_c', 'cat' => 'attachment', 'check' => 'missing', 'sev' => 'review', 'box' => [100, 100, 300, 120]],
        ]),
        2 => ReviewFakes::read([], [['id' => 'f1', 'kind' => 'person', 'who' => 'מועמד ראשי', 'state' => 'filled', 'refs' => [], 't' => 'גיל 59 בחתימה', 'box' => [500, 200, 700, 230]]]),
        6 => ReviewFakes::read([
            ['t' => 'שאלונים 5 ו־6 חסרים בתיק; הסוכרת פורטה בשאלה 2', 'rule' => 'questionnaire_refs', 'cat' => 'questionnaire', 'check' => 'missing', 'sev' => 'review', 'box' => [100, 400, 300, 420]],
        ]),
    ], ['people' => [], 'keep' => [
        ['issue' => 'p1.i1', 'sev' => 'review', 'rule' => null, 'title' => null],
        ['issue' => 'p6.i1', 'sev' => 'review', 'rule' => null, 'title' => null],
    ], 'drop' => [], 'added' => [
        ['rule' => 'p2.r1', 'cat' => 'attachment', 'sev' => 'blocking', 'title' => 'למבוטח בן 59 נדרשת הצהרת בריאות מורחבת; צורפה מקוצרת בלבד', 'who' => null, 'anchor' => 'p2.f1', 'related' => [], 'fix' => 'לצרף שאלון בריאות מורחב מלא וחתום.'],
    ]]);

    $bySeverity = collect($answer['findings'])->pluck('severity', 'title_he');
    expect($bySeverity['נבחר ביטול באמצעות הסוכן; נדרש נספח ג׳'])->toBe('note')
        ->and($bySeverity['שאלונים 5 ו־6 חסרים בתיק; הסוכרת פורטה בשאלה 2'])->toBe('note')
        ->and($bySeverity['למבוטח בן 59 נדרשת הצהרת בריאות מורחבת; צורפה מקוצרת בלבד'])->toBe(ReviewAssembler::TIERS['age_declaration'])
        ->and(ReviewAssembler::TIERS['age_declaration'])->toBe('review')
        ->and($answer['verdict'])->toBe('review');
});

it('still blocks a "yes" with no detail and no questionnaire, and an unanswered question', function () {
    $answer = reviewAssemble([3 => ReviewFakes::read([
        ['t' => 'שאלה 17: סומן כן ללא פירוט וללא שאלון 18', 'rule' => 'questionnaire_refs', 'cat' => 'questionnaire', 'check' => 'missing', 'sev' => 'blocking', 'box' => [100, 100, 300, 120]],
        ['t' => 'סומן כן בשאלה 2א; שאלה 2ב לא נענתה', 'rule' => 'existing_policies', 'cat' => 'unanswered', 'check' => 'unanswered', 'sev' => 'blocking', 'box' => [100, 500, 300, 520]],
    ])], ['people' => [], 'keep' => [
        ['issue' => 'p3.i1', 'sev' => 'blocking', 'rule' => null, 'title' => null],
        ['issue' => 'p3.i2', 'sev' => 'blocking', 'rule' => null, 'title' => null],
    ], 'drop' => [], 'added' => []]);

    expect(collect($answer['findings'])->pluck('severity')->unique()->values()->all())->toBe(['blocking']);
});

it('makes a name left blank in a health declaration a note for a person named elsewhere, never on their details page', function () {
    $details = ReviewFakes::read([
        ['t' => 'שם פרטי חסר', 'rule' => 'person_name', 'cat' => 'missing_field', 'check' => 'missing', 'sev' => 'blocking', 'who' => 'מועמד ראשי', 'box' => [600, 100, 700, 120]],
    ], [], [
        ['role' => 'מועמד ראשי', 'last_name' => 'לוי', 'first_name' => null, 'id_number' => '000000018', 'birth_date' => '01/01/1980', 'mobile' => null, 'box' => null],
        ['role' => 'מועמד שני', 'last_name' => 'לוי', 'first_name' => 'רות', 'id_number' => '000000026', 'birth_date' => '02/02/1982', 'mobile' => null, 'box' => null],
    ]);
    $declaration = ReviewFakes::read([
        ['t' => 'שם המועמד השני חסר בשורת השמות', 'rule' => 'person_name', 'cat' => 'missing_field', 'check' => 'missing', 'sev' => 'blocking', 'who' => 'מועמד שני', 'box' => [300, 100, 400, 120]],
        ['t' => 'שאלה 4 לא נענתה', 'rule' => 'health_all_answered', 'cat' => 'unanswered', 'check' => 'unanswered', 'sev' => 'blocking', 'who' => 'מועמד שני', 'box' => [300, 400, 400, 420]],
        ['t' => 'חסרה חתימת המועמד השני', 'rule' => 'signatures', 'cat' => 'signature', 'check' => 'unsigned', 'sev' => 'blocking', 'who' => 'מועמד שני', 'box' => [300, 900, 400, 920]],
    ], [['id' => 'f1', 'kind' => 'health_answers', 'who' => 'מועמד שני', 'state' => 'partial', 'refs' => [], 't' => 'תשובות', 'box' => null]], [
        ['role' => 'ילד 1', 'last_name' => 'לוי', 'first_name' => 'נועה', 'id_number' => null, 'birth_date' => null, 'mobile' => null, 'box' => null],
    ]);
    $people = \App\Service\Review\ReviewPeople::validate(\App\Service\Review\ReviewPeople::merge([1 => $details['people'], 3 => $declaration['people']]), null);

    $answer = reviewAssemble([1 => $details, 3 => $declaration], ['people' => [], 'keep' => [
        ['issue' => 'p1.i1', 'sev' => 'blocking', 'rule' => null, 'title' => null],
        ['issue' => 'p3.i1', 'sev' => 'blocking', 'rule' => null, 'title' => null],
        ['issue' => 'p3.i2', 'sev' => 'blocking', 'rule' => null, 'title' => null],
        ['issue' => 'p3.i3', 'sev' => 'blocking', 'rule' => null, 'title' => null],
    ], 'drop' => [], 'added' => []], [], $people);

    $bySeverity = collect($answer['findings'])->pluck('severity', 'title_he');
    expect($bySeverity['שם המועמד השני חסר בשורת השמות'])->toBe('note')   // named on page 1, a repeated cell
        ->and($bySeverity['שם פרטי חסר'])->toBe('blocking')                // the details section itself
        ->and($bySeverity['שאלה 4 לא נענתה'])->toBe('blocking')
        ->and($bySeverity['חסרה חתימת המועמד השני'])->toBe('blocking');
});
