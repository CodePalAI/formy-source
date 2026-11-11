<?php

use App\Models\Studio\StudioChatMessage;
use App\Service\Studio\StudioStorage;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use PhpOffice\PhpSpreadsheet\IOFactory;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/**
 * "ייצוא רשימה ל-Excel": an answer's forms as a right-to-left sheet, one row
 * per form in the answer's order, every cell text.
 */
const LIST_EXPORT_DOCUMENTS = [
    'fax.pdf' => ['folder' => 'כללי', 'code' => '100', 'text' => "טופס בקשה.\nאת הטופס יש לשלוח בדואר או בפקס 02-6709000.", 'version' => '04.2019'],
    'both.pdf' => ['folder' => 'כללי', 'code' => '200', 'text' => 'פנו אלינו לפקס 02-6709000 או בוואטסאפ 050-1234567.', 'version' => '01.2026'],
    'plain.pdf' => ['folder' => 'מעסיקים', 'code' => '300', 'text' => 'בקשה להחזר הוצאות נסיעה.', 'version' => null],
];

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine(['inspect' => function (Request $request) {
        $document = LIST_EXPORT_DOCUMENTS[(string) $request['filename']];

        return StudioFakes::inspect(['text' => $document['text'], 'text_excerpt' => $document['text'], 'form_code' => $document['code'], 'version_label' => $document['version']]);
    }]);
    [$this->user, $this->workspace] = StudioFakes::actingMember();

    $this->ids = [];
    $pages = 0;
    foreach (LIST_EXPORT_DOCUMENTS as $name => $document) {
        $this->ids[$name] = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf(++$pages))],
            'paths' => [$document['folder'] . '/' . $name],
        ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    }

    $this->understood = [];
    StudioFakes::llm(fn (ScriptedCompleter $call) => array_shift($this->understood) ?? throw new RuntimeException('no scripted understanding'));
    $this->travelTo(now()->setDate(2026, 10, 16)->setTime(9, 30));
});

/** The sheet the last export stored. */
function listSheet(): \PhpOffice\PhpSpreadsheet\Worksheet\Worksheet
{
    $disk = Storage::disk(app(StudioStorage::class)->diskName());
    $files = $disk->allFiles('studio/' . test()->workspace->id . '/exports/lists');
    expect($files)->toHaveCount(1);

    return IOFactory::load($disk->path($files[0]))->getActiveSheet();
}

function listRows(\PhpOffice\PhpSpreadsheet\Worksheet\Worksheet $sheet): array
{
    $rows = [];
    for ($row = 4; $row <= $sheet->getHighestRow(); $row++) {
        $rows[] = array_map(static fn (string $letter) => (string) $sheet->getCell($letter . $row)->getValue(), range('A', 'H'));
    }

    return $rows;
}

it('writes an answer\'s forms from its turn: its order, its passages, its question as the title', function () {
    $this->understood[] = StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('פקס') + ['not' => null]]])]);
    $turn = $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'אילו טפסים עדיין מזכירים "פקס"?'])->assertStatus(202)->json('turn');
    $answer = StudioChatMessage::find($turn['id'])->payload;

    $response = $this->postJson(route('studio.exports.list', $this->workspace), ['turn_id' => $turn['id']])
        ->assertCreated()
        ->assertJsonPath('count', 2)
        ->assertJsonPath('filename', 'אילו-טפסים-עדיין-מזכירים-פקס-2026-10-16.xlsx');
    expect($response->json('url'))->toBeString()->not->toBeEmpty()
        ->and($response->json('expires_at'))->toBeString();

    $sheet = listSheet();
    expect($sheet->getRightToLeft())->toBeTrue()
        ->and($sheet->getCell('A1')->getValue())->toBe('אילו טפסים עדיין מזכירים "פקס"?')
        ->and($sheet->getCell('A2')->getValue())->toBe('2 טפסים · 16.10.2026')
        ->and(array_map(static fn (string $letter) => $sheet->getCell($letter . '3')->getValue(), range('A', 'H')))
        ->toBe(['מספר טופס', 'שם הטופס', 'תיקייה', 'פורמט', 'תאריך גרסה', 'שפה', 'קטע לדוגמה', 'קישור לטופס']);

    $rows = listRows($sheet);
    // In the answer's order, each with what the library knows and where the word is.
    expect(array_column($rows, 0))->toBe(array_map(fn (string $id) => array_search($id, $this->ids, true) === 'fax.pdf' ? '100' : '200', $answer['document_ids']))
        ->and($rows[0][2])->toBe('כללי')
        ->and($rows[0][3])->toBe('PDF')
        ->and($rows[0][5])->toBe('עברית')
        ->and($rows[0][6])->toContain('פקס')
        ->and($rows[0][7])->toBe('פתיחה בסטודיו')
        // Opened in this workspace, whichever one the person has open.
        ->and($sheet->getCell('H4')->getHyperlink()->getUrl())->toBe(front_url('/studio/documents/' . $answer['document_ids'][0] . '?workspace_id=' . $this->workspace->id));
});

it('writes forms the client sends, with a query\'s passages, a title it gives, and every cell as text', function () {
    \App\Models\Studio\StudioDocument::query()->whereKey($this->ids['plain.pdf'])->update(['language' => 'ar']);
    \App\Models\Studio\StudioDocument::query()->whereKey($this->ids['fax.pdf'])->update(['language' => 'mixed']);
    $response = $this->postJson(route('studio.exports.list', $this->workspace), [
        'document_ids' => [$this->ids['plain.pdf'], $this->ids['fax.pdf']],
        'query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('בקשה') + ['not' => null]]]),
        'title_he' => '=HYPERLINK("https://example.test","טפסים")',
    ])->assertCreated()->assertJsonPath('count', 2);

    $sheet = listSheet();
    $rows = listRows($sheet);

    expect(array_column($rows, 0))->toBe(['300', '100'])
        ->and($rows[0][4])->toBe('')
        ->and($rows[0][6])->toContain('בקשה')
        ->and($rows[1][4])->toBe('04.2019')
        ->and([$rows[0][5], $rows[1][5]])->toBe(['ערבית', 'עברית וערבית'])
        // A title that reads like a formula is kept as text.
        ->and($sheet->getCell('A1')->getDataType())->toBe(\PhpOffice\PhpSpreadsheet\Cell\DataType::TYPE_STRING)
        ->and($sheet->getCell('A1')->getValue())->toBe('=HYPERLINK("https://example.test","טפסים")')
        ->and($response->json('filename'))->toBe('HYPERLINK-https-example-test-טפסים-2026-10-16.xlsx');
});

it('writes a query\'s forms, titled by its reading, and refuses an empty list, too many forms, and another workspace\'s answer', function () {
    $this->postJson(route('studio.exports.list', $this->workspace), [
        'query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('וואטסאפ') + ['not' => null]]]),
    ])->assertCreated()->assertJsonPath('count', 1);
    expect(listSheet()->getCell('A1')->getValue())->toBe('טפסים שמזכירים "וואטסאפ"');

    $this->postJson(route('studio.exports.list', $this->workspace), ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('אין כזה') + ['not' => null]]])])
        ->assertStatus(422)->assertJsonPath('message', trans('studio.export.empty'));
    $this->postJson(route('studio.exports.list', $this->workspace), [])->assertStatus(422);

    config(['studio.exports.max_documents' => 1]);
    $this->postJson(route('studio.exports.list', $this->workspace), ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('פקס') + ['not' => null]]])])
        ->assertStatus(422)->assertJsonPath('message', trans('studio.export.too_many', ['count' => 1]));
    config(['studio.exports.max_documents' => 2000]);

    $other = StudioChatMessage::query()->create([
        'workspace_id' => $this->createUserWorkspace($this->createUser())->id,
        'conversation_id' => \App\Models\Studio\StudioConversation::query()->create(['workspace_id' => $this->workspace->id])->id,
        'role' => StudioChatMessage::ROLE_ASSISTANT, 'status' => 'done', 'text' => '',
        'payload' => ['request' => 'x', 'document_ids' => [$this->ids['fax.pdf']]],
    ]);
    $this->postJson(route('studio.exports.list', $this->workspace), ['turn_id' => $other->id])->assertNotFound();
    $this->postJson(route('studio.exports.list', $this->workspace), ['turn_id' => (string) \Illuminate\Support\Str::uuid()])->assertNotFound();
});

it('is open only where the studio is', function () {
    app(\App\Service\Studio\StudioAccess::class)->disable($this->workspace);

    $this->postJson(route('studio.exports.list', $this->workspace), ['document_ids' => [$this->ids['fax.pdf']]])->assertForbidden();
    expect(Storage::disk(app(StudioStorage::class)->diskName())->allFiles('studio/' . $this->workspace->id . '/exports/lists'))->toBe([]);
});
