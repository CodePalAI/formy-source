<?php

use App\Jobs\Studio\ForecastStudioRun;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioRun;
use App\Service\Studio\StudioForecaster;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;

/**
 * The forecast: before anyone approves a plan, the engine dry-runs it on a
 * sample of its forms, spread over formats and folders, and the run shows
 * the grades it predicts — for the plan it was made for, and only that one.
 */
beforeEach(function () {
    // These plans ask the legal question (`studio:legal-question --on`); off, the default, is StudioLegalQuestionTest's.
    \App\Service\Studio\StudioLegalQuestion::switchTo(true, 'test');
    Storage::fake();
    StudioFakes::configure();
    config(['studio.forecast.sample' => 4, 'studio.forecast.batch' => 2]);

    $this->documents = [
        'a1.pdf' => 'כללי', 'a2.pdf' => 'כללי', 'a3.pdf' => 'כללי',
        'b1.pdf' => 'מעסיקים', 'b2.pdf' => 'מעסיקים',
        'w1.docx' => 'כללי',
    ];
    $this->grades = ['a2.pdf' => ['red', ['check_text_mupdf']], 'b1.pdf' => ['yellow', ['arabic_review_only']]];
    $this->forecasts = [];

    StudioFakes::engine([
        'inspect' => fn (Request $request) => StudioFakes::inspect([
            'format' => str_ends_with((string) $request['filename'], '.docx') ? 'docx' : 'pdf',
            'text' => 'לשאלות: 02-6709000.',
            'text_excerpt' => 'לשאלות: 02-6709000.',
        ]),
        'forecast' => function (Request $request) {
            $this->forecasts[] = array_column((array) $request['inputs'], 'filename');

            return StudioFakes::forecast($request, fn (array $input) => $this->grades[$input['filename']] ?? ['green']);
        },
    ]);
    [$this->user, $this->workspace] = StudioFakes::actingMember();

    $pages = 0;
    foreach ($this->documents as $name => $folder) {
        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent($name, str_ends_with($name, '.docx') ? DocumentFixtures::docx('לשאלות: 02-6709000.') : DocumentFixtures::pdf(++$pages))],
            'paths' => [$folder . '/' . $name],
        ], ['Accept' => 'application/json'])->assertSuccessful();
    }

    StudioFakes::llm(fn (ScriptedCompleter $call) => match (true) {
        StudioFakes::isUnderstand($call) => StudioFakes::understood('change', [
            'search' => [['kind' => 'phrase'] + StudioFakes::phrase('02-6709000', 'none', true)],
            'ops' => [['op' => 'replace_text', 'find' => ['02-6709000'], 'new_text' => '02-5555555', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
        ]),
        default => StudioFakes::disambiguate($call),
    });
});

function plannedRun(): StudioRun
{
    $turn = test()->postJson(route('studio.chat.store', test()->workspace), ['message' => 'החליפו את 02-6709000 ב-02-5555555'])->assertStatus(202)->json('turn');

    return StudioRun::findOrFail(test()->getJson(route('studio.chat.turns.show', [test()->workspace, $turn['id']]))->json('turn.result.run.id'));
}

it('dry-runs a new plan on a sample spread over formats and folders, and shows what it predicts', function () {
    $run = plannedRun();
    $shown = $this->getJson(route('studio.runs.show', [$this->workspace, $run->id]))->assertOk()->json('run');

    expect($this->forecasts)->toBe([['a1.pdf', 'w1.docx'], ['b1.pdf', 'a2.pdf']])
        ->and($shown['forecast_status'])->toBe('ready')
        ->and($shown['forecast'])->toEqual([
            'sample' => 4, 'documents' => 6, 'exact' => false,
            'green' => 2, 'yellow' => 1, 'red' => 1, 'unchanged' => 0, 'error' => 0,
            'reasons' => ['render_mismatch' => 1, 'review_needed' => 1],
        ])
        ->and($run->fresh()->forecast['plan_hash'])->toBe($run->plan_hash);
});

it('holds an inline forecast call to its byte budget, and sends a form larger than it alone', function () {
    // Inline, every file of a call travels base64-encoded in one JSON body,
    // which PHP holds several times over (FORMY-PHP-4X).
    config(['studio.forecast.batch_bytes' => 1]);
    $run = plannedRun();

    expect($this->forecasts)->toBe([['a1.pdf'], ['w1.docx'], ['b1.pdf'], ['a2.pdf']])
        ->and(StudioRun::find($run->id)->forecast)->toMatchArray(['status' => 'ready', 'sample' => 4]);
});

it('keeps forms that fit the byte budget together in one call', function () {
    $size = fn (string $name): int => (int) StudioDocument::query()->where('original_filename', $name)->firstOrFail()->currentVersion->size;
    $budget = $size('a1.pdf') + $size('w1.docx');
    config(['studio.forecast.batch_bytes' => $budget]);
    plannedRun();

    expect($this->forecasts[0])->toBe(['a1.pdf', 'w1.docx'])
        ->and(array_merge(...$this->forecasts))->toBe(['a1.pdf', 'w1.docx', 'b1.pdf', 'a2.pdf']);
    foreach ($this->forecasts as $call) {
        expect(count($call) === 1 || array_sum(array_map($size, $call)) <= $budget)->toBeTrue();
    }
});

it('puts no byte budget on files the engine fetches by URL', function () {
    config(['studio.forecast.batch_bytes' => 1, 'services.docs_engine.transport' => 'url']);
    plannedRun();

    expect($this->forecasts)->toBe([['a1.pdf', 'w1.docx'], ['b1.pdf', 'a2.pdf']]);
});

it('forecasts again when the plan changes, and never shows a forecast of another plan', function () {
    $run = plannedRun();
    $this->grades = [];
    StudioFakes::engine(['forecast' => fn () => Http::response(['error' => ['code' => 'busy', 'message' => 'busy']], 500)]);

    $this->patchJson(route('studio.runs.plan', [$this->workspace, $run->id]), ['rules' => [['id' => 'r1', 'pairs' => [['find' => '02-6709000', 'replace' => '02-6666666']]]]])->assertOk();
    $shown = $this->getJson(route('studio.runs.show', [$this->workspace, $run->id]))->json('run');

    expect($run->fresh()->plan_hash)->not->toBe($run->plan_hash)
        ->and($shown['forecast'])->toBeNull()
        ->and($shown['forecast_status'])->toBe('failed');
});

it('says nothing when the engine has no forecast, and a scope that fits the sample is tried whole', function () {
    config(['studio.forecast.sample' => 30, 'studio.forecast.batch' => 10]);
    $run = plannedRun();

    expect($this->forecasts)->toHaveCount(1)
        ->and($this->forecasts[0])->toHaveCount(6)
        ->and(StudioRun::find($run->id)->forecast)->toMatchArray(['status' => 'ready', 'exact' => true, 'sample' => 6]);

    StudioFakes::engine(['forecast' => fn () => Http::response(['error' => ['code' => 'not_found']], 404)]);
    $this->patchJson(route('studio.runs.plan', [$this->workspace, $run->id]), ['rules' => [['id' => 'r1', 'pairs' => [['find' => '02-6709000', 'replace' => '02-6666666']]]]])->assertOk();
    $shown = $this->getJson(route('studio.runs.show', [$this->workspace, $run->id]))->json('run');

    expect($shown['forecast'])->toBeNull()
        ->and($shown['forecast_status'])->toBe('unavailable');
});

it('lets the newest forecast asked for in a workspace win, and runs one at a time', function () {
    $first = plannedRun();
    $second = plannedRun();
    $asked = count($this->forecasts);
    Queue::fake([ForecastStudioRun::class]);
    $forecaster = app(StudioForecaster::class);

    // The same plan asked for twice: only the newer job runs it.
    $forecaster->queue($first->fresh());
    $forecaster->queue($first->fresh());
    [$older, $newer] = Queue::pushed(ForecastStudioRun::class)->all();
    $older->handle($forecaster);
    expect(count($this->forecasts))->toBe($asked);

    // Another run asked for since: the older one stops, and says so.
    $forecaster->queue($second->fresh());
    $newer->handle($forecaster);
    expect(count($this->forecasts))->toBe($asked)
        ->and(StudioForecaster::current($first->fresh()))->toMatchArray(['status' => 'failed', 'error' => 'superseded'])
        ->and($this->getJson(route('studio.runs.show', [$this->workspace, $first->id]))->json('run.forecast'))->toBeNull();

    // While one is in flight in the workspace, another waits briefly, then gives up.
    config(['studio.forecast.timeout_seconds' => 11]);
    $forecaster->queue($second->fresh());
    $job = Queue::pushed(ForecastStudioRun::class)->last();
    $lock = Cache::lock('studio:forecast:running:' . $this->workspace->id, 60);
    $lock->get();
    $job->handle($forecaster);
    $lock->release();
    expect(StudioForecaster::current($second->fresh()))->toMatchArray(['status' => 'failed', 'error' => 'busy'])
        ->and(count($this->forecasts))->toBe($asked);
});

it('arrives within its time or not at all, and a forecast cut short is shown as the smaller sample it is', function () {
    $run = plannedRun();
    Queue::fake([ForecastStudioRun::class]);
    $forecaster = app(StudioForecaster::class);

    // Taken up too late.
    $forecaster->queue($run->fresh());
    $this->travel(100)->seconds();
    Queue::pushed(ForecastStudioRun::class)->last()->handle($forecaster);
    expect(StudioForecaster::current($run->fresh()))->toMatchArray(['status' => 'failed', 'error' => 'late']);

    // Never taken up: past its time, it is not "running" any more.
    $forecaster->queue($run->fresh());
    $this->travel(200)->seconds();
    expect($this->getJson(route('studio.runs.show', [$this->workspace, $run->id]))->json('run'))
        ->toMatchArray(['forecast' => null, 'forecast_status' => 'failed']);

    // Cut short after one batch of two: two forms are enough to show, as two.
    config(['studio.forecast.min_sample' => 2, 'studio.forecast.timeout_seconds' => 30]);
    StudioFakes::engine(['forecast' => function (Request $request) {
        $this->travel(30)->seconds();

        return StudioFakes::forecast($request);
    }]);
    $forecaster->queue($run->fresh());
    Queue::pushed(ForecastStudioRun::class)->last()->handle($forecaster);

    expect($this->getJson(route('studio.runs.show', [$this->workspace, $run->id]))->json('run.forecast'))
        ->toMatchArray(['sample' => 2, 'documents' => 6, 'exact' => false, 'green' => 2]);
});

it('tells the engine its time, and leaves out of the sample the forms it had no time left for', function () {
    config(['studio.forecast.min_sample' => 2]);
    $deadlines = [];
    StudioFakes::engine(['forecast' => function (Request $request) use (&$deadlines) {
        $deadlines[] = $request['deadline_seconds'];
        $answer = StudioFakes::forecast($request);
        $answer['results'][1] = ['id' => $answer['results'][1]['id'], 'grade' => 'error', 'error' => ['code' => 'timeout', 'message' => 'deadline passed'], 'seconds' => 0];

        return $answer;
    }]);

    $forecast = StudioRun::find(plannedRun()->id)->forecast;

    expect($deadlines)->not->toBeEmpty()
        ->and(collect($deadlines)->every(fn ($seconds) => is_int($seconds) && $seconds > 0 && $seconds <= 90))->toBeTrue()
        ->and($forecast)->toMatchArray(['status' => 'ready', 'sample' => 2, 'exact' => false, 'green' => 2, 'error' => 0, 'cut_short' => 'timeout']);
});

it('counts a form where legal text waits for a person as yellow, as the run will grade it', function () {
    $this->grades = [];
    $texts = [
        'a1.pdf' => 'המוסד לביטוח לאומי. לשאלות: 02-6709000.',
        'a2.pdf' => 'אני מסכים שהמוסד לביטוח לאומי יפקיד את הכסף לחשבוני.',
    ];
    StudioFakes::engine(['inspect' => fn (Request $request) => StudioFakes::inspect([
        'text' => $texts[(string) $request['filename']] ?? 'טקסט',
        'text_excerpt' => $texts[(string) $request['filename']] ?? 'טקסט',
    ])]);
    \App\Models\Studio\StudioDocument::query()->get()->each(fn ($document) => \Illuminate\Support\Facades\DB::table('studio_document_versions')
        ->where('id', $document->current_version_id)->update(['text_excerpt' => $texts[$document->original_filename] ?? 'טקסט']));
    StudioFakes::llm(fn (ScriptedCompleter $call) => match (true) {
        StudioFakes::isUnderstand($call) => StudioFakes::understood('change', [
            'ops' => [['op' => 'rename_entity', 'find' => ['המוסד לביטוח לאומי'], 'new_text' => 'הביטוח הלאומי', 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
        ]),
        default => throw new RuntimeException('classification waits'),
    });

    $turn = $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'שנו את המוסד לביטוח לאומי להביטוח הלאומי'])->json('turn');
    $run = StudioRun::findOrFail($this->getJson(route('studio.chat.turns.show', [$this->workspace, $turn['id']]))->json('turn.result.run.id'));

    expect($this->getJson(route('studio.runs.show', [$this->workspace, $run->id]))->json('run.forecast'))
        ->toMatchArray(['sample' => 2, 'exact' => true, 'green' => 1, 'yellow' => 1, 'reasons' => ['legal_review' => 1]]);
});
