<?php

use App\Service\Studio\StudioRequestText;

/*
 * R4 #5: a request read with its punctuation made one, so two requests that
 * differ only in their marks are understood, and answered, as one.
 */

it('reads a quoted wording the same whatever marks quote it, and whatever the request ends with', function (string $request) {
    expect(StudioRequestText::normalize($request))->toBe('באילו טפסים עדיין כתוב "המוסד לביטוח לאומי"');
})->with([
    'straight quotes, the question mark inside them' => ['באילו טפסים עדיין כתוב "המוסד לביטוח לאומי?"'],
    'straight quotes, the question mark after them' => ['באילו טפסים עדיין כתוב "המוסד לביטוח לאומי"?'],
    'gershayim' => ['באילו טפסים עדיין כתוב ״המוסד לביטוח לאומי״?'],
    'curly quotes' => ['באילו טפסים עדיין כתוב “המוסד לביטוח לאומי”?'],
    'low and high quotes' => ['באילו טפסים עדיין כתוב „המוסד לביטוח לאומי“?'],
    'guillemets' => ['באילו טפסים עדיין כתוב «המוסד לביטוח לאומי»?'],
    'single quotes' => ["באילו טפסים עדיין כתוב 'המוסד לביטוח לאומי'?"],
    'gereshim' => ['באילו טפסים עדיין כתוב ׳המוסד לביטוח לאומי׳'],
    'two question marks, spaces' => ['  באילו טפסים  עדיין כתוב "המוסד לביטוח לאומי" ??  '],
    'a full stop and a direction mark' => ["באילו טפסים עדיין כתוב \u{200F}\"המוסד לביטוח לאומי\"."],
    'a question mark and a space inside the quotes' => ['באילו טפסים עדיין כתוב "המוסד לביטוח לאומי ?"'],
]);

it('reads a request without quotes the same with or without its closing marks', function () {
    expect(StudioRequestText::normalize('באילו טפסים עדיין כתוב המוסד לביטוח לאומי?'))->toBe('באילו טפסים עדיין כתוב המוסד לביטוח לאומי')
        ->and(StudioRequestText::normalize('באילו טפסים עדיין כתוב המוסד לביטוח לאומי!؟'))->toBe('באילו טפסים עדיין כתוב המוסד לביטוח לאומי');
});

it('quotes a wording after the prefix letters a word carries, and never touches an acronym or an abbreviation', function (string $request, string $read) {
    expect(StudioRequestText::normalize($request))->toBe($read);
})->with([
    'a prefix before the quote' => ['שנו את ״המוסד לביטוח לאומי״ ל״הביטוח הלאומי״', 'שנו את "המוסד לביטוח לאומי" ל"הביטוח הלאומי"'],
    'two prefixes, a hyphen' => ['כתוב וב“פקס” או ב-«דואר»', 'כתוב וב"פקס" או ב-"דואר"'],
    'an acronym inside a quoted wording' => ['החליפו את ״ת״ז של המבקש״ ב״מספר זהות״', 'החליפו את "ת״ז של המבקש" ב"מספר זהות"'],
    'acronyms and abbreviations alone' => ['באילו טפסים כתוב ת״ז, ש״ח או מס׳ זהות?', 'באילו טפסים כתוב ת״ז, ש״ח או מס׳ זהות'],
    'a word with an apostrophe' => ["כמה טפסים מזכירים צ'ק?", "כמה טפסים מזכירים צ'ק"],
    'inches after a number' => ['מסגרת של 5" ברוחב', 'מסגרת של 5" ברוחב'],
    'a comma inside the quotes' => ['כתוב "בדואר," ו"בפקס"', 'כתוב "בדואר", ו"בפקס"'],
    'English' => ['Replace “the old name” with ‘the new name’.', 'Replace "the old name" with "the new name"'],
    'an unclosed quote' => ['כתוב "המוסד לביטוח לאומי', 'כתוב "המוסד לביטוח לאומי'],
]);
