<?php

use App\Service\Studio\StudioDsl;
use App\Service\Studio\StudioNegationPatterns;

uses(Tests\TestCase::class);

/*
 * The narrow "not" patterns (4(b) design v10, approved), on their own:
 * which sentence proves a "not" (A1-A4), which is exactly P1's shape, and
 * which says its "not" in a shape a kept reading's must have (C1). Every
 * sentence is a reviewer's, from the design's rounds.
 */
function negationTerm(string $phrase, ?string $morphology = null, ?bool $digits = null, array $equivalents = []): array
{
    return StudioDsl::normalize(['all' => [array_filter([
        'phrase' => $phrase,
        'morphology' => $morphology,
        'digits_flexible' => $digits,
        'equivalents' => $equivalents === [] ? null : $equivalents,
    ], static fn ($value) => $value !== null)]])['all'][0];
}

function negationPatterns(): StudioNegationPatterns
{
    return app(StudioNegationPatterns::class);
}

it('proves a "not" only in a keep\'s exact shape, in the current message', function (string $request, array $term, ?string $keep) {
    expect(negationPatterns()->keeps($request, $term))->toBe($keep);
})->with([
    // A1: «טרם» + a verb of change + the new value's ל/ב.
    'A1, on a noun before T' => ['אילו טפסים טרם עודכנו למספר 08-6060606?', negationTerm('08-6060606', 'none', true), 'A1'],
    'A1, before T\'s quote' => ['באילו טפסים טרם הוחלף ל"הביטוח הלאומי"?', negationTerm('הביטוח הלאומי', 'he_definite_np'), 'A1'],
    'A1, gershayim as quotes' => ['באילו טפסים טרם הוחלף ל״הביטוח הלאומי״?', negationTerm('הביטוח הלאומי', 'he_definite_np'), 'A1'],
    'A1, on T itself' => ['באילו טפסים טרם הוחלף לביטוח הלאומי?', negationTerm('הביטוח הלאומי', 'he_definite_np'), 'A1'],
    'A1, a pronoun before the value' => ['אילו טפסים טרם עודכנו בהם למספר 08-6060606?', negationTerm('08-6060606', 'none', true), 'A1'],
    'A1, the old value after a pronoun' => ['אילו טפסים טרם הוחלף בהם המוסד לביטוח לאומי?', negationTerm('המוסד לביטוח לאומי', 'he_definite_np'), null],
    'A1, the old value' => ['באילו טפסים טרם הוסר הפקס?', negationTerm('פקס'), null],
    'A1, another verb, the old value' => ['באילו טפסים טרם בוטל הפקס?', negationTerm('פקס'), null],
    'A1, T\'s own ל' => ['באילו טפסים טרם הוחלפה לשכת התעסוקה?', negationTerm('לשכת התעסוקה'), null],
    'A1, T\'s own ב' => ['באילו טפסים טרם הוחלף ביטוח לאומי?', negationTerm('ביטוח לאומי'), null],
    'A1, no verb of change' => ['באילו טפסים שטרם טופלו עדיין כתוב המוסד לביטוח לאומי?', negationTerm('המוסד לביטוח לאומי', 'he_definite_np'), null],
    'A1, no presence verb' => ['באילו טפסים מופיע פקס וטרם מופיע הביטוח הלאומי?', negationTerm('הביטוח הלאומי', 'he_definite_np'), null],
    // A2: a set, «להוציא», its forms; «אלא אם כן».
    'A2, a set' => ['כל הטפסים, להוציא אלה שמזכירים פקס', negationTerm('פקס'), 'A2'],
    'A2, a set, «את»' => ['כל הטפסים להוציא את אלה שמזכירים פקס', negationTerm('פקס'), 'A2'],
    'A2, a set, «בהם»' => ['כל הטפסים להוציא אלה שכתוב בהם פקס', negationTerm('פקס'), 'A2'],
    'A2, unless' => ['כל הטפסים, אלא אם כן כתוב בהם פקס', negationTerm('פקס'), 'A2'],
    'A2, the verb' => ['מאילו טפסים צריך להוציא את הפקס?', negationTerm('פקס'), null],
    'A2, the verb, no modal' => ['מאילו טפסים להוציא את הפקס?', negationTerm('פקס'), null],
    'A2, its forms not "these"' => ['כל הטפסים, להוציא אלה המיועדים למי שאינו תושב ישראל', negationTerm('תושב ישראל'), null],
    // A3: «لم/لن».
    'A3' => ['النماذج التي لم تذكر الفاكس', negationTerm('الفاكس'), 'A3'],
    'A3, «تعد»' => ['ما هي النماذج التي لم تعد تذكر الفاكس؟', negationTerm('الفاكس'), 'A3'],
    'A3, «فيها»' => ['النماذج التي لم يُذكر فيها الفاكس', negationTerm('الفاكس'), 'A3'],
    'A3, by an equivalent' => ['النماذج التي لم تذكر الفاكس', negationTerm('פקס', null, null, [['language' => 'ar', 'phrase' => 'الفاكس']]), 'A3'],
    'A3, no presence' => ['النماذج التي لم تُحدَّث منذ 2020 وتذكر الفاكس', negationTerm('الفاكس'), null],
    'A3, "only"' => ['النماذج التي لم تذكر الفاكس إلا مرة واحدة', negationTerm('الفاكس'), null],
    'A3, "not only"' => ['ما هي النماذج التي لم تذكر الفاكس فحسب بل البريد الإلكتروني أيضاً؟', negationTerm('الفاكس'), null],
    // A4: «جميع النماذج سوى التي».
    'A4' => ['جميع النماذج سوى التي تذكر الفاكس', negationTerm('الفاكس'), 'A4'],
    'A4, "but once"' => ['ما هي النماذج التي تذكر الفاكس سوى مرة واحدة؟', negationTerm('الفاكس'), null],
    // Nothing a quoted wording says is a shape's.
    'quoted' => ['באילו טפסים כתוב "טרם עודכנו למספר 08-6060606"?', negationTerm('08-6060606', 'none', true), null],
]);

it('flips only a message that is exactly P1\'s shape, T all its words after the presence word', function (string $request, array $term, bool $flips) {
    expect(negationPatterns()->flips($request, $term))->toBe($flips);
})->with([
    'C1-17' => ['באילו טפסים עדיין כתוב המוסד לביטוח לאומי?', negationTerm('המוסד לביטוח לאומי', 'he_definite_np'), true],
    'quoted' => ['באילו טפסים עדיין כתוב "המוסד לביטוח לאומי"?', negationTerm('המוסד לביטוח לאומי', 'he_definite_np'), true],
    'and in which' => ['ובאילו טפסים מופיע וואטסאפ?', negationTerm('וואטסאפ'), true],
    'a word in T' => ['באילו טפסים מוזכר משרד החוץ?', negationTerm('משרד החוץ'), true],
    'a word in T, again' => ['באילו טפסים מוזכר מטבע חוץ?', negationTerm('מטבע חוץ'), true],
    'a word in T, once more' => ['באילו טפסים מוזכר בית הכלא?', negationTerm('בית הכלא'), true],
    'T inside more words' => ['באילו טפסים כתוב שאין לשלוח בפקס?', negationTerm('פקס'), false],
    'words after T' => ['באילו טפסים עדיין כתוב המוסד לביטוח לאומי במסמך?', negationTerm('המוסד לביטוח לאומי', 'he_definite_np'), false],
    '«לא» before the presence word' => ['באילו טפסים לא כתוב המוסד לביטוח לאומי?', negationTerm('המוסד לביטוח לאומי', 'he_definite_np'), false],
    '«טרם» before the presence word' => ['באילו טפסים טרם כתוב המוסד לביטוח לאומי?', negationTerm('המוסד לביטוח לאומי', 'he_definite_np'), false],
    '«מהם» for «טפסים»' => ['ובאילו מהם טרם מופיע הביטוח הלאומי?', negationTerm('הביטוח הלאומי', 'he_definite_np'), false],
    'no presence word' => ['אילו טפסים נשלחים למשרד החוץ?', negationTerm('משרד החוץ'), false],
    'what about' => ['מה עם המוסד לביטוח לאומי?', negationTerm('המוסד לביטוח לאומי', 'he_definite_np'), false],
    'Arabic' => ['ما هي النماذج التي تذكر الفاكس؟', negationTerm('الفاكس'), false],
    'another T' => ['באילו טפסים מופיע הפקס?', negationTerm('וואטסאפ'), false],
]);

it('takes a "not" as said only in a kept reading\'s shapes, in the current message', function (string $request, array $term, bool $patterned) {
    expect(negationPatterns()->patterned($request, $term))->toBe($patterned);
})->with([
    'a negator and presence' => ['אילו טפסים לא מזכירים פקס?', negationTerm('פקס'), true],
    'and not, presence' => ['כמה טפסים מזכירים פקס ולא מזכירים וואטסאפ?', negationTerm('וואטסאפ'), true],
    'that do not, «בהם»' => ['אילו טפסים שלא מופיע בהם פקס?', negationTerm('פקס'), true],
    'X and not Y' => ['אילו טפסים שמזכירים פקס ולא וואטסאפ?', negationTerm('וואטסאפ'), true],
    'X and not Y, another spelling' => ['אילו טפסים מזכירים פקס ולא ווטסאפ?', negationTerm('וואטסאפ'), true],
    'forms without' => ['טפסים שאין בהם פקס', negationTerm('פקס'), true],
    'Arabic' => ['ما هي النماذج التي لا تذكر الفاكس؟', negationTerm('الفاكس'), true],
    'not only' => ['אילו טפסים מזכירים פקס ולא רק וואטסאפ?', negationTerm('וואטסאפ'), false],
    'no presence word over X' => ['אילו טפסים דורשים מקור ולא צילום?', negationTerm('צילום'), false],
    'a part of the forms' => ['טפסים עם סעיף שאין בו פקס', negationTerm('פקס'), false],
    'something else' => ['אילו טפסים מיועדים לעסקים שאין בהם עובדים?', negationTerm('עובדים'), false],
    'only earlier' => ['באילו טפסים מופיע הפקס?', negationTerm('וואטסאפ'), false],
    'reported' => ['באילו טפסים כתוב שאין לשלוח בפקס?', negationTerm('פקס'), false],
    'Arabic "still"' => ['ما هي النماذج التي لا تزال تذكر الفاكس؟', negationTerm('الفاكس'), false],
]);
