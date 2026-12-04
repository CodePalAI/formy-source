<?php

use App\Service\Studio\StudioEngineText;
use App\Service\Studio\StudioReasonCodes;

uses(Tests\TestCase::class);

/**
 * Every code the docs engine in this repository can give, read from its own
 * source and its README's "Reason codes": a skip or caution code
 * (`skipped[].reason_code`, `qa.reason_codes`), a QA check id
 * (`check_<id>`) or a note code.
 *
 * @return array{skips: list<string>, checks: list<string>, notes: list<string>}
 */
function docsEngineCodes(): array
{
    $root = base_path('../services/docs-engine');
    $source = '';
    $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root . '/app', FilesystemIterator::SKIP_DOTS));
    foreach ($files as $file) {
        if ($file->getExtension() === 'py') {
            $source .= file_get_contents($file->getPathname()) . "\n";
        }
    }
    $readme = (string) file_get_contents($root . '/README.md');
    $section = explode("\n### ", explode('### Reason codes', $readme, 2)[1] ?? '', 2)[0];

    $found = static function (string $pattern, string $text): array {
        preg_match_all($pattern, $text, $matches);

        return array_merge(...array_slice($matches, 1));
    };

    $skips = [
        ...$found('/^\|\s*`([a-z_]+)`\s*\|/m', $section),
        ...$found('/\bcode\s*=\s*"([a-z_]+)"/', $source),
        ...$found('/"reason_code":\s*"([a-z_]+)"/', $source),
        ...$found('/"caution":\s*"([a-z_]+)"/', $source),
        ...$found('/\b_skip\([^"()]*"([a-z_]+)"/', $source),
        ...$found('/\bSkip\(\w+,\s*"[^"]*",\s*"[^"]*",\s*"([a-z_]+)"/', $source),
        ...$found('/InsertError\([^()]*?(?:\([^()]*\)[^()]*?)*,\s*"([a-z_]+)"\s*\)/s', $source),
        ...$found('/\breason\s*=\s*"([a-z_]+)"\s+if\b[^\n]*\belse\s+"([a-z_]+)"/', $source),
    ];
    preg_match('/`qa\.note_codes`[^\n]*/', $section, $notes);

    return [
        'skips' => array_values(array_unique($skips)),
        'checks' => array_values(array_unique([...$found('/\b_?[Cc]heck\(\s*"([a-z_]+)"/', $source), ...$found('/`check_([a-z_]+)`/', $section)])),
        'notes' => array_values(array_unique(array_diff([...$found('/^NOTE_[A-Z_]+\s*=\s*"([a-z_]+)"/m', $source), ...$found('/`([a-z_]+)`/', $notes[0] ?? '')], ['note_codes']))),
    ];
}

it('knows every code the docs engine in this repository can give, so none is read as a technical problem by default', function () {
    $engine = docsEngineCodes();
    $known = StudioReasonCodes::engineVocabulary();

    // The reading itself still works: the engine has this many of each at least.
    expect(count($engine['skips']))->toBeGreaterThanOrEqual(20)
        ->and(count($engine['checks']))->toBeGreaterThanOrEqual(10)
        ->and(count($engine['notes']))->toBeGreaterThanOrEqual(2);

    $unknown = [
        'skips' => array_values(array_filter($engine['skips'], static fn (string $code) => StudioReasonCodes::fromEngineCode($code) === 'engine_error')),
        'checks' => array_values(array_diff($engine['checks'], $known['checks'])),
        'notes' => array_values(array_diff($engine['notes'], $known['notes'])),
    ];

    expect($unknown)->toBe(['skips' => [], 'checks' => [], 'notes' => []]);
});

it('files what a person should look at for review, and what failed as technical', function () {
    $bucket = static fn (string $code) => StudioReasonCodes::bucket([StudioReasonCodes::fromEngineCode($code)]);

    foreach (['insert_in_frame', 'insert_no_anchor', 'grammar_unverified', 'name_unedited', 'arabic_review_only', 'rule_not_supported', 'needs_decision'] as $code) {
        expect($bucket($code))->toBe(StudioReasonCodes::BUCKET_REVIEW, $code);
    }
    foreach (['logo_failed', 'logo_not_located', 'line_edit_failed', 'no_room', 'font_missing_glyphs', 'check_package', 'check_structure', 'text_picture_effect'] as $code) {
        expect($bucket($code))->toBe(StudioReasonCodes::BUCKET_TECHNICAL, $code);
    }
    expect(StudioReasonCodes::fromEngine(['qa' => ['reason_codes' => [], 'note_codes' => ['fallback_digits']]]))->toBe(['font_fallback_new_line']);
});

it('reads a replaced text whose effect is drawn as an unchanged picture as a drawing that disagrees, in one wording', function () {
    $said = 'לטקסט שהוחלף יש צל או עיצוב שמצויר כתמונה, והתמונה לא השתנתה. כדאי לבדוק את השורה.';
    $qa = ['grade' => 'yellow', 'reason_codes' => ['text_picture_effect'], 'reasons_he' => [$said]];

    // Replaced, so never «נשאר כמו שהוא»: technical, with the drawing's other disagreements.
    expect(StudioReasonCodes::fromEngine(['qa' => $qa]))->toBe(['render_mismatch'])
        ->and(StudioReasonCodes::bucket(StudioReasonCodes::fromEngine(['qa' => $qa])))->toBe(StudioReasonCodes::BUCKET_TECHNICAL)
        // As the engine says it, and as it first said it: one sentence.
        ->and(StudioEngineText::qa($qa)['reasons_he'])->toBe([$said])
        ->and(StudioEngineText::qa(['reasons_he' => ['לטקסט שהוחלף יש צל או אפקט שמצויר כתמונה, והתמונה לא השתנתה – כדאי לבדוק את השורה']])['reasons_he'])->toBe([$said]);

    // Before this side knew it, the code read as a technical problem: never dropped, its Hebrew shown as it was.
    expect(StudioReasonCodes::fromEngineCode('a_code_not_yet_known'))->toBe('engine_error');
});

it('reads what the engine says of the PDF itself as notes, never a technical problem (0.5.3.11)', function () {
    $notes = ['scanned_pages', 'repaired_file', 'restrictions_dropped'];

    // By code, on a verified answer and on one left as it was.
    expect(StudioReasonCodes::fromEngine(['qa' => ['grade' => 'green', 'reason_codes' => [], 'note_codes' => $notes]]))->toBe($notes)
        ->and(StudioReasonCodes::fromEngine(['qa' => ['grade' => 'unchanged', 'reason_codes' => [], 'note_codes' => ['scanned_pages']]]))->toBe(['scanned_pages'])
        // Beside a review, the document is for a person to look at, not a broken file.
        ->and(StudioReasonCodes::bucket(['review_needed', ...$notes]))->toBe(StudioReasonCodes::BUCKET_REVIEW)
        ->and(array_intersect($notes, StudioReasonCodes::INFO))->toBe($notes);

    // By the engine's Hebrew alone, as it writes them.
    expect(StudioReasonCodes::fromEngine(['qa' => ['grade' => 'green', 'notes_he' => [
        'בקובץ יש עמודים סרוקים בלי טקסט: לא חיפשנו בהם ולא שינינו אותם',
        'הקובץ היה פגום ותוקן אוטומטית לפני העריכה: כדאי לוודא שלא חסר בו תוכן',
        'הקובץ המקורי הגביל הדפסה או שינוי, והקובץ הערוך נשמר בלי ההגבלה',
    ]]]))->toBe($notes);
});

it('reads the real engine\'s Word answers for a new line in a frame, or with nowhere to go, as a look in Hebrew', function (string $fixture, string $grade, string $reason, ?string $placement) {
    $result = json_decode((string) file_get_contents(base_path("tests/fixtures/studio-engine/word-insert-{$fixture}.json")), true);
    $codes = StudioReasonCodes::fromEngine($result);
    $qa = StudioEngineText::qa($result['qa'] + ['skipped' => $result['skipped']]);
    $insert = collect($result['ops'])->firstWhere('type', 'insert_line');

    expect($result['engine_version'])->toBe('0.5.3.2')
        ->and($result['qa']['grade'])->toBe($grade)
        ->and($codes)->toBe(['review_needed'])
        ->and(StudioReasonCodes::bucket($codes))->toBe(StudioReasonCodes::BUCKET_REVIEW)
        ->and($qa['reasons_he'])->toBe([$reason])
        ->and(implode(' ', [...$qa['reasons_he'], ...array_column($qa['skipped'], 'reason_he')]))->not->toMatch('/[A-Za-z]/')
        ->and($insert === null ? null : StudioEngineText::placement($insert))->toBe($placement);
})->with([
    'a text box at the foot of the body' => ['frame-textbox', 'yellow', 'השורה החדשה נוספה בתוך תיבת טקסט או תא בטבלה – כדאי לבדוק את המיקום', 'השורה נוספה מעל מספר הטופס.'],
    'a narrow footer cell' => ['frame-cell', 'yellow', 'השורה החדשה נוספה בתוך תיבת טקסט או תא בטבלה – כדאי לבדוק את המיקום', 'השורה נוספה בתחתית כל עמוד.'],
    'nowhere to go, nothing else asked' => ['no-anchor', 'red', 'לא נמצאה בקובץ כותרת תחתונה שלידה אפשר להוסיף את השורה החדשה', null],
    'nowhere to go, beside a change made' => ['no-anchor-mixed', 'yellow', 'לא נמצאה בקובץ כותרת תחתונה שלידה אפשר להוסיף את השורה החדשה', null],
]);

it('says the codes it added in plain Hebrew, never the engine\'s jargon', function () {
    expect(StudioEngineText::skip(['reason_code' => 'grammar_unverified', 'reason_he' => "הנוסח החדש אינו עובר בדיקת דקדוק עצמאית (ה' הידיעה) – לא נכתב, לבדיקה ידנית"]))
        ->toBe('לא היינו בטוחים בצורה הדקדוקית של הנוסח החדש כאן, ולכן השארנו לבדיקה')
        ->and(StudioEngineText::generic("הנוסח החדש אינו עובר בדיקת דקדוק עצמאית (ה' הידיעה) – לא נכתב, לבדיקה ידנית"))
        ->toBe('לא היינו בטוחים בצורה הדקדוקית של הנוסח החדש כאן, ולכן השארנו לבדיקה')
        ->and(StudioEngineText::generic('לא נמצאה שורת תחתית למקם מעליה'))->toBe('לא נמצאה בעמוד האחרון שורה שאפשר להוסיף מעליה את השורה החדשה')
        ->and(StudioEngineText::generic('הנוסח יוחלף לפי התוכנית'))->toBe('הנוסח יוחלף לפי המתווה');
});

it('says every QA check line of the engine in plain Hebrew, as what we checked or what we found', function () {
    // Every check line of the engine's inventory (A, October 17), passed and failed.
    $engine = [
        'שאר העמודים זהים לחלוטין למקור', 'עמוד שלא היה אמור להשתנות השתנה', 'הטקסט אחרי השינוי תואם בדיוק את התוכנית',
        'הטקסט שחולץ אחרי השינוי שונה מהצפוי', 'כל שורה שנערכה נקראת בדיוק כמתוכנן', 'שורה שנערכה אינה נקראת כמתוכנן',
        'בדיקה בכלי שני: שאר הטקסט לא השתנה', 'כלי חילוץ שני מצא שינוי בטקסט שלא תוכנן', 'כל האותיות החדשות בגופן המקורי ובגודל המקורי',
        'נמצאה אות בגופן או בגודל שגוי', 'אין טקסט חדש שנכתב על גבי טקסט קיים', 'טקסט חדש נכתב על גבי טקסט קיים',
        'הטקסט הערוך גלוי בדיוק כמו המקור', 'טקסט מוסתר נחשף או טקסט גלוי הוסתר', 'המיקום והגודל נשמרו, ואין חפיפה עם תוכן אחר',
        'הטקסט החדש חופף לתוכן אחר בעמוד', 'אין שום שינוי חזותי מחוץ לאזורי השינוי', 'נמצא שינוי חזותי מחוץ לאזורי השינוי',
        'מספר העמודים לא השתנה והקובץ תקין', 'מבנה הקובץ נפגע', 'כל הטקסט החדש משויך לתגי הנגישות', 'חלק מהטקסט החדש אינו מתויג לנגישות',
        'הקובץ תקין', 'הטקסט תואם בדיוק את התוכנית', 'נמצא שינוי לא צפוי בטקסט', 'מספר העמודים לא השתנה',
        'מספר העמודים השתנה – יש לבדוק את הפריסה', 'בדיקה שנייה לא זמינה', 'הבודק השני לא הצליח לקרוא את הקובץ', 'גודל העמוד השתנה',
        'הקובץ המקורי אינו מתויג (נגישות)', 'לא ניתן היה להציג את המסמך', 'לא נותרו מופעים של השם הישן או הלוגו הישן', 'נותרו מופעים שלא הוחלפו',
    ];

    foreach ($engine as $line) {
        expect(StudioEngineText::generic($line))->not->toMatch('/תוכנית|כמתוכנן|תוכנן|חולץ|חילוץ|כלי |הבודק|תגי|מתויג|אזורי השינוי|המסמך|הישן|הפריסה/u', $line);
    }
    expect(StudioEngineText::generic('הטקסט תואם בדיוק את התוכנית'))->toBe('בדקנו שהטקסט החדש מופיע בדיוק כמו במתווה')
        ->and(StudioEngineText::generic('נמצא שינוי חזותי מחוץ לאזורי השינוי'))->toBe('מצאנו שינוי בעמוד מחוץ למקומות ששינינו')
        ->and(StudioEngineText::generic('לא נותרו מופעים של השם הישן או הלוגו הישן'))->toBe('בדקנו שכל השינויים בוצעו ולא נשאר מה לשנות');
});
