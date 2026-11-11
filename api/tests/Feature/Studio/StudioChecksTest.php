<?php

use App\Jobs\Studio\InspectStudioDocument;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use App\Service\Studio\StudioInspector;
use App\Service\Studio\StudioVersioning;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\StudioFakes;

/**
 * Library checks: saved questions with a count, counted by code over the
 * stored text and fields, recounted when the library changes.
 */
const CHECK_DOCUMENTS = [
    'fax.pdf' => ['folder' => 'כללי', 'text' => "טופס בקשה.\nניתן לשלוח בפקס 02-6709000 או בדואר רשום.", 'tagged' => true, 'old_logo' => true, 'version' => '04.2019'],
    'both.pdf' => ['folder' => 'כללי', 'text' => 'פנו אלינו לפקס 02 - 670 9000 או בוואטסאפ 050-1234567. המוסד לביטוח לאומי', 'tagged' => false, 'old_logo' => false, 'version' => '01.2026'],
    'name.pdf' => ['folder' => 'מעסיקים', 'text' => 'המוסד לביטוח לאומי. יש להגיש למוסד לביטוח לאומי עד סוף החודש.', 'tagged' => true, 'old_logo' => true, 'version' => '12.2015'],
    'plain.pdf' => ['folder' => 'מעסיקים', 'text' => 'בקשה להחזר הוצאות נסיעה.', 'tagged' => false, 'old_logo' => false, 'version' => null],
];

beforeEach(function () {
    Storage::fake();
    StudioFakes::configure();
    StudioFakes::engine(['inspect' => function (Request $request) {
        $document = CHECK_DOCUMENTS[(string) $request['filename']];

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
    foreach (CHECK_DOCUMENTS as $name => $document) {
        $this->ids[$name] = $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf(++$pages))],
            'paths' => [$document['folder'] . '/' . $name],
        ], ['Accept' => 'application/json'])->json('accepted.0.document.id');
    }
});

describe('checks', function () {
    it('starts a library with no checks: the studio watches nothing unasked, and an empty list costs nothing', function () {
        $response = $this->getJson(route('studio.checks.index', $this->workspace))->assertOk();
        $index = $this->getJson(route('studio.documents.index', [$this->workspace, 'view' => 'index']))->assertOk();

        expect($response->json('status'))->toBe('ready')
            ->and($response->json('total'))->toBe(4)
            ->and($response->json('checks'))->toBe([])
            ->and(\App\Models\Studio\StudioCheck::withTrashed()->count())->toBe(0)
            // The map: no check bits, every form counted by none.
            ->and((array) $index->json('check_bits'))->toBe([])
            ->and(collect($index->json('documents'))->pluck('checks')->unique()->all())->toBe([0]);
    });

    it('hides the checks it used to add by itself, and keeps those people saved', function () {
        // As production holds them: five studio checks, and one a person saved.
        $make = fn (string $slug, bool $default, array $params) => \App\Models\Studio\StudioCheck::query()->create([
            'workspace_id' => $this->workspace->id, 'slug' => $default ? $slug : null, 'kind' => 'phrase_present', 'params' => $params,
            'query' => \App\Service\Studio\StudioChecks::queryFor('phrase_present', $params),
            'signature' => \App\Service\Studio\StudioQuery::signature(\App\Service\Studio\StudioChecks::queryFor('phrase_present', $params)),
            'label_he' => $slug, 'is_default' => $default, 'position' => 0,
        ]);
        $default = $make('old_name', true, ['phrase' => 'המוסד לביטוח לאומי', 'morphology' => 'he_definite_np']);
        $saved = $make('דואר רשום', false, ['phrase' => 'דואר רשום', 'morphology' => 'he_prefixes']);

        expect(collect($this->getJson(route('studio.checks.index', $this->workspace))->json('checks'))->pluck('id')->all())->toBe([$saved->id])
            ->and(array_keys((array) $this->getJson(route('studio.documents.index', [$this->workspace, 'view' => 'index']))->json('check_bits')))->toBe([$saved->id]);
        $this->getJson(route('studio.documents.index', [$this->workspace, 'check' => 'old_name']))->assertOk()->assertJsonCount(0, 'data');
        $this->deleteJson(route('studio.checks.destroy', [$this->workspace, 'old_name']))->assertNotFound();

        // Saved by a person, the same question is theirs: shown, with their label.
        $mine = $this->postJson(route('studio.checks.store', $this->workspace), [
            'kind' => 'phrase_present', 'params' => ['phrase' => 'המוסד לביטוח לאומי', 'morphology' => 'he_definite_np'], 'label_he' => 'השם הישן',
        ])->assertCreated()->json('check');

        expect($mine)->toMatchArray(['id' => $default->id, 'label_he' => 'השם הישן', 'default' => false, 'count' => 2])
            ->and(collect($this->getJson(route('studio.checks.index', $this->workspace))->json('checks'))->pluck('id')->all())->toBe([$saved->id, $default->id]);
    });

    it('describes a check pinned from an answer by the reading the person saw', function () {
        StudioFakes::llm(fn () => StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('דואר רשום') + ['not' => null]]])]));
        $turn = $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'אילו טפסים מזכירים דואר רשום?'])->assertStatus(202)->json('turn');

        $check = $this->postJson(route('studio.checks.store', $this->workspace), ['message_id' => $turn['id']])->assertCreated()->json('check');

        expect($check['description_he'])->toBe('טפסים שמזכירים "דואר רשום"')
            // The question as the person asked it, for "השאלות שלי".
            ->and($check['question_he'])->toBe('אילו טפסים מזכירים דואר רשום?')
            ->and(collect($this->getJson(route('studio.checks.index', $this->workspace))->json('checks'))->firstWhere('id', $check['id'])['question_he'])
            ->toBe('אילו טפסים מזכירים דואר רשום?');
    });

    it('lists what a check counts, and recounts when the library changes', function () {
        $id = $this->postJson(route('studio.checks.store', $this->workspace), [
            'kind' => 'contains_but_not',
            'params' => ['phrase' => 'פקס', 'morphology' => 'he_prefixes', 'without' => 'וואטסאפ', 'without_morphology' => 'he_prefixes'],
            'label_he' => 'פקס בלי וואטסאפ',
        ])->assertCreated()->json('check.id');

        $this->getJson(route('studio.documents.index', [$this->workspace, 'check' => $id]))
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $this->ids['fax.pdf']);

        $this->getJson(route('studio.documents.index', [$this->workspace, 'check' => 'nope']))->assertOk()->assertJsonCount(0, 'data');

        $this->delete(route('studio.documents.destroy', [$this->workspace, $this->ids['fax.pdf']]))->assertOk();
        expect(collect($this->getJson(route('studio.checks.index', $this->workspace))->json('checks'))->firstWhere('id', $id)['count'])->toBe(0);
    });

    it('says how many questions a library may keep once it keeps them all', function () {
        config(['studio.checks.max_per_workspace' => 1]);
        $this->postJson(route('studio.checks.store', $this->workspace), ['kind' => 'old_logo', 'params' => [], 'label_he' => 'עם הלוגו הישן'])->assertCreated();

        $this->postJson(route('studio.checks.store', $this->workspace), ['kind' => 'untagged_pdf', 'params' => [], 'label_he' => 'בלי תגים'])
            ->assertStatus(422)
            ->assertJsonPath('message', trans('studio.checks.too_many', ['count' => 1]));
    });

    it('saves, deduplicates, removes and brings back a check', function () {
        $body = ['kind' => 'phrase_present', 'params' => ['phrase' => 'דואר רשום', 'morphology' => 'he_prefixes'], 'label_he' => 'דואר רשום'];
        $logo = ['kind' => 'old_logo', 'params' => [], 'label_he' => 'עם הלוגו הישן'];

        $id = $this->postJson(route('studio.checks.store', $this->workspace), $body)->assertCreated()
            ->assertJsonPath('check.count', 1)->assertJsonPath('check.default', false)->json('check.id');
        $this->postJson(route('studio.checks.store', $this->workspace), $body)->assertOk()->assertJsonPath('check.id', $id);
        $logoId = $this->postJson(route('studio.checks.store', $this->workspace), $logo)->assertCreated()->assertJsonPath('check.count', 2)->json('check.id');

        $this->deleteJson(route('studio.checks.destroy', [$this->workspace, $id]))->assertNoContent();
        expect(collect($this->getJson(route('studio.checks.index', $this->workspace))->json('checks'))->pluck('id')->all())->toBe([$logoId]);

        $this->postJson(route('studio.checks.store', $this->workspace), $body)->assertCreated()->assertJsonPath('check.id', $id);
        $this->postJson(route('studio.checks.store', $this->workspace), ['kind' => 'phrase_present', 'params' => ['phrase' => '\d+.*'], 'label_he' => 'x'])->assertStatus(422);
    });
});

describe('after a run is approved', function () {
    beforeEach(function () {
        $this->oldName = $this->postJson(route('studio.checks.store', $this->workspace), [
            'kind' => 'phrase_present', 'params' => ['phrase' => 'המוסד לביטוח לאומי', 'morphology' => 'he_definite_np'], 'label_he' => 'השם הישן',
        ])->assertCreated()->json('check.id');
        $this->newName = $this->postJson(route('studio.checks.store', $this->workspace), [
            'kind' => 'phrase_present', 'params' => ['phrase' => 'הביטוח הלאומי', 'morphology' => 'he_definite_np'], 'label_he' => 'השם החדש',
        ])->assertCreated()->json('check.id');

        // A run renamed the two forms that say the old name; read, its
        // versions say the new one.
        $renamed = 'הביטוח הלאומי. יש להגיש לביטוח הלאומי עד סוף החודש.';
        StudioFakes::engine(['inspect' => fn () => StudioFakes::inspect(['text' => $renamed, 'text_excerpt' => $renamed])]);
        $this->run = StudioRun::query()->create([
            'workspace_id' => $this->workspace->id, 'instruction' => 'שנו את המוסד לביטוח לאומי להביטוח הלאומי', 'status' => StudioRun::STATUS_COMPLETED,
        ]);
        $this->renamed = function (string $name): StudioRunItem {
            $document = StudioDocument::find($this->ids[$name]);
            $version = app(StudioVersioning::class)->createVersion($document, $document->currentVersion, '%PDF-1.7 renamed', 'pdf', $this->run);

            return StudioRunItem::query()->create([
                'run_id' => $this->run->id, 'document_id' => $document->id, 'is_preview' => false,
                'base_version_id' => $document->current_version_id, 'result_version_id' => $version->id,
                'status' => StudioRunItem::STATUS_GREEN, 'grade' => StudioRunItem::GRADE_GREEN, 'finished_at' => now(),
            ]);
        };
        $this->approve = fn (StudioRunItem $item) => $this->postJson(route('studio.runs.items.approve', [$this->workspace, $this->run->id, $item->id]))->assertOk();
        $this->counts = function (): array {
            $response = $this->getJson(route('studio.checks.index', $this->workspace))->assertOk();

            return ['status' => $response->json('status')] + collect($response->json('checks'))->pluck('count', 'id')->all();
        };
    });

    it('recounts a saved question after each approval, even within the second of the count before it', function () {
        $both = ($this->renamed)('both.pdf');
        $name = ($this->renamed)('name.pdf');
        $index = fn () => $this->getJson(route('studio.documents.index', [$this->workspace, 'view' => 'index']))->assertOk();
        $bits = fn ($response) => collect($response->json('documents'))->pluck('checks', 'id')->only([$this->ids['both.pdf'], $this->ids['name.pdf']])->all();

        expect(($this->counts)())->toBe(['status' => 'ready', $this->oldName => 2, $this->newName => 0]);

        // Every write from here on lands in one second, as approve-green's do.
        $this->freezeSecond();

        ($this->approve)($both);
        $first = $index();
        expect(($this->counts)())->toBe(['status' => 'ready', $this->oldName => 1, $this->newName => 1])
            ->and($bits($first))->toBe([$this->ids['both.pdf'] => 0b10, $this->ids['name.pdf'] => 0b01]);

        // Kept under the library's latest change, to the second, the count
        // before this approval was still the answer: 1 and 1.
        ($this->approve)($name);
        $second = $index();
        expect(($this->counts)())->toBe(['status' => 'ready', $this->oldName => 0, $this->newName => 2])
            ->and($bits($second))->toBe([$this->ids['both.pdf'] => 0b10, $this->ids['name.pdf'] => 0b10])
            ->and($second->headers->get('ETag'))->not->toBe($first->headers->get('ETag'));
    });

    it('counts the saved questions back after a rejection and after the whole run is undone, within the same second', function () {
        $both = ($this->renamed)('both.pdf');
        $name = ($this->renamed)('name.pdf');
        $this->freezeSecond();

        ($this->approve)($both);
        ($this->approve)($name);
        expect(($this->counts)())->toBe(['status' => 'ready', $this->oldName => 0, $this->newName => 2]);

        $this->postJson(route('studio.runs.items.reject', [$this->workspace, $this->run->id, $both->id]))->assertOk();
        expect(($this->counts)())->toBe(['status' => 'ready', $this->oldName => 1, $this->newName => 1]);

        $this->postJson(route('studio.runs.rollback', [$this->workspace, $this->run->id]))->assertOk()->assertJsonPath('restored', 1);
        expect(($this->counts)())->toBe(['status' => 'ready', $this->oldName => 2, $this->newName => 0])
            ->and(collect($this->getJson(route('studio.documents.index', [$this->workspace, 'view' => 'index']))->json('documents'))
                ->pluck('checks', 'id')->only([$this->ids['both.pdf'], $this->ids['name.pdf']])->all())
            ->toBe([$this->ids['both.pdf'] => 0b01, $this->ids['name.pdf'] => 0b01]);
    });

    it('counts a form approved before its new version was read by that text once it is, computing until then', function () {
        // The run's versions not read yet: their reading waits on the queue.
        Queue::fake([InspectStudioDocument::class]);
        $item = ($this->renamed)('name.pdf');
        $this->freezeSecond();

        ($this->approve)($item);
        // Not read, the form says nothing yet: not counted by either name.
        expect(($this->counts)())->toBe(['status' => 'computing', $this->oldName => 1, $this->newName => 0]);

        // Read within the same second as the count before.
        app(StudioInspector::class)->inspect(StudioDocumentVersion::query()->findOrFail($item->result_version_id));

        expect(($this->counts)())->toBe(['status' => 'ready', $this->oldName => 1, $this->newName => 1]);
    });
});
