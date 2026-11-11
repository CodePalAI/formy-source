<?php

use App\Service\Studio\StudioCoverage;
use App\Service\Studio\StudioDsl;

uses(Tests\TestCase::class);

/*
 * The coverage guard: what a question names that its reading searches nothing
 * of, said in the answer («לא נכלל בחיפוש: …»). The long-request finding
 * (October 23): every condition but one dropped, without a word.
 */
const COVERAGE_FOLDERS = [
    'BTL-demo-library/אבטלה', 'BTL-demo-library/נכות כללית', 'BTL-demo-library/אמהות', 'BTL-demo-library/כללי',
    'BTL-demo-library/ילדים', 'BTL-demo-library/ועדות רפואיות', 'BTL-demo-library/דמי ביטוח',
];

const LONG_REQUEST = 'אילו טפסים של דמי אבטלה, דמי לידה, נכות כללית… מציעים פקס או דואר רשום, בלי וואטסאפ ובלי האתר האישי?';

function coverageDsl(array $all = [], array $any = [], array $folders = []): array
{
    return StudioDsl::normalize([
        'all' => array_map(static fn ($item) => is_array($item) ? ['not' => ['phrase' => $item[0]]] : ['phrase' => $item], $all),
        'any' => array_map(static fn (string $phrase) => ['phrase' => $phrase], $any),
        'filters' => ['folders' => $folders],
    ]);
}

it('names every condition of the long request, in its order', function () {
    expect(StudioCoverage::named(LONG_REQUEST, COVERAGE_FOLDERS))->toBe([
        ['kind' => 'folder', 'text' => 'אבטלה', 'folder' => 'BTL-demo-library/אבטלה'],
        ['kind' => 'listed', 'text' => 'דמי לידה'],
        ['kind' => 'folder', 'text' => 'נכות כללית', 'folder' => 'BTL-demo-library/נכות כללית'],
        ['kind' => 'term', 'text' => 'פקס'],
        ['kind' => 'term', 'text' => 'דואר רשום'],
        ['kind' => 'without', 'text' => 'וואטסאפ'],
        ['kind' => 'without', 'text' => 'האתר האישי'],
    ]);
});

it('says what a reading of the long request left out, and nothing when it left nothing out', function () {
    // The mock's answer: «142 טפסים מזכירים "בפקס"», every other condition gone.
    $missing = StudioCoverage::missing(LONG_REQUEST, coverageDsl(['בפקס']), COVERAGE_FOLDERS);

    expect($missing)->toBe([
        ['kind' => 'folder', 'text' => 'אבטלה'],
        ['kind' => 'listed', 'text' => 'דמי לידה'],
        ['kind' => 'folder', 'text' => 'נכות כללית'],
        ['kind' => 'term', 'text' => 'דואר רשום'],
        ['kind' => 'without', 'text' => 'וואטסאפ'],
        ['kind' => 'without', 'text' => 'האתר האישי'],
    ])
        ->and(StudioCoverage::sentence($missing))->toBe('לא נכלל בחיפוש: תיקיית "אבטלה", "דמי לידה", תיקיית "נכות כללית", "דואר רשום", בלי "וואטסאפ", בלי "האתר האישי".')
        ->and(StudioCoverage::sentence($missing, 'en'))->toBe('Not included in the search: the folder "אבטלה", "דמי לידה", the folder "נכות כללית", "דואר רשום", without "וואטסאפ", without "האתר האישי".');

    // Every condition read: the listed name as a folder the model chose for it ("אמהות"), the spelling another.
    $whole = coverageDsl(
        all: [['ווטסאפ'], ['אתר אישי']],
        any: ['בפקס', 'בדואר רשום'],
        folders: ['BTL-demo-library/אבטלה', 'BTL-demo-library/נכות כללית', 'BTL-demo-library/אמהות'],
    );
    expect(StudioCoverage::missing(LONG_REQUEST, $whole, COVERAGE_FOLDERS))->toBe([]);

    // The same, the listed name searched as words instead.
    $words = coverageDsl(all: [['וואטסאפ'], ['האתר האישי']], any: ['פקס', 'דואר רשום', 'דמי לידה'], folders: ['BTL-demo-library/אבטלה', 'BTL-demo-library/נכות כללית']);
    expect(StudioCoverage::missing(LONG_REQUEST, $words, COVERAGE_FOLDERS))->toBe([]);
});

it('takes a word as a condition only where the request plainly makes it one', function (string $request, array $dsl, array $missing) {
    expect(StudioCoverage::missing($request, $dsl, COVERAGE_FOLDERS))->toBe($missing);
})->with([
    'a folder named as a manner of speaking' => ['באופן כללי, אילו טפסים בתיקיית אבטלה מזכירים פקס?', coverageDsl(['פקס'], folders: ['BTL-demo-library/אבטלה']), []],
    '"not" before what is no word of the forms' => ['אילו טפסים לא עודכנו מאז 2020?', StudioDsl::normalize(['filters' => ['version_year_lte' => 2019]]), []],
    '"not" before a word nobody searches as text' => ['אילו טפסים לא נגישים?', StudioDsl::normalize(['filters' => ['tagged' => false]]), []],
    '"without" as "regardless of"' => ['בלי קשר לתיקייה, אילו טפסים מזכירים פקס?', coverageDsl(['פקס']), []],
    'acronyms are not quotes' => ['אילו טפסים מבקשים דוא"ל ולא ת"ז?', coverageDsl(['מייל']), []],
    'an acronym inside a quoted wording' => ["באילו טפסים כתוב 'אני הח\"מ'?", coverageDsl(['אני הח"מ']), []],
    'a quoted wording left out' => ['אילו טפסים מזכירים "קצבת ילדים" ו"מענק לידה"?', coverageDsl(['קצבת ילדים']), [['kind' => 'quoted', 'text' => 'מענק לידה']]],
    'a field in another spelling' => ['אילו טפסים מזכירים פקס בלי ווטסאפ?', coverageDsl(['פקס', ['וואטסאפ']]), []],
    'what is not mentioned, left out' => ['אילו טפסים לא מזכירים את הפקס?', StudioDsl::normalize(['filters' => ['tagged' => true]]), [['kind' => 'without', 'text' => 'הפקס']]],
    '"שאין בהם" a field' => ['אילו טפסים בתיקיית אבטלה שאין בהם פקס?', coverageDsl(folders: ['BTL-demo-library/אבטלה']), [['kind' => 'without', 'text' => 'פקס']]],
    '"except" ties its word on' => ['אילו טפסים מציעים דרכי פנייה חוץ מוואטסאפ?', coverageDsl(['פנייה']), [['kind' => 'without', 'text' => 'וואטסאפ']]],
    'a one-word folder alone is no condition' => ['אילו טפסים מזכירים ילדים?', coverageDsl(['ילדים']), []],
    'a one-word folder with a cue, left out' => ['אילו טפסי ילדים מזכירים פקס?', coverageDsl(['פקס']), [['kind' => 'folder', 'text' => 'ילדים']]],
    'a two-word folder searched as words' => ['אילו טפסים של נכות כללית מזכירים פקס?', coverageDsl(['פקס', 'נכות']), []],
    'a folder starting with ו is no "and"' => ['אילו טפסים בתיקיית אבטלה, דמי לידה ועדות רפואיות?', coverageDsl(folders: ['BTL-demo-library/אבטלה', 'BTL-demo-library/ועדות רפואיות']), []],
    'a folder starting with ו, tied on with ו' => ['אילו טפסים בתיקיית אבטלה, דמי לידה וועדות רפואיות?', coverageDsl(folders: ['BTL-demo-library/אבטלה', 'BTL-demo-library/ועדות רפואיות']), [['kind' => 'listed', 'text' => 'דמי לידה']]],
    'a listed name tied on with ו' => ['אילו טפסים בתיקיית אבטלה, דמי לידה ונכות כללית?', coverageDsl(folders: ['BTL-demo-library/אבטלה', 'BTL-demo-library/נכות כללית']), [['kind' => 'listed', 'text' => 'דמי לידה']]],
    'the last of a list, tied on with ו' => ['אילו טפסים בתיקיות אבטלה, נכות כללית ודמי לידה?', coverageDsl(folders: ['BTL-demo-library/אבטלה', 'BTL-demo-library/נכות כללית']), [['kind' => 'listed', 'text' => 'דמי לידה']]],
    'a list of names between folders' => ['אילו טפסים של אבטלה, דמי לידה, דמי פגיעה, נכות כללית מזכירים פקס?', coverageDsl(['פקס'], folders: ['BTL-demo-library/אבטלה', 'BTL-demo-library/נכות כללית']), [['kind' => 'listed', 'text' => 'דמי לידה'], ['kind' => 'listed', 'text' => 'דמי פגיעה']]],
    'a question\'s own words after a folder' => ['אילו טפסים בתיקיית אבטלה, ובאיזה תאריך עודכנו?', coverageDsl(folders: ['BTL-demo-library/אבטלה']), []],
    'a name that starts with ש stays whole' => ['אילו טפסים מזכירים פקס בלי מרכז שירות?', coverageDsl(['פקס']), [['kind' => 'without', 'text' => 'מרכז שירות']]],
    'a verb after a folder is no listed name' => ['אילו טפסים בתיקיית אבטלה, שולחים פקס?', coverageDsl(['פקס'], folders: ['BTL-demo-library/אבטלה']), []],
    '"מען" inside "למען"' => ['אילו טפסים נכתבו למען הסדר הטוב?', coverageDsl(['הסדר הטוב']), []],
    'an "and" is no part of what it names' => ['אילו טפסים מבקשים מספר זהות ומספר טלפון?', coverageDsl(['מספר זהות']), [['kind' => 'term', 'text' => 'מספר טלפון']]],
    'what a filter searches' => ['בלי הטפסים בערבית', StudioDsl::normalize(['all' => [['phrase' => 'פקס']], 'filters' => ['language' => 'he']]), []],
    'what a filter would search, not set' => ['בלי הטפסים בערבית', coverageDsl(['פקס']), [['kind' => 'without', 'text' => 'הטפסים בערבית']]],
]);

it('counts a folder the question was asked within as searched', function () {
    $request = 'אילו מהם בתיקיית אבטלה מזכירים פקס?';

    expect(StudioCoverage::missing($request, coverageDsl(['פקס']), COVERAGE_FOLDERS))->toBe([['kind' => 'folder', 'text' => 'אבטלה']])
        ->and(StudioCoverage::missing($request, coverageDsl(['פקס']), COVERAGE_FOLDERS, ['BTL-demo-library/אבטלה']))->toBe([]);
});

it('is off until switched on, and says who switched it', function () {
    expect(StudioCoverage::on())->toBeFalse()
        ->and(StudioCoverage::state())->toBe(['on' => false, 'by' => null, 'at' => null]);

    StudioCoverage::switchTo(true, 'artisan');
    expect(StudioCoverage::on())->toBeTrue()
        ->and(StudioCoverage::state()['by'])->toBe('artisan');
});
