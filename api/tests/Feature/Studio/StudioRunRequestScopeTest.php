<?php

use App\Models\Studio\StudioRun;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/*
 * The client review (October 23): «הכנת מתווה מחדש» on the run page, after
 * `plan_stale`, sent the request again with no scope, so a change asked of
 * three forms was planned again over the whole library. The run now says
 * how its request was asked (`scope.request`, in `POST /chat`'s own shape):
 * null only when it was asked of the whole library on purpose, else the
 * forms it named or the folder it was asked in, never only the forms the
 * plan narrowed to, and never more than the run was about.
 */
beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    $this->texts = [
        'a.pdf' => 'את הטופס יש לשלוח בדואר, בפקס או בתיבת השירות של הסניף.',
        'b.pdf' => 'את הטופס יש לשלוח בדואר, בפקס או בתיבת השירות.',
        'c.pdf' => 'טופס בקשה בלי פקס בכלל.',
        'd.pdf' => 'את הטופס יש לשלוח בדואר, בפקס או בתיבת השירות.',
    ];
    StudioFakes::engine(['inspect' => fn (Request $request) => StudioFakes::inspect([
        'text' => $this->texts[(string) $request['filename']],
        'text_excerpt' => $this->texts[(string) $request['filename']],
    ])]);
    [$this->user, $this->workspace] = StudioFakes::actingMember();

    $this->ids = [];
    $pages = 0;
    foreach (array_keys($this->texts) as $name) {
        $this->ids[$name] = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf(++$pages))],
            'folder' => in_array($name, ['b.pdf', 'd.pdf'], true) ? 'אבטלה' : 'כללי',
        ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    }
    // A list item taken out is planned by code: no model call.
    $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => throw new RuntimeException('no model call for a list removal'));

    $this->change = function (array $extra = []): array {
        $response = $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'הסירו את "בפקס" מהוראות המשלוח'] + $extra)->assertStatus(202);
        $turn = $this->getJson(route('studio.chat.turns.show', [$this->workspace, $response->json('turn.id')]))->assertOk()->json('turn');
        $runId = $turn['result']['run']['id'] ?? throw new RuntimeException(json_encode($turn, JSON_UNESCAPED_UNICODE));

        return $this->getJson(route('studio.runs.show', [$this->workspace, $runId]))->assertOk()->json('run');
    };
});

it('gives a change asked of the whole library back as the library, and one asked of named forms as those forms', function () {
    // Asked of the library: planned again, it is asked of the library again.
    $run = ($this->change)();
    expect($run['scope']['request'])->toBeNull()
        ->and($run['scope']['document_count'])->toBe(3)
        ->and($this->calls)->toHaveCount(0);

    // Asked of three forms, planned for the two that print the list: the three, as asked.
    $asked = [$this->ids['a.pdf'], $this->ids['b.pdf'], $this->ids['c.pdf']];
    $run = ($this->change)(['scope' => ['document_ids' => $asked]]);
    expect($run['scope']['document_count'])->toBe(2)
        ->and($run['scope']['request'])->toBe(['document_ids' => $asked]);

    // What the client sends back is taken as asked: the same forms, the same plan.
    $again = $this->postJson(route('studio.chat.store', $this->workspace), ['message' => $run['instruction'], 'scope' => $run['scope']['request']])->assertStatus(202);
    $runId = $this->getJson(route('studio.chat.turns.show', [$this->workspace, $again->json('turn.id')]))->json('turn.result.run.id');
    expect(StudioRun::find($runId)->scopedDocumentIds())->toEqualCanonicalizing([$this->ids['a.pdf'], $this->ids['b.pdf']]);
});

it('gives a change asked in a folder back as that folder', function () {
    $run = ($this->change)(['scope' => ['filter' => ['folder' => 'אבטלה']]]);

    expect($run['scope']['document_count'])->toBe(2)
        ->and($run['scope']['request'])->toBe(['filter' => ['folder' => 'אבטלה']]);
});

it('says how a run made without the chat was asked, and never more than it was about', function () {
    \Illuminate\Support\Facades\Queue::fake();
    $show = fn (string $id) => $this->getJson(route('studio.runs.show', [$this->workspace, $id]))->assertOk()->json('run.scope.request');

    $library = $this->postJson(route('studio.runs.store', $this->workspace), ['instruction' => 'החליפו את הפקס בוואטסאפ'])->assertCreated()->json('run.id');
    $named = $this->postJson(route('studio.runs.store', $this->workspace), ['instruction' => 'החליפו את הפקס בוואטסאפ', 'document_ids' => [$this->ids['c.pdf'], $this->ids['a.pdf']]])->assertCreated()->json('run.id');
    $folder = $this->postJson(route('studio.runs.store', $this->workspace), ['instruction' => 'החליפו את הפקס בוואטסאפ', 'filter' => ['folder' => 'כללי']])->assertCreated()->json('run.id');

    expect($show($library))->toBeNull()
        ->and($show($named))->toEqualCanonicalizing(['document_ids' => [$this->ids['a.pdf'], $this->ids['c.pdf']]])
        ->and($show($folder))->toBe(['filter' => ['folder' => 'כללי']]);

    // A run from before the request was kept: its own forms, never the library.
    $old = StudioRun::find($library);
    $old->forceFill(['scope' => array_diff_key($old->scope, ['library' => true])])->save();
    expect($show($library))->toEqualCanonicalizing(['document_ids' => array_values($this->ids)]);

    // The list stays light: the forms come with the run itself.
    expect(collect($this->getJson(route('studio.runs.index', $this->workspace))->assertOk()->json('data'))->pluck('scope')->filter(fn (array $scope) => array_key_exists('request', $scope))->all())->toBe([]);
});

it('gives each message of a reopened conversation back with the selection it was asked with', function () {
    \Illuminate\Support\Facades\Queue::fake();
    $ask = fn (string $message, array $extra = []) => $this->postJson(route('studio.chat.store', $this->workspace), ['message' => $message] + $extra)->assertStatus(202);
    $asked = [$this->ids['a.pdf'], $this->ids['c.pdf']];

    $first = $ask('אילו מהם מזכירים פקס?', ['scope' => ['document_ids' => $asked]]);
    $conversation = $first->json('conversation_id');
    $ask('ובתיקיית אבטלה?', ['conversation_id' => $conversation, 'scope' => ['filter' => ['folder' => 'אבטלה']]]);
    $ask('ובכל הספרייה?', ['conversation_id' => $conversation]);
    $show = fn () => collect($this->getJson(route('studio.chat.show', [$this->workspace, $conversation]))->assertOk()->json('conversation.messages'));

    $messages = $show();
    $users = $messages->where('role', 'user')->values();
    expect($first->json('user_message.scope'))->toBe(['document_ids' => $asked])
        ->and($messages->pluck('role')->all())->toBe(['user', 'assistant', 'user', 'assistant', 'user', 'assistant'])
        ->and($users->pluck('text')->all())->toBe(['אילו מהם מזכירים פקס?', 'ובתיקיית אבטלה?', 'ובכל הספרייה?'])
        // POST /chat's own scope, to ask again over the same forms: null is the whole library, on purpose.
        ->and($users[0]['scope'])->toBe(['document_ids' => $asked])
        ->and($users[1]['scope'])->toBe(['filter' => ['folder' => 'אבטלה']])
        ->and($users[2])->toHaveKey('scope')
        ->and($users[2]['scope'])->toBeNull()
        ->and($messages->where('role', 'assistant')->contains(fn (array $message) => array_key_exists('scope', $message)))->toBeFalse();

    // A turn kept before its selection was: its message says nothing of a scope, never "the library".
    $turn = \App\Models\Studio\StudioChatMessage::query()->where('conversation_id', $conversation)->where('role', 'assistant')->orderBy('created_at')->orderBy('id')->first();
    $turn->forceFill(['payload' => array_diff_key((array) $turn->payload, ['selection' => true])])->save();
    expect($show()->where('role', 'user')->values()[0])->not->toHaveKey('scope');
});

// The API review (October 23): a selection made under a filter («all the forms in אבטלה») reached
// POST /query as its filter, which was dropped: the answer, and a change made from it, took the library.
it('answers a query over the forms of the filter it was asked under, never the library', function () {
    config(['app.locale' => 'he']);
    $query = StudioFakes::dsl(['all' => [StudioFakes::phrase('בפקס')]]);
    $ask = fn (array $extra = []) => $this->postJson(route('studio.query', $this->workspace), ['query' => $query] + $extra);

    $ask()->assertOk()->assertJsonPath('count', 3)->assertJsonPath('total', 4);
    // "All the forms in אבטלה", as the client sends them.
    $ask(['scope' => ['filter' => ['folder' => 'אבטלה']]])->assertOk()->assertJsonPath('count', 2)->assertJsonPath('total', 2);
    // Forms named come first, as in the chat.
    $ask(['scope' => ['document_ids' => [$this->ids['a.pdf']], 'filter' => ['folder' => 'אבטלה']]])->assertOk()->assertJsonPath('count', 1)->assertJsonPath('total', 1);
    // A filter no form matches is a selection with none: refused, never the library.
    $ask(['scope' => ['filter' => ['folder' => 'אין כזו']]])->assertStatus(422)->assertJsonPath('message', 'לא נבחרו טפסים.');
    // Its fields are checked as the chat checks them.
    $ask(['scope' => ['filter' => ['format' => 'xls']]])->assertStatus(422)->assertJsonValidationErrors(['scope.filter.format']);
});

// The API re-review (October 23): each message took the next row's turn, so two messages sent at
// once in one conversation could take each other's selection.
it('gives each message the selection of the turn that answers it, even when two were sent at once', function () {
    \Illuminate\Support\Facades\Queue::fake();
    $first = $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'אילו מהם מזכירים פקס?', 'scope' => ['document_ids' => [$this->ids['a.pdf']]]])->assertStatus(202);
    $conversation = $first->json('conversation_id');
    $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'ובתיקיית אבטלה?', 'conversation_id' => $conversation, 'scope' => ['filter' => ['folder' => 'אבטלה']]])->assertStatus(202);

    // Sent at once: both messages kept before either turn.
    $rows = \App\Models\Studio\StudioChatMessage::query()->where('conversation_id', $conversation)->get()->keyBy(fn ($message) => ($message->role === 'user' ? 'user:' : 'turn:') . ($message->role === 'user' ? $message->text : $message->payload['request']));
    $at = now()->subMinute();
    foreach (['user:אילו מהם מזכירים פקס?', 'user:ובתיקיית אבטלה?', 'turn:אילו מהם מזכירים פקס?', 'turn:ובתיקיית אבטלה?'] as $step => $key) {
        \App\Models\Studio\StudioChatMessage::query()->whereKey($rows[$key]->id)->update(['created_at' => $at->copy()->addSeconds($step)]);
    }
    $scopes = fn () => collect($this->getJson(route('studio.chat.show', [$this->workspace, $conversation]))->assertOk()->json('conversation.messages'))
        ->where('role', 'user')->mapWithKeys(fn (array $message) => [$message['text'] => $message['scope'] ?? 'unknown'])->all();

    $own = ['אילו מהם מזכירים פקס?' => ['document_ids' => [$this->ids['a.pdf']]], 'ובתיקיית אבטלה?' => ['filter' => ['folder' => 'אבטלה']]];
    expect($scopes())->toBe($own);

    // Turns kept before they named their message: each its own words'.
    foreach (['turn:אילו מהם מזכירים פקס?', 'turn:ובתיקיית אבטלה?'] as $key) {
        $turn = $rows[$key]->fresh();
        $turn->forceFill(['payload' => array_diff_key((array) $turn->payload, ['user_message_id' => true])])->save();
    }
    expect($scopes())->toBe($own);
});
