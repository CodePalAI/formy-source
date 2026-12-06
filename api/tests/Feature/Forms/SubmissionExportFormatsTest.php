<?php

use App\Jobs\Form\ExportFormSubmissionsJob;
use App\Models\Forms\FormSubmissionFile;
use App\Service\Forms\FormExportService;
use App\Service\Forms\SubmissionExportWriter;
use App\Service\Forms\SubmissionExportWorkDirectory;
use App\Service\Forms\SubmissionFileRegistryService;
use App\Service\Storage\FileUploadPathService;
use App\Services\Pdf\SubmissionPdfPathResolver;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Pdf\PdfDriver;
use Illuminate\Cache\Events\KeyWritten;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use PhpOffice\PhpSpreadsheet\IOFactory;
use Vinkla\Hashids\Facades\Hashids;

beforeEach(function () {
    $this->exportWorkRoot = Storage::fake('export-work-tests')->path('generation');
    File::ensureDirectoryExists($this->exportWorkRoot);
    app()->instance(SubmissionExportWorkDirectory::class, new SubmissionExportWorkDirectory($this->exportWorkRoot));
    $this->exportUser = $this->actingAsProUser();
    $this->exportWorkspace = $this->createUserWorkspace($this->exportUser);
    $this->exportForm = $this->createForm($this->exportUser, $this->exportWorkspace, [
        'properties' => [
            ['id' => 'name', 'name' => 'שם מלא', 'type' => 'text'],
            ['id' => 'phone', 'name' => 'Phone', 'type' => 'phone_number'],
            ['id' => 'number', 'name' => 'Number', 'type' => 'number'],
            ['id' => 'choices', 'name' => 'Choices', 'type' => 'multi_select'],
            ['id' => 'checked', 'name' => 'Checked', 'type' => 'checkbox'],
            ['id' => 'file', 'name' => 'Upload', 'type' => 'files'],
        ],
        'enable_partial_submissions' => true,
    ]);
});

function exportResponseBytes($response): string
{
    ob_start();
    $response->sendContent();
    return ob_get_clean();
}

function runSubmissionExportJob($test, string $format, array $columns, array $ids = [], ?string $search = null, string $status = 'all'): array
{
    $service = app(FormExportService::class);
    $jobId = $service->initializeAsyncExport($test->exportForm, $test->exportUser->id);
    $test->exportJobId = $jobId;
    $job = new ExportFormSubmissionsJob($test->exportForm, $columns, $ids, $jobId, $test->exportUser->id, $format, $search, $status, app()->getLocale());
    $job->handle($service);
    return Cache::get($service->getCacheKey($jobId)) + ['job_id' => $jobId];
}

it('publishes completed exports only after all download metadata is available', function () {
    Storage::fake(config('filesystems.default'));
    $this->exportForm->submissions()->create(['data' => ['name' => 'Ready'], 'status' => 'completed']);
    $publications = [];
    Event::listen(KeyWritten::class, function (KeyWritten $event) use (&$publications) {
        if (str_starts_with($event->key, FormExportService::CACHE_KEY_PREFIX . ':')
            && is_array($event->value) && ($event->value['status'] ?? null) === 'completed') {
            $publications[] = $event->value;
        }
    });
    $state = runSubmissionExportJob($this, 'json', ['name' => true]);

    expect($publications)->toHaveCount(1);
    expect($publications[0])->toHaveKeys(['file_path', 'file_name', 'disk', 'format', 'file_url']);
    expect($publications[0]['file_path'])->toBe($state['file_path'])
        ->and($publications[0]['disk'])->toBe(config('filesystems.default'))
        ->and($publications[0]['format'])->toBe('json');
    Storage::disk($publications[0]['disk'])->assertExists($publications[0]['file_path']);
});

it('exports structured JSON with raw typed answers and only authorized selected metadata', function () {
    $data = ['name' => '=שלום', 'phone' => '0012345', 'number' => 3.5, 'choices' => ['א', 'ב'], 'checked' => false];
    $submission = $this->exportForm->submissions()->create([
        'data' => $data, 'status' => 'completed',
        'meta' => ['attribution' => ['utm_source' => '=raw'], 'signature_evidence' => ['ip_address' => 'private']],
    ]);
    $response = $this->postJson(route('open.forms.submissions.export', $this->exportForm), [
        'format' => 'json', 'submissionIds' => [$submission->id],
        'columns' => array_fill_keys([...array_keys($data), 'meta.attribution.utm_source'], true),
    ])->assertOk()->assertHeader('content-type', 'application/json; charset=UTF-8');
    expect($response->headers->get('content-disposition'))->toContain('.json');
    $json = json_decode(exportResponseBytes($response), true, 512, JSON_THROW_ON_ERROR);
    expect($json['schema_version'])->toBe(1)
        ->and($json['fields'][1])->toBe(['id' => 'name', 'label' => 'שם מלא', 'type' => 'text'])
        ->and($json['submissions'])->toBe([['id' => Hashids::encode($submission->id)] + $data + ['meta.attribution.utm_source' => '=raw']]);
});

it('exports active hidden answers while keeping removed answers opt-in', function () {
    $this->exportForm->update([
        'properties' => [
            ...$this->exportForm->properties,
            ['id' => 'prefilled_id', 'name' => 'Prefilled ID', 'type' => 'text', 'hidden' => true],
        ],
        'removed_properties' => [['id' => 'old_answer', 'name' => 'Old answer', 'type' => 'text']],
    ]);
    $submission = $this->exportForm->submissions()->create([
        'data' => ['name' => 'Current', 'prefilled_id' => '00123', 'old_answer' => 'Historical'],
        'status' => 'completed',
    ]);
    $url = route('open.forms.submissions.export', $this->exportForm);
    $response = $this->postJson($url, [
        'format' => 'json',
        'columns' => ['name' => true, 'prefilled_id' => true, 'old_answer' => false],
    ])->assertOk();
    expect(json_decode(exportResponseBytes($response), true)['submissions'])
        ->toBe([['id' => Hashids::encode($submission->id), 'name' => 'Current', 'prefilled_id' => '00123']]);
    $response = $this->postJson($url, ['format' => 'json', 'columns' => ['old_answer' => true]])->assertOk();
    expect(json_decode(exportResponseBytes($response), true)['submissions'])
        ->toBe([['id' => Hashids::encode($submission->id), 'old_answer' => 'Historical']]);
});

it('requires unavailable status metadata to be omitted even when its value is false', function () {
    $this->exportForm->update(['enable_partial_submissions' => false]);
    $this->postJson(route('open.forms.submissions.export', $this->exportForm), [
        'format' => 'csv',
        'columns' => ['name' => true, 'status' => false],
    ])->assertUnprocessable()->assertJsonValidationErrors('columns');
});

it('uses current definitions when a restored field also appears in removed properties', function (string $format) {
    $this->exportForm->update([
        'properties' => [['id' => 'restored', 'name' => 'Current phone', 'type' => 'phone_number']],
        'removed_properties' => [['id' => 'restored', 'name' => 'Old number', 'type' => 'number']],
    ]);
    $this->exportForm->submissions()->create(['data' => ['restored' => '0012345'], 'status' => 'completed']);
    $artifact = app(SubmissionExportWriter::class)->write($this->exportForm, ['restored' => true], [], $format);
    try {
        if ($format === 'xlsx') {
            $book = IOFactory::load($artifact['path']);
            $sheet = $book->getActiveSheet();
            expect($sheet->getCell('B1')->getValue())->toBe('Current phone')
                ->and($sheet->getCell('B2')->getValue())->toBe('0012345')
                ->and($sheet->getCell('B2')->getDataType())->toBe('s');
            $book->disconnectWorksheets();
        } elseif ($format === 'json') {
            $data = json_decode(file_get_contents($artifact['path']), true, 512, JSON_THROW_ON_ERROR);
            expect($data['fields'][1])->toBe(['id' => 'restored', 'label' => 'Current phone', 'type' => 'phone_number'])
                ->and($data['submissions'][0]['restored'])->toBe('0012345');
        } else {
            $stream = fopen($artifact['path'], 'rb');
            try {
                $header = fgetcsv($stream);
                $row = fgetcsv($stream);
                expect($header[1])->toBe('Current phone')->and($row[1])->toBe('0012345');
            } finally {
                fclose($stream);
            }
        }
    } finally {
        File::deleteDirectory($artifact['directory']);
    }
})->with(['csv', 'xlsx', 'json']);

it('writes XLSX with explicit safe text, true numbers, RTL and useful worksheet controls', function () {
    app()->setLocale('he');
    $this->exportForm->submissions()->create([
        'data' => ['name' => '=HYPERLINK("bad")', 'phone' => '001234567', 'number' => -3.5], 'status' => 'completed',
    ]);
    $artifact = app(SubmissionExportWriter::class)->write($this->exportForm, ['name' => true, 'phone' => true, 'number' => true], [], 'xlsx');
    try {
        $book = IOFactory::load($artifact['path']);
        $sheet = $book->getActiveSheet();
        expect((string) $sheet->getCell('B1')->getValue())->toBe('שם מלא')
            ->and((string) $sheet->getCell('B2')->getValue())->toBe('=HYPERLINK("bad")')
            ->and($sheet->getCell('B2')->getDataType())->toBe('s')
            ->and((string) $sheet->getCell('C2')->getValue())->toBe('001234567')
            ->and($sheet->getCell('C2')->getDataType())->toBe('s')
            ->and($sheet->getCell('D2')->getValue())->toBe(-3.5)
            ->and($sheet->getCell('D2')->getDataType())->toBe('n')
            ->and($sheet->getRightToLeft())->toBeTrue()
            ->and($sheet->getFreezePane())->toBe('A2')
            ->and($sheet->getAutoFilter()->getRange())->toBe('A1:D2');
        $book->disconnectWorksheets();
    } finally {
        File::deleteDirectory($artifact['directory']);
    }
});

it('keeps a reference code typed into a number field intact in XLSX rather than eating its leading zero', function () {
    // The number field is where people put anything that is written with
    // digits, including an invoice or receipt number. A spreadsheet cannot
    // display 0012 as a number, so converting it destroys the value the
    // respondent typed — and, unlike the amounts in the next column, it is not
    // something anyone will ever add up. Shares its rule with the Google Sheets
    // integration so the same answer is the same kind of cell in both.
    $this->exportForm->submissions()->create([
        'data' => ['phone' => '050-1234567', 'number' => '0012'], 'status' => 'completed',
    ]);
    $artifact = app(SubmissionExportWriter::class)->write($this->exportForm, ['phone' => true, 'number' => true], [], 'xlsx');
    try {
        $sheet = IOFactory::load($artifact['path'])->getActiveSheet();
        expect((string) $sheet->getCell('B2')->getValue())->toBe('050-1234567')
            ->and($sheet->getCell('B2')->getDataType())->toBe('s')
            ->and((string) $sheet->getCell('C2')->getValue())->toBe('0012')
            ->and($sheet->getCell('C2')->getDataType())->toBe('s');
    } finally {
        File::deleteDirectory($artifact['directory']);
    }
});

it('writes an amount posted as text as a real number in XLSX', function () {
    // A browser posts every answer as a string, amounts included, because the
    // number field has to be a text input to accept a `-` or a decimal point
    // mid-typing. Written through unchanged it is a text cell that no total and
    // no pivot table can use.
    $this->exportForm->submissions()->create([
        'data' => ['number' => '1250.50'], 'status' => 'completed',
    ]);
    $artifact = app(SubmissionExportWriter::class)->write($this->exportForm, ['number' => true], [], 'xlsx');
    try {
        $sheet = IOFactory::load($artifact['path'])->getActiveSheet();
        expect($sheet->getCell('B2')->getValue())->toBe(1250.5)
            ->and($sheet->getCell('B2')->getDataType())->toBe('n');
    } finally {
        File::deleteDirectory($artifact['directory']);
    }
});

it('writes a bare computed result as a real number in XLSX and keeps its sentence forms as text', function () {
    // A formula's result is the column an owner sorts and totals: a score, a
    // price, a count of days. The author's sentence and a duration in words
    // are what the respondent read, and they stay text.
    $this->exportForm->update(['properties' => [
        ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'mode' => 'number', 'formula' => '1 + 1'],
        ['id' => 'average', 'name' => 'Average', 'type' => 'computed', 'mode' => 'number', 'formula' => '1 + 1'],
        ['id' => 'summary', 'name' => 'Summary', 'type' => 'computed', 'mode' => 'number', 'formula' => '1 + 1', 'display_template' => 'סה״כ {value} נקודות'],
        ['id' => 'stay', 'name' => 'Stay', 'type' => 'computed', 'mode' => 'time_difference', 'formula' => '1 + 1'],
    ]]);
    $this->exportForm->submissions()->create([
        'data' => ['total' => 18, 'average' => '12.5', 'summary' => 18, 'stay' => 12600], 'status' => 'completed',
    ]);
    $artifact = app(SubmissionExportWriter::class)->write($this->exportForm, ['total' => true, 'average' => true, 'summary' => true, 'stay' => true], [], 'xlsx');
    try {
        $book = IOFactory::load($artifact['path']);
        $sheet = $book->getActiveSheet();
        expect($sheet->getCell('B2')->getValue())->toBe(18)
            ->and($sheet->getCell('B2')->getDataType())->toBe('n')
            ->and($sheet->getCell('C2')->getValue())->toBe(12.5)
            ->and($sheet->getCell('C2')->getDataType())->toBe('n')
            ->and((string) $sheet->getCell('D2')->getValue())->toBe('סה״כ 18 נקודות')
            ->and($sheet->getCell('D2')->getDataType())->toBe('s')
            ->and($sheet->getCell('E2')->getDataType())->toBe('s')
            ->and((string) $sheet->getCell('E2')->getValue())->not->toBe('')
            ->and(is_numeric((string) $sheet->getCell('E2')->getValue()))->toBeFalse();
        $book->disconnectWorksheets();
    } finally {
        File::deleteDirectory($artifact['directory']);
    }
});

it('fails XLSX cell limits explicitly while JSON preserves the complete answer', function () {
    $answer = str_repeat('א', 32768);
    $this->exportForm->submissions()->create(['data' => ['name' => $answer], 'status' => 'completed']);
    $url = route('open.forms.submissions.export', $this->exportForm);
    $this->postJson($url, ['format' => 'xlsx', 'columns' => ['name' => true]])
        ->assertUnprocessable()->assertJsonValidationErrors('format');
    $response = $this->postJson($url, ['format' => 'json', 'columns' => ['name' => true]])->assertOk();
    expect(json_decode(exportResponseBytes($response), true)['submissions'][0]['name'])->toBe($answer);
});

it('exports all filtered rows across pages with the exact listing status semantics', function (string $format) {
    foreach (range(1, 105) as $i) {
        $this->exportForm->submissions()->create(['data' => ['name' => "match {$i}"], 'status' => 'completed']);
    }
    $this->exportForm->submissions()->create(['data' => ['name' => 'match excluded partial'], 'status' => 'partial']);
    $this->exportForm->submissions()->create(['data' => ['name' => 'unrelated'], 'status' => 'completed']);
    $listing = $this->getJson(route('open.forms.submissions.index', ['form' => $this->exportForm, 'search' => 'match', 'status' => 'completed', 'per_page' => 10]))->assertOk();
    expect($listing->json('meta.total'))->toBe(105);
    $artifact = app(SubmissionExportWriter::class)->write($this->exportForm, ['name' => true], [], $format, 'match', 'completed');
    try {
        expect($artifact['total'])->toBe(105);
        if ($format === 'json') {
            $rows = json_decode(file_get_contents($artifact['path']), true)['submissions'];
            expect($rows)->toHaveCount(105);
        } elseif ($format === 'csv') {
            $bytes = file_get_contents($artifact['path']);
            expect(substr_count($bytes, 'match '))->toBe(105)->and($bytes)->not->toContain('excluded', 'unrelated');
        } else {
            $book = IOFactory::load($artifact['path']);
            expect($book->getActiveSheet()->getHighestRow())->toBe(106);
            $book->disconnectWorksheets();
        }
    } finally {
        File::deleteDirectory($artifact['directory']);
    }
})->with(['csv', 'xlsx', 'json']);

it('freezes the export scope when new submissions arrive between batches', function () {
    $createdAt = now()->subDay();
    $rows = [];
    foreach (range(1, 275) as $i) {
        $rows[] = [
            'form_id' => $this->exportForm->id,
            'data' => json_encode(['name' => "initial {$i}"]),
            'status' => 'completed',
            'created_at' => $createdAt->copy()->addSeconds($i % 13),
            'updated_at' => $createdAt,
        ];
    }
    \Illuminate\Support\Facades\DB::table('form_submissions')->insert($rows);
    $initialIds = $this->exportForm->submissions()->orderByDesc('created_at')->orderByDesc('id')->pluck('id')
        ->map(fn ($id) => Hashids::encode($id))->all();
    $progress = [];
    $newId = null;
    $artifact = app(SubmissionExportWriter::class)->write(
        $this->exportForm,
        ['name' => true],
        [],
        'json',
        'initial',
        'completed',
        function ($processed, $total) use (&$progress, &$newId) {
            $progress[] = [$processed, $total];
            if ($processed === 250) {
                $submission = $this->exportForm->submissions()->create([
                    'data' => ['name' => 'initial late arrival'],
                    'status' => 'completed',
                ]);
                $newId = Hashids::encode($submission->id);
            }
        }
    );
    try {
        $exported = json_decode(file_get_contents($artifact['path']), true, 512, JSON_THROW_ON_ERROR);
        $exportedIds = array_column($exported['submissions'], 'id');
        expect($newId)->not->toBeNull()
            ->and($artifact['total'])->toBe(275)
            ->and($exportedIds)->toBe($initialIds)
            ->and(array_unique($exportedIds))->toHaveCount(275)
            ->and($exportedIds)->not->toContain($newId)
            ->and($progress)->toBe(array_map(fn ($processed) => [$processed, 275], range(25, 275, 25)))
            ->and(File::files($artifact['directory']))->toHaveCount(1)
            ->and(File::exists($artifact['directory'] . '/' . SubmissionExportWorkDirectory::OWNER_FILE))->toBeTrue();
    } finally {
        File::deleteDirectory($artifact['directory']);
    }
    expect(File::exists($artifact['directory']))->toBeFalse();
});

it('fails and cleans up when a submission leaves the export scope between batches', function (string $mutation) {
    $rows = [];
    foreach (range(1, 275) as $i) {
        $rows[] = ['form_id' => $this->exportForm->id, 'data' => json_encode(['name' => "row {$i}"]), 'status' => 'completed', 'created_at' => now(), 'updated_at' => now()];
    }
    \Illuminate\Support\Facades\DB::table('form_submissions')->insert($rows);
    $unprocessedId = $this->exportForm->submissions()->min('id');
    $directoriesBefore = File::directories($this->exportWorkRoot);
    $progress = [];
    $onProgress = function ($processed, $total) use ($mutation, $unprocessedId, &$progress) {
        $progress[] = [$processed, $total];
        if ($processed === 250) {
            $query = \Illuminate\Support\Facades\DB::table('form_submissions')
                ->where('form_id', $this->exportForm->id)->where('id', $unprocessedId);
            if ($mutation === 'delete') {
                $query->delete();
            } else {
                $query->update(['status' => 'partial']);
            }
        }
    };
    expect(fn () => app(SubmissionExportWriter::class)->write(
        $this->exportForm,
        ['name' => true],
        [],
        'json',
        null,
        'completed',
        $onProgress
    ))->toThrow(RuntimeException::class, trans('messages.form_submission.export_scope_changed'));
    expect(end($progress))->toBe([250, 275])
        ->and(File::directories($this->exportWorkRoot))->toBe($directoriesBefore);
})->with(['delete', 'status']);

it('rejects a balanced scope replacement instead of publishing duplicate IDs', function () {
    $rows = [];
    $timestamp = now()->toDateTimeString();
    foreach (range(1, 276) as $id) {
        $rows[] = ['id' => $id, 'form_id' => $this->exportForm->id, 'data' => json_encode(['name' => "row {$id}"]), 'status' => $id === 100 ? 'partial' : 'completed', 'created_at' => $timestamp, 'updated_at' => $timestamp];
    }
    \Illuminate\Support\Facades\DB::table('form_submissions')->insert($rows);
    $progress = [];
    $onProgress = function ($processed, $total) use (&$progress) {
        $progress[] = [$processed, $total];
        if ($processed === 250) {
            \Illuminate\Support\Facades\DB::table('form_submissions')->where('id', 1)->delete();
            $this->exportForm->submissions()->findOrFail(100)->update(['status' => 'completed']);
        }
    };
    expect(fn () => app(SubmissionExportWriter::class)->write(
        $this->exportForm,
        ['name' => true],
        [],
        'json',
        null,
        'completed',
        $onProgress
    ))->toThrow(RuntimeException::class, trans('messages.form_submission.export_scope_changed'));
    expect($this->exportForm->submissions()->where('status', 'completed')->count())->toBe(275)
        ->and(end($progress))->toBe([250, 275])
        ->and(File::directories($this->exportWorkRoot))->toBe([]);
});

it('keeps initial membership and order when an old row enters and a timestamp changes', function () {
    $rows = [];
    $timestamp = now()->subDay()->toDateTimeString();
    foreach (range(1, 276) as $id) {
        $rows[] = ['id' => $id, 'form_id' => $this->exportForm->id, 'data' => json_encode(['name' => "row {$id}"]), 'status' => $id === 100 ? 'partial' : 'completed', 'created_at' => $timestamp, 'updated_at' => $timestamp];
    }
    \Illuminate\Support\Facades\DB::table('form_submissions')->insert($rows);
    $expectedIds = $this->exportForm->submissions()->where('status', 'completed')->orderByDesc('created_at')->orderByDesc('id')->pluck('id')
        ->map(fn ($id) => Hashids::encode($id))->all();
    $artifact = app(SubmissionExportWriter::class)->write(
        $this->exportForm,
        ['name' => true],
        [],
        'json',
        null,
        'completed',
        function ($processed) {
            if ($processed === 250) {
                $this->exportForm->submissions()->findOrFail(100)->update(['status' => 'completed']);
                \Illuminate\Support\Facades\DB::table('form_submissions')->where('id', 1)->update(['created_at' => now()]);
            }
        }
    );
    try {
        $data = json_decode(file_get_contents($artifact['path']), true, 512, JSON_THROW_ON_ERROR);
        $ids = array_column($data['submissions'], 'id');
        expect($artifact['total'])->toBe(275)->and($ids)->toBe($expectedIds)
            ->and(array_unique($ids))->toHaveCount(275)->and($ids)->not->toContain(Hashids::encode(100));
    } finally {
        File::deleteDirectory($artifact['directory']);
    }
});

it('rejects foreign selections and empty filtered scopes in every format', function (string $format) {
    $other = $this->createForm($this->exportUser, $this->exportWorkspace);
    $foreign = $other->submissions()->create(['data' => [], 'status' => 'completed']);
    $url = route('open.forms.submissions.export', $this->exportForm);
    $this->postJson($url, ['format' => $format, 'columns' => ['name' => true], 'submissionIds' => [$foreign->id]])
        ->assertUnprocessable()->assertJsonValidationErrors('submissionIds.0');
    $this->postJson($url, ['format' => $format, 'columns' => ['name' => true], 'search' => 'absent'])
        ->assertUnprocessable()->assertJsonPath('message', trans('messages.form_submission.export_empty'));
})->with(['csv', 'xlsx', 'json', 'pdf_zip', 'attachments_zip']);

it('keeps small and queued data exports equivalent and checks signed download access', function (string $format) {
    Storage::fake();
    $submission = $this->exportForm->submissions()->create(['data' => ['name' => 'שלום =raw', 'phone' => '001'], 'status' => 'completed']);
    $columns = ['name' => true, 'phone' => true, 'status' => true];
    $sync = $this->postJson(route('open.forms.submissions.export', $this->exportForm), ['format' => $format, 'columns' => $columns, 'submissionIds' => [$submission->id]])
        ->assertOk()->assertHeader('content-type', SubmissionExportWriter::FORMATS[$format][1]);
    $syncBytes = exportResponseBytes($sync);
    $job = runSubmissionExportJob($this, $format, $columns, [$submission->id]);
    expect($job['status'])->toBe('completed')->and($job['total_submissions'])->toBe(1);
    $download = $this->get($job['file_url'])->assertOk()->assertHeader('content-type', SubmissionExportWriter::FORMATS[$format][1]);
    $bytes = exportResponseBytes($download);
    if ($format !== 'xlsx') {
        expect($bytes)->toBe($syncBytes);
    } else {
        expect(substr($bytes, 0, 2))->toBe('PK')->and(substr($syncBytes, 0, 2))->toBe('PK');
    }
    $this->get($job['file_url'] . 'tampered')->assertForbidden();
    $other = $this->createForm($this->exportUser, $this->exportWorkspace);
    $this->getJson(route('open.forms.submissions.export.status', ['form' => $other, 'jobId' => $job['job_id']]))->assertNotFound();
    $this->exportWorkspace->users()->detach($this->exportUser->id);
    $this->get($job['file_url'])->assertForbidden();
})->with(['csv', 'xlsx', 'json']);

it('queues archives even for one selected submission and reports unsupported PDFs honestly', function () {
    Queue::fake();
    $submission = $this->exportForm->submissions()->create(['data' => [], 'status' => 'completed']);
    $url = route('open.forms.submissions.export', $this->exportForm);
    $this->postJson($url, ['format' => 'attachments_zip', 'columns' => [], 'submissionIds' => [$submission->id]])
        ->assertOk()->assertJsonPath('is_async', true);
    Queue::assertPushed(ExportFormSubmissionsJob::class, fn ($job) => $job->format === 'attachments_zip' && $job->submissionIds === [$submission->id]);
    config(['pdf.enabled' => false]);
    $this->postJson($url, ['format' => 'pdf_zip', 'columns' => ['name' => true]])->assertUnprocessable();
    config(['pdf.enabled' => true]);
    $this->mock(PdfDriver::class)->shouldReceive('producesRealPdfs')->andReturn(false);
    $this->postJson($url, ['format' => 'pdf_zip', 'columns' => ['name' => true]])->assertUnprocessable();
});

it('bases async thresholds on the complete filtered scope rather than the loaded page or entire form', function () {
    Queue::fake();
    $rows = [];
    foreach (range(1, 1001) as $i) {
        $rows[] = ['form_id' => $this->exportForm->id, 'data' => json_encode(['name' => 'bulk']), 'status' => 'completed', 'created_at' => now(), 'updated_at' => now()];
    }
    \Illuminate\Support\Facades\DB::table('form_submissions')->insert($rows);
    $partial = $this->exportForm->submissions()->create(['data' => ['name' => 'only one'], 'status' => 'partial']);
    $url = route('open.forms.submissions.export', $this->exportForm);
    $this->postJson($url, ['format' => 'json', 'columns' => ['name' => true], 'search' => 'bulk'])
        ->assertOk()->assertJsonPath('is_async', true);
    Queue::assertPushed(ExportFormSubmissionsJob::class, fn ($job) => $job->format === 'json' && $job->search === 'bulk');
    $response = $this->postJson($url, ['format' => 'json', 'columns' => ['name' => true], 'status' => 'partial'])->assertOk();
    expect(json_decode(exportResponseBytes($response), true)['submissions'])
        ->toBe([['id' => Hashids::encode($partial->id), 'name' => 'only one']]);
    Queue::assertPushed(ExportFormSubmissionsJob::class, 1);
});

it('intersects selected IDs with filters and rejects invalid options', function () {
    $first = $this->exportForm->submissions()->create(['data' => ['name' => 'included'], 'status' => 'completed']);
    $second = $this->exportForm->submissions()->create(['data' => ['name' => 'excluded'], 'status' => 'partial']);
    $url = route('open.forms.submissions.export', $this->exportForm);
    $response = $this->postJson($url, [
        'format' => 'json', 'columns' => ['name' => true], 'submissionIds' => [$first->id, $second->id], 'status' => 'completed',
    ])->assertOk();
    expect(json_decode(exportResponseBytes($response), true)['submissions'])
        ->toBe([['id' => Hashids::encode($first->id), 'name' => 'included']]);
    $this->postJson($url, ['format' => 'xml', 'status' => 'deleted', 'columns' => ['name' => true]])
        ->assertUnprocessable()->assertJsonValidationErrors(['format', 'status']);
    $this->postJson($url, ['columns' => ['name' => true], 'submissionIds' => [$first->id, $first->id]])
        ->assertUnprocessable()->assertJsonValidationErrors('submissionIds.0');
});

it('archives actual registered uploads with safe unique names and a path-free manifest', function () {
    Storage::fake();
    $name = 'שלום report.pdf';
    $path = FileUploadPathService::getFileUploadPath($this->exportForm->id, $name);
    Storage::put($path, 'actual file bytes');
    $submission = $this->exportForm->submissions()->create(['data' => ['file' => [$name, $name, 'https://example.test/never-fetch']], 'status' => 'completed']);
    app(SubmissionFileRegistryService::class)->track($submission, $submission->data);
    $job = runSubmissionExportJob($this, 'attachments_zip', []);
    $zip = new ZipArchive();
    expect($zip->open(Storage::path($job['file_path'])))->toBeTrue();
    try {
        $manifest = $zip->getFromName('manifest.jsonl');
        expect($zip->numFiles)->toBe(3)
            ->and($manifest)->toContain('"kind":"non_upload"', '"reason":"external_url"')
            ->and($manifest)->not->toContain('forms/', 'workspace_id', 'path_hash');
        $reference = Hashids::encode($submission->id);
        expect($zip->getFromName($reference . '/1-' . $name))->toBe('actual file bytes')
            ->and($zip->getFromName($reference . '/2-' . $name))->toBe('actual file bytes');
    } finally {
        $zip->close();
    }
});

it('includes hidden and removed upload fields when archives receive an empty column map', function () {
    Storage::fake();
    $this->exportForm->update([
        'properties' => [
            ...$this->exportForm->properties,
            ['id' => 'hidden_file', 'name' => 'Hidden file', 'type' => 'files', 'hidden' => true],
        ],
        'removed_properties' => [
            ['id' => 'removed_file', 'name' => 'Removed upload', 'type' => 'url', 'file_upload' => true],
        ],
    ]);
    foreach (['hidden.txt', 'removed.txt'] as $name) {
        Storage::put(FileUploadPathService::getFileUploadPath($this->exportForm->id, $name), $name . ' bytes');
    }
    $submission = $this->exportForm->submissions()->create([
        'data' => ['hidden_file' => ['hidden.txt'], 'removed_file' => 'removed.txt'],
        'status' => 'completed',
    ]);
    app(SubmissionFileRegistryService::class)->track($submission, $submission->data);
    $job = runSubmissionExportJob($this, 'attachments_zip', []);
    $zip = new ZipArchive();
    expect($zip->open(Storage::path($job['file_path'])))->toBeTrue();
    try {
        $reference = Hashids::encode($submission->id);
        expect($zip->getFromName($reference . '/1-hidden.txt'))->toBe('hidden.txt bytes')
            ->and($zip->getFromName($reference . '/2-removed.txt'))->toBe('removed.txt bytes')
            ->and($zip->getFromName('manifest.jsonl'))->toContain('"field_id":"hidden_file"', '"field_id":"removed_file"');
    } finally {
        $zip->close();
    }
});

it('fails an entire attachment archive when a registered object is missing', function () {
    Storage::fake();
    $submission = $this->exportForm->submissions()->create(['data' => ['file' => ['missing.pdf']], 'status' => 'completed']);
    app(SubmissionFileRegistryService::class)->track($submission, $submission->data);
    $before = File::directories($this->exportWorkRoot);
    expect(fn () => runSubmissionExportJob($this, 'attachments_zip', ['file' => true]))->toThrow(RuntimeException::class);
    $state = Cache::get(app(FormExportService::class)->getCacheKey($this->exportJobId));
    expect($state['status'])->toBe('failed')->and($state['file_url'])->toBeNull();
    expect(Storage::allFiles(FormExportService::EXPORT_FILE_PATH))->toBe([])
        ->and(File::directories($this->exportWorkRoot))->toBe($before);
});

it('rejects files registered to a different submission instead of borrowing its authorization', function () {
    Storage::fake();
    $path = FileUploadPathService::getFileUploadPath($this->exportForm->id, 'private.pdf');
    Storage::put($path, 'private file');
    $submission = $this->exportForm->submissions()->create(['data' => ['file' => ['private.pdf']], 'status' => 'completed']);
    FormSubmissionFile::where('form_submission_id', $submission->id)->delete();
    expect(fn () => runSubmissionExportJob($this, 'attachments_zip', ['file' => true]))->toThrow(RuntimeException::class);
});

it('exports moved forms using current ownership rather than historical registry workspace metadata', function () {
    Storage::fake();
    $path = FileUploadPathService::getFileUploadPath($this->exportForm->id, 'moved.pdf');
    Storage::put($path, 'original upload bytes');
    $submission = $this->exportForm->submissions()->create(['data' => ['file' => ['moved.pdf']], 'status' => 'completed']);
    app(SubmissionFileRegistryService::class)->track($submission, $submission->data);
    $record = FormSubmissionFile::where('form_submission_id', $submission->id)->where('path', $path)->firstOrFail();
    $originalWorkspace = $record->workspace_id;
    $destination = $this->createUserWorkspace($this->exportUser);
    $this->exportForm->update(['workspace_id' => $destination->id]);
    $job = runSubmissionExportJob($this, 'attachments_zip', []);
    expect($record->fresh()->workspace_id)->toBe($originalWorkspace)->not->toBe($destination->id);
    $zip = new ZipArchive();
    expect($zip->open(Storage::path($job['file_path'])))->toBeTrue();
    try {
        expect($zip->getFromName(Hashids::encode($submission->id) . '/1-moved.pdf'))->toBe('original upload bytes');
    } finally {
        $zip->close();
    }
});

it('does not accept another forms registered path for an attachment', function () {
    Storage::fake();
    $other = $this->createForm($this->exportUser, $this->exportWorkspace);
    $foreignPath = FileUploadPathService::getFileUploadPath($other->id, 'private.pdf');
    Storage::put($foreignPath, 'foreign bytes');
    $submission = $this->exportForm->submissions()->create(['data' => ['file' => ['private.pdf']], 'status' => 'completed']);
    FormSubmissionFile::where('form_submission_id', $submission->id)->delete();
    FormSubmissionFile::create([
        'form_submission_id' => $submission->id,
        'workspace_id' => $other->workspace_id,
        'disk' => config('filesystems.default'),
        'path' => $foreignPath,
        'path_hash' => hash('sha256', $foreignPath),
    ]);
    expect(fn () => runSubmissionExportJob($this, 'attachments_zip', []))->toThrow(RuntimeException::class);
    expect(Storage::allFiles(FormExportService::EXPORT_FILE_PATH))->toBe([]);
});

it('packages canonical PDFs without touching signed stage originals and renders only missing copies', function () {
    Storage::fake();
    config(['pdf.enabled' => true, 'pdf.driver' => 'browsershot', 'pdf.disk' => config('filesystems.default')]);
    $first = $this->exportForm->submissions()->create(['data' => ['name' => 'first'], 'status' => 'completed']);
    $path = SubmissionPdfPathResolver::pathFor($this->exportForm, $first);
    $first->pdf_path = $path;
    $first->save();
    Storage::put($path, '%PDF-existing canonical');
    $stage = SubmissionPdfPathResolver::stagePathFor($this->exportForm, $first, 0, 1);
    Storage::put($stage, '%PDF-signed original');
    $second = $this->exportForm->submissions()->create(['data' => ['name' => 'second'], 'status' => 'completed']);
    $renderer = $this->mock(SubmissionPdfRenderer::class);
    $renderer->shouldReceive('withSharedBrowser')->andReturnUsing(fn (callable $work) => $work());
    $renderer->shouldReceive('renderSubmission')->once()
        ->withArgs(fn ($form, $submission) => $submission->id === $second->id)->andReturn('%PDF-new canonical');
    $job = runSubmissionExportJob($this, 'pdf_zip', []);
    $zip = new ZipArchive();
    expect($zip->open(Storage::path($job['file_path'])))->toBeTrue();
    try {
        expect($zip->getFromName(Hashids::encode($first->id) . '/submission.pdf'))->toBe('%PDF-existing canonical')
            ->and($zip->getFromName(Hashids::encode($second->id) . '/submission.pdf'))->toBe('%PDF-new canonical')
            ->and(Storage::get($stage))->toBe('%PDF-signed original');
    } finally {
        $zip->close();
    }
});

it('fails queued exports when the requester loses form access', function () {
    Storage::fake();
    $this->exportForm->submissions()->create(['data' => ['name' => 'private'], 'status' => 'completed']);
    $this->exportWorkspace->users()->detach($this->exportUser->id);
    expect(fn () => runSubmissionExportJob($this, 'json', ['name' => true]))->toThrow(\Illuminate\Auth\Access\AuthorizationException::class);
    expect(Storage::allFiles(FormExportService::EXPORT_FILE_PATH))->toBe([]);
});

it('fails rather than silently omitting a selected submission deleted before the job runs', function () {
    Storage::fake();
    $first = $this->exportForm->submissions()->create(['data' => ['name' => 'kept'], 'status' => 'completed']);
    $second = $this->exportForm->submissions()->create(['data' => ['name' => 'removed'], 'status' => 'completed']);
    $ids = [$first->id, $second->id];
    $second->delete();
    expect(fn () => runSubmissionExportJob($this, 'json', ['name' => true], $ids))
        ->toThrow(RuntimeException::class, trans('messages.form_submission.export_scope_changed'));
    expect(Storage::allFiles(FormExportService::EXPORT_FILE_PATH))->toBe([]);
});

it('never publishes a stale PDF archive after the renderer fails', function () {
    Storage::fake();
    config(['pdf.enabled' => true, 'pdf.driver' => 'browsershot', 'pdf.disk' => config('filesystems.default')]);
    $submission = $this->exportForm->submissions()->create(['data' => ['name' => 'changed'], 'status' => 'completed']);
    $path = SubmissionPdfPathResolver::pathFor($this->exportForm, $submission);
    $submission->pdf_path = $path;
    $submission->save();
    Storage::put($path, '%PDF-stale');
    touch(Storage::path($path), now()->subHour()->timestamp);
    $renderer = $this->mock(SubmissionPdfRenderer::class);
    $renderer->shouldReceive('withSharedBrowser')->andReturnUsing(fn (callable $work) => $work());
    $renderer->shouldReceive('renderSubmission')->once()->andThrow(new RuntimeException('Renderer unavailable'));
    expect(fn () => runSubmissionExportJob($this, 'pdf_zip', ['name' => true]))->toThrow(RuntimeException::class);
    expect(Storage::get($path))->toBe('%PDF-stale')
        ->and(Storage::allFiles(FormExportService::EXPORT_FILE_PATH))->toBe([]);
});

it('renders every PDF of a pdf_zip export inside one shared browser batch', function () {
    Storage::fake();
    config(['pdf.enabled' => true, 'pdf.driver' => 'browsershot', 'pdf.disk' => config('filesystems.default')]);
    $this->exportForm->submissions()->create(['data' => ['name' => 'one'], 'status' => 'completed']);
    $this->exportForm->submissions()->create(['data' => ['name' => 'two'], 'status' => 'completed']);
    $inBatch = false;
    $renderedInBatch = [];
    $batchContext = null;
    $renderer = $this->mock(SubmissionPdfRenderer::class);
    $renderer->shouldReceive('withSharedBrowser')->once()->andReturnUsing(function (callable $work, array $context = []) use (&$inBatch, &$batchContext) {
        $batchContext = $context;
        $inBatch = true;
        try {
            return $work();
        } finally {
            $inBatch = false;
        }
    });
    $renderer->shouldReceive('renderSubmission')->twice()->andReturnUsing(function () use (&$inBatch, &$renderedInBatch) {
        $renderedInBatch[] = $inBatch;

        return '%PDF-batched';
    });
    $job = runSubmissionExportJob($this, 'pdf_zip', []);
    expect($renderedInBatch)->toBe([true, true])
        // Enough for a report about the batch's shared browser to name the export.
        ->and($batchContext)->toBe(['form_id' => $this->exportForm->id, 'export_job_id' => $job['job_id'], 'pass' => 1]);
    Storage::assertExists($job['file_path']);
});

it('does not start a shared browser for attachment archives', function () {
    Storage::fake();
    config(['pdf.enabled' => true, 'pdf.driver' => 'browsershot', 'pdf.disk' => config('filesystems.default')]);
    $name = 'scan.pdf';
    $path = FileUploadPathService::getFileUploadPath($this->exportForm->id, $name);
    Storage::put($path, 'attachment bytes');
    $submission = $this->exportForm->submissions()->create(['data' => ['file' => [$name]], 'status' => 'completed']);
    app(SubmissionFileRegistryService::class)->track($submission, $submission->data);
    $renderer = $this->mock(SubmissionPdfRenderer::class);
    $renderer->shouldNotReceive('withSharedBrowser');
    $renderer->shouldNotReceive('renderSubmission');
    $job = runSubmissionExportJob($this, 'attachments_zip', []);
    Storage::assertExists($job['file_path']);
});
