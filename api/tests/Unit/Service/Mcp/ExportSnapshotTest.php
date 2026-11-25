<?php

use App\Service\Forms\Submissions\SubmissionReadSnapshot;
use App\Service\Mcp\Exports\ExportFormat;
use App\Service\Mcp\Exports\ExportLimits;
use App\Service\Mcp\Exports\ExportPlan;
use App\Service\Mcp\Exports\ExportRenderer;
use App\Service\Mcp\Exports\ExportResultPresenter;
use App\Service\Mcp\Exports\ExportSnapshot;
use App\Service\Mcp\Artifacts\ArtifactDownload;
use App\Service\Mcp\Artifacts\ArtifactFailure;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Projections\SubmissionProjector;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\Exports\ExportSchemas;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Schemas\SchemaValidator;
use Tests\Helpers\McpSafeFixtures as F;
use Tests\Helpers\McpXlsxOracle;

beforeEach(function () {
    $this->exportContracts = new SafeContractValidator(F::registry());
    $this->exportFields = ['name', 'amount', 'lines::old'];
    $this->exportSelection = F::selection(['name', 'amount', 'lines', 'lines::old'], allowSensitive: true);
    $this->exportRow = (new SubmissionProjector(F::registry()))->submission(
        F::submission(['data' => ['name' => "\u{feff}=1+1", 'amount' => '999999999999999999.999999', 'lines' => [['old' => 'Captured response']]]]),
        F::properties(),
        [],
        $this->exportSelection,
        $this->exportFields,
    );
    $this->exportSnapshot = ExportSnapshot::capture(new SubmissionReadSnapshot([$this->exportRow], F::TIME, hash('sha256', 'unit-source')), $this->exportSelection, $this->exportFields, $this->exportContracts);
});

it('keeps the immutable captured tree detached and preserves exact scalar and repeater types', function () {
    $snapshot = $this->exportSnapshot;
    $copy = $snapshot->value();
    $copy->rows[0]->fields[0]->value->value = 'Changed outside the snapshot';
    expect($snapshot->value()->rows[0]->fields[0]->value->value)->toBe("\u{feff}=1+1")
        ->and($snapshot->rowIds())->toBe([123])
        ->and($snapshot->rowCount)->toBe(1);
    $file = (new ExportRenderer())->render($snapshot, ExportFormat::Json);
    $value = json_decode($file->content, false, 32, JSON_THROW_ON_ERROR);
    expect($value->rows[0]->fields[1]->value->value)->toBe('999999999999999999.999999')
        ->and($value->rows[0]->fields[2]->value->rows[0]->fields[0]->value->value)->toBe('Captured response')
        ->and($file->bytes)->toBe(strlen($file->content))
        ->and($file->digest)->toBe(hash('sha256', $file->content))
        ->and(property_exists($value, 'source_digest'))->toBeFalse();
});

it('renders deterministic CSV with one BOM and quoted typed JSON cells instead of floating-point coercion', function () {
    $renderer = new ExportRenderer();
    $first = $renderer->render($this->exportSnapshot, ExportFormat::Csv);
    $second = $renderer->render($this->exportSnapshot, ExportFormat::Csv);
    expect($first->content)->toBe($second->content)->toStartWith("\xef\xbb\xbf");
    $stream = fopen('php://memory', 'w+b');
    try {
        fwrite($stream, substr($first->content, 3));
        rewind($stream);
        $header = fgetcsv($stream, escape: '');
        $row = fgetcsv($stream, escape: '');
        expect($header)->toBe(['submission_id', 'created_at', 'status', 'name', 'amount', 'lines'])
            ->and($row[0])->toBe('123')
            ->and(json_decode($row[3], false, 16, JSON_THROW_ON_ERROR)->value->value)->toBe("\u{feff}=1+1")
            ->and(json_decode($row[4], false, 16, JSON_THROW_ON_ERROR)->value->value)->toBe('999999999999999999.999999')
            ->and(json_decode($row[5], false, 16, JSON_THROW_ON_ERROR)->value->kind)->toBe('repeater');
        foreach (array_slice($row, 3) as $cell) {
            expect($cell)->toStartWith('{');
        }
        expect(fgetcsv($stream, escape: ''))->toBeFalse();
    } finally {
        fclose($stream);
    }
});

it('preserves the exact original text export bytes captured before adding XLSX', function (string $format, int $bytes, string $digest, string $golden) {
    $file = (new ExportRenderer())->render($this->exportSnapshot, ExportFormat::from($format));
    expect($file->content)->toBe(base64_decode($golden, true))
        ->and($file->bytes)->toBe($bytes)
        ->and($file->digest)->toBe($digest);
})->with([
    'JSON at 06da282e' => ['json', 898, 'bc037a0572416e897aaa56cf2dc6943931044efab5473b64bd6ced0e15e7cace',
        <<<'JSON_GOLDEN'
        eyJjYXB0dXJlZF9hdCI6IjIwMjYtMDQtMDJUMTI6MDA6MDBaIiwiZmllbGRzIjpbIm5hbWUiLCJhbW91
        bnQiLCJsaW5lczo6b2xkIl0sImZvcm1faWQiOjQyLCJyZXZpc2lvbiI6Nywicm93cyI6W3siY3JlYXRl
        ZF9hdCI6IjIwMjYtMDQtMDJUMTI6MDA6MDBaIiwiZmllbGRzIjpbeyJmaWVsZF9pZCI6Im5hbWUiLCJm
        aWVsZF90eXBlIjoidGV4dCIsIm5hbWUiOiJOYW1lIiwicHJvdmVuYW5jZSI6ImN1cnJlbnRfZGVmaW5p
        dGlvbiIsInZhbHVlIjp7ImtpbmQiOiJ0ZXh0IiwidmFsdWUiOiLvu789MSsxIn19LHsiZmllbGRfaWQi
        OiJhbW91bnQiLCJmaWVsZF90eXBlIjoibnVtYmVyIiwibmFtZSI6IkFtb3VudCIsInByb3ZlbmFuY2Ui
        OiJjdXJyZW50X2RlZmluaXRpb24iLCJ2YWx1ZSI6eyJraW5kIjoiZGVjaW1hbCIsInZhbHVlIjoiOTk5
        OTk5OTk5OTk5OTk5OTk5Ljk5OTk5OSJ9fSx7ImZpZWxkX2lkIjoibGluZXMiLCJmaWVsZF90eXBlIjoi
        cmVwZWF0ZXIiLCJuYW1lIjoiTGluZXMiLCJwcm92ZW5hbmNlIjoiY3VycmVudF9mYWxsYmFjayIsInZh
        bHVlIjp7ImtpbmQiOiJyZXBlYXRlciIsInJvd3MiOlt7ImZpZWxkcyI6W3siZmllbGRfaWQiOiJsaW5l
        czo6b2xkIiwiZmllbGRfdHlwZSI6InRleHQiLCJuYW1lIjoiT2xkIiwicHJvdmVuYW5jZSI6ImN1cnJl
        bnRfZmFsbGJhY2siLCJ2YWx1ZSI6eyJraW5kIjoidGV4dCIsInZhbHVlIjoiQ2FwdHVyZWQgcmVzcG9u
        c2UifX1dLCJpbmRleCI6MH1dfX1dLCJmb3JtX2lkIjo0Miwic2VsZWN0ZWRfZmllbGRfaWRzIjpbIm5h
        bWUiLCJhbW91bnQiLCJsaW5lczo6b2xkIl0sInN0YXR1cyI6ImNvbXBsZXRlZCIsInN1Ym1pc3Npb25f
        aWQiOjEyMywid29ya3NwYWNlX2lkIjoxMn1dLCJ2ZXJzaW9uIjoxLCJ3b3Jrc3BhY2VfaWQiOjEyfQ==
        JSON_GOLDEN],
    'CSV at 06da282e' => ['csv', 784, 'cd93b818008b15f1d8d85b88776274e7411fc1ead6e2cccab97e45ff3c0861bb',
        '77u/c3VibWlzc2lvbl9pZCxjcmVhdGVkX2F0LHN0YXR1cyxuYW1lLGFtb3VudCxsaW5lcw0KMTIzLDIwMjYtMDQtMDJUMTI6MDA6MDBaLGNvbXBsZXRlZCwieyIiZmllbGRfaWQiIjoiIm5hbWUiIiwiImZpZWxkX3R5cGUiIjoiInRleHQiIiwiIm5hbWUiIjoiIk5hbWUiIiwiInByb3ZlbmFuY2UiIjoiImN1cnJlbnRfZGVmaW5pdGlvbiIiLCIidmFsdWUiIjp7IiJraW5kIiI6IiJ0ZXh0IiIsIiJ2YWx1ZSIiOiIi77u/PTErMSIifX0iLCJ7IiJmaWVsZF9pZCIiOiIiYW1vdW50IiIsIiJmaWVsZF90eXBlIiI6IiJudW1iZXIiIiwiIm5hbWUiIjoiIkFtb3VudCIiLCIicHJvdmVuYW5jZSIiOiIiY3VycmVudF9kZWZpbml0aW9uIiIsIiJ2YWx1ZSIiOnsiImtpbmQiIjoiImRlY2ltYWwiIiwiInZhbHVlIiI6IiI5OTk5OTk5OTk5OTk5OTk5OTkuOTk5OTk5IiJ9fSIsInsiImZpZWxkX2lkIiI6IiJsaW5lcyIiLCIiZmllbGRfdHlwZSIiOiIicmVwZWF0ZXIiIiwiIm5hbWUiIjoiIkxpbmVzIiIsIiJwcm92ZW5hbmNlIiI6IiJjdXJyZW50X2ZhbGxiYWNrIiIsIiJ2YWx1ZSIiOnsiImtpbmQiIjoiInJlcGVhdGVyIiIsIiJyb3dzIiI6W3siImZpZWxkcyIiOlt7IiJmaWVsZF9pZCIiOiIibGluZXM6Om9sZCIiLCIiZmllbGRfdHlwZSIiOiIidGV4dCIiLCIibmFtZSIiOiIiT2xkIiIsIiJwcm92ZW5hbmNlIiI6IiJjdXJyZW50X2ZhbGxiYWNrIiIsIiJ2YWx1ZSIiOnsiImtpbmQiIjoiInRleHQiIiwiInZhbHVlIiI6IiJDYXB0dXJlZCByZXNwb25zZSIifX1dLCIiaW5kZXgiIjowfV19fSINCg=='],
]);

it('uses the identical immutable typed tabular projection for XLSX without CSV identifier decoration', function () {
    $value = $this->exportSnapshot->value();
    $value->rows[0]->submission_id = 9007199254740991;
    $snapshot = ExportSnapshot::fromValue($value, $this->exportSelection, $this->exportContracts);
    $file = (new ExportRenderer())->render($snapshot, ExportFormat::Xlsx);
    $decoded = McpXlsxOracle::read($file->content);
    expect($decoded['columns'])->toBe(['submission_id', 'created_at', 'status', 'name', 'amount', 'lines'])
        ->and($decoded['rows'][0][0])->toBe('9007199254740991');
    foreach (array_slice($decoded['rows'][0], 3) as $index => $cell) {
        expect(json_decode($cell, false, 32, JSON_THROW_ON_ERROR))->toEqual($value->rows[0]->fields[$index]);
    }
    $response = (new ArtifactDownload(F::UUID, $file))->response();
    expect($response->getContent())->toBe($file->content)
        ->and($response->headers->get('content-type'))->toBe(ExportFormat::Xlsx->mediaType())
        ->and($response->headers->get('content-length'))->toBe((string) $file->bytes)
        ->and($response->headers->get('content-disposition'))->toContain('.xlsx')
        ->and($response->headers->get('x-content-type-options'))->toBe('nosniff');
});

it('separates immutable capture identity from unchanged data revalidation', function () {
    $later = ExportSnapshot::capture(new SubmissionReadSnapshot([$this->exportRow], '2026-04-02T12:00:01Z', hash('sha256', 'unit-source')), $this->exportSelection, $this->exportFields, $this->exportContracts);
    expect($later->digest)->not->toBe($this->exportSnapshot->digest)
        ->and($later->dataDigest)->toBe($this->exportSnapshot->dataDigest);
    $this->exportRow->fields[1]->value->value = '1';
    $changed = ExportSnapshot::capture(new SubmissionReadSnapshot([$this->exportRow], F::TIME, hash('sha256', 'unit-source')), $this->exportSelection, $this->exportFields, $this->exportContracts);
    expect($changed->dataDigest)->not->toBe($this->exportSnapshot->dataDigest);
});

it('does not turn empty snapshots into all-row exports or fabricate available file data', function () {
    $empty = ExportSnapshot::capture(new SubmissionReadSnapshot([], F::TIME, hash('sha256', '[]')), $this->exportSelection, $this->exportFields, $this->exportContracts);
    expect($empty->rowIds())->toBe([])->and($empty->rowCount)->toBe(0);
    $json = (new ExportRenderer())->render($empty, ExportFormat::Json);
    expect(json_decode($json->content, false, 16, JSON_THROW_ON_ERROR)->rows)->toBe([]);
    $csv = (new ExportRenderer())->render($empty, ExportFormat::Csv);
    expect(substr_count($csv->content, "\r\n"))->toBe(1);
});

it('rejects mismatched, duplicate, partial or over-budget snapshots', function () {
    $invalid = [];
    $value = $this->exportSnapshot->value();
    $value->workspace_id++;
    $invalid[] = $value;
    $value = $this->exportSnapshot->value();
    $value->rows[] = $value->rows[0];
    $invalid[] = $value;
    $value = $this->exportSnapshot->value();
    $value->rows[0]->status = 'partial';
    $invalid[] = $value;
    $value = $this->exportSnapshot->value();
    $value->fields = ['name'];
    $invalid[] = $value;
    foreach ($invalid as $value) {
        expect(fn () => ExportSnapshot::fromValue($value, $this->exportSelection, $this->exportContracts))->toThrow(ContractViolation::class);
    }
    expect(fn () => ExportSnapshot::fromValue($this->exportSnapshot->value(), $this->exportSelection, $this->exportContracts, new ExportLimits(snapshotBytes: 100)))
        ->toThrow(ContractViolation::class);
});

it('declares only actual bounded export formats and explicit completed selections', function () {
    $input = (object) [
        'workspace_id' => 12, 'form_id' => 42, 'expected_revision' => 7,
        'idempotency_key' => F::UUID, 'fields' => ['name'], 'status' => 'completed', 'format' => 'csv',
        'selection' => (object) ['kind' => 'query', 'filters' => [], 'order' => [], 'created_at' => (object) ['from' => '2026-04-02T15:00:00+03:00']],
    ];
    $validator = new SchemaValidator();
    $validated = ExportSchemas::normalize($validator->validate(ExportSchemas::input(), $input));
    expect(ExportSchemas::query($validated)->created_at->from)->toBe(F::TIME);
    foreach (['pdf_zip', 'attachments_zip'] as $format) {
        $invalid = clone $input;
        $invalid->format = $format;
        expect(fn () => $validator->validate(ExportSchemas::input(), $invalid))->toThrow(ContractViolation::class);
    }
    $input->status = 'partial';
    expect(fn () => $validator->validate(ExportSchemas::input(), $input))->toThrow(ContractViolation::class);
    $input->status = 'completed';
    $input->selection = (object) ['kind' => 'ids', 'submission_ids' => [], 'order' => []];
    expect(fn () => $validator->validate(ExportSchemas::input(), $input))->toThrow(ContractViolation::class);
});

it('binds truthful metadata-only approval previews to the complete private snapshot', function () {
    $input = (object) [
        'workspace_id' => 12, 'form_id' => 42, 'expected_revision' => 7, 'idempotency_key' => F::UUID,
        'fields' => $this->exportFields, 'status' => 'completed', 'format' => 'csv',
        'selection' => (object) ['kind' => 'ids', 'submission_ids' => [123], 'order' => []],
    ];
    $definitions = (new MetadataProjector(F::registry()))->fields(F::properties(), $this->exportSelection);
    $plan = ExportPlan::capture($input, $this->exportSnapshot, $definitions, new ExportRenderer(), new ExportLimits());
    $preview = $plan->value()->preview;
    expect($preview->row_count)->toBe(1)
        ->and($preview->field_ids)->toBe($this->exportFields)
        ->and($preview->referenced_field_ids)->toBe(['amount', 'lines', 'lines::old', 'name'])
        ->and($preview->snapshot)->toBe('complete_immutable_capture')
        ->and($preview->effect)->toBe('not_executed')
        ->and(json_encode($preview, JSON_THROW_ON_ERROR))->not->toContain('Captured response', '999999999999999999.999999', 'source_digest', 'artifact_id');
    $plan->assertFile((new ExportRenderer())->render($this->exportSnapshot, ExportFormat::Csv));
    expect(fn () => $plan->assertFile((new ExportRenderer())->render($this->exportSnapshot, ExportFormat::Json)))
        ->toThrow(\App\Service\Mcp\Operations\OperationException::class);
});

it('validates closed native results separately from ledger admission and never returns pending artifact IDs', function () {
    $presenter = new ExportResultPresenter();
    $pending = $presenter->present($this->exportSnapshot, ExportFormat::Csv);
    expect($pending->state)->toBe('pending')->and(property_exists($pending, 'artifact'))->toBeFalse();
    $unavailable = $presenter->present($this->exportSnapshot, ExportFormat::Csv, failure: ArtifactFailure::Expired);
    expect($unavailable->state)->toBe('unavailable')->and($unavailable->reason)->toBe('expired');
    $metadata = (object) [
        'artifact_id' => F::UUID, 'workspace_id' => 12, 'form_id' => 42, 'media_type' => 'text/csv',
        'bytes' => 123, 'created_at' => F::TIME, 'expires_at' => '2026-04-02T13:00:00Z', 'status' => 'available',
    ];
    expect($presenter->present($this->exportSnapshot, ExportFormat::Csv, $metadata)->artifact)->toEqual($metadata);
    $metadata->storage_path = 'PRIVATE_CANARY';
    expect(fn () => $presenter->present($this->exportSnapshot, ExportFormat::Csv, $metadata))->toThrow(ContractViolation::class);
    expect(json_encode($pending, JSON_THROW_ON_ERROR))->not->toContain('Captured response', 'source_digest', '999999999999999999.999999');
});

it('emits only fixed safe download headers and protects long spreadsheet identifiers', function () {
    $value = $this->exportSnapshot->value();
    $value->rows[0]->submission_id = 9007199254740991;
    $snapshot = ExportSnapshot::fromValue($value, $this->exportSelection, $this->exportContracts);
    $file = (new ExportRenderer())->render($snapshot, ExportFormat::Csv);
    expect($file->content)->toContain("'9007199254740991");
    $response = (new ArtifactDownload(F::UUID, $file))->response();
    expect($response->getContent())->toBe($file->content)
        ->and($response->headers->get('content-type'))->toBe('text/csv; charset=UTF-8')
        ->and($response->headers->get('content-length'))->toBe((string) $file->bytes)
        ->and($response->headers->get('content-disposition'))->toContain('attachment;', 'formy-submissions-'.F::UUID.'.csv')
        ->and($response->headers->get('x-content-type-options'))->toBe('nosniff')
        ->and($response->headers->get('cache-control'))->toContain('private', 'no-store')
        ->and($response->headers->get('content-security-policy'))->toBe("sandbox; default-src 'none'")
        ->and($response->headers->get('accept-ranges'))->toBe('none');
});

it('uses the authoritative query field and sensitivity constraints for nested export predicates and ordering', function () {
    $input = (object) [
        'workspace_id' => 12, 'form_id' => 42, 'expected_revision' => 7, 'idempotency_key' => F::UUID,
        'fields' => ['amount'], 'status' => 'completed', 'format' => 'csv',
        'selection' => (object) ['kind' => 'query', 'filters' => [(object) [
            'field_id' => 'name', 'operator' => 'is_null',
        ]], 'order' => []],
    ];
    foreach ([F::selection(['amount']), F::selection(['amount', 'name'], sensitive: ['name'])] as $scope) {
        expect(fn () => $this->exportContracts->input('submissions.export', $input, $scope))->toThrow(ContractViolation::class);
    }
    $input->selection->filters = [];
    $input->selection->order = [(object) ['field_id' => 'name', 'direction' => 'asc']];
    expect(fn () => $this->exportContracts->input('submissions.export', $input, F::selection(['amount'])))->toThrow(ContractViolation::class);
});
