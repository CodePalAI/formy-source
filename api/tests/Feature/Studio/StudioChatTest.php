<?php

use App\Models\Studio\StudioChatMessage;
use App\Models\Studio\StudioConversation;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioRun;
use App\Service\OpenAi\InvalidStructuredResponseException;
use App\Service\Studio\StudioOwnLogo;
use App\Service\Studio\StudioQuery;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/**
 * Studio v2: a message becomes a turn — understood by one model call that
 * never sees a document, searched and counted by code, answered from a
 * template, or compiled into a plan by a second call that cites what the
 * forms really say. Every number, find string and document list here is
 * the code's.
 */
const CHAT_DOCUMENTS = [
    'fax.pdf' => ['folder' => 'כללי', 'text' => "טופס בקשה.\nאת הטופס יש לשלוח בדואר, בפקס או בתיבת השירות.\nפקס: 02-6709000", 'tagged' => true, 'old_logo' => true, 'version' => '04.2019'],
    'both.pdf' => ['folder' => 'כללי', 'text' => "פנו אלינו לפקס 02 - 670 9000 או בוואטסאפ 050-1234567.\nאת הטופס יש לשלוח בדואר ,בפקס או בתיבת השירות. המוסד לביטוח לאומי", 'tagged' => false, 'old_logo' => false, 'version' => '01.2026'],
    'name.pdf' => ['folder' => 'מעסיקים', 'text' => 'המוסד לביטוח לאומי. מס\' זהות: ____ יש להגיש למוסד לביטוח לאומי. מספר זהות של בן הזוג', 'tagged' => true, 'old_logo' => true, 'version' => '12.2015'],
    'plain.pdf' => ['folder' => 'מעסיקים', 'text' => 'בקשה להחזר הוצאות נסיעה. מספר זהות: ____', 'tagged' => false, 'old_logo' => false, 'version' => null],
];

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine(['inspect' => function (Request $request) {
        $document = CHAT_DOCUMENTS[(string) $request['filename']];

        return StudioFakes::inspect([
            'text' => $document['text'],
            'text_excerpt' => $document['text'],
            'tagged' => $document['tagged'],
            'version_label' => $document['version'],
            'health' => ['old_logo' => $document['old_logo'], 'version_year' => null, 'outdated_year' => false],
        ]);
    }]);
    [$this->user, $this->workspace] = StudioFakes::actingMember();

    $this->ids = [];
    $pages = 0;
    foreach (CHAT_DOCUMENTS as $name => $document) {
        $this->ids[$name] = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf(++$pages))],
            'paths' => [$document['folder'] . '/' . $name],
        ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    }

    // Each request here is understood afresh, as scripted; keeping an understanding is StudioChatSameMeaningTest's.
    config(['studio.chat.understanding_cache' => false]);
    $this->understood = [];
    $this->compiled = [];
    $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) {
        return match (true) {
            StudioFakes::isUnderstand($call) => array_shift($this->understood) ?? throw new RuntimeException('no scripted understanding'),
            StudioFakes::isCompileChange($call) => array_shift($this->compiled) ?? throw new RuntimeException('no scripted compile'),
            StudioFakes::isPlan($call) => StudioFakes::planAnswer(),
            default => StudioFakes::disambiguate($call),
        };
    });
});

function send(string $message, array $extra = []): array
{
    $response = test()->postJson(route('studio.chat.store', test()->workspace), ['message' => $message] + $extra)->assertStatus(202);

    return test()->getJson(route('studio.chat.turns.show', [test()->workspace, $response->json('turn.id')]))->assertOk()->json('turn')
        + ['conversation_id' => $response->json('conversation_id')];
}

function idsOf(array $names): array
{
    return array_map(fn (string $name) => test()->ids[$name], $names);
}

function notPhrase(string $phrase): array
{
    return ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase($phrase)];
}

describe('questions', function () {
    it('asks for every way forms say "by fax" whichever of them the model thought of, and a quoted one as written (B-F01)', function () {
        $by = fn (array $phrases) => StudioFakes::understood('question', ['query' => StudioFakes::dsl(['any' => array_map(fn (string $phrase) => StudioFakes::phrase($phrase), $phrases)])]);
        $this->understood[] = $by(['בפקס', 'בפקסימיליה']);
        $this->understood[] = $by(['בפקס', 'באמצעות פקס', 'בפקסימיליה']);
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('בפקס')]])]);
        $family = array_keys(\App\Service\Studio\StudioWordings::BY_FAX);

        $results = [
            send('אילו טפסים עדיין מציעים לשלוח בפקס?')['result'],
            send('אילו טפסים מציעים לשלוח בפקס?')['result'],
            send('אילו טפסים עוד מציעים משלוח בפקס?')['result'],
        ];
        foreach ($results as $result) {
            expect(array_column($result['query']['any'], 'phrase'))->toBe($family)
                ->and($result['query']['all'])->toBe([])
                ->and($result['count'])->toBe(2)
                ->and($result['answer_he'])->toBe($results[0]['answer_he']);
        }

        // Quoted, it is that wording.
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('בפקס')]])]);
        $quoted = send('אילו טפסים מזכירים "בפקס"?')['result'];
        expect($quoted['query']['all'][0]['phrase'])->toBe('בפקס')->and($quoted['query']['any'])->toBe([]);
    });

    it('asks for two wordings of one term as either, never both, unless the request says both (DEMO-CHK, gpt-6-sol)', function () {
        \App\Models\Studio\StudioDocumentVersion::query()->whereKey(StudioDocument::find($this->ids['plain.pdf'])->current_version_id)
            ->update(['text_excerpt' => 'בקשה להחזר הוצאות נסיעה. ניתן לשלוח בפקסימיליה 02-6709000.']);
        $read = fn (array $all, array $any = []) => StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => $all, 'any' => $any])]);
        $request = 'אילו טפסים מזכירים פקס ולא וואטסאפ?';
        $phrases = fn (array $terms) => array_column($terms, 'phrase');

        // As sol reads it: «פקס» alone, unchanged.
        $this->understood[] = $read([StudioFakes::phrase('פקס'), notPhrase('וואטסאפ')]);
        $sol = send($request);
        // As gpt-6-sol read it, October 24: «פקס» and the «פקסימיליה» it added, both required - none found.
        $this->understood[] = $read([StudioFakes::phrase('פקס'), StudioFakes::phrase('פקסימיליה'), notPhrase('וואטסאפ')]);
        $both = send($request);

        expect($sol['result']['count'])->toBe(1)
            ->and($phrases($sol['result']['query']['all']))->toBe(['פקס'])
            ->and($sol['result']['query']['all'][1]['not']['phrase'])->toBe('וואטסאפ')
            ->and($sol['result']['query']['any'])->toBe([])
            ->and(StudioChatMessage::find($sol['id'])->trace)->not->toHaveKey('repaired')
            // Either of them, and not WhatsApp: the form that says fax and the one that says facsimile.
            ->and($both['result']['count'])->toBe(2)
            ->and($both['result']['document_ids'] ?? collect($both['result']['documents'])->pluck('id')->all())->toEqualCanonicalizing(idsOf(['fax.pdf', 'plain.pdf']))
            ->and($phrases($both['result']['query']['any']))->toBe(['פקס', 'פקסימיליה'])
            ->and($both['result']['query']['all'])->toHaveCount(1)
            ->and($both['result']['query']['all'][0]['not']['phrase'])->toBe('וואטסאפ')
            ->and(StudioChatMessage::find($both['id'])->trace['repaired']['alternatives'])->toBe([['family' => 'fax', 'any' => ['פקס', 'פקסימיליה']]]);

        // One in `all` beside an `any` of that family alone: all three, either.
        $this->understood[] = $read([StudioFakes::phrase('פקס'), notPhrase('וואטסאפ')], [StudioFakes::phrase('פקסימיליה'), StudioFakes::phrase('פאקס')]);
        expect($phrases(send($request)['result']['query']['any']))->toBe(['פקס', 'פקסימיליה', 'פאקס']);

        // Beside other alternatives, which a second list cannot join: the wording the request says stays.
        $this->understood[] = $read([StudioFakes::phrase('פקסימיליה'), StudioFakes::phrase('פקס')], [StudioFakes::phrase('בדואר'), StudioFakes::phrase('בתיבת השירות')]);
        $mixed = send('אילו טפסים מזכירים פקס ואת הדואר או תיבת השירות?')['result'];
        expect($phrases($mixed['query']['all']))->toBe(['פקס'])
            ->and($phrases($mixed['query']['any']))->toBe(['בדואר', 'בתיבת השירות']);

        // Two ways of saying "by fax" both required: every way forms say it, as one wording asks.
        $this->understood[] = $read([StudioFakes::phrase('בפקס'), StudioFakes::phrase('באמצעות פקס')]);
        $byFax = send('אילו טפסים מציעים לשלוח בפקס?')['result'];
        expect($phrases($byFax['query']['any']))->toBe(array_keys(\App\Service\Studio\StudioWordings::BY_FAX))
            ->and($byFax['query']['all'])->toBe([]);

        // Both said by the request, one of them in the plural: both, as asked.
        foreach (['אילו טפסים מזכירים גם פקס וגם פקסימיליה?', 'אילו טפסים מזכירים גם פקסים וגם פקסימיליה?'] as $request) {
            $this->understood[] = $read([StudioFakes::phrase('פקס'), StudioFakes::phrase('פקסימיליה')]);
            $asked = send($request);
            expect($phrases($asked['result']['query']['all']))->toBe(['פקס', 'פקסימיליה'], $request)
                ->and($asked['result']['count'])->toBe(0)
                ->and(StudioChatMessage::find($asked['id'])->trace)->not->toHaveKey('repaired');
        }
        // Never inside a longer word: «פקס» is not said by «פקסימיליה» alone.
        expect(\App\Service\Studio\StudioWordings::says('אילו טפסים מזכירים פקסימיליה?', 'פקס'))->toBeFalse()
            ->and(\App\Service\Studio\StudioWordings::says('ולפקסים', 'פקס'))->toBeTrue()
            ->and(\App\Service\Studio\StudioWordings::says('טלפונים', 'טלפון'))->toBeTrue();
    });

    it('says where it looks and what it found in the number it has: one form, none found', function () {
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('פקס') + ['not' => null]]])]);
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('דואר יונים') + ['not' => null]]])]);

        $one = send('האם הטופס הזה מזכיר פקס?', ['scope' => ['document_ids' => idsOf(['fax.pdf'])]]);
        $none = send('אילו טפסים מזכירים דואר יונים?');

        expect($one['steps'][1]['label_he'])->toBe('מחפשים בטופס אחד… נמצא אחד')
            ->and($none['steps'][1]['label_he'])->toBe('מחפשים ב-4 טפסים… לא נמצאו');
    });

    it('answers from the library with one model call: a template, real numbers, documents and steps', function () {
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [
            StudioFakes::phrase('פקס') + ['not' => null],
            notPhrase('וואטסאפ'),
        ]])], 'פקס בלי וואטסאפ 99');

        $turn = send('אילו טפסים מזכירים פקס ולא וואטסאפ?');
        $result = $turn['result'];

        expect($turn['status'])->toBe('done')
            ->and(count($this->calls))->toBe(1)
            ->and($result)->toMatchArray(['kind' => 'question', 'count' => 1, 'total' => 4, 'document_ids' => idsOf(['fax.pdf'])])
            ->and($result['answer_he'])->toBe('טופס אחד מזכיר "פקס" ואינו מזכיר "וואטסאפ".')
            ->and($result['interpretation_he'])->toBe('טפסים שמזכירים "פקס" ואינם מזכירים "וואטסאפ"')
            ->and(collect($result['reading'])->pluck('text')->all())->toBe(['טופס אחד', 'מזכיר', 'פקס', 'ולא', 'וואטסאפ'])
            ->and($result['query']['all'][1]['not']['phrase'])->toBe('וואטסאפ')
            ->and($result['documents'][0]['snippets'][0]['text'])->toContain('פקס')
            ->and($result['check'])->toMatchArray(['kind' => 'contains_but_not'])
            ->and(collect($turn['steps'])->pluck('key')->all())->toBe(['understand', 'search'])
            ->and($turn['steps'][1])->toMatchArray(['status' => 'done', 'count' => 1, 'document_ids' => idsOf(['fax.pdf'])])
            ->and($turn['steps'][1]['label_he'])->toBe('מחפשים ב-4 טפסים… נמצא אחד');

        $stored = StudioChatMessage::find($turn['id']);
        expect($stored->trace['calls'][0])->toHaveKeys(['call', 'model', 'system_sha256', 'prompt_sha256', 'response', 'input_tokens', 'output_tokens', 'ms'])
            ->and($stored->trace)->toHaveKey('latency_ms');

        // Kept as a check, from the turn: the person's own, counted.
        $this->postJson(route('studio.checks.store', $this->workspace), ['message_id' => $turn['id']])
            ->assertCreated()->assertJsonPath('check.kind', 'contains_but_not')->assertJsonPath('check.default', false)->assertJsonPath('check.count', 1);
    });
    it('answers "mentions X and not Y" for both halves, however the model understood it (DEMO-CHK)', function () {
        \Illuminate\Support\Facades\Log::spy();
        $request = 'אילו טפסים מזכירים פקס ולא וואטסאפ?';
        $terms = fn (array $result) => collect($result['query']['all'])->map(fn (array $condition) => isset($condition['not']) ? '-' . $condition['not']['phrase'] : $condition['phrase'])->all();
        $ask = function (array $all, array $any = []) use ($request) {
            $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => $all, 'any' => $any])]);
            $turn = send($request);

            return $turn + ['repaired' => StudioChatMessage::find($turn['id'])->trace['repaired'] ?? null];
        };

        // The two shapes the post-D2 board saw: only the "not" half (530 of
        // 564 there), and only the first half; then the halves swapped.
        $onlyNot = $ask([notPhrase('וואטסאפ')]);
        $onlyFax = $ask([StudioFakes::phrase('פקס') + ['not' => null]]);
        $swapped = $ask([StudioFakes::phrase('וואטסאפ') + ['not' => null]]);
        // The very query the studio's own fax check counted: 168 on 404 (studio:stats, October 15).
        $fax = StudioQuery::signature(\App\Service\Studio\StudioChecks::queryFor('contains_but_not', ['phrase' => 'פקס', 'morphology' => 'he_prefixes', 'without' => 'וואטסאפ', 'without_morphology' => 'he_prefixes']));
        foreach ([$onlyNot, $onlyFax, $swapped] as $turn) {
            expect($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 1, 'document_ids' => idsOf(['fax.pdf'])])
                ->and(StudioQuery::signature(\App\Service\Studio\StudioDsl::toQuery($turn['result']['query'])))->toBe($fax)
                ->and($terms($turn['result']))->toBe(['פקס', '-וואטסאפ'])
                ->and($turn['result']['answer_he'])->toBe('טופס אחד מזכיר "פקס" ואינו מזכיר "וואטסאפ".')
                ->and($turn['repaired'])->not->toBeNull();
        }
        // What the model understood is kept with the turn.
        expect($onlyNot['repaired']['negation']['all'])->toBe([['not' => ['phrase' => 'וואטסאפ', 'morphology' => 'he_prefixes', 'digits_flexible' => false]]]);

        // The model's own terms stay where they name the request's words.
        $own = $ask([], [StudioFakes::phrase('בפקס'), StudioFakes::phrase('מספר הפקס')]);
        // ("בפקס" asks for every way forms say it, the model's other term with them.)
        expect($terms($own['result']))->toBe(['-וואטסאפ'])
            ->and(array_column($own['result']['query']['any'], 'phrase'))->toBe([...array_keys(\App\Service\Studio\StudioWordings::BY_FAX), 'מספר הפקס']);

        // Understood whole: as understood, and nothing logged for it.
        $good = $ask([StudioFakes::phrase('פקס') + ['not' => null], notPhrase('וואטסאפ')]);
        expect($terms($good['result']))->toBe(['פקס', '-וואטסאפ'])
            ->and($good['repaired'])->toBeNull();

        \Illuminate\Support\Facades\Log::shouldHaveReceived('info')->with('Studio understand repaired: negation', \Mockery::on(fn (array $context) => $context['understood'] === ['not וואטסאפ'] && $context['repaired'] === ['פקס', 'not וואטסאפ']))->once();
        \Illuminate\Support\Facades\Log::shouldHaveReceived('info')->with('Studio understand repaired: negation', \Mockery::any())->times(4);
    });

    it('narrows a question only to a folder or a form this request names, or the scope it was sent with (EX3)', function () {
        \Illuminate\Support\Facades\Log::spy();
        StudioDocument::query()->whereKeyNot($this->ids['name.pdf'])->update(['form_code' => '100']);
        $oldName = StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np') + ['not' => null];
        $ask = function (string $message, array $all, array $filters, array $extra = []) {
            $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => $all], $filters)]);
            $turn = send($message, $extra);

            return $turn + ['repaired' => StudioChatMessage::find($turn['id'])->trace['repaired'] ?? null];
        };
        $everywhere = fn (array $turn) => expect($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and($turn['result']['document_ids'])->toEqualCanonicalizing(idsOf(['both.pdf', 'name.pdf']))
            ->and($turn['result']['query']['filters']['folders'])->toBe([])
            ->and($turn['result']['query']['filters']['form_codes'])->toBe([]);

        // Friday's board: the example chip understood once in a folder nobody named.
        $ex3 = $ask('אילו טפסים עדיין כתוב בהם "המוסד לביטוח לאומי"?', [$oldName], ['folders' => ['מעסיקים']]);
        $everywhere($ex3);
        expect($ex3['repaired'])->toBe(['folders' => ['מעסיקים']]);

        // A folder said earlier in the conversation does not narrow a later question.
        $first = $ask('אילו טפסים בתיקיית מעסיקים?', [], ['folders' => ['מעסיקים']]);
        $carried = $ask('אילו טפסים עדיין כתוב בהם "המוסד לביטוח לאומי"?', [$oldName], ['folders' => ['מעסיקים']], ['conversation_id' => $first['conversation_id']]);
        $everywhere($carried);

        // Named in this request (DEMO2b's "רק בתיקיית …"), or the scope the request bar was set to: kept.
        $fax = $ask('אילו טפסים עדיין מציעים לשלוח בפקס?', [StudioFakes::phrase('פקס') + ['not' => null]], []);
        $demo2b = $ask('רק בתיקיית מעסיקים', [StudioFakes::phrase('פקס') + ['not' => null]], ['folders' => ['מעסיקים']], ['conversation_id' => $fax['conversation_id']]);
        $scoped = $ask('אילו טפסים עדיין כתוב בהם "המוסד לביטוח לאומי"?', [$oldName], ['folders' => ['מעסיקים']], ['scope' => ['filter' => ['folder' => 'מעסיקים']]]);
        expect($first['repaired'])->toBeNull()
            ->and($demo2b['result']['query']['filters']['folders'])->toBe(['מעסיקים'])
            ->and($demo2b['repaired'])->toBeNull()
            ->and($scoped['result'])->toMatchArray(['count' => 1, 'document_ids' => idsOf(['name.pdf'])])
            ->and($scoped['repaired'])->toBeNull();

        // A form by its number: kept when this request names it, dropped when it does not.
        $named = $ask('האם טופס 972 עדיין מזכיר את המוסד לביטוח לאומי?', [$oldName], ['form_codes' => ['972']]);
        $unnamed = $ask('אילו טפסים עדיין כתוב בהם "המוסד לביטוח לאומי"?', [$oldName], ['form_codes' => ['972']]);
        expect($named['result'])->toMatchArray(['count' => 1, 'document_ids' => idsOf(['name.pdf'])])
            ->and($named['result']['query']['filters']['form_codes'])->toBe(['972'])
            ->and($named['repaired'])->toBeNull();
        $everywhere($unnamed);
        expect($unnamed['repaired'])->toBe(['form_codes' => ['972']]);

        \Illuminate\Support\Facades\Log::shouldHaveReceived('info')->with('Studio understand repaired: folder', \Mockery::on(fn (array $context) => $context['dropped'] === ['מעסיקים'] && $context['intent'] === 'question'))->twice();
        \Illuminate\Support\Facades\Log::shouldHaveReceived('info')->with('Studio understand repaired: form code', \Mockery::on(fn (array $context) => $context['dropped'] === ['972']))->once();
    });

    it('keeps the folder a question named for the questions that follow it up, never for one asked anew (L5)', function () {
        \Illuminate\Support\Facades\Log::spy();
        $ask = function (string $message, array $all, array $filters, array $extra = []) {
            $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => $all], $filters)]);
            $turn = send($message, $extra);

            return $turn + ['repaired' => StudioChatMessage::find($turn['id'])->trace['repaired'] ?? null];
        };
        $fax = StudioFakes::phrase('פקס') + ['not' => null];
        $not = fn (string $phrase) => ['not' => StudioFakes::phrase($phrase)];
        $oldName = StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np') + ['not' => null];
        $inGeneral = ['folders' => ['כללי']];

        // L5 (October 24): asked again, narrowed, in the folder its question named - never over the whole library.
        $first = $ask('אילו טפסים בתיקיית כללי מזכירים פקס?', [$fax], $inGeneral);
        $in = ['conversation_id' => $first['conversation_id']];
        $narrowed = $ask('ובלי וואטסאפ ובלי דואר רשום?', [$fax, $not('וואטסאפ'), $not('דואר רשום')], $inGeneral, $in);
        // Followed up once more: back to the question it follows up.
        $again = $ask('רק אלה עם מספר הפקס?', [$fax], $inGeneral, $in);
        expect($narrowed['repaired'])->toBeNull()
            ->and($narrowed['result']['query']['filters']['folders'])->toBe(['כללי'])
            ->and($narrowed['result']['document_ids'])->toBe(idsOf(['fax.pdf']))
            ->and($again['repaired'])->toBeNull()
            ->and($again['result']['query']['filters']['folders'])->toBe(['כללי']);

        // How many of them, what about another, an emphatic «בכלל», and «כל הטפסים האלה»: narrowing all the same.
        foreach ([
            'וכמה מהם בעברית?' => [$fax],
            'מה עם וואטסאפ?' => [StudioFakes::phrase('וואטסאפ') + ['not' => null]],
            'ובלי וואטסאפ בכלל?' => [$fax, $not('וואטסאפ')],
            'וכמה מהם בכלל לא מזכירים וואטסאפ?' => [$fax, $not('וואטסאפ')],
            'רק מכל הטפסים האלה, אילו מזכירים פקס בלי וואטסאפ?' => [$fax, $not('וואטסאפ')],
            'ומה עם כל הטפסים שמצאת, בלי וואטסאפ?' => [$fax, $not('וואטסאפ')],
            // The folder already asked about, said again as one: its own all the same.
            'ובלי וואטסאפ, באותה תיקייה?' => [$fax, $not('וואטסאפ')],
            'ובלי וואטסאפ בתיקייה הזאת?' => [$fax, $not('וואטסאפ')],
        ] as $message => $all) {
            $turn = $ask($message, $all, $inGeneral, $in);
            expect($turn['repaired']['folders'] ?? null)->toBeNull($message)
                ->and($turn['result']['query']['filters']['folders'])->toBe(['כללי'], $message);
        }

        // One that names its own folder asks there, never where the question before it did - unless it adds it.
        // (A new conversation: a conversation's last ten messages are what a request is read with.)
        $in = ['conversation_id' => $ask('אילו טפסים בתיקיית כללי מזכירים פקס?', [$fax], $inGeneral)['conversation_id']];
        $both = ['folders' => ['כללי', 'מעסיקים']];
        $there = $ask('מה עם הטפסים בתיקיית מעסיקים?', [$fax], $both, $in);
        $also = $ask('וגם בתיקיית מעסיקים?', [$fax], $both, $in);
        expect($there['repaired'])->toBe(['folders' => ['כללי']])
            ->and($there['result']['query']['filters']['folders'])->toBe(['מעסיקים'])
            ->and($also['repaired'])->toBeNull()
            ->and($also['result']['query']['filters']['folders'])->toBe(['כללי', 'מעסיקים']);

        // A question asked anew is asked alone, and so is the one that follows it up.
        $anew = $ask('אילו טפסים מזכירים את המוסד לביטוח לאומי?', [$oldName], $inGeneral, $in);
        $after = $ask('ובלי פקס?', [$oldName, $not('פקס')], $inGeneral, $in);
        expect($anew['repaired'])->toBe(['folders' => ['כללי']])
            ->and($anew['result']['query']['filters']['folders'])->toBe([])
            ->and($after['repaired'])->toBe(['folders' => ['כללי']])
            ->and($after['result']['query']['filters']['folders'])->toBe([]);
        // «מעסיקים» asked on its own, a question asked anew, and its follow-up.
        \Illuminate\Support\Facades\Log::shouldHaveReceived('info')->with('Studio understand repaired: folder', \Mockery::on(fn (array $context) => $context['dropped'] === ['כללי']))->times(3);
    });

    it('carries nothing from a message a question does not narrow, nor past the whole library or the request bar\'s scope (L5 review)', function () {
        StudioDocument::query()->whereKeyNot($this->ids['name.pdf'])->update(['form_code' => '100']);
        $ask = function (string $message, array $all, array $filters, array $extra = []) {
            $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => $all], $filters)]);
            $turn = send($message, $extra);

            return $turn + ['repaired' => StudioChatMessage::find($turn['id'])->trace['repaired'] ?? null];
        };
        $fax = StudioFakes::phrase('פקס') + ['not' => null];
        $whatsapp = StudioFakes::phrase('וואטסאפ') + ['not' => null];
        $not = fn (string $phrase) => ['not' => StudioFakes::phrase($phrase)];
        $inGeneral = ['folders' => ['כללי']];
        // A new conversation's question in «כללי», then a request after it.
        $after = function (string $message, array $all, array $filters = ['folders' => ['כללי']], array $extra = []) use ($ask, $fax, $inGeneral) {
            $first = $ask('אילו טפסים בתיקיית כללי מזכירים פקס?', [$fax], $inGeneral);

            return $ask($message, $all, $filters, ['conversation_id' => $first['conversation_id']] + $extra);
        };

        // The review's repro, a word that only opens with ו, "אז…", and one that names the whole library.
        foreach ([
            'בלי קשר, אילו טפסים מזכירים את המוסד לביטוח לאומי?' => [StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np') + ['not' => null]],
            'ועדות ערר: באילו טפסים הן מופיעות?' => [StudioFakes::phrase('ועדות ערר') + ['not' => null]],
            'אז אילו טפסים מזכירים וואטסאפ?' => [$whatsapp],
            'ובלי וואטסאפ, בכל הספרייה?' => [$fax, $not('וואטסאפ')],
            'מהם הטפסים שמזכירים וואטסאפ?' => [$whatsapp],
            'רק לוודא, אילו טפסים מזכירים את המוסד לביטוח לאומי?' => [StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np') + ['not' => null]],
        ] as $message => $all) {
            $turn = $after($message, $all);
            expect($turn['repaired'])->toBe(['folders' => ['כללי']], $message)
                ->and($turn['result']['query']['filters']['folders'])->toBe([], $message);
        }

        // A form's number carries no further than a narrowing, and a language only to what narrows it.
        $form = $ask('האם טופס 972 מזכיר את המוסד לביטוח לאומי?', [StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np') + ['not' => null]], ['form_codes' => ['972']]);
        $anyForm = $ask('וכמה טפסים בכלל מזכירים פקס?', [$fax], ['form_codes' => ['972']], ['conversation_id' => $form['conversation_id']]);
        $hebrew = $ask('אילו טפסים בעברית מזכירים פקס?', [$fax], ['language' => 'he']);
        $narrowed = $ask('ובלי וואטסאפ?', [$fax, $not('וואטסאפ')], ['language' => 'he'], ['conversation_id' => $hebrew['conversation_id']]);
        $anew = $ask('אז אילו טפסים מזכירים וואטסאפ?', [$whatsapp], ['language' => 'he'], ['conversation_id' => $hebrew['conversation_id']]);
        $again = $ask('האם טופס 972 מזכיר את המוסד לביטוח לאומי?', [StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np') + ['not' => null]], ['form_codes' => ['972']]);
        $formNarrowed = $ask('ובלי פקס?', [StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np') + ['not' => null], $not('פקס')], ['form_codes' => ['972']], ['conversation_id' => $again['conversation_id']]);
        expect($form['repaired'])->toBeNull()
            ->and($anyForm['repaired'])->toBe(['form_codes' => ['972']])
            ->and($formNarrowed['repaired'])->toBeNull()
            ->and($formNarrowed['result']['query']['filters']['form_codes'])->toBe(['972'])
            ->and($narrowed['repaired'])->toBeNull()
            ->and($narrowed['result']['query']['filters']['language'])->toBe('he')
            ->and($anew['repaired'])->toBe(['languages' => ['he']]);

        // A change in between: the question narrows the change, which named no folder.
        $question = $ask('אילו טפסים בתיקיית כללי מזכירים פקס?', [$fax], $inGeneral);
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('02-6709000', 'none', true)],
            'ops' => [['op' => 'replace_text', 'find' => ['02-6709000'], 'new_text' => '*7070', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        send('החליפו את 02-6709000 ב-*7070', ['conversation_id' => $question['conversation_id']]);
        $past = $ask('ובלי וואטסאפ?', [$fax, $not('וואטסאפ')], $inGeneral, ['conversation_id' => $question['conversation_id']]);
        expect($past['repaired'])->toBe(['folders' => ['כללי']]);

        // Scoped by the request bar to the employers' forms: that scope alone, never «כללי» within it (no forms).
        $scoped = $after('ובלי וואטסאפ?', [$fax, $not('וואטסאפ')], $inGeneral, ['scope' => ['document_ids' => idsOf(['name.pdf', 'plain.pdf'])]]);
        expect($scoped['repaired'])->toBe(['folders' => ['כללי']])
            ->and($scoped['result']['query']['filters']['folders'])->toBe([]);
    });

    it('changes only the folder this request names, never one said earlier in the conversation', function () {
        $phone = [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('02-6709000', 'none', true)],
            'ops' => [['op' => 'replace_text', 'find' => ['02-6709000'], 'new_text' => '*7070', 'scope' => null]],
        ];
        $in = fn (string $folder) => ['scope' => ['target' => 'query', 'query' => StudioFakes::dsl([], ['folders' => [$folder]])]];
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['folders' => ['מעסיקים']])]);
        $this->understood[] = StudioFakes::understood('change', $phone + $in('מעסיקים'));
        $this->understood[] = StudioFakes::understood('change', $phone + $in('כללי'));

        // The number is in fax.pdf and both.pdf, both in «כללי».
        $first = send('אילו טפסים בתיקיית מעסיקים?');
        $carried = send('החליפו את 02-6709000 ב-*7070', ['conversation_id' => $first['conversation_id']]);
        $named = send('רק בתיקיית כללי: החליפו את 02-6709000 ב-*7070');
        $trace = fn (array $turn) => StudioChatMessage::find($turn['id'])->trace;

        expect(StudioRun::find($carried['result']['run']['id'])->scopedDocumentIds())->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf']))
            ->and($trace($carried)['understood']['scope'])->toBe(['target' => 'library', 'query' => null])
            ->and($trace($carried)['repaired'])->toBe(['folders' => ['מעסיקים']])
            ->and($trace($named)['understood']['scope']['query']['filters']['folders'])->toBe(['כללי'])
            ->and($trace($named))->not->toHaveKey('repaired');
    });

    it('says each condition once when the halves differ by the article, however the model wrote them (Tomer, October 16)', function () {
        \Illuminate\Support\Facades\Log::spy();
        $request = 'באיזה מסמכים רשום ״ביטוח לאומי״ ולא ״הביטוח הלאומי״?';
        $said = fn (array $result) => collect($result['query']['all'])->map(fn (array $condition) => isset($condition['not']) ? '-' . $condition['not']['phrase'] : $condition['phrase'])->all();
        $not = fn (string $phrase, string $morphology = 'he_prefixes') => ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase($phrase, $morphology)];
        $ask = function (array $all) use ($request) {
            $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => $all])]);
            $turn = send($request);

            return $turn + ['repaired' => StudioChatMessage::find($turn['id'])->trace['repaired'] ?? null];
        };
        $once = fn (array $turn) => expect($said($turn['result']))->toBe(['ביטוח לאומי', '-הביטוח הלאומי'])
            ->and(substr_count($turn['result']['answer_he'], '"ביטוח לאומי"'))->toBe(1)
            ->and(substr_count($turn['result']['answer_he'], '"הביטוח הלאומי"'))->toBe(1);

        // Understood right, in any morphology: as understood, and no repair.
        foreach ([['he_prefixes', 'he_prefixes'], ['he_prefixes', 'he_definite_np'], ['none', 'none'], ['he_definite_np', 'he_definite_np']] as [$first, $second]) {
            $turn = $ask([StudioFakes::phrase('ביטוח לאומי', $first) + ['not' => null], $not('הביטוח הלאומי', $second)]);
            $once($turn);
            expect($turn['repaired'])->toBeNull()
                ->and($turn['result']['query']['all'][0]['morphology'])->toBe($first);
        }
        // Prefixed: both forms with "לביטוח לאומי", neither with the new name.
        expect($turn['result'])->toMatchArray(['count' => 2])
            ->and($turn['result']['answer_he'])->toBe('2 מתוך 4 טפסים מזכירים "ביטוח לאומי" ואינם מזכירים "הביטוח הלאומי".');

        // Written twice by the model itself: one each, the broader reading kept.
        $twice = $ask([
            StudioFakes::phrase('ביטוח לאומי', 'none') + ['not' => null], StudioFakes::phrase('ביטוח לאומי', 'he_prefixes') + ['not' => null],
            $not('הביטוח הלאומי', 'he_prefixes'), $not('הביטוח הלאומי', 'he_definite_np'),
        ]);
        $once($twice);
        expect($twice['result']['query']['all'])->toBe([
            ['phrase' => 'ביטוח לאומי', 'morphology' => 'he_prefixes', 'digits_flexible' => false],
            ['not' => ['phrase' => 'הביטוח הלאומי', 'morphology' => 'he_definite_np', 'digits_flexible' => false]],
        ])->and($twice['result']['count'])->toBe(2);

        // Half of it, or the halves swapped: repaired, each once.
        foreach ([[$not('הביטוח הלאומי')], [StudioFakes::phrase('הביטוח הלאומי') + ['not' => null]], [StudioFakes::phrase('ביטוח לאומי') + ['not' => null]]] as $all) {
            $turn = $ask($all);
            $once($turn);
            expect($turn['repaired'])->not->toBeNull();
        }

        \Illuminate\Support\Facades\Log::shouldHaveReceived('info')->with('Studio understand repaired: negation', \Mockery::any())->times(3);
    });

    it('reads Tomer\'s question as one query however the model wrote it, the new name read as a definite name (B\'s three runs)', function () {
        // plain.pdf says the old name and, with the article dropped after ל, the new one.
        \Illuminate\Support\Facades\DB::table('studio_document_versions')->where('document_id', $this->ids['plain.pdf'])
            ->update(['text_excerpt' => 'בקשה להחזר הוצאות נסיעה. יש לפנות לביטוח הלאומי. המוסד לביטוח לאומי']);
        $request = 'באיזה מסמכים רשום ״ביטוח לאומי״ ולא ״הביטוח הלאומי״?';
        $fiveOne = [
            ['phrase' => 'ביטוח לאומי', 'morphology' => 'he_prefixes', 'digits_flexible' => false],
            ['not' => ['phrase' => 'הביטוח הלאומי', 'morphology' => 'he_definite_np', 'digits_flexible' => false]],
        ];
        $ask = function (array $all) use ($request) {
            $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => $all])]);
            $turn = send($request);

            return $turn + ['repaired' => StudioChatMessage::find($turn['id'])->trace['repaired'] ?? null];
        };

        // Run 1: one condition with its "not" inside it - both read, nothing repaired.
        $nested = $ask([StudioFakes::phrase('ביטוח לאומי') + ['not' => StudioFakes::phrase('הביטוח הלאומי', 'he_definite_np')]]);
        // Run 2: the "not" half left out - added, as a definite name.
        $half = $ask([StudioFakes::phrase('ביטוח לאומי') + ['not' => null]]);
        // Run 3: both, as written.
        $whole = $ask([StudioFakes::phrase('ביטוח לאומי') + ['not' => null], ['phrase' => null, 'morphology' => null, 'digits_flexible' => null, 'not' => StudioFakes::phrase('הביטוח הלאומי', 'he_definite_np')]]);

        foreach ([$nested, $half, $whole] as $turn) {
            expect($turn['result']['query']['all'])->toBe($fiveOne)
                // Without plain.pdf, which says "לביטוח הלאומי": as a name written as is, it was counted (266 on 404).
                ->and($turn['result'])->toMatchArray(['count' => 2])
                ->and($turn['result']['document_ids'])->toEqualCanonicalizing(idsOf(['both.pdf', 'name.pdf']));
        }
        expect($nested['repaired'])->toBeNull()
            ->and($half['repaired'])->not->toBeNull()
            ->and($whole['repaired'])->toBeNull();
    });

    it('reads DEMO-CHK written as one condition with its "not" inside it as both halves, with nothing to repair', function () {
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('פקס') + ['not' => StudioFakes::phrase('וואטסאפ')]]])]);

        $turn = send('אילו טפסים מזכירים פקס ולא וואטסאפ?');
        $fax = StudioQuery::signature(\App\Service\Studio\StudioChecks::queryFor('contains_but_not', ['phrase' => 'פקס', 'morphology' => 'he_prefixes', 'without' => 'וואטסאפ', 'without_morphology' => 'he_prefixes']));

        expect(StudioQuery::signature(\App\Service\Studio\StudioDsl::toQuery($turn['result']['query'])))->toBe($fax)
            ->and($turn['result'])->toMatchArray(['count' => 1, 'document_ids' => idsOf(['fax.pdf'])])
            ->and(StudioChatMessage::find($turn['id'])->trace)->not->toHaveKey('repaired');
    });

    it('leaves a question that asks nothing to be mentioned as understood, and a quoted wording that holds "לא"', function () {
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [notPhrase('וואטסאפ')]])]);
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('לא רלוונטי', 'none') + ['not' => null]]])]);

        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('אישור רפואי') + ['not' => null]]])]);
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('צילום תעודת זהות בלי ספח', 'none') + ['not' => null]]])]);

        $without = send('אילו טפסים לא מזכירים וואטסאפ?');
        $quoted = send('אילו טפסים מזכירים "לא רלוונטי"?');
        // A "לא" inside the words, and a wording the model kept whole.
        $inside = send('אילו טפסים מבקשים אישור רפואי לא יותר מחודש?');
        $whole = send('אילו טפסים מבקשים צילום תעודת זהות בלי ספח?');

        expect($without['result'])->toMatchArray(['count' => 3])
            ->and($without['result']['document_ids'])->toEqualCanonicalizing(idsOf(['fax.pdf', 'name.pdf', 'plain.pdf']))
            ->and($quoted['result']['query']['all'])->toBe([['phrase' => 'לא רלוונטי', 'morphology' => 'none', 'digits_flexible' => false]])
            ->and(array_column($inside['result']['query']['all'], 'phrase'))->toBe(['אישור רפואי'])
            ->and(array_column($whole['result']['query']['all'], 'phrase'))->toBe(['צילום תעודת זהות בלי ספח']);
        foreach ([$without, $quoted, $inside, $whole] as $turn) {
            expect(StudioChatMessage::find($turn['id'])->trace)->not->toHaveKey('repaired');
        }
    });

    it('counts each wording, and the forms that mix them', function () {
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['variants_of' => ['מספר זהות', "מס' זהות", 'ת.ז.']])]);

        $result = send('באילו ניסוחים מופיע מספר זהות?')['result'];
        $variants = collect($result['variants'])->keyBy('phrase');

        expect($variants['מספר זהות']['documents'])->toBe(2)
            ->and($variants["מס' זהות"]['documents'])->toBe(1)
            ->and($variants['ת.ז.']['documents'])->toBe(0)
            ->and($result['docs_with_2plus'])->toBe(['count' => 1, 'document_ids' => idsOf(['name.pdf'])])
            ->and($result['answer_he'])->toContain('טופס אחד משתמש ביותר מניסוח אחד')
            ->and($result['check'])->toBeNull();
    });

    it('answers how many forms the library holds', function () {
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['doc_type' => ['pdf', 'docx', 'doc']])]);

        $answer = send('כמה טפסים יש בספרייה?')['result'];

        expect($answer['count'])->toBe(4)
            ->and($answer['answer_he'])->toBe('בספרייה יש 4 טפסים.')
            ->and($answer['interpretation_he'])->toBe('כל הטפסים בספרייה');
    });

    it('names the oldest form and the ones updated last by the version date they print, never asking which year', function () {
        foreach (['fax.pdf' => '100', 'both.pdf' => '200', 'name.pdf' => '300', 'plain.pdf' => null] as $name => $code) {
            StudioDocument::query()->whereKey($this->ids[$name])->update(['form_code' => $code]);
        }
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl() + ['sort' => ['order' => 'oldest', 'limit' => 1], 'group_by' => null]]);

        $turn = send('מה הטופס הכי ישן?');
        $oldest = $turn['result'];
        // Every number the answer says is stored with it, for the eval's judge.
        expect(StudioChatMessage::find($turn['id'])->payload)->toMatchArray(['tied' => 1, 'undated' => 1]);

        expect($oldest)->toMatchArray(['kind' => 'question', 'count' => 1, 'total' => 4, 'document_ids' => idsOf(['name.pdf']), 'check' => null])
            ->and($oldest['answer_he'])->toBe('הטופס הישן ביותר לפי תאריך הגרסה המודפס בו הוא טופס 300 (12.2015). בטופס אחד לא מודפס תאריך גרסה, והוא לא נכלל.')
            ->and($oldest['interpretation_he'])->toBe('הטפסים הישנים ביותר לפי תאריך הגרסה המודפס')
            ->and($oldest['documents'][0])->toMatchArray(['id' => $this->ids['name.pdf'], 'version_label' => '12.2015'])
            ->and($oldest['documents'][0]['snippets'][0])->toBe(['text' => 'תאריך הגרסה המודפס: 12.2015', 'highlights' => [[20, 27]]]);

        // THEIR02: "updated last" is the newest printed dates, five unless told.
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl() + ['sort' => ['order' => 'newest', 'limit' => null], 'group_by' => null]]);

        $newest = send('אילו טפסים עודכנו לאחרונה?')['result'];

        expect($newest['document_ids'])->toBe(idsOf(['both.pdf', 'fax.pdf', 'name.pdf']))
            ->and($newest['answer_he'])->toBe('3 הטפסים עם תאריך הגרסה המודפס החדש ביותר: טופס 200 (01.2026), טופס 100 (04.2019) וטופס 300 (12.2015). בטופס אחד לא מודפס תאריך גרסה, והוא לא נכלל.');

        // "The oldest" printed on two forms is both of them, the date said once.
        StudioDocument::query()->whereKey($this->ids['both.pdf'])->update(['version_label' => '12.2015']);
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['folders' => ['כללי', 'מעסיקים']]) + ['sort' => ['order' => 'oldest', 'limit' => 1], 'group_by' => null]]);

        $tied = send('מה הטופס הכי ישן בכללי ובמעסיקים?')['result'];

        expect($tied['document_ids'])->toBe(idsOf(['both.pdf', 'name.pdf']))
            ->and($tied['answer_he'])->toBe('תאריך הגרסה הישן ביותר הוא 12.2015, והוא מודפס ב-2 טפסים: טופס 200 וטופס 300 (בתיקיות "כללי", "מעסיקים"). בטופס אחד לא מודפס תאריך גרסה, והוא לא נכלל.');

        // One form by its number: the date it prints, and any other its copies print.
        StudioDocument::query()->whereKey($this->ids['both.pdf'])->update(['form_code' => '100', 'version_label' => '01.2026']);
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['form_codes' => ['100']]) + ['sort' => ['order' => 'newest', 'limit' => 1], 'group_by' => null]]);

        $form = send('מתי עודכן טופס 100?')['result'];

        expect($form['answer_he'])->toBe('תאריך הגרסה המודפס בטופס 100 הוא 01.2026 (בעותק אחר שלו מודפס 04.2019).')
            ->and($form['document_ids'])->toBe(idsOf(['both.pdf', 'fax.pdf']));
    });

    it('counts the forms in each folder, most first, each folder with its forms', function () {
        StudioDocument::query()->whereKey($this->ids['plain.pdf'])->update(['folder' => 'BTL/אבטלה']);
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl() + ['sort' => null, 'group_by' => 'folder']]);

        $answer = send('כמה טפסים יש בכל תיקייה?')['result'];

        expect($answer)->toMatchArray(['kind' => 'question', 'count' => 4, 'total' => 4, 'check' => null])
            ->and($answer['answer_he'])->toBe('4 טפסים ב-3 תיקיות: כללי 2 · אבטלה 1 · מעסיקים 1.')
            ->and($answer['interpretation_he'])->toBe('מספר הטפסים בכל תיקייה')
            ->and($answer['groups'][0])->toBe(['folder' => 'כללי', 'label_he' => 'כללי', 'count' => 2, 'document_ids' => idsOf(['fax.pdf', 'both.pdf'])])
            ->and($answer['groups'][1])->toMatchArray(['folder' => 'BTL/אבטלה', 'label_he' => 'אבטלה', 'document_ids' => idsOf(['plain.pdf'])]);
    });

    it('re-runs an edited reading without the model', function () {
        $calls = count($this->calls);
        $response = $this->postJson(route('studio.query', $this->workspace), ['query' => StudioFakes::dsl(
            ['all' => [StudioFakes::phrase('02-6709000', 'none', true) + ['not' => null]]],
            ['folders' => ['כללי']],
        )])->assertOk();

        expect($response->json())->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and($response->json('document_ids'))->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf']))
            ->and($response->json('answer_he'))->toBe('2 מתוך 4 טפסים מזכירים "02-6709000" (בתיקייה "כללי").')
            ->and(count($this->calls))->toBe($calls);

        $this->postJson(route('studio.query', $this->workspace), ['query' => ['all' => [['phrase' => 'פקס|פאקס']]]])->assertStatus(422);
    });

    it('sends an answer that does not validate back, then asks instead of guessing', function () {
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['folders' => ['אין כזו']])]);
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['has_old_logo' => true])]);

        $turn = send('אילו טפסים עם הלוגו הישן?');
        expect($turn['result']['count'])->toBe(2)
            ->and($this->calls[1]->userText())->toContain('there is no folder "אין כזו"');

        $this->understood = array_fill(0, 3, StudioFakes::understood('question', ['query' => StudioFakes::dsl()]));
        expect(send('?')['result'])->toMatchArray(['kind' => 'clarify', 'question_he' => trans('studio.chat.not_understood', [], 'he')]);
    });
});

describe('clarify and unsupported', function () {
    it('says what the studio does at once, without the model, with the request bar\'s examples: the generic set, or the workspace\'s own', function () {
        $turn = send('מה אתה יודע לעשות?');

        expect($turn['status'])->toBe('done')
            ->and($turn['result']['kind'])->toBe('clarify')
            ->and($turn['result']['question_he'])->toBe(trans('studio.chat.capabilities', [], 'he'))
            ->and(array_column($turn['result']['options'], 'label_he'))->toBe(trans('studio.profile.examples', [], 'he'))
            ->and($turn['result']['options'][2]['patch'])->toBe(['message' => 'אילו טפסים עודכנו לאחרונה?'])
            ->and(count($this->calls))->toBe(0);

        StudioFakes::btlProfile($this->workspace);
        expect(array_column(send('מה אתה יודע לעשות?')['result']['options'], 'label_he'))
            ->toBe(json_decode((string) file_get_contents(resource_path('studio/profiles/btl.json')), true)['examples']);

        $capabilities = (new ReflectionClassConstant(\App\Service\Studio\StudioChat::class, 'CAPABILITIES'))->getValue();
        foreach (['מה את יודעת לעשות', 'היי, במה אתה יכול לעזור לי?', 'מה אפשר לעשות כאן?', 'עזרה', 'What can you do?'] as $message) {
            expect(preg_match($capabilities, $message))->toBe(1, $message);
        }
        foreach (['מה אתה יודע לעשות עם טופס 972?', 'מה אפשר לעשות עם הפקס בטפסים?', 'עזרה בהחלפת הלוגו'] as $message) {
            expect(preg_match($capabilities, $message))->toBe(0, $message);
        }
    });
    it('says filling a form in for someone is not what the studio does, the same way every time, with the Word file', function () {
        foreach (['תמלא לי את הטופס עבור ישראל ישראלי', 'מלאו את טופס 972 בשם יוסי כהן', 'אפשר למלא לי את טופס בל/972?'] as $request) {
            $result = send($request)['result'];

            expect($result)->toMatchArray(['kind' => 'unsupported', 'reason' => 'other', 'message_he' => trans('studio.chat.fill_unsupported', [], 'he')])
                ->and($result['alternatives'][0])->toBe(['kind' => 'download_docx', 'label_he' => 'הורדת הטופס כקובץ Word למילוי ידני', 'message' => null]);
        }

        // A form named: what it asks to fill in, as a question about it.
        expect(send('מלאו את טופס 972 בשם יוסי כהן')['result']['alternatives'][1])
            ->toBe(['kind' => 'message', 'label_he' => 'מה צריך למלא בטופס 972?', 'message' => 'מה צריך למלא בטופס 972?'])
            ->and(count($this->calls))->toBe(0);

        $fill = (new ReflectionClassConstant(\App\Service\Studio\StudioChat::class, 'FILL_REQUEST'))->getValue();
        foreach (['מה צריך למלא בטופס 972?', 'אילו טפסים צריך למלא עבור ילד נכה?', 'מי ממלא את הטופס?', 'תמלאו את השורה החסרה בכל הטפסים'] as $message) {
            expect(preg_match($fill, $message))->toBe(0, $message);
        }
    });

    it('offers the note that a form is meant for women and men alike, counted, and adds it only where there is none', function () {
        \App\Models\Studio\StudioDocumentVersion::query()->whereKey(StudioDocument::find($this->ids['name.pdf'])->current_version_id)
            ->update(['text_excerpt' => 'בקשה. הטופס מנוסח בלשון זכר אך מתייחס לנשים ולגברים כאחד.']);
        // THEIR18: the model asked which wording, with nothing to choose from.
        $this->understood[] = StudioFakes::understood('clarify', ['clarify' => ['question_he' => 'איזה נוסח תרצה להחליף?', 'options' => []]]);

        $turn = send('תעשה שכל הטפסים יפנו גם לנשים');
        $note = trans('studio.chat.gender_note_text', [], 'he');

        expect($turn['result']['kind'])->toBe('clarify')
            ->and($turn['result']['question_he'])->toStartWith('ב-3 מתוך 4 טפסים אין הערה שהם מיועדים לנשים ולגברים כאחד')
            ->and($turn['result']['options'][0])->toMatchArray([
                'label_he' => 'להוסיף את ההערה ל-3 הטפסים שאין בהם',
                'patch' => ['message' => "הוסיפו בתחתית הטפסים את השורה \"{$note}\""],
                'count' => 3,
            ])
            ->and($turn['result']['options'][0]['document_ids'])->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf', 'plain.pdf']))
            ->and($turn['result']['options'][1])->toMatchArray(['label_he' => 'הטופס שכבר יש בו הערה', 'count' => 1, 'document_ids' => idsOf(['name.pdf'])]);

        $this->understood[] = StudioFakes::understood('change', ['ops' => [['op' => 'insert_text', 'find' => [], 'new_text' => $note, 'scope' => null]]]);
        $run = StudioRun::find(send($turn['result']['options'][0]['patch']['message'])['result']['run']['id']);

        expect($run->plan['rules'][0])->toMatchArray(['type' => 'insert_text', 'text' => $note, 'skip_if_present' => 'בלשון זכר']);
    });

    it('offers the phone numbers the forms print, each with its count and forms', function () {
        $this->understood[] = StudioFakes::understood('clarify', [
            'search' => [['kind' => 'phone_numbers', 'phrase' => null, 'morphology' => null, 'digits_flexible' => null]],
            'clarify' => ['question_he' => 'איזה מספר לעדכן, ולאיזה מספר?', 'options' => []],
        ]);

        $result = send('תעדכנו את הטלפון')['result'];
        $first = $result['options'][0];

        expect($result['kind'])->toBe('clarify')
            ->and($first)->toMatchArray(['label_he' => '02-6709000 (2 טפסים)', 'count' => 2, 'patch' => ['message' => 'תעדכנו את הטלפון 02-6709000']])
            ->and($first['document_ids'])->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf']));
    });

    it('offers the web addresses the forms print, each with its count, never an email domain', function () {
        foreach (['fax.pdf' => "פרטים באתר www.btl.gov.il.\nדוא\"ל: info@btl.gov.il", 'both.pdf' => 'באתר https://www.btl.gov.il/ או בטלפון', 'name.pdf' => 'מידע נוסף: btl.gov.il/benefits'] as $name => $text) {
            // A fixture's text, set under the versions' immutability, which guards the app.
            \App\Models\Studio\StudioDocumentVersion::query()->whereKey(StudioDocument::find($this->ids[$name])->current_version_id)->update(['text_excerpt' => $text]);
        }
        $this->understood[] = StudioFakes::understood('clarify', [
            'search' => [['kind' => 'web_addresses', 'phrase' => null, 'morphology' => null, 'digits_flexible' => null]],
            'clarify' => ['question_he' => 'איזו כתובת אתר לעדכן, ולאיזו כתובת?', 'options' => []],
        ]);

        $turn = send('תעדכן את כתובת האתר');

        expect($turn['result']['kind'])->toBe('clarify')
            ->and(array_column($turn['result']['options'], 'label_he'))->toBe(['www.btl.gov.il (2 טפסים)', 'btl.gov.il/benefits (טופס אחד)'])
            ->and($turn['result']['options'][0]['patch'])->toBe(['message' => 'תעדכן את כתובת האתר www.btl.gov.il'])
            ->and($turn['result']['options'][0]['document_ids'])->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf']))
            ->and(collect($turn['steps'])->firstWhere('key', 'search:web')['label_he'])->toBe('בחיפוש ב-4 טפסים נמצאו 2 כתובות אתרים');
    });

    it('says yes to "can form 972 be an online form?", with a button that imports it, and leaves other create_form answers alone', function () {
        StudioDocument::query()->whereKeyNot($this->ids['name.pdf'])->update(['form_code' => '100']);
        $this->understood[] = StudioFakes::understood('unsupported', ['forms' => [], 'unsupported' => [
            'reason' => 'create_form', 'message_he' => 'לא ניתן להפוך את טופס 972 לטופס מקוון באופן אוטומטי.', 'parts' => [],
            'alternatives' => [['kind' => 'mark_manual', 'label_he' => 'סימון לטיפול ידני', 'message' => null]],
        ]]);

        $result = send('אפשר להפוך את טופס 972 לטופס מקוון?')['result'];

        expect($result)->toMatchArray(['kind' => 'unsupported', 'reason' => 'create_form'])
            ->and($result['message_he'])->toBe('כן. אפשר לייבא את טופס 972 ל-Formy כטופס מקוון: הוא נקרא ונבנה כטיוטה, שאפשר לערוך ולפרסם.')
            ->and($result['alternatives'])->toBe([[
                'kind' => 'import_form', 'label_he' => 'ייבוא טופס 972 כטופס מקוון', 'message' => null, 'document_ids' => idsOf(['name.pdf']),
            ]]);

        // The selection, when no form is named.
        $this->understood[] = StudioFakes::understood('unsupported', ['unsupported' => ['reason' => 'create_form', 'message_he' => 'לא.', 'parts' => [], 'alternatives' => []]]);
        $selected = send('תהפכו את אלה לטפסים מקוונים', ['scope' => ['document_ids' => idsOf(['fax.pdf', 'both.pdf'])]])['result'];

        expect($selected['message_he'])->toStartWith('כן. אפשר לייבא את 2 הטפסים שנבחרו')
            ->and($selected['alternatives'][0])->toMatchArray(['kind' => 'import_form', 'label_he' => 'ייבוא 2 הטפסים שנבחרו כטפסים מקוונים'])
            ->and($selected['alternatives'][0]['document_ids'])->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf']));

        // A field added to a printed form is not an online form.
        $this->understood[] = StudioFakes::understood('unsupported', ['unsupported' => ['reason' => 'create_form', 'message_he' => 'אי אפשר להוסיף שדות לטפסים.', 'parts' => [], 'alternatives' => []]]);
        expect(send('תוסיפו שדה למספר טלפון נייד')['result']['message_he'])->toBe('אי אפשר להוסיף שדות לטפסים.');
    });

    it('says plainly what it cannot do, with the closest alternative', function () {
        $this->understood[] = StudioFakes::understood('unsupported', ['unsupported' => [
            'reason' => 'translation', 'message_he' => 'אי אפשר לתרגם טפסים אוטומטית.',
            'parts' => [['text_he' => 'תרגום לאנגלית', 'reason_he' => 'הסטודיו לא מתרגם']],
            'alternatives' => [['kind' => 'download_docx', 'label_he' => 'הורדה כ-Word', 'message' => 'x'], ['kind' => 'teleport', 'label_he' => 'x', 'message' => null]],
        ]]);

        expect(send('תתרגמו את הטפסים לאנגלית')['result'])->toMatchArray([
            'kind' => 'unsupported', 'reason' => 'translation', 'message_he' => 'אי אפשר לתרגם טפסים אוטומטית.',
            // The download's label is the studio's own, whatever the model wrote.
            'alternatives' => [['kind' => 'download_docx', 'label_he' => 'הורדה כ-Word לעריכה ידנית', 'message' => null]],
        ]);
    });

    it('compares the same wordings of a known field however the model listed them, so its numbers never move', function () {
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['variants_of' => ['מספר זהות', "מס' זהות", 'ת.ז.', 'תעודת זהות', 'מספר תעודת זהות']])]);
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['variants_of' => ["מס׳ תעודת זהות", 'ת.ז', 'מספר זהות', 'מספר הזהות', "מס' זהות", 'תעודת זהות']])]);

        $first = send('באילו ניסוחים מופיע "מספר זהות"?')['result'];
        $second = send('באילו ניסוחים מופיע "מספר זהות"?')['result'];

        expect(array_column($first['variants'], 'phrase'))->toBe(\App\Service\Studio\StudioWordings::FAMILIES['id_number'])
            ->and($second['variants'])->toBe($first['variants'])
            ->and($second['docs_with_2plus'])->toBe($first['docs_with_2plus'])
            ->and($first['docs_with_2plus']['count'])->toBe(1);
    });

    it('turns a failed model call into a turn that says so', function () {
        $this->calls = StudioFakes::llm(fn () => throw new RuntimeException('down'));

        expect(send('אילו טפסים מזכירים פקס?'))->toMatchArray(['status' => 'failed', 'error_he' => trans('studio.chat.unavailable', [], 'he'), 'result' => null]);
    });

    it('searches a question\'s own words when understanding it ran into its ceiling, and says so; a change is asked again', function () {
        $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => throw InvalidStructuredResponseException::incomplete('length', $call->maxTokensAsked, $call->maxTokensAsked));

        $turn = send('אילו טפסים מבקשים בפקס?');
        $trace = StudioChatMessage::find($turn['id'])->trace;

        // A ceiling sized for an understanding: a runaway stops in seconds, not after 90.
        expect($turn['status'])->toBe('done')
            ->and($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and($turn['result']['answer_he'])->toStartWith('חיפשנו את המילים כפי שנכתבו: ')
            // Every way forms say "by fax", as an understood question asks for them.
            ->and(array_column($turn['result']['query']['any'], 'phrase'))->toBe(array_keys(\App\Service\Studio\StudioWordings::BY_FAX))
            ->and($trace['fallback'])->toBe('literal')
            ->and($trace['calls'][0])->toMatchArray(['call' => 'understand', 'max_tokens' => 6_000, 'output_tokens' => 6_000]);

        expect(send('החליפו את הפקס בוואטסאפ'))->toMatchArray(['status' => 'done'])
            ->and(send('החליפו את הפקס בוואטסאפ')['result'])->toMatchArray(['kind' => 'clarify', 'question_he' => trans('studio.chat.cut_off_rephrase', [], 'he')]);

        // DEMO2: never the whole phrase no form prints - a word of a known field as written ...
        $demo2 = send('אילו טפסים עדיין מציעים לשלוח בפקס?')['result'];
        expect(array_column($demo2['query']['any'], 'phrase'))->toBe(array_keys(\App\Service\Studio\StudioWordings::BY_FAX))
            ->and($demo2['count'])->toBe(2)
            ->and($demo2['answer_he'])->toStartWith('חיפשנו את "בפקס" מתוך הבקשה: ');

        // ... else the longest run of its words some form prints.
        $run = send('אילו טפסים מבקשים החזר הוצאות נסיעה לטיפול?')['result'];
        expect($run['query']['all'][0]['phrase'])->toBe('החזר הוצאות נסיעה')
            ->and($run['document_ids'])->toBe(idsOf(['plain.pdf']));

        // Q4: a question about how a known field is worded compares its wordings, quoted or not.
        foreach (['באילו ניסוחים מופיע "מספר זהות" בטפסים?', 'באילו ניסוחים מופיע מספר זהות בטפסים?'] as $request) {
            $wordings = send($request)['result'];
            expect($wordings['kind'])->toBe('question')
                ->and($wordings['query']['variants_of'])->toBe(\App\Service\Studio\StudioWordings::family(['מספר זהות']))
                ->and(collect($wordings['variants'])->firstWhere('phrase', 'מספר זהות')['documents'])->toBe(2)
                ->and($wordings['docs_with_2plus']['count'])->toBe(1)
                ->and($wordings['answer_he'])->toStartWith('השווינו את הניסוחים המוכרים של "מספר זהות": ');
        }
    });

    it('searches a question\'s own words for what forms mention and what they do not, when both tries stalled (EX2)', function () {
        $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => throw new RuntimeException('cURL error 28: Operation timed out after 18001 milliseconds'));
        $mentions = fn (array $result) => collect($result['query']['all'])->map(fn (array $condition) => isset($condition['not']['phrase']) ? '-' . $condition['not']['phrase'] : $condition['phrase'])->all();

        // fax.pdf mentions fax alone; both.pdf fax and WhatsApp.
        $ex2 = send('אילו טפסים מזכירים פקס ולא וואטסאפ?')['result'];
        // The very query the studio's own fax check counted: 168 on 404 (studio:stats, October 15).
        $fax = StudioQuery::signature(\App\Service\Studio\StudioChecks::queryFor('contains_but_not', ['phrase' => 'פקס', 'morphology' => 'he_prefixes', 'without' => 'וואטסאפ', 'without_morphology' => 'he_prefixes']));
        expect(StudioQuery::signature(\App\Service\Studio\StudioDsl::toQuery($ex2['query'])))->toBe($fax)
            ->and($ex2)->toMatchArray(['kind' => 'question', 'count' => 1])
            ->and($ex2['document_ids'])->toBe(idsOf(['fax.pdf']))
            ->and($mentions($ex2))->toBe(['פקס', '-וואטסאפ'])
            // Out of time, said as that.
            ->and($ex2['answer_he'])->toStartWith('לא הספקנו להבין את השאלה עד הסוף, ולכן חיפשנו את המילים כפי שנכתבו: ');

        // Quoted, or "בלי", the same; and "does not mention" alone.
        expect($mentions(send('אילו טפסים מזכירים "פקס" בלי "וואטסאפ"?')['result']))->toBe(['פקס', '-וואטסאפ']);
        $without = send('אילו טפסים לא מזכירים פקס?')['result'];
        expect($mentions($without))->toBe(['-פקס'])
            ->and($without['document_ids'])->toEqualCanonicalizing(idsOf(['name.pdf', 'plain.pdf']));

        // A quoted wording that holds "לא" is one wording, as before.
        expect($mentions(send('אילו טפסים מזכירים "לא רלוונטי"?')['result']))->toBe(['לא רלוונטי']);
    });

    it('ends understanding within one stalled call\'s waits: asked again with what is left, and not at all when too little is', function () {
        // The plain waits, as on PHP 8.3 (production), where a queued turn runs in a destructor and is never hedged.
        config(['studio.chat.hedge_enabled' => false]);
        // Each answer takes 17 s and does not validate (a question with no query).
        $this->freezeTime();
        $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) {
            $this->travel(17)->seconds();

            return StudioFakes::understood('question', ['query' => null]);
        });

        $turn = send('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $cap = fn (int $index) => (new ReflectionProperty(\App\Service\OpenAi\GptCompleter::class, 'maximumRequestTimeout'))->getValue($this->calls[$index]);
        $trace = StudioChatMessage::find($turn['id'])->trace;

        // 18 s, then the 17 s left of 34; at 34 s no third try: its own words are searched.
        expect($this->calls)->toHaveCount(2)
            ->and([$cap(0), $cap(1)])->toBe([18, 17])
            ->and($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and($trace['fallback'])->toBe('literal')
            ->and(array_column($trace['validation'], 'errors'))->toContain('no time left to ask again');
    });

    it('waits for an understanding 18 s, then 15 s on a fresh connection, then searches the question\'s own words', function () {
        // The plain waits, as on PHP 8.3 (production), where a queued turn runs in a destructor and is never hedged.
        config(['studio.chat.hedge_enabled' => false]);
        \Illuminate\Support\Facades\Log::spy();
        $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => throw new RuntimeException('cURL error 28: Operation timed out after 18001 milliseconds'));

        $turn = send('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $cap = fn (int $index) => (new ReflectionProperty(\App\Service\OpenAi\GptCompleter::class, 'maximumRequestTimeout'))->getValue($this->calls[$index]);
        $trace = StudioChatMessage::find($turn['id'])->trace;

        expect($turn['status'])->toBe('done')
            ->and($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and([$cap(0), $cap(1)])->toBe([18, 15])
            ->and($this->calls[0])->not->toBe($this->calls[1])
            ->and(array_column($trace['calls'], 'attempt'))->toBe([1, 2])
            ->and($trace['fallback'])->toBe('literal')
            // One turn, one answer.
            ->and(StudioChatMessage::query()->where('role', 'assistant')->count())->toBe(1);
        \Illuminate\Support\Facades\Log::shouldHaveReceived('warning')->with('Studio model call stalled', \Mockery::on(fn (array $context) => $context['call'] === 'understand' && $context['attempt'] === 1 && $context['retry'] === true && $context['timeout_s'] === 18))->once();
        \Illuminate\Support\Facades\Log::shouldHaveReceived('warning')->with('Studio model call stalled', \Mockery::on(fn (array $context) => $context['attempt'] === 2 && $context['retry'] === false))->once();
    });

    it('says a call that stalled and then failed some other way as a stall, never as the service being down', function () {
        $calls = [
            new RuntimeException('cURL error 28: Operation timed out after 18001 milliseconds'),
            new RuntimeException('OpenAI is down'),
        ];
        $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) use (&$calls) {
            throw array_shift($calls);
        });

        $turn = send('אילו טפסים עדיין מציעים לשלוח בפקס?');

        expect($turn['status'])->toBe('done')
            ->and($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and($turn['result']['answer_he'])->toStartWith('לא הספקנו להבין את השאלה עד הסוף, ולכן ');
    });

    it('asks a stalled understanding once more, quietly, once switched on, and answers as the model understood it, a follow-up too (SAME12, EX3b)', function () {
        \App\Service\Studio\StudioChat::switchStallRetry(true, 'test');
        $fax = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['any' => [StudioFakes::phrase('בפקס'), StudioFakes::phrase('באמצעות פקס')]])]);
        $stalls = 2;
        $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) use (&$stalls, $fax) {
            if ($stalls-- > 0) {
                throw new RuntimeException('cURL error 28: Operation timed out after 18001 milliseconds');
            }

            return $fax;
        });

        $turn = send('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $cap = fn (int $index) => (new ReflectionProperty(\App\Service\OpenAi\GptCompleter::class, 'maximumRequestTimeout'))->getValue($this->calls[$index]);
        $trace = StudioChatMessage::find($turn['id'])->trace;

        // 18 s, 15 s, then once more for 15 s: the model's own answer, not its words searched.
        expect($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and($turn['result']['answer_he'])->not->toStartWith('לא הספקנו')
            ->and($trace)->not->toHaveKey('fallback')
            ->and($trace['stall_retry']['answered'])->toBeTrue()
            ->and(array_column($trace['calls'], 'call'))->toBe(['understand', 'understand', 'understand_retry'])
            ->and([$cap(0), $cap(1), $cap(2)])->toBe([18, 15, 15]);

        // A follow-up the model stalled on is answered too, never «send it again».
        config(['studio.chat.understanding_cache' => false]);
        $stalls = 2;
        $next = send('אילו טפסים עדיין מציעים לשלוח בפקס?', ['conversation_id' => $turn['conversation_id']]);
        expect($next['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and(StudioChatMessage::find($next['id'])->trace)->not->toHaveKey('fallback')
            ->and(StudioChatMessage::find($next['id'])->trace['stall_retry']['answered'])->toBeTrue();
    });

    it('goes to a stall\'s fallback as before when the once more fails too, however it fails, and never asks it until switched on', function () {
        \Illuminate\Support\Facades\Log::spy();
        $calls = [
            new RuntimeException('cURL error 28: Operation timed out after 18001 milliseconds'),
            new RuntimeException('cURL error 28: Operation timed out after 15001 milliseconds'),
        ];
        $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) use (&$calls) {
            throw array_shift($calls) ?? new RuntimeException('OpenAI is down');
        });

        // Off, as it ships: two tries, then the question's own words.
        $off = send('אילו טפסים עדיין מציעים לשלוח בפקס?');
        expect($this->calls)->toHaveCount(2)
            ->and(StudioChatMessage::find($off['id'])->trace)->not->toHaveKey('stall_retry')
            ->and(StudioChatMessage::find($off['id'])->trace['fallback'])->toBe('literal');

        // On: once more, down this time - still the stall it was.
        \App\Service\Studio\StudioChat::switchStallRetry(true, 'test');
        config(['studio.chat.understanding_cache' => false]);
        $calls = [
            new RuntimeException('cURL error 28: Operation timed out after 18001 milliseconds'),
            new RuntimeException('cURL error 28: Operation timed out after 15001 milliseconds'),
        ];
        $on = send('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $trace = StudioChatMessage::find($on['id'])->trace;
        expect($on['status'])->toBe('done')
            ->and($on['result']['answer_he'])->toStartWith('לא הספקנו להבין את השאלה עד הסוף, ולכן ')
            ->and($trace)->toMatchArray(['fallback' => 'literal', 'fallback_cause' => 'stalled'])
            ->and($trace['stall_retry']['answered'])->toBeFalse()
            ->and($this->calls)->toHaveCount(5);
        \Illuminate\Support\Facades\Log::shouldHaveReceived('info')->with('Studio understanding asked once more after a stall', \Mockery::on(fn (array $context) => $context['answered'] === false))->once();
    });

    it('switches the once more on and off without a deploy, and says which', function () {
        \Illuminate\Support\Facades\Artisan::call('studio:stall-retry', ['--status' => true]);
        expect(\Illuminate\Support\Facades\Artisan::output())->toContain('switch: off (never switched: off)')
            ->and(\App\Service\Studio\StudioChat::stallRetryOn())->toBeFalse();

        \Illuminate\Support\Facades\Artisan::call('studio:stall-retry', ['--on' => true]);
        expect(\App\Service\Studio\StudioChat::stallRetryOn())->toBeTrue()
            ->and(\Illuminate\Support\Facades\Artisan::output())->toContain('asked once more for up to 15 s');

        \Illuminate\Support\Facades\Artisan::call('studio:stall-retry', ['--off' => true]);
        expect(\App\Service\Studio\StudioChat::stallRetryOn())->toBeFalse()
            ->and(\Illuminate\Support\Facades\Artisan::call('studio:stall-retry', ['--on' => true, '--off' => true]))->toBe(1);
    });

    it('offers a follow-up the model never understood again as it was, never searching its words alone (M3)', function () {
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('פקס') + ['not' => null]]])]);
        $first = send('כמה טפסים מזכירים פקס?');
        $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => throw new RuntimeException('cURL error 28: Operation timed out'));

        $turn = send('בלי הטפסים בערבית', ['conversation_id' => $first['conversation_id']]);
        $trace = StudioChatMessage::find($turn['id'])->trace;

        expect($turn['result'])->toMatchArray(['kind' => 'clarify', 'question_he' => 'לא הספקנו להבין את הבקשה הפעם. אפשר לשלוח אותה שוב כמו שהיא.'])
            ->and($turn['result']['options'][0])->toMatchArray(['label_he' => 'ניסיון נוסף', 'patch' => ['message' => 'בלי הטפסים בערבית']])
            ->and($trace)->toMatchArray(['fallback' => 'retry', 'fallback_cause' => 'stalled']);
    });

    it('offers a plan the model never answered again as it was; a plan cut off at its ceiling still asks for less', function () {
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('בדואר, בפקס או', 'none')],
            'ops' => [['op' => 'replace_text', 'find' => ['בדואר, בפקס או'], 'new_text' => 'בדואר או', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => StudioFakes::isCompileChange($call)
            ? throw new RuntimeException('cURL error 28: Operation timed out after 30001 milliseconds')
            : array_shift($this->understood));

        $turn = send('במקום "בדואר, בפקס או" כתבו "בדואר או"');

        expect($turn['status'])->toBe('done')
            ->and($turn['result'])->toMatchArray(['kind' => 'clarify', 'question_he' => 'לא הספקנו לבנות את המתווה הפעם. אפשר לשלוח את הבקשה שוב כמו שהיא.'])
            ->and($turn['result']['options'][0])->toMatchArray(['label_he' => 'ניסיון נוסף', 'patch' => ['message' => 'במקום "בדואר, בפקס או" כתבו "בדואר או"']]);
    });

    it('asks once more when the connection stalled, and answers as the model understood it (DEMO2)', function () {
        // The plain waits, as on PHP 8.3 (production), where a queued turn runs in a destructor and is never hedged.
        config(['studio.chat.hedge_enabled' => false]);
        $stalls = 1;
        $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) use (&$stalls) {
            if ($stalls-- > 0) {
                throw new RuntimeException('cURL error 28: Operation timed out after 15001 milliseconds');
            }

            return StudioFakes::understood('question', ['query' => StudioFakes::dsl(['any' => [StudioFakes::phrase('בפקס'), StudioFakes::phrase('באמצעות פקס')]])]);
        });

        $turn = send('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $trace = StudioChatMessage::find($turn['id'])->trace;

        expect($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and($turn['result']['answer_he'])->not->toStartWith('חיפשתי')
            ->and($trace)->not->toHaveKey('fallback')
            ->and(array_column($trace['calls'], 'attempt'))->toBe([1, 2])
            ->and($this->calls)->toHaveCount(2)
            ->and($this->calls[0])->not->toBe($this->calls[1]);
    });

    it('gives a plan and an answer about a form the same second try, each with its own waits', function () {
        // The plain waits, as on PHP 8.3 (production), where a queued turn runs in a destructor and is never hedged.
        config(['studio.chat.hedge_enabled' => false]);
        $stalled = ['compile' => 1];
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('בדואר, בפקס או', 'none')],
            'ops' => [['op' => 'replace_text', 'find' => ['בדואר, בפקס או'], 'new_text' => 'בדואר או', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) use (&$stalled) {
            if (StudioFakes::isCompileChange($call)) {
                if ($stalled['compile']-- > 0) {
                    throw new RuntimeException('cURL error 28: Operation timed out after 30001 milliseconds');
                }

                return StudioFakes::compiled([['type' => 'replace_text', 'find_ids' => ['p1'], 'exception_ids' => [], 'new_text' => 'בדואר או', 'scope' => null, 'skip_if_present' => null]]);
            }

            return array_shift($this->understood);
        });

        $turn = send('במקום "בדואר, בפקס או" כתבו "בדואר או"');
        $caps = array_map(fn ($completer) => (new ReflectionProperty(\App\Service\OpenAi\GptCompleter::class, 'maximumRequestTimeout'))->getValue($completer), $this->calls->getArrayCopy());

        expect($turn['result']['kind'])->toBe('change')
            ->and($caps)->toBe([18, 30, 15])
            ->and(config('studio.chat.timeouts.document'))->toBe([25, 15]);
    });

    it('says a plan cut off at its ceiling was cut off, not that the service is down', function () {
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('בדואר, בפקס או', 'none')],
            'ops' => [['op' => 'replace_text', 'find' => ['בדואר, בפקס או'], 'new_text' => 'בדואר או', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => StudioFakes::isCompileChange($call)
            ? throw InvalidStructuredResponseException::incomplete('length', $call->maxTokensAsked, $call->maxTokensAsked)
            : array_shift($this->understood));

        $turn = send('במקום "בדואר, בפקס או" כתבו "בדואר או"');

        // Said as what it is, with what to do - not a failed turn.
        expect($turn['status'])->toBe('done')
            ->and($turn['result'])->toMatchArray(['kind' => 'clarify', 'question_he' => trans('studio.chat.compile_slow', [], 'he')])
            ->and(StudioChatMessage::find($turn['id'])->trace['calls'][1])->toMatchArray(['call' => 'compile', 'max_tokens' => 6_000, 'output_tokens' => 6_000])
            ->and(StudioRun::query()->count())->toBe(0);
    });

    it('takes an item out of the lists by code, however the request is put, with no model call (C3)', function () {
        foreach (['הסירו את האפשרות לשלוח בפקס מהוראות המשלוח', 'תורידו את הפקס מרשימת אפשרויות המשלוח', 'הסירו את "בפקס" מהוראות המשלוח'] as $request) {
            $turn = send($request);
            $run = StudioRun::find($turn['result']['run']['id']);
            $rules = collect($run->plan['rules'])->where('enabled', true);

            expect($turn['result']['kind'])->toBe('change')
                ->and($rules->pluck('type')->unique()->values()->all())->toBe(['replace_text'])
                ->and($rules->pluck('pairs')->flatten(1)->pluck('find')->all())->toContain('בדואר, בפקס או')
                ->and($rules->pluck('pairs')->flatten(1)->pluck('replace')->unique()->values()->all())->toBe(['בדואר או'])
                ->and(StudioChatMessage::find($turn['id'])->trace['understood']['routed'])->toBe('lists');
        }
        expect(count($this->calls))->toBe(0);
    });

    it('rewrites a plan that deletes a list item from every sentence into the lists, when asked out of instructions (C3 live)', function () {
        // Asked out of the sending instructions, in words code does not route itself.
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('בפקס')],
            'ops' => [['op' => 'replace_text', 'find' => ['בתיבת השירות'], 'new_text' => 'בדואר', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        // The broad plan of the pre-release board: the word deleted everywhere.
        $this->compiled[] = StudioFakes::compiled([
            ['type' => 'delete_text', 'find_ids' => ['p1'], 'exception_ids' => [], 'new_text' => null, 'scope' => 'span', 'skip_if_present' => null],
        ]);

        $turn = send('נקו מהוראות המשלוח את הפקס: החליפו "בתיבת השירות" ב"בדואר"');
        $rules = collect(StudioRun::find($turn['result']['run']['id'])->plan['rules'])->where('enabled', true);

        expect($rules->pluck('type')->all())->not->toContain('delete_text')
            ->and($rules->pluck('pairs')->flatten(1)->pluck('find')->all())->toBe(['בדואר, בפקס או'])
            ->and($rules)->toHaveCount(1);
    });

    it('deletes words asked out of the forms from every sentence, each list by its own reading (C10)', function () {
        \Illuminate\Support\Facades\DB::table('studio_document_versions')->where('document_id', $this->ids['fax.pdf'])
            ->update(['text_excerpt' => 'יש למלא ללא מחיקות, בכתב ברור, וחתימה.']);
        \Illuminate\Support\Facades\DB::table('studio_document_versions')->where('document_id', $this->ids['both.pdf'])
            ->update(['text_excerpt' => 'הוראות: ללא מחיקות, בכתב ברור, ובעט.']);
        \Illuminate\Support\Facades\DB::table('studio_document_versions')->where('document_id', $this->ids['plain.pdf'])
            ->update(['text_excerpt' => 'יש למלא את הטופס בכתב ברור.']);
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('בכתב ברור')],
            'ops' => [['op' => 'delete_text', 'find' => ['בכתב ברור'], 'new_text' => null, 'scope' => 'span']],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        $this->compiled[] = StudioFakes::compiled([
            ['type' => 'delete_text', 'find_ids' => ['p1'], 'exception_ids' => [], 'new_text' => null, 'scope' => 'span', 'skip_if_present' => null],
        ]);

        $turn = send('תמחקו את המילים "בכתב ברור"');
        $run = StudioRun::find($turn['result']['run']['id']);
        $rules = collect($run->plan['rules'])->where('enabled', true)->keyBy('type');

        expect($rules->keys()->sort()->values()->all())->toBe(['delete_text', 'replace_text'])
            ->and($rules['delete_text']['find'])->toBe('בכתב ברור')
            ->and($rules['delete_text']['exceptions'])->toBe(['מחיקות, בכתב ברור,'])
            ->and($rules['replace_text']['pairs'][0])->toMatchArray(['find' => 'מחיקות, בכתב ברור,', 'replace' => 'מחיקות,'])
            // Every form that holds it, not only the ones with the list.
            ->and($run->scopedDocumentIds())->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf', 'plain.pdf']))
            ->and(collect($run->plan['unsupported'] ?? [])->pluck('text_he')->all())->not->toContain(trans('studio.chat.elsewhere_title', ['phrase' => 'בכתב ברור'], 'he'));
    });

    it('gives each model call the ceiling that fits what is left of the turn, and starts none it cannot finish', function () {
        config(['studio.chat.budget_seconds' => 160, 'studio.chat.understand_max_tokens' => 8_000]);
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('פקס') + ['not' => null]]])]);

        expect(send('אילו טפסים מזכירים פקס?')['status'])->toBe('done')
            // What the completer can wait for in about 160 seconds: 30 s, then 50 tokens a second.
            ->and($this->calls[0]->maxTokensAsked)->toBe(6_000);

        config(['studio.chat.budget_seconds' => 60]);

        expect(send('אילו טפסים מזכירים פקס?'))->toMatchArray(['status' => 'failed', 'error_he' => trans('studio.chat.slow', [], 'he')])
            ->and($this->calls)->toHaveCount(1);
    });
});

describe('changes', function () {
    it('plans a phone number change by code alone, in every layout, ready to review', function () {
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('02-6709000', 'none', true)],
            'ops' => [['op' => 'replace_text', 'find' => ['02-6709000'], 'new_text' => '*7070', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
        ]);

        $turn = send('החליפו את 02-6709000 ב-*7070');
        $run = StudioRun::find($turn['result']['run']['id']);
        $rule = $run->plan['rules'][0];

        expect(count($this->calls))->toBe(1)
            ->and($turn['result']['kind'])->toBe('change')
            ->and($run->plan_status)->toBe('ready')
            ->and($run->status)->toBe('planned')
            ->and($rule)->toMatchArray(['type' => 'replace_text', 'digits_flexible' => true])
            ->and($rule['pairs'][0])->toMatchArray(['find' => '02-6709000', 'replace' => '*7070', 'counts' => ['occurrences' => 2, 'documents' => 2]])
            ->and($run->plan['summary_he'])->toBe('הבנו: להחליף את "02-6709000" ב"*7070".')
            ->and($run->scope['versions_sha256'])->toHaveLength(64)
            ->and(collect($turn['steps'])->pluck('status')->unique()->all())->toBe(['done'])
            // Only the forms the text is in: a run over the rest would only say "unchanged".
            ->and($run->scopedDocumentIds())->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf']))
            ->and(last($turn['steps'])['label_he'])->toBe('המתווה מוכן, ל-2 טפסים');
    });

    it('plans what it can and lists beside it the part of the request it cannot do', function () {
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('02-6709000', 'none', true)],
            'ops' => [['op' => 'replace_text', 'find' => ['02-6709000'], 'new_text' => '*7070', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
            'unsupported' => ['reason' => 'send', 'message_he' => 'אי אפשר לשלוח קבצים במייל.', 'parts' => [['text_he' => 'שליחת הקבצים ל-a@b.com', 'reason_he' => 'הסטודיו לא שולח קבצים במייל.']],
                'alternatives' => [['kind' => 'download_docx', 'label_he' => 'הורדה כקובצי Word', 'message' => null]]],
        ]);

        $turn = send('החליפו את 02-6709000 ב-*7070 ואז שלחו את הקבצים ל-a@b.com');
        $plan = StudioRun::find($turn['result']['run']['id'])->plan;

        expect($turn['result']['kind'])->toBe('change')
            ->and($plan['unsupported'])->toBe([['text_he' => 'שליחת הקבצים ל-a@b.com', 'reason_he' => 'הסטודיו לא שולח קבצים במייל.', 'alternative_he' => 'הורדה כקובצי Word']])
            ->and($plan['summary_he'])->toEndWith(trans('studio.plan.summary.unsupported_note', [], 'he'));
    });

    it('narrows the change just planned to one folder, with the new text from the message before', function () {
        $phone = [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('02-6709000', 'none', true)],
            'ops' => [['op' => 'replace_text', 'find' => ['02-6709000'], 'new_text' => '*7070', 'scope' => null]],
        ];
        $this->understood[] = StudioFakes::understood('change', $phone + ['scope' => ['target' => 'library', 'query' => null]]);
        $this->understood[] = StudioFakes::understood('change', $phone + ['scope' => ['target' => 'query', 'query' => StudioFakes::dsl([], ['folders' => ['כלל']])]]);

        $first = send('החליפו את 02-6709000 ב-*7070');
        $turn = send('רק בתיקיית כללי', ['conversation_id' => $first['conversation_id']]);
        $run = StudioRun::find($turn['result']['run']['id']);

        // "*7070" is not in "רק בתיקיית כללי": it is the person's, from the message before.
        expect($turn['result']['kind'])->toBe('change')
            ->and($this->calls)->toHaveCount(2)
            ->and($run->plan['rules'][0]['pairs'][0])->toMatchArray(['find' => '02-6709000', 'replace' => '*7070'])
            ->and($run->scopedDocumentIds())->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf']))
            ->and(StudioChatMessage::find($turn['id'])->trace['understood']['scope']['query']['filters']['folders'])->toBe(['כללי']);
    });

    it('compiles a span edit from the forms\' own wordings, citing ids, and re-asks a rule that invents text', function () {
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('בדואר, בפקס או', 'none')],
            'ops' => [['op' => 'replace_text', 'find' => ['בדואר, בפקס או'], 'new_text' => 'בדואר או', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        $this->compiled[] = StudioFakes::compiled([['type' => 'replace_text', 'find_ids' => ['p1'], 'exception_ids' => [], 'new_text' => 'במייל או', 'scope' => null, 'skip_if_present' => null]]);
        $this->compiled[] = StudioFakes::compiled([['type' => 'replace_text', 'find_ids' => ['p1.v1', 'p1.v2'], 'exception_ids' => [], 'new_text' => 'בדואר או', 'scope' => null, 'skip_if_present' => null]]);

        $turn = send('בהוראות המשלוח: במקום "בדואר, בפקס או" כתבו "בדואר או"');
        $pairs = StudioRun::find($turn['result']['run']['id'])->plan['rules'][0]['pairs'];

        expect(collect($pairs)->pluck('find')->all())->toEqualCanonicalizing(['בדואר, בפקס או', 'בדואר ,בפקס או'])
            ->and(collect($pairs)->pluck('replace')->unique()->all())->toBe(['בדואר או'])
            ->and($this->calls[2]->userText())->toContain("is not the person's own text from the request")
            ->and($this->calls[1]->userText())->toContain('<data>');
    });

    it('takes a named item out of the lists it is in, with its comma, as the forms write them', function () {
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('בפקס')],
            'ops' => [['op' => 'delete_text', 'find' => ['בפקס'], 'new_text' => null, 'scope' => 'span']],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        $turn = send('הסירו את "בפקס" מהוראות המשלוח');
        $run = StudioRun::find($turn['result']['run']['id']);
        $rule = $run->plan['rules'][0];

        // Code takes it out of the lists itself, from the readings the table gives: no model call.
        expect($this->calls)->toHaveCount(0)
            ->and($rule['type'])->toBe('replace_text')
            ->and($rule['morphology'])->toBe('none')
            ->and(collect($rule['pairs'])->pluck('find')->all())->toBe(['בדואר, בפקס או'])
            ->and(collect($rule['pairs'])->pluck('replace')->all())->toBe(['בדואר או'])
            ->and($rule['pairs'][0]['counts']['documents'] ?? null)->toBe(2)
            ->and($run->scopedDocumentIds())->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf']));
    });

    it('takes an item out of a list whose items each open with "או" with its own "או", never leaving "או או" (form 2655)', function () {
        // B's preview on 404: "…באי-מייל, או בדואר, או בפקס, או במסירה ידנית", read "או או", graded green.
        $line = 'את הטופס יש לשלוח באי-מייל, או בדואר, או בפקס, או במסירה ידנית במשרד ועדת התביעות.';
        foreach (['name.pdf', 'plain.pdf'] as $name) {
            \Illuminate\Support\Facades\DB::table('studio_document_versions')->where('document_id', $this->ids[$name])->update(['text_excerpt' => $line]);
        }

        $turn = send('הסירו את "בפקס" מהוראות המשלוח');
        $rules = collect(StudioRun::find($turn['result']['run']['id'])->plan['rules'])->where('enabled', true);
        $pairs = $rules->flatMap(fn (array $rule) => $rule['pairs'])->mapWithKeys(fn (array $pair) => [$pair['find'] => $pair['replace']])->all();

        expect($this->calls)->toHaveCount(0)
            ->and($pairs)->toEqual(['בדואר, בפקס או' => 'בדואר או', 'או בפקס, או' => 'או'])
            ->and(preg_replace(app(\App\Service\Studio\StudioTextAnalyzer::class)->phraseRegex('או בפקס, או', 'none'), 'או', $line))
            ->toBe('את הטופס יש לשלוח באי-מייל, או בדואר, או במסירה ידנית במשרד ועדת התביעות.')
            ->and(StudioRun::find($turn['result']['run']['id'])->scopedDocumentIds())->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf', 'name.pdf', 'plain.pdf']))
            // The two readings never meet: no exception, nothing more to show.
            ->and($rules->pluck('exceptions')->flatten()->all())->toBe([]);
    });

    it('lets the longer of two readings that meet in one place change it, the shorter kept there', function () {
        foreach (['fax.pdf', 'both.pdf'] as $name) {
            \Illuminate\Support\Facades\DB::table('studio_document_versions')->where('document_id', $this->ids[$name])
                ->update(['text_excerpt' => 'לשלוח בדואר או בפקס, או להניח בתיבת השירות של הסניף.']);
        }
        foreach (['name.pdf', 'plain.pdf'] as $name) {
            \Illuminate\Support\Facades\DB::table('studio_document_versions')->where('document_id', $this->ids[$name])
                ->update(['text_excerpt' => 'אפשר לשלוח בדואר או בפקס בלבד.']);
        }

        $turn = send('הסירו את "בפקס" מהוראות המשלוח');
        $rules = collect(StudioRun::find($turn['result']['run']['id'])->plan['rules'])->where('enabled', true)
            ->mapWithKeys(fn (array $rule) => [$rule['pairs'][0]['find'] => [$rule['pairs'][0]['replace'], $rule['exceptions']]])->all();

        // "בדואר או בפקס, או להניח" is both: "בדואר או בפקס" changes it ("בדואר, או להניח").
        expect($rules)->toEqual(['בדואר או בפקס' => ['בדואר', []]])
            ->and(StudioRun::find($turn['result']['run']['id'])->plan['unsupported'] ?? [])->toBe([]);

        // Where the shorter reading stands alone too, it has a rule, kept where the longer one is.
        \Illuminate\Support\Facades\DB::table('studio_document_versions')->where('document_id', $this->ids['plain.pdf'])
            ->update(['text_excerpt' => 'אפשר לשלוח בדואר או בפקס בלבד. או בדואר רשום, או בפקס, או במסירה ידנית.']);
        \Illuminate\Support\Facades\DB::table('studio_document_versions')->where('document_id', $this->ids['name.pdf'])
            ->update(['text_excerpt' => 'אפשר לשלוח בדואר או בפקס בלבד. או בדואר רשום, או בפקס, או במסירה ידנית.']);
        $turn = send('הסירו את "בפקס" מהוראות המשלוח');
        $rules = collect(StudioRun::find($turn['result']['run']['id'])->plan['rules'])->where('enabled', true)
            ->mapWithKeys(fn (array $rule) => [$rule['pairs'][0]['find'] => [$rule['pairs'][0]['replace'], $rule['exceptions']]])->all();

        expect($rules)->toEqual([
            'בדואר או בפקס' => ['בדואר', []],
            'או בפקס, או' => ['או', ['בדואר או בפקס']],
        ]);
    });

    it('keeps as it is a place where a change would leave a word written twice, and says so', function () {
        \Illuminate\Support\Facades\Log::spy();
        \Illuminate\Support\Facades\DB::table('studio_document_versions')->where('document_id', $this->ids['name.pdf'])
            ->update(['text_excerpt' => 'יש לשלוח באי-מייל, או בדואר, או בפקס, או במסירה ידנית.']);
        \Illuminate\Support\Facades\DB::table('studio_document_versions')->where('document_id', $this->ids['plain.pdf'])
            ->update(['text_excerpt' => 'ניתן לשלוח בפקס, בדואר רשום.']);
        // A deletion that, in name.pdf, leaves "או או".
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('בפקס,', 'none')],
            'ops' => [['op' => 'delete_text', 'find' => ['בפקס,'], 'new_text' => null, 'scope' => 'span']],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        $this->compiled[] = StudioFakes::compiled([['type' => 'delete_text', 'find_ids' => ['p1'], 'exception_ids' => [], 'new_text' => null, 'scope' => 'span', 'skip_if_present' => null]]);

        $turn = send('תמחקו את המילה "בפקס," מהטפסים');
        $run = StudioRun::find($turn['result']['run']['id']);
        $rule = collect($run->plan['rules'])->firstWhere('type', 'delete_text');
        $report = collect($run->plan['unsupported'])->firstWhere('text_he', trans('studio.chat.doubled_title', ['phrase' => 'בפקס,'], 'he'));

        // Kept where it would double "או", changed where it would not.
        expect($rule['exceptions'])->toContain('או בפקס, או')
            ->and($report['document_ids'])->toBe(idsOf(['name.pdf']))
            ->and($report['reason_he'])->toContain('"או או"')
            ->and($run->scopedDocumentIds())->toContain($this->ids['plain.pdf']);
        \Illuminate\Support\Facades\Log::shouldHaveReceived('info')->with('Studio plan repaired: doubled word', \Mockery::on(fn (array $context) => $context['find'] === 'בפקס,' && $context['words'] === 'או או' && $context['documents'] === 1 && $context['dropped'] === false))->once();
    });

    it('gives each list its own reading, never one list\'s reading for another, and never deletes a list whole', function () {
        \Illuminate\Support\Facades\DB::table('studio_document_versions')->where('document_id', $this->ids['plain.pdf'])
            ->update(['text_excerpt' => 'ניתן לפנות בטלפון, בפקס או במייל.']);
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('בפקס')],
            'ops' => [['op' => 'delete_text', 'find' => ['בפקס'], 'new_text' => null, 'scope' => 'span']],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        $rule = fn (array $ids, string $type, ?string $new) => ['type' => $type, 'find_ids' => $ids, 'exception_ids' => [], 'new_text' => $new, 'scope' => null, 'skip_if_present' => null];
        // One reading for two lists; a symbol slipped in; a list deleted whole: each is sent back.
        $this->compiled[] = StudioFakes::compiled([$rule(['p1.c1', 'p1.c2'], 'replace_text', 'בדואר או')]);
        $this->compiled[] = StudioFakes::compiled([$rule(['p1.c1'], 'replace_text', 'בדואר ☎ או'), $rule(['p1.c2'], 'delete_text', null)]);
        $this->compiled[] = StudioFakes::compiled([$rule(['p1.c1'], 'replace_text', 'בדואר או'), $rule(['p1.c2'], 'replace_text', 'בטלפון או')]);

        $turn = send('הסירו את "בפקס" מכל הטפסים');
        $rules = StudioRun::find($turn['result']['run']['id'])->plan['rules'];

        expect(collect($rules)->map(fn ($rule) => [$rule['pairs'][0]['find'], $rule['pairs'][0]['replace']])->all())->toBe([
            ['בדואר, בפקס או', 'בדואר או'],
            ['בטלפון, בפקס או', 'בטלפון או'],
        ])
            ->and($this->calls[2]->userText())->toContain('make one rule per list')
            ->and($this->calls[3]->userText())->toContain('cannot be deleted whole')
            ->and($this->calls[3]->userText())->toContain('"בדואר ☎ או" is not the person');
    });

    it('gives a list only its own reading, even when the request holds another list\'s', function () {
        \Illuminate\Support\Facades\DB::table('studio_document_versions')->where('document_id', $this->ids['plain.pdf'])
            ->update(['text_excerpt' => 'ניתן לפנות בטלפון, בפקס או במייל.']);
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('בפקס')],
            'ops' => [['op' => 'delete_text', 'find' => ['בפקס'], 'new_text' => null, 'scope' => 'span']],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        $rule = fn (array $ids, string $new) => ['type' => 'replace_text', 'find_ids' => $ids, 'exception_ids' => [], 'new_text' => $new, 'scope' => null, 'skip_if_present' => null];
        $this->compiled[] = StudioFakes::compiled([$rule(['p1.c1', 'p1.c2'], 'בדואר או')]);
        $this->compiled[] = StudioFakes::compiled([$rule(['p1.c1'], 'בדואר או')]);

        $turn = send('הסירו את הפקס, כך שיהיה כתוב בדואר או בתיבת השירות');
        $rules = StudioRun::find($turn['result']['run']['id'])->plan['rules'];

        expect($this->calls[2]->userText())->toContain('make one rule per list')
            ->and(collect($rules)->map(fn ($rule) => [$rule['pairs'][0]['find'], $rule['pairs'][0]['replace']])->all())->toBe([['בדואר, בפקס או', 'בדואר או']]);
    });

    it('looks for a narrowed plan\'s forms again when a rule is turned on', function () {
        \Illuminate\Support\Facades\DB::table('studio_document_versions')->where('document_id', $this->ids['plain.pdf'])
            ->update(['text_excerpt' => 'ניתן לשלוח בפקס בלבד.']);
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('בפקס')],
            'ops' => [['op' => 'replace_text', 'find' => ['בפקס'], 'new_text' => 'בדואר', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        // The list rule, and a replacement of the word everywhere that
        // overlaps it, kept on every attempt: the second starts off.
        foreach (range(1, 3) as $attempt) {
            $this->compiled[] = StudioFakes::compiled([
                ['type' => 'replace_text', 'find_ids' => ['p1.c1'], 'exception_ids' => [], 'new_text' => 'בדואר או', 'scope' => null, 'skip_if_present' => null],
                ['type' => 'replace_text', 'find_ids' => ['p1'], 'exception_ids' => [], 'new_text' => 'בדואר', 'scope' => null, 'skip_if_present' => null],
            ]);
        }

        $run = StudioRun::find(send('החליפו את "בפקס" ב"בדואר"')['result']['run']['id']);
        $off = collect($run->plan['rules'])->firstWhere('enabled', false);
        expect($run->scopedDocumentIds())->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf']))
            ->and($off)->not->toBeNull();

        $this->patchJson(route('studio.runs.plan', [$this->workspace, $run->id]), ['rules' => [['id' => $off['id'], 'enabled' => true]]])->assertOk();

        expect($run->fresh()->scopedDocumentIds())->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf', 'plain.pdf']))
            ->and($run->fresh()->counts['total'])->toBe(3);

        // Turned off again, the run is back to the list's forms; an edit that
        // would take it past what one run may change is refused.
        $this->patchJson(route('studio.runs.plan', [$this->workspace, $run->id]), ['rules' => [['id' => $off['id'], 'enabled' => false]]])->assertOk();
        expect($run->fresh()->scopedDocumentIds())->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf']));

        config(['studio.runs.max_documents' => 2]);
        $this->patchJson(route('studio.runs.plan', [$this->workspace, $run->id]), ['rules' => [['id' => $off['id'], 'enabled' => true]]])->assertStatus(422);
        expect($run->fresh()->scopedDocumentIds())->toHaveCount(2);
    });

    it('changes nothing when the answer it refers to found nothing', function () {
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('דואר רשום') + ['not' => null]]])]);
        $first = send('אילו טפסים מזכירים דואר רשום?');
        $this->understood[] = StudioFakes::understood('change', [
            'ops' => [['op' => 'replace_logo', 'find' => [], 'new_text' => null, 'scope' => null]],
            'scope' => ['target' => 'previous', 'query' => null],
        ]);

        $turn = send('ממה שמצאת, החליפו את הלוגו', ['conversation_id' => $first['conversation_id']]);

        expect($first['result']['count'])->toBe(0)
            ->and($turn['result']['kind'])->toBe('clarify')
            ->and(StudioRun::query()->count())->toBe(0);
    });

    it('lets new text only drop words the request names from the text it replaces', function () {
        $trimmed = fn (string $new, string $find, string $request) => \App\Service\Studio\StudioProvenance::trimmed($new, [$find], $request);

        expect($trimmed('בדואר או', 'בדואר, בפקס או', 'הסירו את "בפקס" מהוראות המשלוח'))->toBe('בדואר או')
            ->and($trimmed('בדואר או', 'בדואר ,בפקס או', 'תורידו את הפקס'))->toBe('בדואר או')
            ->and($trimmed('בדואר', 'בדואר או בפקס', 'בלי פקס'))->toBe('בדואר')
            // A word the request does not name, a new word, nothing taken out, or only the joining word.
            ->and($trimmed('בפקס', 'בדואר, בפקס או', 'הסירו את בפקס'))->toBeNull()
            ->and($trimmed('במייל או', 'בדואר, בפקס או', 'הסירו את בפקס'))->toBeNull()
            ->and($trimmed('בדואר, בפקס או', 'בדואר, בפקס או', 'הסירו את בפקס'))->toBeNull()
            ->and($trimmed('בדואר בפקס', 'בדואר או בפקס', 'הסירו את או'))->toBeNull()
            ->and($trimmed('לחתום', 'לא לחתום', 'תמחקו את המילה'))->toBeNull();
    });

    it('asks which one when the forms use the words in different senses, each option counted', function () {
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('בפקס'), ['kind' => 'phrase'] + StudioFakes::phrase('פקס:', 'none')],
            'ops' => [['op' => 'delete_text', 'find' => ['בפקס'], 'new_text' => null, 'scope' => 'span']],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        $this->compiled[] = StudioFakes::compiled([], ['question_he' => 'להסיר את הפקס מהוראות המשלוח או את שדה הפקס?', 'options' => [
            ['label_he' => 'מהוראות המשלוח', 'find_ids' => ['p1']],
            ['label_he' => 'את שדה הפקס', 'find_ids' => ['p2']],
        ]]);

        $result = send('הסירו את הפקס')['result'];

        expect($result['kind'])->toBe('clarify')
            ->and($result['options'][0])->toMatchArray(['label_he' => 'מהוראות המשלוח', 'count' => 2])
            ->and($result['options'][1])->toMatchArray(['label_he' => 'את שדה הפקס', 'count' => 1, 'document_ids' => idsOf(['fax.pdf'])]);
    });

    it('counts an option that names one wording by that wording\'s own forms', function () {
        $this->understood[] = StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('פקס')],
            'ops' => [['op' => 'replace_text', 'find' => ['פקס'], 'new_text' => 'וואטסאפ', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        // "פקס" in fax.pdf and both.pdf; "לפקס" in both.pdf alone. Wordings
        // by count, then by text: p1.v1 "בפקס", p1.v2 "לפקס", p1.v3 "פקס".
        $this->compiled[] = StudioFakes::compiled([], ['question_he' => 'להחליף בכל מקום, או רק את „לפקס”?', 'options' => [
            ['label_he' => 'בכל מקום', 'find_ids' => ['p1']],
            ['label_he' => 'רק „לפקס”', 'find_ids' => ['p1.v2']],
        ]]);

        $result = send('החליפו את פקס בוואטסאפ')['result'];

        expect($result['kind'])->toBe('clarify')
            ->and($result['options'][0])->toMatchArray(['count' => 2])
            ->and($result['options'][1])->toMatchArray(['count' => 1, 'document_ids' => idsOf(['both.pdf'])])
            ->and($result['options'][1]['patch']['message'])->toEndWith('«לפקס»');
    });

    it('shows the plan\'s model the same examples of a phrase whatever order the database returns the forms in (C11)', function () {
        $ask = function () {
            $this->understood[] = StudioFakes::understood('change', [
                'search' => [['kind' => 'phrase'] + StudioFakes::phrase('פקס')],
                'ops' => [['op' => 'replace_text', 'find' => ['פקס'], 'new_text' => 'וואטסאפ', 'scope' => null]],
                'scope' => ['target' => 'library', 'query' => null],
            ]);
            $this->compiled[] = StudioFakes::compiled([], ['question_he' => 'איזה?', 'options' => [['label_he' => 'הכול', 'find_ids' => ['p1']]]]);
            send('החליפו את פקס בוואטסאפ');

            return collect($this->calls)->filter(fn (ScriptedCompleter $call) => StudioFakes::isCompileChange($call))->last()->userText();
        };
        $before = $ask();

        // fax.pdf, the first form, stored last: read last unless asked for in order.
        $row = (array) \Illuminate\Support\Facades\DB::table('studio_documents')->where('id', $this->ids['fax.pdf'])->first();
        \Illuminate\Support\Facades\DB::table('studio_documents')->where('id', $this->ids['fax.pdf'])->delete();
        \Illuminate\Support\Facades\DB::table('studio_documents')->insert($row);

        expect($ask())->toBe($before)
            ->and($before)->toContain('⟦בפקס⟧')->toContain('⟦לפקס⟧')->toContain('⟦פקס⟧');
    });

    it('applies a change to the forms the last answer found', function () {
        StudioFakes::btlProfile($this->workspace);
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['folders' => ['מעסיקים']])]);
        $first = send('אילו טפסים בתיקיית מעסיקים?');

        $this->understood[] = StudioFakes::understood('change', [
            'ops' => [['op' => 'replace_logo', 'find' => [], 'new_text' => null, 'scope' => null]],
            'scope' => ['target' => 'previous', 'query' => null],
        ]);
        $turn = send('החליפו בהם את הלוגו', ['conversation_id' => $first['conversation_id']]);

        expect(StudioRun::find($turn['result']['run']['id'])->scopedDocumentIds())->toEqualCanonicalizing(idsOf(['name.pdf', 'plain.pdf']))
            ->and($this->calls[1]->userText())->toContain('אילו טפסים בתיקיית מעסיקים?');
    });

    // The API re-review (October 23): "בטפסים האלה" took the answer before it over the forms the
    // person had selected out of it, so the plan covered all of them while its own re-plan took the few.
    it('applies a change "to these forms" to the forms selected out of the last answer, never back to all of it', function () {
        StudioFakes::btlProfile($this->workspace);
        $logo = fn () => StudioFakes::understood('change', [
            'ops' => [['op' => 'replace_logo', 'find' => [], 'new_text' => null, 'scope' => null]],
            'scope' => ['target' => 'previous', 'query' => null],
        ]);

        // The answer's forms of one folder, pinned.
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['folders' => ['כללי']])]);
        $first = send('אילו טפסים בתיקיית כללי?');
        $this->understood[] = $logo();
        $turn = send('החליפו בטפסים האלה את הלוגו', ['conversation_id' => $first['conversation_id'], 'scope' => ['document_ids' => idsOf(['fax.pdf'])]]);
        expect($first['result']['count'])->toBe(2)
            ->and(StudioRun::find($turn['result']['run']['id'])->scopedDocumentIds())->toBe(idsOf(['fax.pdf']));

        // Three chosen by hand out of an answer of four.
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['any' => [StudioFakes::phrase('בקשה'), StudioFakes::phrase('פנו'), StudioFakes::phrase('המוסד לביטוח לאומי', 'he_definite_np')]])]);
        $second = send('אילו טפסים מזכירים בקשה, פנייה או את המוסד?');
        $this->understood[] = $logo();
        $turn = send('החליפו בטפסים האלה את הלוגו', ['conversation_id' => $second['conversation_id'], 'scope' => ['document_ids' => idsOf(['fax.pdf', 'name.pdf', 'plain.pdf'])]]);
        expect($second['result']['count'])->toBe(4)
            ->and(StudioRun::find($turn['result']['run']['id'])->scopedDocumentIds())->toEqualCanonicalizing(idsOf(['fax.pdf', 'name.pdf', 'plain.pdf']));

        // With nothing selected, "these" are still the last answer's forms.
        $this->understood[] = $logo();
        $turn = send('החליפו בטפסים האלה את הלוגו', ['conversation_id' => $first['conversation_id']]);
        expect(StudioRun::find($turn['result']['run']['id'])->scopedDocumentIds())->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf']));
    });

    // The API re-review of a20bbaf24 (October 23): the selection stays on across asks, so taken whole,
    // "תעדכנו בהם את תאריך הגרסה" after an answer of 40 within 100 selected changed the 60 it did not find.
    it('takes "these forms" as the answer before it within the selection, never the forms the answer did not find', function () {
        StudioFakes::btlProfile($this->workspace);
        $logo = fn () => StudioFakes::understood('change', [
            'ops' => [['op' => 'replace_logo', 'find' => [], 'new_text' => null, 'scope' => null]],
            'scope' => ['target' => 'previous', 'query' => null],
        ]);

        // An answer of 2 asked within all 4 selected: the 2.
        $all = idsOf(['fax.pdf', 'both.pdf', 'name.pdf', 'plain.pdf']);
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['folders' => ['כללי']])]);
        $first = send('אילו מהם בתיקיית כללי?', ['scope' => ['document_ids' => $all]]);
        $this->understood[] = $logo();
        $turn = send('החליפו בהם את הלוגו', ['conversation_id' => $first['conversation_id'], 'scope' => ['document_ids' => $all]]);
        $run = StudioRun::find($turn['result']['run']['id']);
        expect($first['result']['count'])->toBe(2)
            ->and($run->scopedDocumentIds())->toEqualCanonicalizing(idsOf(['fax.pdf', 'both.pdf']))
            // Planned again, it is its own forms, never the selection it was asked within.
            ->and($this->getJson(route('studio.runs.show', [$this->workspace, $run->id]))->assertOk()->json('run.scope.request'))
            ->toEqualCanonicalizing(['document_ids' => idsOf(['fax.pdf', 'both.pdf'])]);

        // A folder's forms selected as its filter, an answer of 1 within them: the 1.
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase("מס' זהות", 'none')]])]);
        $second = send("אילו מהם מזכירים מס' זהות?", ['scope' => ['filter' => ['folder' => 'מעסיקים']]]);
        $this->understood[] = $logo();
        $turn = send('החליפו בהם את הלוגו', ['conversation_id' => $second['conversation_id'], 'scope' => ['filter' => ['folder' => 'מעסיקים']]]);
        expect($second['result']['count'])->toBe(1)
            ->and(StudioRun::find($turn['result']['run']['id'])->scopedDocumentIds())->toBe(idsOf(['name.pdf']));

        // Forms chosen by hand that share none of the answer: those forms.
        $this->understood[] = $logo();
        $turn = send('החליפו בהם את הלוגו', ['conversation_id' => $first['conversation_id'], 'scope' => ['document_ids' => idsOf(['name.pdf', 'plain.pdf'])]]);
        expect(StudioRun::find($turn['result']['run']['id'])->scopedDocumentIds())->toEqualCanonicalizing(idsOf(['name.pdf', 'plain.pdf']));
    });

    it('does not offer a logo change to a workspace with no new logo, and says how to give it one', function () {
        $this->understood[] = StudioFakes::understood('change', [
            'ops' => [['op' => 'replace_logo', 'find' => [], 'new_text' => null, 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
        ]);

        $turn = send('החליפו את הלוגו');

        expect($turn['result'])->toMatchArray(['kind' => 'unsupported', 'message_he' => trans('studio.plan.logo_missing', [], 'he')])
            ->and(array_column($turn['result']['alternatives'], 'label_he'))->toBe([trans('studio.plan.logo_missing_alternative', [], 'he')])
            ->and(StudioRun::query()->count())->toBe(0)
            ->and(json_encode($turn, JSON_UNESCAPED_UNICODE))->not->toContain('הישן')->not->toContain('ביטוח');

        // With a rename beside it, the rename is planned and the logo said under "לא שונה אוטומטית".
        $this->understood[] = StudioFakes::understood('change', [
            'ops' => [
                ['op' => 'rename_entity', 'find' => ['המוסד לביטוח לאומי'], 'new_text' => 'הביטוח הלאומי', 'scope' => null],
                ['op' => 'replace_logo', 'find' => [], 'new_text' => null, 'scope' => null],
            ],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        $plan = StudioRun::find(send('שנו את המוסד לביטוח לאומי להביטוח הלאומי והחליפו את הלוגו')['result']['run']['id'])->plan;

        expect(collect($plan['rules'])->pluck('type')->all())->toBe(['rename_entity'])
            ->and(collect($plan['unsupported'])->pluck('alternative_he')->all())->toContain(trans('studio.plan.logo_missing_alternative', [], 'he'));
    });

    describe('a question of which logo (D5, DEMO5)', function () {
        beforeEach(function () {
            $this->request = 'שנו את המוסד לביטוח לאומי להביטוח הלאומי והחליפו את הלוגו';
            // gpt-6-sol's reading on 404, October 24: «באיזה לוגו?», though the profile has its emblem.
            $this->whichLogo = fn (string $request, string $question = 'באיזה לוגו להחליף את הלוגו הקיים?') => StudioFakes::understood('clarify', ['clarify' => [
                'question_he' => $question,
                'options' => [
                    ['label_he' => 'אצרף לוגו חדש', 'message' => $request . ' בלוגו שאצרף', 'phrase' => null],
                    ['label_he' => 'רק לשנות את השם', 'message' => 'שנו את המוסד לביטוח לאומי להביטוח הלאומי', 'phrase' => null],
                ],
            ]]);
            $this->change = StudioFakes::understood('change', [
                'ops' => [
                    ['op' => 'rename_entity', 'find' => ['המוסד לביטוח לאומי'], 'new_text' => 'הביטוח הלאומי', 'scope' => null],
                    ['op' => 'replace_logo', 'find' => [], 'new_text' => null, 'scope' => null],
                ],
                'scope' => ['target' => 'library', 'query' => null],
            ]);
            $this->understands = fn () => collect($this->calls)->filter(fn ($call) => StudioFakes::isUnderstand($call))->values();
        });

        it('stays as it was asked while studio:own-logo is off, every prompt byte for byte as before', function () {
            StudioFakes::btlProfile($this->workspace);
            $this->understood[] = ($this->whichLogo)($this->request);

            $turn = send($this->request);

            expect(StudioOwnLogo::on())->toBeFalse()
                ->and($turn['result'])->toMatchArray(['kind' => 'clarify', 'question_he' => 'באיזה לוגו להחליף את הלוגו הקיים?'])
                ->and(($this->understands)())->toHaveCount(1)
                ->and(($this->understands)()[0]->system)->toBe(\App\Service\AI\Prompts\Studio\StudioUnderstandPrompt::SYSTEM_MESSAGE)
                ->and(StudioChatMessage::find($turn['id'])->trace)->not->toHaveKey('own_logo');
        });

        it('is the studio\'s to answer with the workspace\'s new logo while on, and the change is read as sol reads it', function () {
            StudioFakes::btlProfile($this->workspace);
            StudioOwnLogo::switchTo(true, 'test');
            $types = fn (array $turn) => collect(StudioRun::find($turn['result']['run']['id'])->plan['rules'])->pluck('type')->all();

            // As sol reads it: the change, in one call, nothing asked again; replace_logo's line says code has the logo.
            $this->understood[] = $this->change;
            $read = send($this->request);
            expect($read['result']['kind'])->toBe('change')
                ->and($types($read))->toContain('rename_entity', 'replace_logo')
                ->and(($this->understands)())->toHaveCount(1)
                ->and(($this->understands)()[0]->system)->toContain(StudioOwnLogo::LINE_ON)->not->toContain(StudioOwnLogo::LINE_OFF)
                ->and(StudioChatMessage::find($read['id'])->trace)->not->toHaveKey('own_logo');

            // As gpt-6-sol read it: asked once more, told the studio has the logo, and the change it then reads planned.
            $this->understood[] = ($this->whichLogo)($this->request);
            $this->understood[] = $this->change;
            $answered = send($this->request);
            $calls = ($this->understands)();
            expect($answered['result']['kind'])->toBe('change')
                ->and($types($answered))->toContain('rename_entity', 'replace_logo')
                ->and($calls)->toHaveCount(3)
                ->and(json_encode($calls[1]->messages, JSON_UNESCAPED_UNICODE))->not->toContain('You asked which logo')
                ->and(json_encode($calls[2]->messages, JSON_UNESCAPED_UNICODE))->toContain('You asked which logo')
                ->and(StudioChatMessage::find($answered['id'])->trace['own_logo'])->toBe(['asked' => 'באיזה לוגו להחליף את הלוגו הקיים?', 'answered' => true]);

            // Asked again, it asks again: its own question, as it asked it.
            $this->understood[] = ($this->whichLogo)($this->request);
            $this->understood[] = ($this->whichLogo)($this->request);
            $asked = send($this->request);
            expect($asked['result'])->toMatchArray(['kind' => 'clarify', 'question_he' => 'באיזה לוגו להחליף את הלוגו הקיים?'])
                ->and(array_column($asked['result']['options'], 'label_he'))->toBe(['אצרף לוגו חדש', 'רק לשנות את השם'])
                ->and(($this->understands)())->toHaveCount(5)
                ->and(StudioChatMessage::find($asked['id'])->trace['own_logo']['answered'])->toBeFalse();
        });

        it('never turns taking the logo out, adding one or another\'s logo into a replacement (K8)', function () {
            StudioFakes::btlProfile($this->workspace);
            StudioOwnLogo::switchTo(true, 'test');

            // Each asked back about a logo, in a workspace with its new one: the question stays, asked once.
            foreach ([
                'תורידו את הלוגו' => 'איזה לוגו להוריד?',
                'הסירו את הלוגו מכל הטפסים' => 'איזה לוגו להסיר?',
                'הוסיפו לוגו' => 'איזה לוגו להוסיף?',
                'שנו את המוסד לביטוח לאומי להביטוח הלאומי ותורידו את הלוגו' => 'איזה לוגו להוריד?',
                'החליפו את הלוגו של משרד הבריאות' => 'באיזה לוגו להחליף את הלוגו של משרד הבריאות?',
                'החליפו את לוגו משרד הבריאות' => 'באיזה לוגו להחליף את לוגו משרד הבריאות?',
                'החליפו את הלוגו לזה שאצרף' => 'איזה לוגו תצרפו?',
                'החליפו את הלוגו במה שאשלח' => 'איזה לוגו תשלחו?',
            ] as $request => $question) {
                $before = ($this->understands)()->count();
                $this->understood[] = ($this->whichLogo)($request, $question);
                $turn = send($request);

                expect($turn['result'])->toMatchArray(['kind' => 'clarify', 'question_he' => $question])
                    ->and(($this->understands)()->count() - $before)->toBe(1, $request)
                    ->and(StudioChatMessage::find($turn['id'])->trace)->not->toHaveKey('own_logo');
            }
        });

        it('stays as it was asked in a workspace with no new logo', function () {
            StudioOwnLogo::switchTo(true, 'test');
            $this->understood[] = ($this->whichLogo)($this->request);

            $turn = send($this->request);

            expect($turn['result'])->toMatchArray(['kind' => 'clarify', 'question_he' => 'באיזה לוגו להחליף את הלוגו הקיים?'])
                ->and(array_column($turn['result']['options'], 'label_he'))->toBe(['אצרף לוגו חדש', 'רק לשנות את השם'])
                ->and(($this->understands)())->toHaveCount(1)
                ->and(StudioChatMessage::find($turn['id'])->trace)->not->toHaveKey('own_logo');
        });

        it('is switched by studio:own-logo, off until then, and reads a request without a model', function () {
            $this->artisan('studio:own-logo --status')->expectsOutputToContain('switch: off (never switched: off)')->assertSuccessful();
            $this->artisan('studio:own-logo --on')->expectsOutputToContain('switch: on (since ')->assertSuccessful();
            expect(StudioOwnLogo::on())->toBeTrue();
            $this->artisan('studio:own-logo --off')->expectsOutputToContain('the chat reads and asks as before')->assertSuccessful();
            expect(StudioOwnLogo::on())->toBeFalse()
                ->and(StudioOwnLogo::state()['by'])->toBe('artisan');

            // Forced in-process, for an eval, whatever the switch says.
            config(['studio.chat.own_logo' => true]);
            expect(StudioOwnLogo::on())->toBeTrue();
            config(['studio.chat.own_logo' => null]);

            $this->artisan('studio:own-logo', ['--try' => $this->request])->expectsOutputToContain('«באיזה לוגו?» would be answered')->assertSuccessful();
            $this->artisan('studio:own-logo', ['--try' => 'תורידו את הלוגו'])->expectsOutputToContain('«באיזה לוגו?» would stay')->assertSuccessful();
            $this->artisan('studio:own-logo --on --off')->assertFailed();
            expect(collect($this->calls)->filter(fn ($call) => StudioFakes::isUnderstand($call)))->toHaveCount(0);
        });
    });

    it('keeps no other organisation\'s statute out of a library\'s own rename, and its own when it prints it', function () {
        \Illuminate\Support\Facades\DB::table('studio_document_versions')->where('document_id', $this->ids['plain.pdf'])
            ->update(['text_excerpt' => 'עמותת אור ירוק – בקשה להחזר הוצאות. לפי חוק העמותות. עמותת אור ירוק מודה לכם.']);
        $rename = fn (string $find, string $new) => StudioFakes::understood('change', [
            'ops' => [['op' => 'rename_entity', 'find' => [$find], 'new_text' => $new, 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        $this->understood[] = $rename('עמותת אור ירוק', 'אור ירוק');
        $this->understood[] = $rename('המוסד לביטוח לאומי', 'הביטוח הלאומי');

        $other = StudioRun::find(send('שנו את עמותת אור ירוק לאור ירוק')['result']['run']['id']);
        // No profile here, and no form prints its statute: nothing kept, nothing of the demo's.
        $btl = StudioRun::find(send('שנו את המוסד לביטוח לאומי להביטוח הלאומי')['result']['run']['id']);

        expect($other->plan['rules'][0]['exceptions'])->toBe([])
            ->and(json_encode($other->plan, JSON_UNESCAPED_UNICODE))->not->toContain('ביטוח')
            ->and($btl->plan['rules'][0]['exceptions'])->toBe([]);

        // The demo's profile keeps its statutes in its own rename, as before.
        StudioFakes::btlProfile($this->workspace);
        $this->understood[] = $rename('המוסד לביטוח לאומי', 'הביטוח הלאומי');
        $again = StudioRun::find(send('שנו את המוסד לביטוח לאומי להביטוח הלאומי')['result']['run']['id']);
        expect($again->plan['rules'][0]['exceptions'])->toBe(['חוק הביטוח הלאומי', 'תקנות הביטוח הלאומי', 'דמי ביטוח לאומי', 'דמי הביטוח הלאומי']);
    });

    it('refuses to start a plan whose forms changed since it was made', function () {
        $this->understood[] = StudioFakes::understood('change', [
            'ops' => [['op' => 'replace_text', 'find' => ['02-6709000'], 'new_text' => '*7070', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
        ]);
        $runId = send('החליפו את 02-6709000 ב-*7070')['result']['run']['id'];

        $document = StudioDocument::find($this->ids['fax.pdf']);
        $current = $document->currentVersion;
        $version = $current->replicate(['id'])->forceFill(['number' => 2, 'parent_version_id' => $current->id, 'sha256' => str_repeat('b', 64)]);
        $version->save();
        $document->forceFill(['current_version_id' => $version->id])->save();

        $this->postJson(route('studio.runs.start', [$this->workspace, $runId]))
            ->assertStatus(409)
            ->assertJsonPath('code', 'plan_stale')
            ->assertJsonPath('message', trans('studio.run.plan_stale'));
    });
});

describe('turns', function () {
    it('is answered right away and worked on in the background, and can be cancelled', function () {
        Queue::fake();

        $turn = $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'אילו טפסים מזכירים פקס?'])->assertStatus(202)->json('turn');

        expect($turn)->toMatchArray(['status' => 'queued', 'result' => null])
            ->and($turn['steps'][0])->toMatchArray(['key' => 'understand', 'status' => 'pending', 'label_he' => 'מבינים את הבקשה']);
        Queue::assertPushedOn('documents', \App\Jobs\Studio\RunStudioChatTurn::class);

        $this->postJson(route('studio.chat.turns.cancel', [$this->workspace, $turn['id']]))->assertOk()->assertJsonPath('turn.status', 'cancelled');
        app(\App\Service\Studio\StudioChat::class)->process($turn['id']);
        expect(StudioChatMessage::find($turn['id'])->status)->toBe('cancelled')->and(count($this->calls))->toBe(0);
    });

    it('keeps the conversation with its turns, and only within the workspace', function () {
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl([], ['has_old_logo' => true])]);
        $first = send('אילו טפסים עם הלוגו הישן?');

        $this->getJson(route('studio.chat.index', $this->workspace))->assertOk()
            ->assertJsonPath('data.0.id', $first['conversation_id'])
            ->assertJsonPath('data.0.last_kind', 'question');

        $messages = $this->getJson(route('studio.chat.show', [$this->workspace, $first['conversation_id']]))->assertOk()->json('conversation.messages');
        expect(array_column($messages, 'role'))->toBe(['user', 'assistant'])
            ->and($messages[1])->toMatchArray(['kind' => 'question', 'status' => 'done', 'count' => 2]);

        $other = StudioConversation::query()->create(['workspace_id' => $this->createUserWorkspace($this->createUser())->id]);
        $this->getJson(route('studio.chat.show', [$this->workspace, $other->id]))->assertNotFound();
    });
});

describe('the query language', function () {
    it('finds a form by its number however it is written, and changes only that form', function () {
        StudioDocument::query()->whereKey($this->ids['name.pdf'])->update(['form_code' => '100']);
        $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('מספר זהות') + ['not' => null]]], ['form_codes' => ['בל/100']])]);

        $answer = send('מה כתוב בטופס בל/100 על מספר הזהות?')['result'];

        expect($answer['count'])->toBe(1)
            ->and($answer['document_ids'])->toBe(idsOf(['name.pdf']))
            ->and($answer['query']['filters']['form_codes'])->toBe(['100'])
            ->and($answer['interpretation_he'])->toContain('בטופס 100');

        $this->understood[] = StudioFakes::understood('change', [
            'ops' => [['op' => 'rename_entity', 'find' => ['המוסד לביטוח לאומי'], 'new_text' => 'הביטוח הלאומי', 'scope' => null]],
            'scope' => ['target' => 'query', 'query' => StudioFakes::dsl([], ['form_codes' => ['100']])],
        ]);
        $turn = send('רק בטופס 100: שנו את "המוסד לביטוח לאומי" ל"הביטוח הלאומי"');

        expect(StudioRun::find($turn['result']['run']['id'])->scopedDocumentIds())->toBe(idsOf(['name.pdf']));
    });

    it('answers a question about one form by its number about that form, not "טופס אחד בטופס 972", and says what it is', function () {
        StudioDocument::query()->whereKeyNot($this->ids['name.pdf'])->update(['form_code' => '100']);
        // Form 100 is fax.pdf, uploaded first, and two copies. Whatever order
        // the rows come back in (the original stored last here) and however
        // late the copies' versions were made (a slower machine, an edit to
        // one), the form is described by its original.
        $original = (array) \Illuminate\Support\Facades\DB::table('studio_documents')->where('id', $this->ids['fax.pdf'])->first();
        \Illuminate\Support\Facades\DB::table('studio_documents')->where('id', $this->ids['fax.pdf'])->delete();
        \Illuminate\Support\Facades\DB::table('studio_documents')->insert($original);
        \Illuminate\Support\Facades\DB::table('studio_document_versions')
            ->whereIn('document_id', idsOf(['both.pdf', 'plain.pdf']))->update(['created_at' => now()->addMinute()]);
        $ask = fn (array $dsl) => app(\App\Service\Studio\StudioChat::class)->answer($this->workspace, \App\Service\Studio\StudioDsl::normalize($dsl), null)['answer_he'];

        expect($ask(['filters' => ['form_codes' => ['99999']]]))->toBe('אין בספרייה טופס 99999.')
            // "מה זה טופס 972?": what the library knows of it (P1g).
            ->and($ask(['filters' => ['form_codes' => ['972'], 'doc_type' => ['pdf', 'docx', 'doc']]]))
            ->toBe('טופס 972, "בקשה לקבלת מענק": בתיקייה "מעסיקים", 2 עמודים, תאריך גרסה 12.2015, בעברית, PDF נגיש.')
            ->and($ask(['filters' => ['form_codes' => ['100']]]))
            ->toBe('טופס 100, "בקשה לקבלת מענק": בתיקייה "כללי", 2 עמודים, תאריך גרסה 04.2019, בעברית, PDF נגיש. בספרייה יש לו עוד 2 גרסאות (עותק).')
            ->and($ask(['all' => [['phrase' => 'מספר זהות']], 'filters' => ['form_codes' => ['972']]]))->toBe('טופס 972 מזכיר "מספר זהות".')
            ->and($ask(['all' => [['phrase' => 'פקס']], 'filters' => ['form_codes' => ['972']]]))->toBe('טופס 972 אינו מזכיר "פקס".')
            ->and($ask(['any' => [['phrase' => 'לצרף'], ['phrase' => 'מסמכים']], 'filters' => ['form_codes' => ['972']]]))->toBe('טופס 972 אינו מזכיר אף אחד מאלה: "לצרף" או "מסמכים".')
            ->and($ask(['all' => [['phrase' => 'פקס']], 'filters' => ['form_codes' => ['99999']]]))->toBe('אין בספרייה טופס 99999.')
            // Several forms with that number: said as before.
            ->and($ask(['all' => [['phrase' => 'פקס']], 'filters' => ['form_codes' => ['100']]]))->toBe('2 מתוך 4 טפסים מזכירים "פקס" (בטופס 100).');
    });

    it('changes only the forms a sorted scope names, never every other form the query matches', function () {
        $this->understood[] = StudioFakes::understood('change', [
            'ops' => [['op' => 'rename_entity', 'find' => ['המוסד לביטוח לאומי'], 'new_text' => 'הביטוח הלאומי', 'scope' => null]],
            'scope' => ['target' => 'query', 'query' => StudioFakes::dsl() + ['sort' => ['order' => 'oldest', 'limit' => 1], 'group_by' => null]],
        ]);

        $turn = send('בטופס הכי ישן: שנו את "המוסד לביטוח לאומי" ל"הביטוח הלאומי"');

        expect(StudioRun::find($turn['result']['run']['id'])->scopedDocumentIds())->toBe(idsOf(['name.pdf']));
    });

    it('says a phrase is not in the form a change names, and offers no word that only looks close in bytes', function () {
        // THEIR17: "תחליף את 'פקס' ב'דוא"ל' בטופס 972", where 972 has no fax.
        StudioDocument::query()->whereKeyNot($this->ids['name.pdf'])->update(['form_code' => '100']);
        $this->understood[] = StudioFakes::understood('change', [
            'ops' => [['op' => 'replace_text', 'find' => ['פקס'], 'new_text' => 'דוא"ל', 'scope' => null]],
            'scope' => ['target' => 'query', 'query' => StudioFakes::dsl([], ['form_codes' => ['972']])],
        ]);

        $turn = send('תחליף את \'פקס\' ב\'דוא"ל\' בטופס 972');

        expect($turn['result']['kind'])->toBe('clarify')
            ->and($turn['result']['question_he'])->toBe('"פקס" לא מופיע בטופס 972.')
            ->and($turn['result']['options'])->toBe([])
            ->and(count($this->calls))->toBe(1)
            ->and(StudioRun::query()->count())->toBe(0);

        // Across the library, a wording a letter away is offered as itself.
        $this->understood[] = StudioFakes::understood('change', [
            'ops' => [['op' => 'replace_text', 'find' => ['פאקס'], 'new_text' => 'דוא"ל', 'scope' => null]],
        ]);

        $turn = send('תחליף את \'פאקס\' ב\'דוא"ל\'');

        expect($turn['result']['question_he'])->toBe('"פאקס" לא מופיע באף טופס בספרייה. התכוונתם לאחד מאלה?')
            ->and(array_column($turn['result']['options'], 'label_he'))->toBe(['"פקס"'])
            ->and($turn['result']['options'][0]['patch']['message'])->toBe('תחליף את \'פקס\' ב\'דוא"ל\'');
    });

    it('matches literal phrases with Hebrew prefixes, digit layouts, spacing around punctuation and document fields', function () {
        $run = fn (array $q) => collect(app(StudioQuery::class)->run($this->workspace->id, $q)['ids'])
            ->map(fn ($id) => array_search($id, $this->ids, true))->sort()->values()->all();
        $phrase = fn (string $text, string $morphology = 'he_prefixes') => ['type' => 'phrase', 'phrase' => $text, 'morphology' => $morphology];

        expect($run(['all' => [$phrase('פקס')]]))->toBe(['both.pdf', 'fax.pdf'])
            ->and($run(['all' => [$phrase('02-6709000', 'digits_flexible')]]))->toBe(['both.pdf', 'fax.pdf'])
            ->and($run(['all' => [$phrase('בדואר, בפקס או', 'none')]]))->toBe(['both.pdf', 'fax.pdf'])
            ->and($run(['all' => [$phrase('המוסד לביטוח לאומי', 'he_definite_np')]]))->toBe(['both.pdf', 'name.pdf'])
            ->and($run(['folders' => ['מעסיקים'], 'all' => [['type' => 'tagged', 'value' => false]]]))->toBe(['plain.pdf'])
            ->and($run(['all' => [['type' => 'version_year_before', 'year' => 2020]]]))->toBe(['fax.pdf', 'name.pdf'])
            ->and(array_map([StudioQuery::class, 'formCode'], ['בל/972', 'בל 972', '972/בל', 'טופס 972', '972א', 'abc']))->toBe(['972', '972', '972', '972', '972א', null]);
    });
});

/** A turn worked where two requests can be in flight at once (a queue worker), not inside the sync queue's destructor. */
function sendWorked(string $message): array
{
    \Illuminate\Support\Facades\Queue::fake();
    $response = test()->postJson(route('studio.chat.store', test()->workspace), ['message' => $message])->assertStatus(202);
    app(\App\Service\Studio\StudioChat::class)->process($response->json('turn.id'));

    return test()->getJson(route('studio.chat.turns.show', [test()->workspace, $response->json('turn.id')]))->assertOk()->json('turn');
}

describe('a hedged understanding', function () {
    beforeEach(function () {
        config(['studio.chat.hedge_enabled' => true, 'studio.chat.hedge.understand' => ['after' => 0.2, 'within' => 6]]);
        $this->fax = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['any' => [StudioFakes::phrase('בפקס'), StudioFakes::phrase('באמצעות פקס')]])]);
        $this->cap = fn (int $index) => (new ReflectionProperty(\App\Service\OpenAi\GptCompleter::class, 'maximumRequestTimeout'))->getValue($this->calls[$index]);
        // Each understanding call in turn: how long it takes, and what it answers (an array) or throws.
        $this->script = function (array $calls): void {
            $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) use (&$calls) {
                [$seconds, $outcome] = array_shift($calls) ?? throw new RuntimeException('no scripted call');
                \App\Service\OpenAi\ConcurrentRequests::sleep((int) round($seconds * 1000));

                return $outcome instanceof Throwable ? throw $outcome : $outcome;
            });
        };
    });

    it('asks again on a fresh connection when the first has not answered, and takes the first answer', function () {
        \Illuminate\Support\Facades\Log::spy();
        ($this->script)([
            [5, new RuntimeException('cURL error 28: Operation timed out after 6001 milliseconds')],
            [0.1, $this->fax],
        ]);

        $started = microtime(true);
        $turn = sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $trace = StudioChatMessage::find($turn['id'])->trace;

        // The first is left behind, never waited for: the answer comes at about 0.3 s, not 5.
        expect(microtime(true) - $started)->toBeLessThan(3)
            ->and($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and($trace)->not->toHaveKey('fallback')
            ->and($trace['calls'])->toHaveCount(1)
            ->and($trace['calls'][0])->toMatchArray(['call' => 'understand', 'attempt' => 1, 'hedge' => ['after' => 0.2, 'sent' => true, 'won' => 'second']])
            // The same request, its own connection, over by the same moment.
            ->and($this->calls)->toHaveCount(2)
            ->and($this->calls[0]->usesFreshConnection())->toBeFalse()
            ->and($this->calls[1]->usesFreshConnection())->toBeTrue()
            ->and($this->calls[1]->messages)->toBe($this->calls[0]->messages)
            ->and($this->calls[1]->schema)->toBe($this->calls[0]->schema)
            ->and([($this->cap)(0), ($this->cap)(1)])->toBe([6, 5]);
        \Illuminate\Support\Facades\Log::shouldHaveReceived('info')->with('Studio model call hedged', \Mockery::on(fn (array $context) => $context['call'] === 'understand' && $context['won'] === 'second'))->once();
        \Illuminate\Support\Facades\Log::shouldNotHaveReceived('warning', ['Studio model call stalled', \Mockery::any()]);
    });

    it('never sends the second when the first answers in time', function () {
        \Illuminate\Support\Facades\Log::spy();
        ($this->script)([[0, $this->fax]]);

        $turn = sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $trace = StudioChatMessage::find($turn['id'])->trace;

        expect($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and($this->calls)->toHaveCount(1)
            ->and($trace['calls'][0]['hedge'])->toBe(['after' => 0.2, 'sent' => false, 'won' => 'first']);
        \Illuminate\Support\Facades\Log::shouldNotHaveReceived('info', ['Studio model call hedged', \Mockery::any()]);
    });

    it('when neither answers, searches a question\'s own words and offers a change again as it was, saying why, within the bound', function () {
        \Illuminate\Support\Facades\Log::spy();
        $stall = fn () => [0.4, new RuntimeException('cURL error 28: Operation timed out')];
        ($this->script)([$stall(), $stall()]);

        $started = microtime(true);
        $turn = sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $trace = StudioChatMessage::find($turn['id'])->trace;

        expect(microtime(true) - $started)->toBeLessThan(6)
            ->and($turn['status'])->toBe('done')
            ->and($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and($turn['result']['answer_he'])->toStartWith('לא הספקנו להבין את השאלה עד הסוף, ולכן חיפשנו את "בפקס" מתוך הבקשה: ')
            ->and($trace)->toMatchArray(['fallback' => 'literal', 'fallback_cause' => 'stalled'])
            ->and($trace['calls'][0]['hedge'])->toBe(['after' => 0.2, 'sent' => true, 'won' => null])
            ->and($this->calls)->toHaveCount(2);
        \Illuminate\Support\Facades\Log::shouldHaveReceived('warning')->with('Studio model call stalled', \Mockery::on(fn (array $context) => $context['call'] === 'understand' && $context['hedged'] === true && $context['retry'] === false))->once();

        // A change: never "rephrase it" - the same request again, one click.
        ($this->script)([$stall(), $stall()]);
        $change = sendWorked('החליפו את הפקס בוואטסאפ')['result'];
        expect($change)->toMatchArray(['kind' => 'clarify', 'question_he' => 'לא הספקנו להבין את הבקשה הפעם. אפשר לשלוח אותה שוב כמו שהיא.'])
            ->and($change['options'])->toBe([['label_he' => 'ניסיון נוסף', 'patch' => ['message' => 'החליפו את הפקס בוואטסאפ'], 'count' => null, 'document_ids' => []]]);
    });

    it('asks once more, switched on, with one request never hedged, when neither answers', function () {
        \App\Service\Studio\StudioChat::switchStallRetry(true, 'test');
        $stall = fn () => [0.4, new RuntimeException('cURL error 28: Operation timed out')];
        ($this->script)([$stall(), $stall(), [0, $this->fax]]);

        $turn = sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $trace = StudioChatMessage::find($turn['id'])->trace;

        expect($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and($trace)->not->toHaveKey('fallback')
            ->and($trace['calls'][0]['hedge'])->toBe(['after' => 0.2, 'sent' => true, 'won' => null])
            ->and($trace['calls'][1])->toMatchArray(['call' => 'understand_retry', 'attempt' => 1])
            ->and($trace['calls'][1])->not->toHaveKey('hedge')
            ->and($trace['stall_retry']['answered'])->toBeTrue()
            ->and($this->calls)->toHaveCount(3);
    });

    it('does not wait for the second when the first fails other than by stalling', function () {
        config(['studio.chat.hedge.understand' => ['after' => 2, 'within' => 8]]);
        ($this->script)([[0, new RuntimeException('down')]]);

        $started = microtime(true);
        $turn = sendWorked('אילו טפסים מזכירים פקס?');

        expect(microtime(true) - $started)->toBeLessThan(1.5)
            ->and($turn)->toMatchArray(['status' => 'failed', 'error_he' => trans('studio.chat.unavailable', [], 'he')])
            ->and($this->calls)->toHaveCount(1);
    });

    it('waits as before when switched off: 18 s, then 15 s on a fresh connection', function () {
        config(['studio.chat.hedge_enabled' => false]);
        ($this->script)([
            [0, new RuntimeException('cURL error 28: Operation timed out after 18001 milliseconds')],
            [0, $this->fax],
        ]);

        $turn = sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $trace = StudioChatMessage::find($turn['id'])->trace;

        expect($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and([($this->cap)(0), ($this->cap)(1)])->toBe([18, 15])
            ->and(array_column($trace['calls'], 'attempt'))->toBe([1, 2])
            ->and($trace['calls'][0])->not->toHaveKey('hedge');
    });

    it('hedges no more calls at once than there are slots, the others waiting as before within the same bound', function () {
        config(['studio.chat.hedge_slots' => 1]);
        $held = \Illuminate\Support\Facades\Cache::lock('studio:chat-hedge:1', 30);
        expect($held->get())->toBeTrue();
        ($this->script)([
            [0, new RuntimeException('cURL error 28: Operation timed out after 7001 milliseconds')],
            [0, $this->fax],
        ]);

        $turn = sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $trace = StudioChatMessage::find($turn['id'])->trace;

        // No slot: asked in turn, never past the hedged call's own bound (6 s, and the second left).
        expect($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and(array_column($trace['calls'], 'attempt'))->toBe([1, 2])
            ->and($trace['calls'][0])->not->toHaveKey('hedge')
            ->and(($this->cap)(0))->toBeLessThanOrEqual(7)
            ->and(($this->cap)(1))->toBeLessThanOrEqual(7);

        // A slot frees with its call.
        $held->release();
        ($this->script)([[0, $this->fax]]);
        $hedged = StudioChatMessage::find(sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?')['id'])->trace;
        expect($hedged['calls'][0]['hedge'])->toBe(['after' => 0.2, 'sent' => false, 'won' => 'first'])
            ->and(\Illuminate\Support\Facades\Cache::lock('studio:chat-hedge:1', 30)->get())->toBeTrue();
    });

    it('is switched off without a deploy, and back to what the config says', function () {
        $this->artisan('studio:hedge --status')->expectsOutputToContain('switch: on (never switched)')
            ->expectsOutputToContain('understand: asked again after 0.2 s, both over by 6 s')->expectsOutputToContain('compile: not hedged')
            ->expectsOutputToContain('hedged: yes')->assertSuccessful();
        $this->artisan('studio:hedge --off')->expectsOutputToContain('switch: off (since ')->expectsOutputToContain('hedged: no (waits 18 s + 15 s)')->assertSuccessful();

        ($this->script)([
            [0, new RuntimeException('cURL error 28: Operation timed out after 18001 milliseconds')],
            [0, $this->fax],
        ]);
        $turn = sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?');
        expect($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and([($this->cap)(0), ($this->cap)(1)])->toBe([18, 15])
            ->and(StudioChatMessage::find($turn['id'])->trace['calls'][0])->not->toHaveKey('hedge');

        $this->artisan('studio:hedge --on')->expectsOutputToContain('switch: on (since ')->expectsOutputToContain('hedged: yes')->assertSuccessful();
        expect(\App\Service\Studio\StudioChat::hedgingSwitchedOff())->toBeFalse();
        $this->artisan('studio:hedge --on --off')->assertFailed();
    });

    it('logs each request that reached the provider once - the answer that won, the one left behind as cancelled - and writes neither inside the race', function () {
        // Real completers: the first request is on the wire for 5 s, the hedge's for 0.05 s.
        $answer = $this->fax;
        app()->instance(\App\Service\Studio\StudioCompleterFactory::class, new class ($answer) extends \App\Service\Studio\StudioCompleterFactory {
            private int $made = 0;

            public function __construct(private array $answer)
            {
            }

            public function make(string $model): \App\Service\OpenAi\GptCompleter
            {
                $seconds = $this->made++ === 0 ? 5.0 : 0.05;

                return (new class ($model, $seconds, $this->answer) extends \App\Service\OpenAi\GptCompleter {
                    public function __construct(string $model, private float $seconds, private array $answer)
                    {
                        parent::__construct($model, 'test-key');
                    }

                    protected function createHttpHandler(): \GuzzleHttp\HandlerStack
                    {
                        return \GuzzleHttp\HandlerStack::create(function () {
                            \App\Service\OpenAi\ConcurrentRequests::sleep((int) round($this->seconds * 1000));

                            return \GuzzleHttp\Promise\Create::promiseFor(new \GuzzleHttp\Psr7\Response(200, ['Content-Type' => 'application/json', 'x-request-id' => 'req-hedge'], json_encode([
                                'id' => 'chatcmpl-hedge', 'object' => 'chat.completion', 'created' => 1, 'model' => 'gpt-6.1-sol-2026-09-15',
                                'choices' => [['index' => 0, 'message' => ['role' => 'assistant', 'content' => json_encode($this->answer, JSON_UNESCAPED_UNICODE), 'refusal' => null], 'finish_reason' => 'stop']],
                                'usage' => ['prompt_tokens' => 1_400, 'completion_tokens' => 250, 'total_tokens' => 1_650],
                            ], JSON_UNESCAPED_UNICODE)));
                        });
                    }
                })->setPurpose(\App\Service\AI\Usage\AiUsageAttribution::OPERATION_STUDIO);
            }
        });
        $writes = new ArrayObject();
        \Illuminate\Support\Facades\DB::listen(function (\Illuminate\Database\Events\QueryExecuted $query) use ($writes) {
            if (str_contains($query->sql, 'insert into "ai_usage_events"')) {
                $writes->append(Fiber::getCurrent() !== null ? 'in a fiber' : 'outside');
            }
        });

        $started = microtime(true);
        $turn = sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $trace = StudioChatMessage::find($turn['id'])->trace;
        $rows = \App\Models\AI\AiUsageEvent::query()->orderBy('id')->get();

        expect(microtime(true) - $started)->toBeLessThan(3)
            ->and($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and($trace['calls'][0]['hedge'])->toBe(['after' => 0.2, 'sent' => true, 'won' => 'second'])
            ->and($writes->getArrayCopy())->toBe(['outside'])
            ->and($rows->map->only(['operation', 'step', 'outcome', 'attempt', 'prompt_tokens', 'completion_tokens', 'cost_micros', 'provider_request_id'])->all())->toBe([
                ['operation' => 'studio', 'step' => 'StudioUnderstandPrompt', 'outcome' => 'ok', 'attempt' => 1, 'prompt_tokens' => 1_400, 'completion_tokens' => 250, 'cost_micros' => $rows[0]->cost_micros, 'provider_request_id' => 'req-hedge'],
                ['operation' => 'studio', 'step' => 'StudioUnderstandPrompt', 'outcome' => 'cancelled', 'attempt' => 1, 'prompt_tokens' => null, 'completion_tokens' => null, 'cost_micros' => null, 'provider_request_id' => null],
            ])
            // What the turn's trace says the call used is what the log says the winner used.
            ->and([$trace['calls'][0]['input_tokens'], $trace['calls'][0]['output_tokens']])->toBe([1_400, 250]);
    });
});

/*
 * The stalls of October 21-23 were gpt-6.1-sol's alone (B-F05: never nano's
 * or mini's in the same minutes), so both of a hedged call's requests hung
 * together. Each request of a call - a leg - may ask another model or tier,
 * tuned without a deploy (`studio:ai-calls`); nothing set is exactly as
 * before.
 */
describe('the legs of a call, tuned without a deploy', function () {
    beforeEach(function () {
        config(['studio.chat.hedge_enabled' => true, 'studio.chat.hedge.understand' => ['after' => 0.2, 'within' => 6]]);
        $this->fax = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['any' => [StudioFakes::phrase('בפקס'), StudioFakes::phrase('באמצעות פקס')]])]);
        $this->cap = fn (int $index) => (new ReflectionProperty(\App\Service\OpenAi\GptCompleter::class, 'maximumRequestTimeout'))->getValue($this->calls[$index]);
        // Each understanding call in turn: how long it takes, what it answers or throws, and how far the clock moves.
        $this->script = function (array $calls): void {
            $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) use (&$calls) {
                [$seconds, $outcome, $moved] = (array_shift($calls) ?? throw new RuntimeException('no scripted call')) + [2 => 0];
                \App\Service\OpenAi\ConcurrentRequests::sleep((int) round($seconds * 1000));
                if ($moved > 0) {
                    \Illuminate\Support\Carbon::setTestNow(now()->addSeconds($moved));
                }

                return $outcome instanceof Throwable ? throw $outcome : $outcome;
            });
        };
        $this->stall = fn (int $moved = 0) => [0.4, new RuntimeException('cURL error 28: Operation timed out'), $moved];
        // Each request asked: its model, its tier, and what it said.
        $this->asked = fn () => array_map(fn (ScriptedCompleter $call) => [$call->model(), $call->serviceTier()], $this->calls->getArrayCopy());
        $this->same = fn (int $index) => [$this->calls[$index]->messages, $this->calls[$index]->schema, $this->calls[$index]->system, $this->calls[$index]->reasoning, $this->calls[$index]->maxTokensAsked];
    });

    afterEach(function () {
        \Illuminate\Support\Carbon::setTestNow();
    });

    it('asks every leg as before while nothing is set: one model, the Standard tier, the same request and the same waits', function () {
        \App\Service\Studio\StudioChat::switchStallRetry(true, 'test');
        ($this->script)([($this->stall)(), ($this->stall)(), [0, $this->fax]]);

        $turn = sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $trace = StudioChatMessage::find($turn['id'])->trace;

        expect($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and(($this->asked)())->toBe(array_fill(0, 3, [config('studio.chat.model'), 'default']))
            ->and(($this->same)(1))->toBe(($this->same)(0))
            ->and(($this->same)(2))->toBe(($this->same)(0))
            // The request that reached the provider: the chat's model, at the Standard tier.
            ->and($this->calls[2]->requests[0])->toMatchArray(['model' => config('studio.chat.model'), 'service_tier' => 'default'])
            // 6 s for both, the second sent at 0.2 s; once more for 15 s, on a connection of its own.
            ->and([($this->cap)(0), ($this->cap)(1), ($this->cap)(2)])->toBe([6, 5, 15])
            ->and([$this->calls[0]->usesFreshConnection(), $this->calls[1]->usesFreshConnection()])->toBe([false, true])
            ->and($trace['calls'][0]['hedge'])->toBe(['after' => 0.2, 'sent' => true, 'won' => null])
            ->and(array_column($trace['calls'], 'call'))->toBe(['understand', 'understand_retry']);
    });

    it('asks each leg on the model and the tier set for it, the same request read by the same checks, and says which answered', function () {
        \Illuminate\Support\Facades\Log::spy();
        \App\Service\Studio\StudioAiCalls::set([
            'understand.hedge_model' => 'gpt-5.4-mini', 'understand.hedge_tier' => 'priority',
            'retry.on' => true, 'retry.model' => 'gpt-6-sol', 'retry.tier' => 'priority',
        ], 'test');
        $sol = config('studio.chat.model');

        // The first stuck, the hedge on another model and tier answers.
        ($this->script)([($this->stall)(), [0.05, $this->fax]]);
        $turn = sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $trace = StudioChatMessage::find($turn['id'])->trace;

        expect($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and(($this->asked)())->toBe([[$sol, 'default'], ['gpt-5.4-mini', 'priority']])
            ->and($this->calls[1]->requests[0])->toMatchArray(['model' => 'gpt-5.4-mini', 'service_tier' => 'priority'])
            ->and([$this->calls[1]->messages, $this->calls[1]->schema])->toBe([$this->calls[0]->messages, $this->calls[0]->schema])
            ->and($trace['calls'][0]['legs'])->toBe([['leg' => 'primary', 'model' => $sol, 'tier' => 'default'], ['leg' => 'hedge', 'model' => 'gpt-5.4-mini', 'tier' => 'priority']])
            ->and($trace['understood_by'])->toBe(['call' => 'understand', 'leg' => 'hedge', 'model' => 'gpt-5.4-mini', 'tier' => 'priority']);
        \Illuminate\Support\Facades\Log::shouldHaveReceived('info')->with('Studio model call legs', \Mockery::on(fn (array $context) => $context['call'] === 'understand' && $context['won'] === 'hedge'
            && $context['legs'][1] === ['leg' => 'hedge', 'model' => 'gpt-5.4-mini', 'tier' => 'priority']))->once();

        // Both stuck: once more, on its own model and tier.
        ($this->script)([($this->stall)(), ($this->stall)(), [0, $this->fax]]);
        $turn = sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $trace = StudioChatMessage::find($turn['id'])->trace;

        expect($turn['result'])->toMatchArray(['kind' => 'question', 'count' => 2])
            ->and(($this->asked)())->toBe([[$sol, 'default'], ['gpt-5.4-mini', 'priority'], ['gpt-6-sol', 'priority']])
            ->and($this->calls[2]->requests[0])->toMatchArray(['model' => 'gpt-6-sol', 'service_tier' => 'priority'])
            ->and($trace['calls'][1]['legs'])->toBe([['leg' => 'retry', 'model' => 'gpt-6-sol', 'tier' => 'priority']])
            ->and($trace['understood_by'])->toBe(['call' => 'understand_retry', 'leg' => 'retry', 'model' => 'gpt-6-sol', 'tier' => 'priority']);
        \Illuminate\Support\Facades\Log::shouldHaveReceived('info')->with('Studio model call legs', \Mockery::on(fn (array $context) => $context['call'] === 'understand' && $context['outcome'] === 'stalled' && count($context['legs']) === 2));

        // The first leg's own tier, as set.
        \App\Service\Studio\StudioAiCalls::set(['understand.tier' => 'flex'], 'test');
        ($this->script)([[0, $this->fax]]);
        sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?');
        expect(($this->asked)())->toBe([[$sol, 'flex']]);
    });

    it('asks in order - the first, its hedge, once more - and once more never past the understanding\'s bound', function () {
        // As shipped: hedged for 25 s, then once more for 15 s - 40 s in all, the bound.
        $shipped = require base_path('config/studio.php');
        expect($shipped['chat']['hedge']['understand']['within'] + $shipped['chat']['timeouts']['understand_retry'][0])->toBe(\App\Service\Studio\StudioAiCalls::BUDGET)
            ->and(\App\Service\Studio\StudioAiCalls::budget())->toBe(40);

        \App\Service\Studio\StudioAiCalls::set(['retry.on' => true, 'understand.hedge_within' => 6], 'test');
        // The clock as the scripted stalls move it, and nothing else.
        \Illuminate\Support\Carbon::setTestNow(now());
        // Each leg stuck to its end: 25 s of the bound gone, once more for the 15 s left.
        ($this->script)([($this->stall)(25), ($this->stall)(), [0, $this->fax]]);
        $turn = sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $trace = StudioChatMessage::find($turn['id'])->trace;
        expect(array_column($trace['calls'], 'call'))->toBe(['understand', 'understand_retry'])
            ->and(array_merge(...array_column($trace['calls'], 'legs')))->toBe([
                ['leg' => 'primary', 'model' => config('studio.chat.model'), 'tier' => 'default'],
                ['leg' => 'hedge', 'model' => config('studio.chat.model'), 'tier' => 'default'],
                ['leg' => 'retry', 'model' => config('studio.chat.model'), 'tier' => 'default'],
            ])
            ->and(($this->cap)(2))->toBe(15);

        // 32 s gone: once more for the 9 s left (of 40, and the second every bound is given), not 15.
        ($this->script)([($this->stall)(32), ($this->stall)(), [0, $this->fax]]);
        sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?');
        expect(($this->cap)(2))->toBe(9);

        // 37 s gone: too little left to ask once more - the stall's fallback.
        ($this->script)([($this->stall)(37), ($this->stall)()]);
        $turn = sendWorked('אילו טפסים עדיין מציעים לשלוח בפקס?');
        $trace = StudioChatMessage::find($turn['id'])->trace;
        expect($this->calls)->toHaveCount(2)
            ->and($trace)->toMatchArray(['fallback' => 'literal', 'fallback_cause' => 'stalled'])
            ->and($trace)->not->toHaveKey('stall_retry');

        // The hedge itself never past the bound, as set.
        \App\Service\Studio\StudioAiCalls::set(['understand.hedge_within' => 60, 'budget' => 30], 'test');
        $this->artisan('studio:ai-calls --status')->expectsOutputToContain('both over by 30 s')->expectsOutputToContain('end within 30 s')->assertSuccessful();
    });

    it('never keeps what another model read: it answers its turn, and the chat\'s model reads the next', function () {
        config(['studio.chat.understanding_cache' => true]);
        \App\Service\Studio\StudioAiCalls::set(['understand.hedge_model' => 'gpt-5.4-mini', 'retry.on' => true, 'retry.model' => 'gpt-6-sol'], 'test');
        $asked = 'אילו טפסים עדיין מציעים לשלוח בפקס?';

        // Read by the hedge's model, then by the once-more's: neither kept.
        ($this->script)([($this->stall)(), [0.05, $this->fax]]);
        $hedged = StudioChatMessage::find(sendWorked($asked)['id'])->trace;
        ($this->script)([($this->stall)(), ($this->stall)(), [0, $this->fax]]);
        $again = StudioChatMessage::find(sendWorked($asked)['id'])->trace;
        expect($hedged['understood_by']['model'])->toBe('gpt-5.4-mini')
            ->and($again)->not->toHaveKey('understood_from')
            ->and($again['understood_by']['model'])->toBe('gpt-6-sol');

        // The chat's model reads it, and that is kept.
        ($this->script)([[0, $this->fax]]);
        $read = StudioChatMessage::find(sendWorked($asked)['id'])->trace;
        ($this->script)([]);
        $kept = StudioChatMessage::find(sendWorked($asked)['id'])->trace;
        expect($read)->not->toHaveKey('understood_from')
            ->and($read['understood_by'])->toMatchArray(['leg' => 'primary', 'model' => config('studio.chat.model')])
            ->and($kept['understood_from'])->toBe('kept')
            ->and($this->calls)->toHaveCount(0);
    });

    it('is one switch with studio:stall-retry, which an older switch of its own still sets until this one is', function () {
        // Switched on before this setting was one: still on.
        \App\Models\Setting::set(\App\Enums\SettingsKey::STUDIO_STALL_RETRY, ['on' => true, 'by' => 'artisan', 'at' => now()->toIso8601String()]);
        expect(\App\Service\Studio\StudioChat::stallRetryOn())->toBeTrue();

        $this->artisan('studio:stall-retry --off')->expectsOutputToContain('switch: off (since ')->assertSuccessful();
        expect(\App\Service\Studio\StudioAiCalls::get('retry.on'))->toBeFalse()
            ->and(\App\Service\Studio\StudioChat::stallRetryOn())->toBeFalse();

        $this->artisan('studio:ai-calls --set=retry.on=on --set=retry.model=gpt-5.4-mini')
            ->expectsOutputToContain('once more after a stall: on, up to 15 s on gpt-5.4-mini at the default tier')->assertSuccessful();
        $this->artisan('studio:stall-retry --status')->expectsOutputToContain('switch: on (since ')
            ->expectsOutputToContain('asked once more for up to 15 s before its fallback, on gpt-5.4-mini at the default tier')->assertSuccessful();
        expect(\App\Service\Studio\StudioChat::stallRetryOn())->toBeTrue();
    });

    it('takes only what may be set, says how each call is asked, and nothing set is the config', function () {
        $this->artisan('studio:ai-calls --status')
            ->expectsOutputToContain('understand: first on ' . config('studio.chat.model') . ' at the default tier; again after 0.2 s on ' . config('studio.chat.model') . ' at the default tier; both over by 6 s')
            ->expectsOutputToContain('once more after a stall: off, up to 15 s on ' . config('studio.chat.model') . ' at the default tier')
            ->expectsOutputToContain('bound: an understanding\'s requests end within 40 s')
            ->expectsOutputToContain('set: nothing (the config, as before)')->assertSuccessful();

        foreach (['understand.hedge_tier=turbo', 'retry.model=gpt-9', 'budget=3', 'understand.hedge_after=0', 'retry.on=maybe', 'nope=1', 'no-equals'] as $wrong) {
            $this->artisan('studio:ai-calls', ['--set' => [$wrong]])->assertFailed();
        }
        expect(\App\Service\Studio\StudioAiCalls::stored())->toBe([]);

        $this->artisan('studio:ai-calls --set=understand.hedge_tier=priority')->expectsOutputToContain('set: understand.hedge_tier=priority (since ')->assertSuccessful();
        $this->artisan('studio:ai-calls --set=understand.hedge_tier=null')->expectsOutputToContain('set: nothing (the config, as before)')->assertSuccessful();
        $this->artisan('studio:ai-calls --set=retry.tier=flex --reset')->expectsOutputToContain('set: retry.tier=flex (since ')->assertSuccessful();
        $this->artisan('studio:ai-calls --reset')->expectsOutputToContain('set: nothing')->assertSuccessful();
    });
});
