<?php

use App\Models\Studio\StudioChatMessage;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/*
 * R4 #5, same meaning, same answer: "באילו טפסים עדיין כתוב המוסד לביטוח
 * לאומי?" answered 248 forms in the demo ("…and not «הביטוח הלאומי»") and
 * 532 when it was asked with quotes. A "does not mention" nobody asked for is
 * taken out; a request is read with its punctuation made one; and a question
 * asked again is understood as it was the first time.
 */
const SAME_MEANING_DOCUMENTS = [
    'old.pdf' => "טופס בקשה. יש להגיש למוסד לביטוח לאומי. פקס: 02-6709000",
    'both.pdf' => "המוסד לביטוח לאומי ייקרא מעתה הביטוח הלאומי. לשימוש פנימי.",
    'new.pdf' => "הביטוח הלאומי, אגף הגבייה. לא רלוונטי למבוטחים.",
    'plain.pdf' => "בקשה להחזר הוצאות נסיעה. מספר זהות: ____",
    // A word whose ה is its own, with the article: never a name to drop it from.
    'notice.pdf' => "יש לצרף את ההודעה בכתב.",
    // Sent by fax, as forms say it.
    'byfax.pdf' => "ניתן לשלוח את הטופס בפקס או בדואר.",
];

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine(['inspect' => fn (Request $request) => StudioFakes::inspect([
        'text' => SAME_MEANING_DOCUMENTS[(string) $request['filename']],
        'text_excerpt' => SAME_MEANING_DOCUMENTS[(string) $request['filename']],
    ])]);
    [$this->user, $this->workspace] = StudioFakes::actingMember();

    $this->ids = [];
    $pages = 0;
    foreach (array_keys(SAME_MEANING_DOCUMENTS) as $name) {
        $this->ids[$name] = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf(++$pages))],
            'paths' => ['כללי/' . $name],
        ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    }

    $this->understood = [];
    $this->compiled = [];
    $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => match (true) {
        StudioFakes::isUnderstand($call) => array_shift($this->understood) ?? throw new RuntimeException('no scripted understanding'),
        StudioFakes::isCompileChange($call) => array_shift($this->compiled) ?? throw new RuntimeException('no scripted compile'),
        StudioFakes::isPlan($call) => StudioFakes::planAnswer(),
        default => StudioFakes::disambiguate($call),
    });
    // The model's reading of the demo question: the old name, and not the new one.
    $this->oldButNotNew = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [
        StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np') + ['not' => null],
        ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase('הביטוח הלאומי', 'he_definite_np')],
    ]])]);
    $this->oldName = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np')]])]);
});

/** One message, its turn worked through, as the request bar sends it. */
function askAbout(string $message, ?string $conversation = null, array $extra = []): array
{
    $response = test()->postJson(route('studio.chat.store', test()->workspace), ['message' => $message] + ($conversation === null ? [] : ['conversation_id' => $conversation]) + $extra)->assertStatus(202);

    return test()->getJson(route('studio.chat.turns.show', [test()->workspace, $response->json('turn.id')]))->assertOk()->json('turn')
        + ['conversation_id' => $response->json('conversation_id')];
}

function mentions(array $result): array
{
    return collect($result['query']['all'])->map(fn (array $condition) => isset($condition['not']['phrase']) ? '-' . $condition['not']['phrase'] : $condition['phrase'])->all();
}

it('takes out a "does not mention" nobody asked for: "עדיין כתוב X" is X', function () {
    Log::spy();
    $this->understood[] = $this->oldButNotNew;

    $turn = askAbout('באילו טפסים עדיין כתוב המוסד לביטוח לאומי?');
    $trace = StudioChatMessage::find($turn['id'])->trace;

    expect(mentions($turn['result']))->toBe(['המוסד לביטוח לאומי'])
        ->and($turn['result']['count'])->toBe(2)
        ->and($turn['result']['document_ids'])->toEqualCanonicalizing([$this->ids['old.pdf'], $this->ids['both.pdf']])
        ->and($trace['repaired']['invented_negation'])->toBe(['הביטוח הלאומי']);
    Log::shouldHaveReceived('info')->with('Studio understand repaired: invented negation', Mockery::on(fn (array $context) => $context['dropped'] === ['הביטוח הלאומי']))->once();
});

it('keeps every "does not mention" the person did ask for, in any of the ways they say it', function (string $request) {
    $this->understood[] = $this->oldButNotNew;

    $turn = askAbout($request);

    expect(mentions($turn['result']))->toBe(['המוסד לביטוח לאומי', '-הביטוח הלאומי'])
        ->and($turn['result']['document_ids'])->toBe([$this->ids['old.pdf']]);
})->with([
    'ולא' => ['באילו טפסים עדיין כתוב המוסד לביטוח לאומי ולא הביטוח הלאומי?'],
    'בלי' => ['טפסים עם "המוסד לביטוח לאומי" בלי "הביטוח הלאומי"'],
    'ללא' => ['טפסים עם המוסד לביטוח לאומי ללא הביטוח הלאומי'],
    'לא כתוב' => ['באילו טפסים כתוב המוסד לביטוח לאומי, ושלא כתוב בהם הביטוח הלאומי?'],
    'אין' => ['באילו טפסים כתוב המוסד לביטוח לאומי ואין בהם הביטוח הלאומי?'],
    'למעט' => ['טפסים עם המוסד לביטוח לאומי, למעט אלה עם הביטוח הלאומי'],
    'English' => ['Which forms say "המוסד לביטוח לאומי" but not "הביטוח הלאומי"?'],
]);

it('reads a "לא" inside a wording the person quotes as theirs, never as "does not mention"', function () {
    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [
        StudioFakes::phrase('לא רלוונטי', 'none'),
        ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np')],
    ]])]);

    $turn = askAbout('אילו טפסים כתוב בהם "לא רלוונטי"?');

    expect(mentions($turn['result']))->toBe(['לא רלוונטי'])
        ->and($turn['result']['document_ids'])->toBe([$this->ids['new.pdf']]);
});

it('asks for what the person named when the reading is nothing but its "does not mention" (the board, SAME10)', function () {
    Log::spy();
    // «תראה לי את הטפסים שעדיין כתוב בהם המוסד לביטוח לאומי», read once as the forms that do not.
    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [
        ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np')],
    ]])]);

    $turn = askAbout('תראה לי את הטפסים שעדיין כתוב בהם המוסד לביטוח לאומי');
    $trace = StudioChatMessage::find($turn['id'])->trace;

    expect(mentions($turn['result']))->toBe(['המוסד לביטוח לאומי'])
        ->and($turn['result']['count'])->toBe(2)
        ->and($trace['repaired']['inverted_negation'])->toBe(['המוסד לביטוח לאומי']);
    Log::shouldHaveReceived('info')->with('Studio understand repaired: invented negation', Mockery::on(fn (array $context) => $context['inverted'] === ['המוסד לביטוח לאומי'] && $context['dropped'] === []))->once();

    // Never kept as repaired: asked again, it is understood again (and repaired again).
    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [
        ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np')],
    ]])]);
    $again = askAbout('תראה לי את הטפסים שעדיין כתוב בהם המוסד לביטוח לאומי?');
    expect($again['result']['count'])->toBe(2)
        ->and(StudioChatMessage::find($again['id'])->trace)->not->toHaveKey('understood_from')
        ->and($this->calls)->toHaveCount(2);
});

it('keeps a reading that is nothing but "does not mention": it is the reading, not something added', function () {
    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [
        ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np')],
    ]])]);

    $turn = askAbout('אילו טפסים כבר עודכנו?');

    expect(mentions($turn['result']))->toBe(['-המוסד לביטוח לאומי'])
        ->and(StudioChatMessage::find($turn['id'])->trace)->not->toHaveKey('repaired');

    // Answered, but never kept for the day: a "does not mention" nobody said, that no guard can judge.
    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('הביטוח הלאומי', 'he_definite_np')]])]);
    $again = askAbout('אילו טפסים כבר עודכנו?');
    expect(StudioChatMessage::find($again['id'])->trace)->not->toHaveKey('understood_from')
        ->and($this->calls)->toHaveCount(2);
});

/*
 * Q3 on the board, October 22: «באילו טפסים מופיע המספר 04-8812345?» read as
 * the forms that do NOT print the number, in a folder nobody named, with the
 * number's first digits as a form's number. The number was dropped as a "not"
 * nobody said, the folder after it, and what was left - the form's number -
 * found no form, kept for the day.
 */
it('answers a question its repairs leave asking for nothing as the person\'s own words, however the number is punctuated, and never keeps it (Q3)', function (string $written) {
    Log::spy();
    $misread = fn () => StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [
        ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase('02-6709000', 'none', true)],
    ]], ['folders' => ['כללי'], 'form_codes' => ['02']])]);
    $this->understood[] = $misread();

    $turn = askAbout("באילו טפסים מופיע המספר {$written}?");
    $trace = StudioChatMessage::find($turn['id'])->trace;

    // The number dropped, the folder, and «02» - digits of the number, never a form's number: nothing left.
    expect($trace['repaired'])->toMatchArray(['invented_negation' => ['02-6709000'], 'folders' => ['כללי'], 'form_codes' => ['02'], 'emptied' => true])
        ->and($trace)->toMatchArray(['fallback' => 'literal', 'fallback_cause' => 'emptied'])
        ->and($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 1])
        ->and($turn['result']['document_ids'])->toBe([$this->ids['old.pdf']])
        ->and($turn['result']['answer_he'])->toStartWith('חיפשנו את "');
    Log::shouldHaveReceived('info')->with('Studio understand repaired: emptied', Mockery::any())->once();

    // Never kept: asked again, it is understood again.
    $this->understood[] = $misread();
    $again = askAbout("באילו טפסים מופיע המספר {$written}?");
    expect(StudioChatMessage::find($again['id'])->trace)->not->toHaveKey('understood_from')
        ->and($again['result']['document_ids'])->toBe([$this->ids['old.pdf']])
        ->and($this->calls)->toHaveCount(2);
})->with([
    'a hyphen' => ['02-6709000'],
    'a space' => ['02 6709000'],
    'parentheses' => ['(02) 6709000'],
    'a maqaf' => ["02\u{05BE}6709000"],
    'an en dash' => ["02\u{2013}6709000"],
    'a figure dash' => ["02\u{2012}6709000"],
]);

it('asks to put shortly a question its repairs leave asking for nothing whose words cannot be searched, never answering with the library', function () {
    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['folders' => ['כללי']])]);

    $turn = askAbout('האם עדכנו כבר את כל הטפסים?');

    expect(StudioChatMessage::find($turn['id'])->trace)->toMatchArray(['fallback' => 'literal', 'fallback_cause' => 'emptied'])
        ->and($turn['result'])->toMatchArray(['kind' => 'clarify', 'question_he' => trans('studio.chat.cut_off_rephrase', [], 'he')]);
});

it('drops a language nobody named, as a folder is, and keeps one the words or the scope name (SAME15)', function () {
    Log::spy();
    // A form in both languages, which a Hebrew-only reading leaves out.
    \App\Models\Studio\StudioDocument::query()->whereKey($this->ids['both.pdf'])->update(['language' => 'mixed']);
    $read = fn (?string $language, array $languages = []) => StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [
        StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np'),
    ]] + ($languages === [] ? [] : ['languages' => $languages]), ['language' => $language])]);

    // As the board read it once (October 23): "(בעברית)", nobody said a language.
    $this->understood[] = $read('he');
    $turn = askAbout('אני רוצה לראות את הטפסים שעדיין מופיע בהם המוסד לביטוח לאומי');
    $trace = StudioChatMessage::find($turn['id'])->trace;
    expect($turn['result']['query']['filters']['language'])->toBeNull()
        ->and($turn['result']['count'])->toBe(2)
        ->and($trace['repaired']['languages'])->toBe(['he']);
    Log::shouldHaveReceived('info')->with('Studio understand repaired: language', Mockery::any())->once();

    // Matched in one language only, nobody asking: the same.
    $this->understood[] = $read(null, ['he']);
    expect(askAbout('באילו טפסים עדיין כתוב המוסד לביטוח לאומי?')['result']['query'])->not->toHaveKey('languages');

    // Named, it stays.
    $this->understood[] = $read('he');
    $named = askAbout('אילו טפסים בעברית עדיין מזכירים את המוסד לביטוח לאומי?');
    expect($named['result']['query']['filters']['language'])->toBe('he')
        ->and($named['result']['count'])->toBe(1)
        ->and(StudioChatMessage::find($named['id'])->trace['repaired'] ?? [])->not->toHaveKey('languages');
});

it('keeps "bilingual" as a language the person named, in a question and in a change\'s forms', function () {
    \App\Models\Studio\StudioDocument::query()->whereKey($this->ids['both.pdf'])->update(['language' => 'mixed']);
    $bilingual = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np')]], ['language' => 'mixed'])]);

    foreach (['אילו טפסים דו-לשוניים מזכירים את המוסד לביטוח לאומי?', 'באילו טפסים דו לשוניים כתוב המוסד לביטוח לאומי?', 'Which bilingual forms mention המוסד לביטוח לאומי?'] as $question) {
        $this->understood[] = $bilingual;
        $turn = askAbout($question);
        expect($turn['result']['query']['filters']['language'])->toBe('mixed')
            ->and($turn['result']['count'])->toBe(1)
            ->and(StudioChatMessage::find($turn['id'])->trace['repaired'] ?? [])->not->toHaveKey('languages');
    }
});

it('keeps a form\'s number the person named on its own, and answers a question with no words of its own as the library', function () {
    // «טופס 02» is a form, «02-6709000» is not.
    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['form_codes' => ['02']])]);
    $form = askAbout('מה כתוב בטופס 02?');
    expect($form['result']['query']['filters']['form_codes'])->toBe(['02'])
        ->and(StudioChatMessage::find($form['id'])->trace['repaired'] ?? [])->not->toHaveKey('form_codes');

    // Nothing but a folder nobody named, and no words of its own: the library, never kept.
    $folderOnly = fn () => StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['folders' => ['כללי']])]);
    $this->understood[] = $folderOnly();
    $this->understood[] = $folderOnly();
    $library = askAbout('כמה טפסים יש?');
    $again = askAbout('כמה טפסים יש?');
    expect($library['result'])->toMatchArray(['kind' => 'question', 'count' => 6])
        ->and(StudioChatMessage::find($library['id'])->trace)->not->toHaveKey('fallback')
        ->and(StudioChatMessage::find($again['id'])->trace)->not->toHaveKey('understood_from');
});

it('keeps forms\' numbers the person lists with a slash or a dash, in a question and in a change\'s forms (the review of the Q3 hotfix)', function () {
    // «101/102», «106-108»: each the other's neighbour, both asked for - never a longer number.
    // A range read as every form in it keeps the ones between («106-108», «106 עד 108» as 106, 107 and 108); a list never does.
    foreach ([
        'מתי עודכנו טפסים 101/102?' => ['101', '102'],
        'מתי עודכנו טפסים 106-108?' => ['106', '108'],
        'מתי עודכנו טפסים 106–108?' => ['106', '107', '108'],
        'מתי עודכנו טפסים 106 עד 108?' => ['106', '107', '108'],
    ] as $request => $codes) {
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['form_codes' => $codes])]);
        $turn = askAbout($request);
        expect($turn['result']['query']['filters']['form_codes'])->toBe($codes)
            ->and(StudioChatMessage::find($turn['id'])->trace['repaired'] ?? [])->not->toHaveKey('form_codes');
    }

    // A change asked of those forms is asked of those forms, never widened to the library.
    $this->understood[] = StudioFakes::understood('change', [
        'search' => [['kind' => 'phrase'] + StudioFakes::phrase('פקס')],
        'ops' => [['op' => 'replace_text', 'find' => ['פקס'], 'new_text' => 'וואטסאפ', 'scope' => null]],
        'scope' => ['target' => 'query', 'query' => StudioFakes::dsl([], ['form_codes' => ['101', '102']])],
    ]);
    $change = askAbout('החליפו את פקס בוואטסאפ בטפסים 101/102');
    $trace = StudioChatMessage::find($change['id'])->trace;
    expect($trace['understood']['scope']['target'])->toBe('query')
        ->and($trace['understood']['scope']['query']['filters']['form_codes'])->toBe(['101', '102'])
        ->and($trace['repaired'] ?? [])->not->toHaveKey('form_codes');

    // A list is not a range: «101/103» read with 102 between them loses it.
    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['form_codes' => ['101', '102', '103']])]);
    expect(askAbout('מתי עודכנו טפסים 101/103?')['result']['query']['filters']['form_codes'])->toBe(['101', '103']);
});

it('reads a change\'s own numbers, however they are punctuated, as never a form\'s number', function () {
    // «02 6709000» to «02 6709001», and a form's number «02» nobody asked for: the change is the library's.
    $this->understood[] = StudioFakes::understood('change', [
        'search' => [['kind' => 'phrase'] + StudioFakes::phrase('02 6709000', 'none', true)],
        'ops' => [['op' => 'replace_text', 'find' => ['02 6709000'], 'new_text' => '02 6709001', 'scope' => null]],
        'scope' => ['target' => 'query', 'query' => StudioFakes::dsl([], ['form_codes' => ['02']])],
    ]);

    $turn = askAbout('החליפו את 02 6709000 ב-02 6709001');
    $trace = StudioChatMessage::find($turn['id'])->trace;

    expect($trace['repaired']['form_codes'])->toBe(['02'])
        ->and($trace['understood']['scope'])->toBe(['target' => 'library', 'query' => null]);
});

it('never keeps an understanding that found no form, and keeps one as read that found forms', function () {
    $nothing = fn () => StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('וואטסאפ')]])]);
    $this->understood[] = $nothing();
    $this->understood[] = $nothing();

    $first = askAbout('אילו טפסים מזכירים וואטסאפ?');
    $again = askAbout('אילו טפסים מזכירים וואטסאפ?');

    expect($first['result']['count'])->toBe(0)
        ->and(StudioChatMessage::find($first['id'])->trace)->not->toHaveKey('repaired')
        ->and(StudioChatMessage::find($again['id'])->trace)->not->toHaveKey('understood_from')
        ->and($this->calls)->toHaveCount(2);

    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('פקס')]])]);
    askAbout('אילו טפסים מזכירים פקס?');
    $kept = askAbout('אילו טפסים מזכירים פקס');
    expect(StudioChatMessage::find($kept['id'])->trace['understood_from'])->toBe('kept')
        ->and($kept['result']['count'])->toBe(2)
        ->and($this->calls)->toHaveCount(3);
});

it('searches a quoted wording without the question mark caught in its quotes when the model never answers (SAME2)', function () {
    $this->calls = StudioFakes::llm(fn () => throw new RuntimeException('cURL error 28: Operation timed out after 25001 milliseconds'));

    $turn = askAbout('באילו טפסים עדיין כתוב "המוסד לביטוח לאומי?"');

    expect($turn['result'])->toMatchArray(['kind' => 'question'])
        ->and($turn['result']['query']['all'][0]['phrase'])->toBe('המוסד לביטוח לאומי')
        ->and(StudioChatMessage::find($turn['id'])->trace)->toMatchArray(['fallback' => 'literal']);
});

it('answers a quoted name the same whether the model answered or not: a definite name, «למוסד» counted too', function () {
    $this->understood[] = $this->oldName;
    $understood = askAbout('באילו טפסים עדיין כתוב "המוסד לביטוח לאומי"');

    config(['studio.chat.understanding_cache' => false]);
    $this->calls = StudioFakes::llm(fn () => throw new RuntimeException('cURL error 28: Operation timed out after 25001 milliseconds'));
    $stalled = askAbout('באילו טפסים עדיין כתוב "המוסד לביטוח לאומי"');

    expect(StudioChatMessage::find($stalled['id'])->trace)->toMatchArray(['fallback' => 'literal'])
        ->and($stalled['result']['query']['all'][0])->toMatchArray(['phrase' => 'המוסד לביטוח לאומי', 'morphology' => 'he_definite_np'])
        ->and($stalled['result']['count'])->toBe($understood['result']['count'])->toBe(2)
        ->and($stalled['result']['document_ids'])->toEqualCanonicalizing([$this->ids['old.pdf'], $this->ids['both.pdf']]);
});

it('answers an unquoted name the same whether the model answered or not, where the forms print it as a name (SAME15)', function () {
    $this->understood[] = $this->oldName;
    $understood = askAbout('אני רוצה לראות את הטפסים שעדיין מופיע בהם המוסד לביטוח לאומי');

    config(['studio.chat.understanding_cache' => false]);
    $this->calls = StudioFakes::llm(fn () => throw new RuntimeException('cURL error 28: Operation timed out after 25001 milliseconds'));
    $stalled = askAbout('אני רוצה לראות את הטפסים שעדיין מופיע בהם המוסד לביטוח לאומי');

    expect(StudioChatMessage::find($stalled['id'])->trace)->toMatchArray(['fallback' => 'literal'])
        ->and($stalled['result']['query']['all'][0])->toMatchArray(['phrase' => 'המוסד לביטוח לאומי', 'morphology' => 'he_definite_np'])
        ->and($stalled['result']['count'])->toBe($understood['result']['count'])->toBe(2)
        ->and($stalled['result']['document_ids'])->toEqualCanonicalizing([$this->ids['old.pdf'], $this->ids['both.pdf']]);

    // «ההודעה בכתב»: the article, and a word whose ה is its own. Searched as a name, it would be missed.
    $notice = askAbout('באילו טפסים כתוב הודעה בכתב?');
    expect($notice['result']['query']['all'][0])->toMatchArray(['phrase' => 'הודעה בכתב', 'morphology' => 'he_prefixes'])
        ->and($notice['result']['document_ids'])->toBe([$this->ids['notice.pdf']]);
});

it('answers "X and not Y" the same whether the model answered or not, each half read as the model reads it (NOT1)', function () {
    $this->understood[] = $this->oldButNotNew;
    $understood = askAbout('באילו טפסים עדיין כתוב המוסד לביטוח לאומי ולא הביטוח הלאומי?');

    config(['studio.chat.understanding_cache' => false]);
    $this->calls = StudioFakes::llm(fn () => throw new RuntimeException('cURL error 28: Operation timed out after 25001 milliseconds'));
    $stalled = askAbout('באילו טפסים עדיין כתוב המוסד לביטוח לאומי ולא הביטוח הלאומי?');

    expect(StudioChatMessage::find($stalled['id'])->trace)->toMatchArray(['fallback' => 'literal'])
        ->and(mentions($stalled['result']))->toBe(['המוסד לביטוח לאומי', '-הביטוח הלאומי'])
        ->and(array_column($stalled['result']['query']['all'], 'morphology'))->toBe(['he_definite_np'])
        ->and($stalled['result']['document_ids'])->toBe($understood['result']['document_ids'])->toBe([$this->ids['old.pdf']]);
});

it('takes the invented "does not mention" out of a change\'s forms too', function () {
    $this->understood[] = StudioFakes::understood('change', [
        'search' => [['kind' => 'phrase'] + StudioFakes::phrase('פקס')],
        'ops' => [['op' => 'replace_text', 'find' => ['פקס'], 'new_text' => 'וואטסאפ', 'scope' => null]],
        'scope' => ['target' => 'query', 'query' => StudioFakes::dsl(['all' => [
            StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np'),
            ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase('הביטוח הלאומי', 'he_definite_np')],
        ]])],
    ]);
    $this->compiled[] = StudioFakes::compiled([['type' => 'replace_text', 'find_ids' => ['p1'], 'exception_ids' => [], 'new_text' => 'וואטסאפ', 'scope' => null, 'skip_if_present' => null]]);

    $turn = askAbout('בטפסים שעדיין כתוב בהם המוסד לביטוח לאומי, החליפו את פקס בוואטסאפ');
    $trace = StudioChatMessage::find($turn['id'])->trace;

    expect($trace['understood']['scope']['query']['all'])->toHaveCount(1)
        ->and($trace['understood']['scope']['query']['all'][0]['phrase'])->toBe('המוסד לביטוח לאומי')
        ->and($trace['repaired']['invented_negation'])->toBe(['הביטוח הלאומי']);
});

it('reads a request with its punctuation made one, and answers it again as it understood it the first time', function () {
    $this->understood[] = $this->oldName;

    $first = askAbout('באילו טפסים עדיין כתוב ״המוסד לביטוח לאומי?״');
    $sent = $this->calls[0]->userText();

    // The model reads straight quotes, the question mark out of them and off the end.
    expect($sent)->toContain('<request>' . "\n" . 'באילו טפסים עדיין כתוב "המוסד לביטוח לאומי"' . "\n" . '</request>');

    // Asked again, its marks otherwise: no call, the same answer.
    foreach (['באילו טפסים עדיין כתוב "המוסד לביטוח לאומי"?', 'באילו טפסים עדיין כתוב “המוסד לביטוח לאומי”', "באילו טפסים  עדיין כתוב 'המוסד לביטוח לאומי'??"] as $again) {
        $turn = askAbout($again);
        expect($turn['result']['query'])->toBe($first['result']['query'])
            ->and($turn['result']['count'])->toBe(2)
            ->and(StudioChatMessage::find($turn['id'])->trace['understood_from'])->toBe('kept');
    }
    expect($this->calls)->toHaveCount(1);
});

it('never keeps an understanding a repair changed: asked again, it is understood again, and answered without what nobody asked for', function () {
    $this->understood[] = $this->oldButNotNew;
    $this->understood[] = $this->oldButNotNew;

    $first = askAbout('באילו טפסים עדיין כתוב המוסד לביטוח לאומי?');
    $again = askAbout('באילו טפסים עדיין כתוב המוסד לביטוח לאומי');

    expect(mentions($first['result']))->toBe(['המוסד לביטוח לאומי'])
        ->and(mentions($again['result']))->toBe(['המוסד לביטוח לאומי'])
        ->and(StudioChatMessage::find($again['id'])->trace)->not->toHaveKey('understood_from')
        ->and($this->calls)->toHaveCount(2);

    // As the model read it, with nothing repaired, and forms found: kept, and answered again with no model call.
    $this->understood[] = $this->oldName;
    askAbout('איפה עדיין כתוב המוסד לביטוח לאומי?');
    $kept = askAbout('איפה עדיין כתוב המוסד לביטוח לאומי');
    expect(StudioChatMessage::find($kept['id'])->trace['understood_from'])->toBe('kept')
        ->and($kept['result']['count'])->toBe(2)
        ->and($this->calls)->toHaveCount(3);
});

it('keeps no reading with a "does not mention" its own words never said, whatever was said before it in the conversation', function () {
    // The script's first question says "ולא"; the old-name question after it, read with a "not" of its own.
    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [
        StudioFakes::phrase('פקס') + ['not' => null],
        ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase('וואטסאפ')],
    ]])]);
    $first = askAbout('אילו טפסים מזכירים פקס ולא וואטסאפ?');
    // As the board read it once (October 21): only the forms that do not say the old name.
    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [
        ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np')],
    ]])]);
    $misread = askAbout('באילו טפסים עדיין כתוב המוסד לביטוח לאומי?', $first['conversation_id']);
    expect(mentions($misread['result']))->toBe(['-המוסד לביטוח לאומי']);

    // Asked again on its own: understood anew, never as that reading.
    $this->understood[] = $this->oldName;
    $again = askAbout('באילו טפסים עדיין כתוב המוסד לביטוח לאומי?');
    expect(StudioChatMessage::find($again['id'])->trace)->not->toHaveKey('understood_from')
        ->and(mentions($again['result']))->toBe(['המוסד לביטוח לאומי'])
        ->and($again['result']['count'])->toBe(2)
        ->and($this->calls)->toHaveCount(3);
});

it('reads a follow-up as the conversation makes it mean, and a whole question inside a conversation as it was understood alone', function () {
    // "רק בתיקיית כללי" alone, then after a question: never what it meant alone.
    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['folders' => ['כללי']])]);
    askAbout('רק בתיקיית כללי');
    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('פקס')]])]);
    $fax = askAbout('אילו טפסים מזכירים פקס?');
    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('פקס')]], ['folders' => ['כללי']])]);
    $narrowed = askAbout('רק בתיקיית כללי', $fax['conversation_id']);
    expect(mentions($narrowed['result']))->toBe(['פקס'])
        ->and($this->calls)->toHaveCount(3);

    // A whole question, asked inside the conversation: understood as it was alone.
    $this->understood[] = $this->oldName;
    askAbout('באילו טפסים עדיין כתוב "המוסד לביטוח לאומי"?');
    $inside = askAbout('באילו טפסים עדיין כתוב "המוסד לביטוח לאומי"?', $fax['conversation_id']);
    expect(StudioChatMessage::find($inside['id'])->trace['understood_from'])->toBe('kept')
        ->and($this->calls)->toHaveCount(4);
});

it('never answers a follow-up by what it meant alone or after other questions, and keeps it with what was asked before it (C1-18)', function () {
    $fax = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('פקס')]])]);
    $faxNotWhatsapp = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [
        StudioFakes::phrase('פקס') + ['not' => null],
        ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase('וואטסאפ')],
    ]])]);
    $notWhatsapp = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [
        ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase('וואטסאפ')],
    ]])]);

    // Asked alone first: kept as what it means alone.
    $this->understood[] = $notWhatsapp;
    askAbout('ובלי וואטסאפ?');

    // After a question about fax: understood with it, never as it was alone.
    $this->understood[] = $fax;
    $first = askAbout('אילו טפסים מזכירים פקס?');
    $this->understood[] = $faxNotWhatsapp;
    $followUp = askAbout('ובלי וואטסאפ?', $first['conversation_id']);
    expect(StudioChatMessage::find($followUp['id'])->trace)->not->toHaveKey('understood_from')
        ->and(mentions($followUp['result']))->toBe(['פקס', '-וואטסאפ'])
        ->and($this->calls)->toHaveCount(3);

    // Kept with what was asked before it: the same conversation again reads it ...
    $again = askAbout('אילו טפסים מזכירים פקס?');
    $sameFollowUp = askAbout('ובלי וואטסאפ?', $again['conversation_id']);
    expect(StudioChatMessage::find($sameFollowUp['id'])->trace['understood_from'] ?? null)->toBe('kept')
        ->and(mentions($sameFollowUp['result']))->toBe(['פקס', '-וואטסאפ'])
        ->and($this->calls)->toHaveCount(3);

    // ... another before it does not.
    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('דואר רשום')]])]);
    $other = askAbout('אילו טפסים מזכירים דואר רשום?');
    $this->understood[] = $notWhatsapp;
    $otherFollowUp = askAbout('ובלי וואטסאפ?', $other['conversation_id']);
    expect(StudioChatMessage::find($otherFollowUp['id'])->trace)->not->toHaveKey('understood_from')
        ->and($this->calls)->toHaveCount(5);
});

it('reuses a fax question asked alone inside a conversation, its wordings completed by code as they were (review of 1b, P3)', function () {
    $byFax = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('בפקס')]])]);
    $this->understood[] = $byFax;
    askAbout('אילו טפסים מציעים לשלוח בפקס?');

    // Inside a conversation, the same whole question: read as it was alone, with no model call.
    $this->understood[] = $this->oldName;
    $first = askAbout('באילו טפסים כתוב המוסד לביטוח לאומי?');
    $inside = askAbout('אילו טפסים מציעים לשלוח בפקס?', $first['conversation_id']);
    expect(StudioChatMessage::find($inside['id'])->trace['understood_from'] ?? null)->toBe('kept')
        ->and($this->calls)->toHaveCount(2);
});

it('keeps a follow-up that carries an earlier "not" with what was asked before it, and reuses it after the same question', function () {
    $faxNotWhatsapp = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [
        StudioFakes::phrase('פקס') + ['not' => null],
        ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase('וואטסאפ')],
    ]])]);
    $inFolder = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [
        StudioFakes::phrase('פקס') + ['not' => null],
        ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase('וואטסאפ')],
    ]], ['folders' => ['כללי']])]);

    $this->understood[] = $faxNotWhatsapp;
    $first = askAbout('אילו טפסים מזכירים פקס ולא וואטסאפ?');
    $this->understood[] = $inFolder;
    askAbout('רק בתיקיית כללי', $first['conversation_id']);
    expect($this->calls)->toHaveCount(2);

    // The same two again: both read as before, with no model call.
    $again = askAbout('אילו טפסים מזכירים פקס ולא וואטסאפ?');
    $followUp = askAbout('רק בתיקיית כללי', $again['conversation_id']);
    expect(StudioChatMessage::find($followUp['id'])->trace['understood_from'] ?? null)->toBe('kept')
        ->and(mentions($followUp['result']))->toBe(['פקס', '-וואטסאפ'])
        ->and($followUp['result']['query']['filters']['folders'])->toBe(['כללי'])
        ->and($this->calls)->toHaveCount(2);
});

it('keeps a question with a filter, asked inside a conversation, only with what was asked before it', function () {
    $folder = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('פקס')]], ['folders' => ['כללי']])]);
    $this->understood[] = $folder;
    $first = askAbout('באילו טפסים כתוב המוסד לביטוח לאומי?');
    $this->understood[] = $folder;
    askAbout('אילו טפסים בתיקיית כללי מזכירים פקס?', $first['conversation_id']);

    // Asked alone: never the reading made inside the conversation.
    $this->understood[] = $folder;
    $alone = askAbout('אילו טפסים בתיקיית כללי מזכירים פקס?');
    expect(StudioChatMessage::find($alone['id'])->trace)->not->toHaveKey('understood_from');
});

it('asks the model again for another library, another selection, another day, or with keeping turned off', function () {
    $this->understood = [$this->oldName, $this->oldName, $this->oldName, $this->oldName];
    askAbout('באילו טפסים עדיין כתוב המוסד לביטוח לאומי?');

    askAbout('באילו טפסים עדיין כתוב המוסד לביטוח לאומי?', null, ['scope' => ['document_ids' => [$this->ids['old.pdf'], $this->ids['both.pdf']]]]);
    expect($this->calls)->toHaveCount(2);

    $this->travel(1)->days();
    askAbout('באילו טפסים עדיין כתוב המוסד לביטוח לאומי?');
    expect($this->calls)->toHaveCount(3);

    config(['studio.chat.understanding_cache' => false]);
    askAbout('באילו טפסים עדיין כתוב המוסד לביטוח לאומי?');
    expect($this->calls)->toHaveCount(4);
});

it('never keeps a change, so a change asked again is planned again', function () {
    $change = StudioFakes::understood('change', [
        'search' => [['kind' => 'phrase'] + StudioFakes::phrase('פקס')],
        'ops' => [['op' => 'replace_text', 'find' => ['פקס'], 'new_text' => 'וואטסאפ', 'scope' => null]],
        'scope' => ['target' => 'library', 'query' => null],
    ]);
    $plan = StudioFakes::compiled([['type' => 'replace_text', 'find_ids' => ['p1'], 'exception_ids' => [], 'new_text' => 'וואטסאפ', 'scope' => null, 'skip_if_present' => null]]);
    $this->understood = [$change, $change];
    $this->compiled = [$plan, $plan];

    askAbout('החליפו את פקס בוואטסאפ');
    askAbout('החליפו את פקס בוואטסאפ');

    expect(collect($this->calls)->filter(fn (ScriptedCompleter $call) => StudioFakes::isUnderstand($call)))->toHaveCount(2);
});
