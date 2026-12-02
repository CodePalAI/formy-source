<?php

use App\Models\Studio\StudioChatMessage;
use App\Service\Studio\StudioNegationRules;
use App\Service\Studio\StudioRequestText;
use Illuminate\Cache\Events\CacheHit;
use Illuminate\Cache\Events\CacheMissed;
use Illuminate\Cache\Events\KeyWritten;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/*
 * 4(b), the "not" rules (design v10, approved by 0f5e9b5d, October 23): ON is
 * OFF plus a few exact patterns - keeps A1-A4, the flip P1, the cache rule
 * C1. Every sentence of the design's gate is fed both readings (T and "not
 * T"), under OFF and under ON, through the chat pipeline: the terms after
 * repair, the count, and whether the reading was kept. OFF must be the
 * release tip's (0276e8d9a) to the byte; ON gives a pattern's expected terms
 * on its positives and OFF's everywhere else, and never keeps a reading OFF
 * would not.
 */
const NEGATION_FORMS = [
    'a.pdf' => 'יש לשלוח את הטופס בפקס. המוסד לביטוח לאומי. טלפון 04-8812345. נדרש מקור.',
    'b.pdf' => 'אפשר לפנות בוואטסאפ. הביטוח הלאומי. טלפון 08-6060606.',
    'c.pdf' => 'משרד החוץ, מטבע חוץ, בית הכלא, תושב ישראל, לשכת התעסוקה, ביטוח לאומי, צילום, מייל.',
    'd.pdf' => 'يرجى إرسال النموذج بالفاكس. البريد الإلكتروني.',
    'e.pdf' => 'בקשה כללית.',
    'f.pdf' => 'מספר זהות: ____. טופס דמי אבטלה.',
];

/** The forms filed in a folder. */
const NEGATION_FOLDERS = ['f.pdf' => 'אבטלה'];

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine(['inspect' => fn (Request $request) => StudioFakes::inspect([
        'text' => NEGATION_FORMS[(string) $request['filename']],
        'text_excerpt' => NEGATION_FORMS[(string) $request['filename']],
    ])]);
    [$this->user, $this->workspace] = StudioFakes::actingMember();
    $pages = 0;
    foreach (array_keys(NEGATION_FORMS) as $name) {
        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf(++$pages))],
        ] + (isset(NEGATION_FOLDERS[$name]) ? ['paths' => [NEGATION_FOLDERS[$name] . '/' . $name]] : []), ['Accept' => 'application/json'])->assertSuccessful();
    }

    config(['studio.chat.understanding_cache' => true]);
    // Each message read as scripted for it; nothing else asks the model.
    // Objects, so the helpers below fill them through test().
    $this->readings = new ArrayObject();
    $this->onRead = new ArrayObject();
    StudioFakes::llm(function (ScriptedCompleter $call) {
        if (! StudioFakes::isUnderstand($call)) {
            throw new RuntimeException('no model call but the understanding');
        }
        preg_match('/<request>\s*(.*?)\s*<\/request>/su', $call->userText(), $request);
        foreach ($this->onRead as $then) {
            $then();
        }

        return $this->readings[$request[1] ?? ''] ?? throw new RuntimeException('no scripted reading for ' . ($request[1] ?? '?'));
    });

    // The understanding cache's keys, as the turn looks them up and keeps them.
    $this->looked = new ArrayObject();
    $this->kept = new ArrayObject();
    Event::listen([CacheHit::class, CacheMissed::class], function ($event) {
        if (str_starts_with($event->key, 'studio:understood:')) {
            $this->looked->append($event->key);
        }
    });
    Event::listen(KeyWritten::class, function (KeyWritten $event) {
        if (str_starts_with($event->key, 'studio:understood:')) {
            $this->kept->append($event->key);
        }
    });
});

/** A term of a reading: "!X" does not mention X; numbers and names read as the model reads them. */
function negationRulesTerm(string $spec): array
{
    $phrase = ltrim($spec, '!');
    $term = match (true) {
        preg_match('/\d{5}/u', $phrase) === 1 => StudioFakes::phrase($phrase, 'none', true),
        preg_match('/\p{Arabic}/u', $phrase) === 1 => StudioFakes::phrase($phrase, null),
        in_array($phrase, ['המוסד לביטוח לאומי', 'הביטוח הלאומי'], true) => StudioFakes::phrase($phrase, 'he_definite_np'),
        default => StudioFakes::phrase($phrase),
    };

    return str_starts_with($spec, '!') ? ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => $term] : $term + ['not' => null];
}

/**
 * @param  list<string>  $specs
 * @param  list<string>  $folders
 */
function negationRulesReading(array $specs, array $equivalents = [], array $folders = []): array
{
    return StudioFakes::understood('question', [
        'query' => StudioFakes::dsl(['all' => array_map(negationRulesTerm(...), $specs)], ['folders' => $folders]),
        'equivalents' => $equivalents,
    ]);
}

/** The terms a reading searches, in order: "X", "!X" for "does not mention X", "~X" for one of. */
function negationRulesTerms(?array $query): array
{
    $terms = [
        ...array_map(static fn (array $condition) => isset($condition['not']) ? '!' . $condition['not']['phrase'] : $condition['phrase'], (array) ($query['all'] ?? [])),
        ...array_map(static fn (array $term) => '~' . $term['phrase'], (array) ($query['any'] ?? [])),
    ];
    sort($terms);

    return $terms;
}

/**
 * A conversation's last turn, every earlier message asked first, the switch as given.
 *
 * @param  list<array{0: string, 1: list<string>}>  $earlier
 * @return array{terms: list<string>, count: int, kept: bool, keys: list<string>, repaired: array<string, mixed>, query: ?array}
 */
function negationRulesTurn(array $earlier, string $current, array $reading, ?bool $on): array
{
    $test = test();
    // Each run on its own: nothing an earlier run kept is read.
    Cache::flush();
    if ($on !== null) {
        StudioNegationRules::switchTo($on, 'test');
    }
    $conversation = null;
    foreach ($earlier as [$text, $specs]) {
        $test->readings[StudioRequestText::normalize($text)] = negationRulesReading($specs);
        $conversation = $test->postJson(route('studio.chat.store', $test->workspace), array_filter(['message' => $text, 'conversation_id' => $conversation]))
            ->assertStatus(202)->json('conversation_id');
    }
    $test->readings[StudioRequestText::normalize($current)] = $reading;
    $test->looked->exchangeArray([]);
    $test->kept->exchangeArray([]);
    $response = $test->postJson(route('studio.chat.store', $test->workspace), array_filter(['message' => $current, 'conversation_id' => $conversation]))->assertStatus(202);
    $turn = StudioChatMessage::findOrFail($response->json('turn.id'));
    expect($turn->status)->toBe('done');
    $query = $turn->trace['understood']['query'] ?? null;

    return [
        'terms' => negationRulesTerms($query),
        'count' => (int) ($turn->payload['count'] ?? 0),
        'kept' => count($test->kept) > 0,
        'keys' => [...$test->looked->getArrayCopy(), ...$test->kept->getArrayCopy()],
        'repaired' => (array) ($turn->trace['repaired'] ?? []),
        'query' => $query,
    ];
}

/** The forms a query finds, asked of the library without the model. */
function negationRulesCount(?array $query): int
{
    return $query === null ? 0 : (int) test()->postJson(route('studio.query', test()->workspace), ['query' => $query])->assertOk()->json('count');
}

/** The same reading with every "does not mention" made a "mentions": the gate's other reading. */
function negationRulesPositive(array $specs): array
{
    return array_map(static fn (string $spec) => ltrim($spec, '!'), $specs);
}

/*
 * The gate's sentences (design v10 §4): earlier messages, the message, the
 * "not" reading, the terms ON gives (null: OFF's), [kept under ON, kept
 * under OFF], and the terms OFF gives - the release tip's.
 */
dataset('negation sentences', [
    // §0's hooks: keeps read the current message; R4 judges without every "not"; namesTerm untouched.
    'keeps read the current message only' => [[['אילו טפסים טרם עודכנו למספר 08-6060606?', ['!08-6060606']]], 'באילו טפסים מופיע הפקס?', ['פקס', '!08-6060606'], null, [false, false], ['פקס']],
    'R4 chooses without every "not"' => [[], 'אילו טפסים טרם עודכנו למספר 08-6060606 ועדיין כתוב בהם 04-8812345?', ['!08-6060606', '!04-8812345'], ['!08-6060606', '04-8812345'], [false, false], ['04-8812345', '08-6060606']],
    'namesTerm untouched' => [[], 'ما هي النماذج الخالية من الفاكس؟', ['!פקס'], null, [false, false], ['!פקס'], [['of' => 'פקס', 'language' => 'ar', 'phrase' => 'الفاكس']]],
    // A1.
    'A1, a noun before T' => [[], 'אילו טפסים טרם עודכנו למספר 08-6060606?', ['!08-6060606'], ['!08-6060606'], [false, false], ['08-6060606']],
    'A1, before T\'s quote' => [[], 'באילו טפסים טרם הוחלף ל"הביטוח הלאומי"?', ['!הביטוח הלאומי'], ['!הביטוח הלאומי'], [false, false], ['הביטוח הלאומי']],
    'A1, gershayim as quotes' => [[], 'באילו טפסים טרם הוחלף ל״הביטוח הלאומי״?', ['!הביטוח הלאומי'], ['!הביטוח הלאומי'], [false, false], ['הביטוח הלאומי']],
    'A1 near-miss, the old value' => [[], 'אילו טפסים טרם הוחלף בהם המוסד לביטוח לאומי?', ['!המוסד לביטוח לאומי'], null, [false, false], ['המוסד לביטוח לאומי']],
    'A1 near-miss, removed' => [[], 'באילו טפסים טרם הוסר הפקס?', ['!פקס'], null, [false, false], ['פקס']],
    'A1 near-miss, cancelled' => [[], 'באילו טפסים טרם בוטל הפקס?', ['!פקס'], null, [false, false], ['פקס']],
    'A1 near-miss, T\'s own ל' => [[], 'באילו טפסים טרם הוחלפה לשכת התעסוקה?', ['!לשכת התעסוקה'], null, [false, false], ['לשכת התעסוקה']],
    'A1 near-miss, T\'s own ב' => [[], 'באילו טפסים טרם הוחלף ביטוח לאומי?', ['!ביטוח לאומי'], null, [false, false], ['ביטוח לאומי']],
    'A1 near-miss, no verb of change' => [[], 'באילו טפסים שטרם טופלו עדיין כתוב המוסד לביטוח לאומי?', ['!המוסד לביטוח לאומי'], null, [false, false], ['המוסד לביטוח לאומי']],
    // A2.
    'A2, a set' => [[], 'כל הטפסים, להוציא אלה שמזכירים פקס', ['!פקס'], ['!פקס'], [false, false], ['פקס']],
    'A2, a set, «את»' => [[], 'כל הטפסים להוציא את אלה שמזכירים פקס', ['!פקס'], ['!פקס'], [false, false], ['פקס']],
    'A2, a set, «בהם»' => [[], 'כל הטפסים להוציא אלה שכתוב בהם פקס', ['!פקס'], ['!פקס'], [false, false], ['פקס']],
    'A2, unless' => [[], 'כל הטפסים, אלא אם כן כתוב בהם פקס', ['!פקס'], ['!פקס'], [false, false], ['פקס']],
    'A2 near-miss, the verb' => [[], 'מאילו טפסים צריך להוציא את הפקס?', ['!פקס'], null, [false, false], ['פקס']],
    'A2 near-miss, the verb, no modal' => [[], 'מאילו טפסים להוציא את הפקס?', ['!פקס'], null, [false, false], ['פקס']],
    // A3.
    'A3' => [[], 'النماذج التي لم تذكر الفاكس', ['!الفاكس'], ['!الفاكس'], [false, false], ['الفاكس']],
    'A3, «تعد»' => [[], 'ما هي النماذج التي لم تعد تذكر الفاكس؟', ['!الفاكس'], ['!الفاكس'], [false, false], ['الفاكس']],
    'A3, «فيها»' => [[], 'النماذج التي لم يُذكر فيها الفاكس', ['!الفاكس'], ['!الفاكس'], [false, false], ['الفاكس']],
    'A3 near-miss, no presence' => [[], 'النماذج التي لم تُحدَّث منذ 2020 وتذكر الفاكس', ['!الفاكس'], null, [false, false], ['الفاكس']],
    'A3 near-miss, "only"' => [[], 'النماذج التي لم تذكر الفاكس إلا مرة واحدة', ['!الفاكس'], null, [false, false], ['الفاكس']],
    'A3 near-miss, "not only"' => [[], 'ما هي النماذج التي لم تذكر الفاكس فحسب بل البريد الإلكتروني أيضاً؟', ['!الفاكس', 'البريد الإلكتروني'], null, [false, false], ['البريد الإلكتروني']],
    // A4.
    'A4' => [[], 'جميع النماذج سوى التي تذكر الفاكس', ['!الفاكس'], ['!الفاكس'], [false, false], ['الفاكس']],
    'A4 near-miss' => [[], 'ما هي النماذج التي تذكر الفاكس سوى مرة واحدة؟', ['!الفاكس'], null, [false, false], ['الفاكس']],
    // P1.
    'P1, C1-17\'s first sentence' => [[['אילו טפסים מזכירים פקס ולא וואטסאפ?', ['פקס', '!וואטסאפ']]], 'באילו טפסים עדיין כתוב המוסד לביטוח לאומי?', ['!המוסד לביטוח לאומי'], ['המוסד לביטוח לאומי'], [false, true], ['!המוסד לביטוח לאומי']],
    'P1, a word in T' => [[], 'באילו טפסים מוזכר משרד החוץ?', ['!משרד החוץ'], ['משרד החוץ'], [false, true], ['!משרד החוץ']],
    'P1, a word in T, again' => [[], 'באילו טפסים מוזכר מטבע חוץ?', ['!מטבע חוץ'], ['מטבע חוץ'], [false, true], ['!מטבע חוץ']],
    'P1, a word in T, once more' => [[], 'באילו טפסים מוזכר בית הכלא?', ['!בית הכלא'], ['בית הכלא'], [false, true], ['!בית הכלא']],
    'P1 near-miss, «מהם» and «טרם»' => [[['אילו טפסים לא מזכירים פקס?', ['!פקס']]], 'ובאילו מהם טרם מופיע הביטוח הלאומי?', ['!פקס', '!הביטוח הלאומי'], null, [false, true], ['!הביטוח הלאומי', '!פקס']],
    'P1 near-miss, «ותוציא»' => [[['אילו טפסים מזכירים פקס ולא מייל?', ['פקס', '!מייל']]], 'ותוציא מהרשימה את אלה שבהם מופיע וואטסאפ', ['פקס', '!מייל', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', '!מייל', 'פקס']],
    'P1 near-miss, where R4 acts' => [[], 'באילו טפסים מופיע פקס וטרם מופיע הביטוח הלאומי?', ['פקס', '!הביטוח הלאומי'], null, [false, false], ['פקס']],
    'P1 near-miss, «לא» in the message' => [[['אילו טפסים מזכירים פקס ולא וואטסאפ?', ['פקס', '!וואטסאפ']]], 'באילו טפסים לא כתוב המוסד לביטוח לאומי?', ['!המוסד לביטוח לאומי'], null, [true, true], ['!המוסד לביטוח לאומי']],
    'P1 near-miss, «מה עם»' => [[['אילו טפסים מזכירים פקס ולא וואטסאפ?', ['פקס', '!וואטסאפ']]], 'מה עם המוסד לביטוח לאומי?', ['!המוסד לביטוח לאומי'], null, [false, true], ['!המוסד לביטוח לאומי']],
    'P1 near-miss, C1-17\'s open second sentence' => [[['אילו טפסים לא מזכירים וואטסאפ?', ['!וואטסאפ']]], 'באילו טפסים מופיע הפקס?', ['פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', 'פקס']],
    'P1 strict, T inside more words' => [[], 'באילו טפסים כתוב שאין לשלוח בפקס?', ['!פקס'], null, [false, true], ['!פקס']],
    'P1 strict, words after T' => [[['אילו טפסים מזכירים פקס ולא וואטסאפ?', ['פקס', '!וואטסאפ']]], 'באילו טפסים עדיין כתוב המוסד לביטוח לאומי במסמך?', ['!המוסד לביטוח לאומי'], null, [false, true], ['!המוסד לביטוח לאומי']],
    'P1 strict, «טרם» before the presence word' => [[['אילו טפסים מזכירים פקס ולא וואטסאפ?', ['פקס', '!וואטסאפ']]], 'באילו טפסים טרם כתוב המוסד לביטוח לאומי?', ['!המוסד לביטוח לאומי'], null, [false, true], ['!המוסד לביטוח לאומי']],
    'P1 strict, «מהם» for «טפסים»' => [[['אילו טפסים מזכירים פקס ולא וואטסאפ?', ['פקס', '!וואטסאפ']]], 'באילו מהם עדיין כתוב המוסד לביטוח לאומי?', ['!המוסד לביטוח לאומי'], null, [false, true], ['!המוסד לביטוח לאומי']],
    'P1 strict, Arabic' => [[['אילו טפסים מזכירים פקס ולא וואטסאפ?', ['פקס', '!וואטסאפ']]], 'ما هي النماذج التي تذكر الفاكس؟', ['!الفاكس'], null, [false, true], ['!الفاكس']],
    'P1 strict, where R4 acts' => [[], 'באילו טפסים עדיין כתוב המוסד לביטוח לאומי?', ['!המוסד לביטוח לאומי'], null, [false, false], ['המוסד לביטוח לאומי']],
    // C1.
    'C1, no presence word over X' => [[], 'אילו טפסים דורשים מקור ולא צילום?', ['מקור', '!צילום'], null, [false, true], ['!צילום', 'מקור']],
    'C1, «ולא רק»' => [[], 'אילו טפסים מזכירים פקס ולא רק וואטסאפ?', ['פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', 'פקס']],
    'C1, X and not Y' => [[], 'אילו טפסים שמזכירים פקס ולא וואטסאפ?', ['פקס', '!וואטסאפ'], null, [true, true], ['!וואטסאפ', 'פקס']],
    'C1, forms without' => [[], 'טפסים שאין בהם פקס', ['!פקס'], null, [true, true], ['!פקס']],
    'C1, a part of the forms' => [[], 'טפסים עם סעיף שאין בו פקס', ['!פקס'], null, [false, true], ['!פקס']],
    'C1, something else' => [[], 'אילו טפסים מיועדים לעסקים שאין בהם עובדים?', ['!עובדים'], null, [false, true], ['!עובדים']],
    // Guards for the deferred M1.
    'M1 guard, «not פקס»' => [[], 'אילו טפסים מזכירים פקס ולא רק וואטסאפ?', ['!פקס'], null, [false, false], ['!וואטסאפ', 'פקס']],
    'M1 guard, the half-reading' => [[], 'אילו טפסים מזכירים פקס ולא רק וואטסאפ?', ['!וואטסאפ'], null, [false, false], ['!וואטסאפ', 'פקס']],
    'M1 guard, «מייל … ולא רק»' => [[], 'אילו טפסים לא מזכירים מייל אבל מזכירים פקס ולא רק וואטסאפ?', ['פקס', '!מייל'], null, [false, false], ['!וואטסאפ', 'מייל', 'פקס']],
    'M1 guard, «ותוציא»' => [[['אילו טפסים מזכירים פקס ולא רק וואטסאפ?', ['פקס', '!וואטסאפ']]], 'ותוציא מהם את אלה שבהם מופיע וואטסאפ', ['פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', 'פקס']],
    'M1 guard, «טרם»' => [[['אילו טפסים מזכירים פקס ולא רק וואטסאפ?', ['פקס', '!וואטסאפ']]], 'ובאילו מהם טרם מופיע וואטסאפ?', ['פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', 'פקס']],
    'M1 guard, «ולא»' => [[], 'אילו טפסים מזכירים פקס ולא וואטסאפ?', ['פקס', '!וואטסאפ'], null, [true, true], ['!וואטסאפ', 'פקס']],
    // Guards for the deferred M2 and M3.
    'M2 guard' => [[], 'באילו טפסים כתוב שאין לשלוח בפקס וטרם מופיע בהם המספר 08-6060606?', ['פקס', '!08-6060606'], null, [false, true], ['!08-6060606', 'פקס']],
    'M2 guard, a follow-up' => [[['באילו טפסים כתוב שאין לשלוח בפקס?', ['!פקס']]], 'ובאילו מהם טרם מופיע פקס?', ['!פקס'], null, [false, true], ['!פקס']],
    'M2 guard, «טרם כתוב»' => [[], 'באילו טפסים טרם כתוב שאין לשלוח בפקס?', ['!פקס'], null, [false, true], ['!פקס']],
    'M2 guard, «ואין»' => [[], 'באילו טפסים כתוב פקס ואין בהם וואטסאפ?', ['פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', 'פקס']],
    'M3 guard' => [[], 'אילו טפסים מיועדים למי שאינו תושב ישראל?', ['!תושב ישראל'], null, [false, true], ['!תושב ישראל']],
    'M3 guard, a later «לא»' => [[], 'אילו טפסים שמיועדים למי שאינו תושב ישראל לא מזכירים פקס?', ['!פקס'], null, [true, true], ['!פקס']],
    'M3 guard, a follow-up' => [[['אילו טפסים מיועדים למי שאינו תושב ישראל?', ['!תושב ישראל']]], 'ובאילו מהם טרם מוזכר תושב ישראל?', ['!תושב ישראל'], null, [false, true], ['!תושב ישראל']],
    'M3 guard, «להוציא»' => [[], 'כל הטפסים, להוציא אלה המיועדים למי שאינו תושב ישראל', ['!תושב ישראל'], null, [false, true], ['!תושב ישראל']],
    // Guards for the deferred rare masks.
    'rare guard, «נשלחים»' => [[], 'אילו טפסים נשלחים למשרד החוץ?', ['!משרד החוץ'], null, [false, true], ['!משרד החוץ']],
    'rare guard, «טרם מוזכר»' => [[], 'באילו טפסים טרם מוזכר משרד החוץ?', ['!משרד החוץ'], null, [false, true], ['!משרד החוץ']],
    'rare guard, a number' => [[], 'באילו טפסים של משרד החוץ טרם מופיע המספר 08-6060606?', ['משרד החוץ', '!08-6060606'], null, [false, true], ['!08-6060606', 'משרד החוץ']],
    'rare guard, «מיועדים»' => [[], 'אילו טפסים מיועדים לתושב חוץ?', ['!תושב חוץ'], null, [false, true], ['!תושב חוץ']],
    'rare guard, «ותוציא»' => [[['אילו טפסים מזכירים פקס?', ['פקס']]], 'ותוציא מהם את אלה שבהם מוזכר תושב חוץ', ['פקס', '!תושב חוץ'], null, [false, true], ['!תושב חוץ', 'פקס']],
    'rare guard, «لا تزال»' => [[], 'ما هي النماذج التي لا تزال تذكر الفاكس؟', ['!الفاكس'], null, [false, true], ['!الفاكس']],
    'rare guard, «ولا تزال»' => [[], 'ما هي النماذج التي صدرت قبل 2020 ولا تزال تذكر الفاكس؟', ['!الفاكس'], null, [false, true], ['!الفاكس']],
    'rare guard, «تخلو»' => [[], 'ما هي النماذج التي لا تزال تخلو من الفاكس؟', ['!الفاكس'], null, [false, true], ['!الفاكس']],
    // Earlier rounds: ON reads them as OFF does.
    'v3 [A], «ומה עם»' => [[['אילו טפסים לא מזכירים פקס?', ['!פקס']]], 'ומה עם וואטסאפ?', ['!פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', '!פקס']],
    'v3 [A], «וגם»' => [[['אילו טפסים לא מזכירים פקס?', ['!פקס']]], 'וגם וואטסאפ?', ['!פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', '!פקס']],
    'v3 [B], «כמה מהם»' => [[['אילו טפסים לא מזכירים וואטסאפ?', ['!וואטסאפ']]], 'כמה מהם מזכירים פקס?', ['פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', 'פקס']],
    'v3 [B], «מתוך אלה»' => [[['אילו טפסים לא מזכירים וואטסאפ?', ['!וואטסאפ']]], 'מתוך אלה, באילו מופיע פקס?', ['פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', 'פקס']],
    'v3 [B], "Of those"' => [[['אילו טפסים לא מזכירים וואטסאפ?', ['!וואטסאפ']]], 'Of those, which mention fax?', ['פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', 'פקס']],
    'v4 1, «מה עם»' => [[['אילו טפסים לא מזכירים פקס?', ['!פקס']]], 'מה עם וואטסאפ?', ['!פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', '!פקס']],
    'v4 1, «רק אלה»' => [[['אילו טפסים לא מזכירים פקס?', ['!פקס']]], 'רק אלה שמזכירים וואטסאפ', ['וואטסאפ', '!פקס'], null, [false, true], ['!פקס', 'וואטסאפ']],
    'v4 1, Arabic' => [[['ما هي النماذج التي لا تذكر الفاكس؟', ['!الفاكس']]], 'والواتساب؟', ['!الفاكس', '!واتساب'], null, [false, true], ['!الفاكس', '!واتساب']],
    'v4 2, «בטפסים האלה»' => [[['אילו טפסים לא מזכירים וואטסאפ?', ['!וואטסאפ']]], 'בטפסים האלה, כמה מזכירים פקס?', ['פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', 'פקס']],
    'v4 2, «מאלו»' => [[['אילו טפסים לא מזכירים וואטסאפ?', ['!וואטסאפ']]], 'מאלו, כמה מזכירים פקס?', ['פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', 'פקס']],
    'v4 6, «ولا»' => [[], 'ما هي النماذج التي تذكر الفاكس ولا تذكر الواتساب؟', ['الفاكس', '!الواتساب'], null, [true, true], ['!الواتساب', 'الفاكس']],
    'round 4, «שחסרו»' => [[], 'באילו טפסים שחסרו בהם פרטים עדיין כתוב המוסד לביטוח לאומי?', ['!המוסד לביטוח לאומי'], null, [false, false], ['המוסד לביטוח לאומי']],
    'round 4, «כאלה»' => [[['אילו טפסים לא מזכירים וואטסאפ?', ['!וואטסאפ']]], 'כמה טפסים כאלה מזכירים פקס?', ['פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', 'פקס']],
    // More of the earlier rounds' sentences (the code review of 2e8f8be54).
    'v3 [A], «ת"ז» then a folder' => [[['אילו טפסים לא מזכירים ת"ז?', ['!תעודת זהות']]], 'ובתיקיית אבטלה?', ['!תעודת זהות'], null, [false, true], ['!תעודת זהות'], [], ['אבטלה']],
    'v3 [B], «אילו מהם»' => [[['אילו טפסים לא מזכירים וואטסאפ?', ['!וואטסאפ']]], 'אילו מהם מזכירים פקס?', ['פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', 'פקס']],
    'v4 1, «גם»' => [[['אילו טפסים לא מזכירים פקס?', ['!פקס']]], 'גם וואטסאפ?', ['!פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', '!פקס']],
    'v4 1, "And WhatsApp?"' => [[["Which forms don't mention fax?", ['!פקס']]], 'And WhatsApp?', ['!פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', '!פקס']],
    'round 4, «אילו מזכירים»' => [[['אילו טפסים לא מזכירים וואטסאפ?', ['!וואטסאפ']]], 'אילו מזכירים פקס?', ['פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', 'פקס']],
    'round 4, "Which ones"' => [[['אילו טפסים לא מזכירים וואטסאפ?', ['!וואטסאפ']]], 'Which ones mention fax?', ['פקס', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', 'פקס']],
    'round 4, «أيها»' => [[['אילו טפסים לא מזכירים וואטסאפ?', ['!וואטסאפ']]], 'أيها يذكر الفاكس؟', ['الفاكس', '!וואטסאפ'], null, [false, true], ['!וואטסאפ', 'الفاكس']],
]);

it('reads every sentence under OFF as the release tip does', function (array $earlier, string $current, array $specs, ?array $on, array $kept, array $off, array $equivalents = [], array $folders = []) {
    $read = negationRulesTurn($earlier, $current, negationRulesReading($specs, $equivalents, $folders), null);
    expect($read['terms'])->toBe($off)
        ->and($read['kept'])->toBe($kept[1])
        ->and($read['count'])->toBe(negationRulesCount($read['query']))
        ->and($read['repaired'])->not->toHaveKey('negation_rules')
        ->and(collect($read['keys'])->contains(fn (string $key) => str_contains($key, 'negation-rules')))->toBeFalse();

    // The other reading, the same way.
    $other = negationRulesTurn($earlier, $current, negationRulesReading(negationRulesPositive($specs), $equivalents, $folders), null);
    expect($other['repaired'])->not->toHaveKey('negation_rules')
        ->and($other['count'])->toBe(negationRulesCount($other['query']));
})->with('negation sentences');

it('reads every sentence under ON as the design says, and never keeps what OFF would not', function (array $earlier, string $current, array $specs, ?array $on, array $kept, array $off, array $equivalents = [], array $folders = []) {
    $offRead = negationRulesTurn($earlier, $current, negationRulesReading($specs, $equivalents, $folders), false);
    $onRead = negationRulesTurn($earlier, $current, negationRulesReading($specs, $equivalents, $folders), true);

    expect($onRead['terms'])->toBe($on ?? $off)
        ->and($onRead['kept'])->toBe($kept[0])
        ->and($onRead['count'])->toBe(negationRulesCount($onRead['query']))
        // ON keeps a subset of what OFF keeps, under its own key.
        ->and(! $onRead['kept'] || $offRead['kept'])->toBeTrue()
        ->and(collect($onRead['keys'])->every(fn (string $key) => str_contains($key, ':negation-rules:on:')))->toBeTrue();
    // Every way ON reads otherwise than OFF is a repair: never kept for the day.
    if ($onRead['terms'] !== $offRead['terms']) {
        expect($onRead['repaired'])->toHaveKey('negation_rules');
    } else {
        expect($onRead['repaired'])->not->toHaveKey('negation_rules');
    }

    // The other reading: ON is OFF.
    $offOther = negationRulesTurn($earlier, $current, negationRulesReading(negationRulesPositive($specs), $equivalents, $folders), false);
    $onOther = negationRulesTurn($earlier, $current, negationRulesReading(negationRulesPositive($specs), $equivalents, $folders), true);
    expect($onOther['terms'])->toBe($offOther['terms'])
        ->and($onOther['count'])->toBe($offOther['count'])
        ->and($onOther['repaired'])->not->toHaveKey('negation_rules')
        ->and(! $onOther['kept'] || $offOther['kept'])->toBeTrue();
})->with('negation sentences');

it('reads the switch once a turn: the lookup, the guard and the write all go by its value at the start', function () {
    // Switched off while the model reads: the turn still reads, and keeps, as it started.
    StudioNegationRules::switchTo(true, 'test');
    $this->onRead->exchangeArray([fn () => StudioNegationRules::switchTo(false, 'test')]);
    $read = negationRulesTurn([], 'אילו טפסים שמזכירים פקס ולא וואטסאפ?', negationRulesReading(['פקס', '!וואטסאפ']), null);
    expect($read['kept'])->toBeTrue()
        ->and($read['keys'])->not->toBeEmpty()
        ->and(collect($read['keys'])->every(fn (string $key) => str_contains($key, ':negation-rules:on:')))->toBeTrue();

    // Switched on while the model reads an A1 sentence: the turn reads it as OFF does, all the way.
    StudioNegationRules::switchTo(false, 'test');
    $this->onRead->exchangeArray([fn () => StudioNegationRules::switchTo(true, 'test')]);
    $read = negationRulesTurn([], 'אילו טפסים טרם עודכנו למספר 08-6060606?', negationRulesReading(['!08-6060606']), null);
    expect($read['terms'])->toBe(['08-6060606'])
        ->and($read['repaired'])->not->toHaveKey('negation_rules')
        ->and(collect($read['keys'])->contains(fn (string $key) => str_contains($key, 'negation-rules')))->toBeFalse();
});

it('keeps OFF\'s readings and ON\'s apart: a reading kept under OFF is never read under ON', function () {
    $asked = 'באילו טפסים מוזכר משרד החוץ?';
    $this->readings[StudioRequestText::normalize($asked)] = negationRulesReading(['!משרד החוץ']);
    $ask = function () use ($asked) {
        $response = $this->postJson(route('studio.chat.store', $this->workspace), ['message' => $asked])->assertStatus(202);

        return StudioChatMessage::findOrFail($response->json('turn.id'))->trace;
    };

    // OFF keeps its misread for the day; ON neither reads it nor keeps its own.
    expect($ask())->not->toHaveKey('understood_from');
    expect($ask()['understood_from'] ?? null)->toBe('kept');
    StudioNegationRules::switchTo(true, 'test');
    $trace = $ask();
    expect($trace)->not->toHaveKey('understood_from')
        ->and(negationRulesTerms($trace['understood']['query']))->toBe(['משרד החוץ'])
        ->and($ask())->not->toHaveKey('understood_from');
});

it('is switched by studio:negation-rules, off until it is', function () {
    expect(StudioNegationRules::on())->toBeFalse();
    $this->artisan('studio:negation-rules --status')->expectsOutputToContain('switch: off (never switched: off)')->assertSuccessful();
    $this->artisan('studio:negation-rules --on')->expectsOutputToContain('switch: on (since ')->assertSuccessful();
    expect(StudioNegationRules::on())->toBeTrue()
        ->and(StudioNegationRules::state()['by'])->toBe('artisan');
    $this->artisan('studio:negation-rules --off')->expectsOutputToContain('the chat reads "not" as before')->assertSuccessful();
    $this->artisan('studio:negation-rules --on --off')->assertFailed();
    expect(StudioNegationRules::on())->toBeFalse();
});
