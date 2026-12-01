<?php

use App\Models\Studio\StudioConversation;
use App\Models\Studio\StudioRun;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/*
 * The client review (October 23): «שינוי בטפסים האלה…» on an empty pin sent a
 * change with no selection at all, which the server read as the whole
 * library. The client no longer does; the server holds the line too. A
 * selection that names its forms and holds none - an empty list, forms
 * since deleted, another workspace's - is a 422, never the library. No
 * selection at all still means the library, on purpose.
 */
beforeEach(function () {
    // Said as a person reads it.
    config(['app.locale' => 'he']);
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine(['inspect' => fn () => StudioFakes::inspect(['text' => 'יש לשלוח בפקס.', 'text_excerpt' => 'יש לשלוח בפקס.'])]);
    [$this->user, $this->workspace] = StudioFakes::actingMember();
    $this->form = $this->post(route('studio.documents.store', $this->workspace), [
        'files' => [UploadedFile::fake()->createWithContent('a.pdf', DocumentFixtures::pdf(1))],
    ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    $this->calls = StudioFakes::llm(fn (ScriptedCompleter $call) => throw new RuntimeException('no model call for a selection with no forms'));
    // A form no longer in the library, or never in this one.
    $this->gone = (string) \Illuminate\Support\Str::uuid();
});

it('refuses a chat message about a selection with no forms, keeping nothing, and takes one about the library', function () {
    $conversations = StudioConversation::query()->count();

    $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'החליפו את הפקס בוואטסאפ', 'scope' => ['document_ids' => []]])
        ->assertStatus(422)->assertJsonPath('message', 'לא נבחרו טפסים.');
    $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'החליפו את הפקס בוואטסאפ', 'scope' => ['document_ids' => [$this->gone]]])
        ->assertStatus(422)->assertJsonPath('message', 'לא נבחרו טפסים.');
    // A filter no form matches is a selection with none, too.
    $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'החליפו את הפקס בוואטסאפ', 'scope' => ['filter' => ['folder' => 'אין כזו']]])
        ->assertStatus(422)->assertJsonPath('message', 'לא נבחרו טפסים.');

    expect(StudioConversation::query()->count())->toBe($conversations)
        ->and($this->calls)->toHaveCount(0);

    // No selection: the library, on purpose. A selection with its forms: those.
    \Illuminate\Support\Facades\Queue::fake();
    $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'החליפו את הפקס בוואטסאפ'])->assertStatus(202);
    $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'החליפו את הפקס בוואטסאפ', 'scope' => ['document_ids' => [$this->form]]])->assertStatus(202);
});

it('refuses a query over a selection with no forms, and answers one over the library', function () {
    $query = StudioFakes::dsl(['all' => [StudioFakes::phrase('בפקס')]]);

    $this->postJson(route('studio.query', $this->workspace), ['query' => $query, 'scope' => ['document_ids' => []]])
        ->assertStatus(422)->assertJsonPath('message', 'לא נבחרו טפסים.');
    $this->postJson(route('studio.query', $this->workspace), ['query' => $query, 'scope' => ['document_ids' => [$this->gone]]])
        ->assertStatus(422)->assertJsonPath('message', 'לא נבחרו טפסים.');

    $this->postJson(route('studio.query', $this->workspace), ['query' => $query])->assertOk()->assertJsonPath('count', 1);
    $this->postJson(route('studio.query', $this->workspace), ['query' => $query, 'scope' => ['document_ids' => [$this->form]]])->assertOk()->assertJsonPath('count', 1);
});

it('refuses a change over a selection with no forms, and makes one over the library', function () {
    $runs = StudioRun::query()->count();

    $this->postJson(route('studio.runs.store', $this->workspace), ['instruction' => 'החליפו את הפקס בוואטסאפ', 'document_ids' => []])
        ->assertStatus(422)->assertJsonPath('errors.document_ids.0', 'לא נבחרו טפסים לשינוי.');
    $this->postJson(route('studio.runs.store', $this->workspace), ['instruction' => 'החליפו את הפקס בוואטסאפ', 'document_ids' => [$this->gone]])
        ->assertStatus(422)->assertJsonPath('message', 'לא נבחרו טפסים לשינוי.');
    $this->postJson(route('studio.runs.store', $this->workspace), ['instruction' => 'החליפו את הפקס בוואטסאפ', 'filter' => ['folder' => 'אין כזו']])
        ->assertStatus(422)->assertJsonPath('message', 'לא נבחרו טפסים לשינוי.');
    expect(StudioRun::query()->count())->toBe($runs);
});
