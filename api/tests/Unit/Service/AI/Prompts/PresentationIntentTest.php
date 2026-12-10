<?php

use App\Service\AI\Prompts\Form\PresentationIntent;

/*
 * The server's reading of "one question at a time" in a form description.
 *
 * The same phrases are asserted on the client, in
 * client/test/unit/presentation-intent.test.ts. A phrase added to one list
 * belongs in the other.
 */

dataset('focused phrases', [
    // Hebrew
    'טופס הרשמה לסדנה, שאלה אחת בכל פעם',
    'אני רוצה שאלה אחת בכל מסך',
    'שאלון משוב – שאלה בכל פעם, שיהיה נעים בטלפון',
    'טופס שלב אחר שלב להרשמה לחוג',
    'טופס שלב-אחר-שלב',
    'שאלון כמו טייפפורם עם 6 שאלות',
    'בסגנון Typeform בבקשה',
    'שאלון בדומה לטייפ פורם',
    'כל שאלה במסך נפרד',
    'מסך נפרד לכל שאלה',
    'שאלה אחת לעמוד',
    'שאלה אחרי שאלה, בלי גלילה',
    'שְׁאֵלָה אַחַת בְּכָל פַּעַם',
    "טופס ארוך?\nשאלה אחת בכל פעם",
    'בלי מעברי עמוד, שאלה אחת בכל פעם',
    // English
    'A lead form, one question at a time',
    'one question per screen please',
    'Typeform-style survey for customers',
    'make it like Typeform',
    'every question on its own screen',
    'a screen per question',
    'Step-by-step intake form',
    'one-question-at-a-time quiz',
    'no page breaks, one question at a time',
    // Arabic
    'نموذج تسجيل، سؤال واحد في كل مرة',
    'سؤالٌ واحدٌ لكل شاشة',
    'استبيان خطوة بخطوة',
    'مثل تايب فورم',
    'كل سؤال في شاشة منفصلة',
    'سؤال تلو الآخر',
]);

dataset('classic phrases', [
    'טופס בשלושה שלבים: פרטים אישיים, כתובת ותשלום',
    'שלב 1 פרטים, שלב 2 תשלום',
    'טופס הרשמה עם שלבים',
    'הוסיפו מעבר עמוד אחרי הפרטים האישיים',
    'a multi-step form with 3 steps',
    'add page breaks between sections',
    'split it into steps',
    'צעדים ברורים להרשמה',
    'הוסיפו שאלה אחת על אלרגיות',
    'טופס עם שאלה אחת בלבד: מה שמך',
    'add one question about dietary needs',
    'أضف سؤالا واحدا عن الحساسية',
    'ייבוא הטופס שלי מטייפפורם',
    'move my form over from Typeform',
    'לא שאלה אחת בכל פעם, כל השאלות בעמוד אחד',
    'טופס רגיל ולא שלב אחר שלב',
    'not one question at a time — everything on one page',
    "don't make it step by step",
    'بدون خطوة بخطوة',
    'טופס יצירת קשר עם שם, טלפון ואימייל',
    'Contact form with name, phone and email',
    '',
]);

it('reads an explicit request for one question at a time', function (string $prompt) {
    expect(PresentationIntent::asksForOneQuestionAtATime($prompt))->toBeTrue();
})->with('focused phrases');

it('leaves every other description to the default', function (string $prompt) {
    expect(PresentationIntent::asksForOneQuestionAtATime($prompt))->toBeFalse();
})->with('classic phrases');

it('builds focused when nobody chose and the description asks for it', function () {
    $params = PresentationIntent::apply(['presentation_style' => 'classic', 'field_limit' => 30], 'שאלון, שאלה אחת בכל פעם');

    expect($params)->toMatchArray([
        'presentation_style' => 'focused',
        'presentation_style_source' => 'prompt',
        'field_limit' => 30,
    ]);
});

it('reads a request that names no style at all', function () {
    expect(PresentationIntent::apply([], 'Typeform-style survey')['presentation_style'])->toBe('focused');
});

it('never overrides a style the author chose on the control', function () {
    $params = ['presentation_style' => 'classic', 'presentation_style_source' => 'author'];

    expect(PresentationIntent::apply($params, 'שאלה אחת בכל פעם'))->toBe($params);
});

it('leaves the params alone when the description asks for nothing', function () {
    $params = ['presentation_style' => 'classic', 'presentation_style_source' => 'default'];

    expect(PresentationIntent::apply($params, 'טופס בשלושה שלבים'))->toBe($params);
});
