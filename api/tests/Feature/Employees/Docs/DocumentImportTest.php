<?php

use App\Models\Employees\EmployeeDocumentType;
use App\Models\Employees\EmployeeEvent;
use App\Models\Forms\AI\AiFormCompletion;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Feature\Employees\Docs\DocsFakes;
use Tests\Feature\Employees\EmployeesFixtures as F;

/*
 * The organisation's own form (Word, PDF or a photo of it) read into a
 * document type's sub-form, through the same metered reader as "ייבוא מסמכים".
 */

function employeeImportType($workspace, array $attributes = []): EmployeeDocumentType
{
    F::catalog($workspace);

    return EmployeeDocumentType::query()->create($attributes + [
        'workspace_id' => $workspace->id,
        'key' => null,
        'name' => 'טופס חדש',
        'kind' => EmployeeDocumentType::KIND_FILL,
        'index_number' => 900,
        'position' => 900,
    ]);
}

function employeeImportedDocument(): array
{
    return [
        'title' => 'הצהרת בריאות',
        'summary' => 'טופס הצהרה',
        'notes' => '',
        'fields' => [
            ['label' => 'שם מלא', 'type' => 'text', 'required' => true, 'options' => [], 'help' => ''],
            ['label' => 'האם יש מגבלה רפואית?', 'type' => 'select', 'required' => true, 'options' => ['כן', 'לא'], 'help' => ''],
            ['label' => 'פירוט', 'type' => 'textarea', 'required' => false, 'options' => [], 'help' => 'רק אם יש'],
        ],
    ];
}

beforeEach(function () {
    Storage::fake();
    DocsFakes::storage();
    Queue::fake();
    config(['services.openai.api_key' => 'test-key']);
    [$this->owner, $this->workspace] = F::workspace($this);
});

it('reads an uploaded form into the document type\'s fields', function () {
    $type = employeeImportType($this->workspace);

    $this->post(route('employees.document-types.import', ['workspace' => $this->workspace->id, 'documentType' => $type->id]), [
        'file' => UploadedFile::fake()->createWithContent('health.pdf', DocsFakes::pdfBytes(1)),
    ], ['Accept' => 'application/json'])->assertOk()->assertExactJson(['import_status' => 'processing']);

    $completion = AiFormCompletion::query()->latest('id')->firstOrFail();
    expect($completion->type)->toBe(AiFormCompletion::TYPE_FORM_DOCUMENT)
        ->and($completion->context['employee_document_type_id'] ?? null)->toBe($type->id)
        ->and($type->fresh()->source_file_name)->toBe('health.pdf');

    $show = route('employees.document-types.import.show', ['workspace' => $this->workspace->id, 'documentType' => $type->id]);
    $this->getJson($show)->assertOk()->assertExactJson(['import_status' => 'processing']);

    $completion->forceFill([
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'result' => json_encode(['document' => employeeImportedDocument()], JSON_UNESCAPED_UNICODE),
    ])->save();

    $fields = $this->getJson($show)->assertOk()
        ->assertJsonPath('import_status', 'ready')
        ->assertJsonPath('name', 'הצהרת בריאות')
        ->json('fields');

    $labels = collect($fields)->pluck('name')->filter()->values()->all();
    expect($labels)->toContain('שם מלא', 'האם יש מגבלה רפואית?', 'פירוט');
    $select = collect($fields)->firstWhere('name', 'האם יש מגבלה רפואית?');
    expect($select['type'])->toBe('select')->and($select['required'] ?? false)->toBeTrue();
    expect($type->fresh()->fields)->toHaveCount(count($fields));

    $event = EmployeeEvent::query()->where('action', 'document_type.updated')->firstOrFail();
    expect($event->meta)->toBe(['name' => 'טופס חדש', 'fields' => ['import']]);
});

it('keeps a name HR already gave the type', function () {
    $type = employeeImportType($this->workspace, ['name' => 'הצהרת בריאות לעובדי צהרון']);
    $this->post(route('employees.document-types.import', ['workspace' => $this->workspace->id, 'documentType' => $type->id]), [
        'file' => UploadedFile::fake()->createWithContent('form.pdf', DocsFakes::pdfBytes(1)),
    ], ['Accept' => 'application/json'])->assertOk();

    AiFormCompletion::query()->latest('id')->firstOrFail()->forceFill([
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'result' => json_encode(['document' => employeeImportedDocument()], JSON_UNESCAPED_UNICODE),
    ])->save();

    $this->getJson(route('employees.document-types.import.show', ['workspace' => $this->workspace->id, 'documentType' => $type->id]))
        ->assertJsonPath('import_status', 'ready')
        ->assertJsonPath('name', 'הצהרת בריאות לעובדי צהרון');
});

it('says honestly when the read failed or found nothing to fill', function () {
    $type = employeeImportType($this->workspace);
    $this->post(route('employees.document-types.import', ['workspace' => $this->workspace->id, 'documentType' => $type->id]), [
        'file' => UploadedFile::fake()->createWithContent('form.pdf', DocsFakes::pdfBytes(1)),
    ], ['Accept' => 'application/json'])->assertOk();

    AiFormCompletion::query()->latest('id')->firstOrFail()->forceFill([
        'status' => AiFormCompletion::STATUS_COMPLETED,
        'result' => json_encode(['document' => ['title' => 'x', 'summary' => '', 'notes' => '', 'fields' => []]]),
    ])->save();

    $this->getJson(route('employees.document-types.import.show', ['workspace' => $this->workspace->id, 'documentType' => $type->id]))
        ->assertOk()
        ->assertExactJson(['import_status' => 'failed', 'message' => trans('employees.docs.import_failed')]);
    expect($type->fresh()->fields ?? [])->toBe([]);
});

it('refuses when AI is off, and for a type that is not a form to fill', function () {
    $type = employeeImportType($this->workspace);
    config(['services.openai.api_key' => '']);

    $this->post(route('employees.document-types.import', ['workspace' => $this->workspace->id, 'documentType' => $type->id]), [
        'file' => UploadedFile::fake()->createWithContent('form.pdf', DocsFakes::pdfBytes(1)),
    ], ['Accept' => 'application/json'])->assertStatus(422)
        ->assertJsonPath('message', trans('employees.docs.import_unavailable'));
    expect(AiFormCompletion::query()->count())->toBe(0)
        ->and($type->fresh()->import_status)->toBeNull();

    config(['services.openai.api_key' => 'test-key']);
    $upload = F::documentType($this->workspace, 'bank');
    $this->post(route('employees.document-types.import', ['workspace' => $this->workspace->id, 'documentType' => $upload->id]), [
        'file' => UploadedFile::fake()->createWithContent('form.pdf', DocsFakes::pdfBytes(1)),
    ], ['Accept' => 'application/json'])->assertStatus(422)->assertJsonValidationErrors('file');

    $this->post(route('employees.document-types.import', ['workspace' => $this->workspace->id, 'documentType' => $type->id]), [
        'file' => UploadedFile::fake()->create('notes.txt', 2, 'text/plain'),
    ], ['Accept' => 'application/json'])->assertStatus(422)->assertJsonValidationErrors('file');
    expect(AiFormCompletion::query()->count())->toBe(0);
});
