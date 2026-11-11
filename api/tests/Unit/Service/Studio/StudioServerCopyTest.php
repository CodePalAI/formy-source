<?php

uses(Tests\TestCase::class);

/*
 * The server's copy as the Hebrew review settled it (HEBREW-CONVENTIONS.md,
 * section C), one name per concept with the client: the grades «אומתו»,
 * «לבדיקה», «המקור נשמר»; «השינוי» for a change; no hyphen before a quote.
 * Each plural form pinned, Hebrew and English.
 */
dataset('server copy', [
    'the email\'s preheader, one' => ['studio.mail.preheader', 1, ['done' => 1], 'טופס אחד טופל', 'One form processed'],
    'the email\'s preheader, many' => ['studio.mail.preheader', 5, ['done' => 5], '5 טפסים טופלו', '5 forms processed'],
    'the email\'s originals kept, none' => ['studio.mail.red', 0, ['count' => 0], 'אין טפסים שהמקור שלהם נשמר', 'No form had its original kept'],
    'the email\'s originals kept, one' => ['studio.mail.red', 1, ['count' => 1], 'בטופס אחד המקור נשמר, והוא לא שונה', 'One form had its original kept and was not changed'],
    'the email\'s originals kept, many' => ['studio.mail.red', 3, ['count' => 3], 'ב-3 טפסים המקור נשמר, והם לא שונו', '3 forms had their originals kept and were not changed'],
    'phones found, none' => ['studio.chat.step_phones_done', 0, ['where' => 'ב-4 טפסים'], 'בחיפוש ב-4 טפסים לא נמצאו מספרי טלפון ופקס', 'Searching ב-4 טפסים, no phone or fax numbers were found'],
    'phones found, one' => ['studio.chat.step_phones_done', 1, ['where' => 'ב-4 טפסים'], 'בחיפוש ב-4 טפסים נמצא מספר טלפון או פקס אחד', 'Searching ב-4 טפסים, one phone or fax number was found'],
    'phones found, many' => ['studio.chat.step_phones_done', 3, ['where' => 'ב-4 טפסים'], 'בחיפוש ב-4 טפסים נמצאו מספרי טלפון ופקס', 'Searching ב-4 טפסים, phone and fax numbers were found'],
    'addresses found, none' => ['studio.chat.step_addresses_done', 0, ['where' => 'ב-4 טפסים', 'count' => 0], 'בחיפוש ב-4 טפסים לא נמצאו כתובות אתרים', 'Searching ב-4 טפסים, no web addresses were found'],
    'addresses found, one' => ['studio.chat.step_addresses_done', 1, ['where' => 'ב-4 טפסים', 'count' => 1], 'בחיפוש ב-4 טפסים נמצאה כתובת אתר אחת', 'Searching ב-4 טפסים, one web address was found'],
    'addresses found, many' => ['studio.chat.step_addresses_done', 2, ['where' => 'ב-4 טפסים', 'count' => 2], 'בחיפוש ב-4 טפסים נמצאו 2 כתובות אתרים', 'Searching ב-4 טפסים, 2 web addresses were found'],
    'marks not applied, one' => ['studio.template.warnings.parts_not_applied', 1, ['count' => 1],
        'הסימון של החלק הזה לא ישפיע על הטפסים. אפשר לסמן אותו אחרת.', 'This part\'s marking will not affect the forms. You can mark it differently.'],
    'marks not applied, many' => ['studio.template.warnings.parts_not_applied', 2, ['count' => 2],
        'הסימונים של 2 חלקים לא ישפיעו על הטפסים. אפשר לסמן אותם אחרת.', 'The markings of 2 parts will not affect the forms. You can mark them differently.'],
]);

it('says each count the way the review settled it, in Hebrew and in English', function (string $key, int $count, array $replace, string $he, string $en) {
    expect(trans_choice($key, $count, $replace, 'he'))->toBe($he)
        ->and(trans_choice($key, $count, $replace, 'en'))->toBe($en);
})->with('server copy');

it('says the rest of section C\'s lines as the review settled them', function () {
    expect(trans('studio.run.rollback_processing', [], 'he'))->toBe('יש טפסים שעדיין בעיבוד. אפשר יהיה לבטל את השינוי בעוד כמה דקות, כשהעיבוד שלהם יסתיים.')
        ->and(trans('studio.run.rollback_processing', [], 'en'))->toBe('Some forms are still being processed. The change can be undone in a few minutes, once they finish.')
        ->and(trans('studio.export.queued_parts', ['parts' => 2, 'count' => 300], 'he'))->toBe('ההורדה תחולק ל-2 קובצי ZIP, עד 300 טפסים בכל קובץ. הקבצים יהיו מוכנים בעוד כמה דקות.')
        ->and(trans('studio.template.warnings.part_not_applied', [], 'he'))->toBe('הסימון של החלק הזה לא ישפיע על הטפסים. אפשר לסמן אותו אחרת.')
        ->and(trans('studio.checks.not_pinnable', [], 'he'))->toBe('אי אפשר לשמור את התשובה הזו ב"השאלות שלי".')
        ->and(trans('studio.checks.not_pinnable', [], 'en'))->toBe('This answer cannot be saved to "My questions".')
        // The fields of a change, as the plan names them.
        ->and(trans('studio.validation.attributes.rules', [], 'he'))->toBe('השינויים')
        ->and(trans('studio.validation.attributes', [], 'he')['rules.*.text'])->toBe('נוסח השורה')
        ->and(trans('studio.validation.attributes', [], 'he')['rules.*.value'])->toBe('התאריך החדש')
        ->and(trans('studio.validation.messages', ['max' => 300], 'he')['rules.*.text.max'])->toBe('נוסח השורה ארוך מדי. אפשר עד 300 תווים.')
        ->and(trans('studio.validation.messages', [], 'he')['rules.*.value.max'])->toBe('התאריך החדש ארוך מדי. אפשר עד :max תווים.')
        // A plan's rows are «שינויים», included or not (never on, off or turned on).
        ->and(trans('studio.run.nothing_enabled', [], 'he'))->toBe('לא נכלל אף שינוי במתווה. בחרו לפחות שינוי אחד שייכלל.')
        ->and(trans('studio.plan.overlap', [], 'he'))->toBe('השינוי הזה משנה טקסט ששינוי אחר כבר משנה, ולכן הוא לא נכלל.')
        // The audit log names grades and the logo as the client does.
        ->and(trans('studio.audit_log.details.grade_green', ['count' => 2], 'he'))->toBe('אומתו: 2')
        ->and(trans('studio.audit_log.details.grade_red', ['count' => 1], 'he'))->toBe('המקור נשמר: 1')
        ->and(trans('studio.audit_log.details.field_logo', [], 'he'))->toBe('לוגו הארגון');
});
