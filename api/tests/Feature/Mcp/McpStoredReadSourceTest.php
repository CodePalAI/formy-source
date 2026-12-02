<?php

use App\Models\Forms\Form;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Runtime\McpRuntimeLimits;
use App\Service\Mcp\Runtime\McpStoredReadSource;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use Illuminate\Support\Facades\DB;

beforeEach(function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $this->sourceForm = $this->createForm($user, $workspace);
    $this->sourceSchemas = OperationSchemaRegistry::application();
});

function storedReadSource(int $bytes = 262144): McpStoredReadSource
{
    return new McpStoredReadSource(
        new McpRuntimeLimits(maxSourceBytes: $bytes),
        test()->sourceSchemas,
        new MetadataProjector(test()->sourceSchemas),
    );
}

function storedReadForm(array $properties): Form
{
    DB::table('forms')->where('id', test()->sourceForm->id)->update(['properties' => json_encode($properties, JSON_THROW_ON_ERROR)]);

    return Form::query()->select(['id', 'workspace_id'])->findOrFail(test()->sourceForm->id);
}

function assertStoredReadLimit(Closure $read): void
{
    try {
        $read();
        test()->fail('The source must be rejected before hydration.');
    } catch (ContractViolation $exception) {
        expect($exception->errorCode)->toBe(ErrorCode::Limit);
    }
}

it('rejects over-budget stored metadata bytes and field counts before fetching JSON payloads', function (string $budget) {
    $count = $budget === 'count' ? 201 : 10;
    $form = storedReadForm(array_map(static fn (int $id): array => [
        'id' => 'field_'.$id, 'type' => 'text', 'name' => str_repeat('n', 80),
    ], range(1, $count)));
    DB::enableQueryLog();
    assertStoredReadLimit(fn () => storedReadSource($budget === 'count' ? 262144 : 1024)->properties($form, null));
    $queries = DB::getQueryLog();
    DB::disableQueryLog();
    expect($queries)->toHaveCount(2)
        ->and($queries[1]['query'])->toContain('COUNT(*) AS source_count')
        ->and(array_keys($form->getAttributes()))->toBe(['id', 'workspace_id']);
})->with(['bytes', 'count']);

it('does not hydrate or count denied secret or unprojected stored definition content', function () {
    $properties = [['id' => 'allowed', 'type' => 'text', 'name' => 'Allowed', 'required' => true, 'prefill' => str_repeat('private-value', 100000)]];
    foreach (range(1, 300) as $id) {
        $properties[] = ['id' => 'denied_'.$id, 'type' => 'text', 'name' => str_repeat('DENIED', 500)];
    }
    $properties[] = ['id' => 'secret', 'type' => 'unsupported', 'secret_input' => true, 'name' => str_repeat('SECRET', 100000)];
    $form = storedReadForm($properties);
    $result = storedReadSource(1024)->properties($form, ['allowed', 'secret']);
    expect($result)->toHaveCount(1)
        ->and($result[0]['id'])->toBe('allowed')
        ->and($result[0]['required'])->toBeTrue()
        ->and(json_encode($result))->not->toContain('DENIED', 'SECRET', 'private-value', 'prefill')
        ->and(array_keys($form->getAttributes()))->toBe(['id', 'workspace_id']);
});

it('preserves absent and explicitly null stored flags rather than synthesizing defaults', function () {
    $form = storedReadForm([
        ['id' => 'absent', 'type' => 'text', 'name' => 'Absent'],
        ['id' => 'explicit', 'type' => 'text', 'name' => 'Explicit', 'file_upload' => null],
    ]);
    $result = storedReadSource()->properties($form, null);
    expect($result[0])->not->toHaveKeys(['secret_input', 'file_upload', 'required', 'hidden'])
        ->and($result[1])->toHaveKey('file_upload')
        ->and($result[1]['file_upload'])->toBeNull();
    expect(fn () => App\Service\Mcp\Projections\FieldDefinition::fromStored($result[1]))->toThrow(ContractViolation::class);
});

it('does not inspect excluded repeater children when only the parent metadata is granted', function () {
    $children = array_map(static fn (int $id): array => ['id' => 'child_'.$id, 'type' => 'text', 'name' => str_repeat('DENIED', 500)], range(1, 300));
    $form = storedReadForm([['id' => 'lines', 'type' => 'repeater', 'name' => 'Lines', 'repeater' => ['fields' => $children]]]);
    DB::enableQueryLog();
    $result = storedReadSource(1024)->properties($form, ['lines']);
    $queries = DB::getQueryLog();
    DB::disableQueryLog();
    expect($queries)->toHaveCount(3)
        ->and($result)->toHaveCount(1)
        ->and(json_encode($result))->not->toContain('DENIED', 'child_', 'fields');
});

it('projects selected children in constant queries and never revives an archived secret ID', function () {
    $form = storedReadForm([['id' => 'lines', 'type' => 'repeater', 'name' => 'Lines', 'repeater' => [
        'fields' => [
            ['id' => 'item', 'type' => 'text', 'name' => 'Allowed', 'hidden' => false],
            ['id' => 'old', 'type' => 'password', 'name' => 'SECRET'],
            ['id' => 'denied', 'type' => 'text', 'name' => str_repeat('DENIED', 100000)],
        ],
        'removed_fields' => [
            ['id' => 'old', 'type' => 'text', 'name' => 'SECRET-ARCHIVE'],
            ['id' => 'archived', 'type' => 'text', 'name' => 'Archived'],
        ],
    ]]]);
    DB::enableQueryLog();
    $result = storedReadSource()->properties($form, ['lines', 'lines::item', 'lines::old', 'lines::archived']);
    $queries = DB::getQueryLog();
    DB::disableQueryLog();
    expect(count($queries))->toBeLessThanOrEqual(8)
        ->and($result[0]['repeater']['fields'][0]['id'])->toBe('item')
        ->and($result[0]['repeater']['fields'][0]['hidden'])->toBeFalse()
        ->and($result[0]['repeater']['removed_fields'][0]['id'])->toBe('archived')
        ->and(json_encode($result))->not->toContain('DENIED', 'SECRET');
});

it('rejects over-budget eligible repeater children without truncating the group', function () {
    $children = array_map(static fn (int $id): array => ['id' => 'child_'.$id, 'type' => 'text', 'name' => 'Child'], range(1, 71));
    $form = storedReadForm([['id' => 'lines', 'type' => 'repeater', 'name' => 'Lines', 'repeater' => ['fields' => $children]]]);
    assertStoredReadLimit(fn () => storedReadSource()->properties($form, null));
});

it('does not turn missing selected repeater structure into an empty successful definition', function () {
    $form = storedReadForm([['id' => 'lines', 'type' => 'repeater', 'name' => 'Lines', 'repeater' => ['removed_fields' => []]]]);
    try {
        storedReadSource()->properties($form, null);
        test()->fail('Required selected repeater structure must be present.');
    } catch (ContractViolation $exception) {
        expect($exception->errorCode)->toBe(ErrorCode::InvalidOutput);
    }
    expect(storedReadSource()->properties($form, ['lines']))->toHaveCount(1);
});

it('selects only reviewed settings subkeys rather than hydrating their complete legacy container', function () {
    DB::table('forms')->where('id', $this->sourceForm->id)->update([
        'seo_meta' => json_encode(['page_title' => 'Reviewed', 'page_description' => 'Safe', 'private' => str_repeat('PRIVATE', 100000)], JSON_THROW_ON_ERROR),
        'custom_code' => str_repeat('UNSELECTED', 100000),
    ]);
    $form = Form::query()->select(['id', 'workspace_id'])->findOrFail($this->sourceForm->id);
    storedReadSource(1024)->hydrateForm($form, true);
    expect($form->seo_meta->page_title)->toBe('Reviewed')
        ->and((array) $form->seo_meta)->not->toHaveKey('private')
        ->and($form->getAttributes())->not->toHaveKeys(['properties', 'custom_code', 'password', 'redirect_url'])
        ->and(json_encode($form->getAttributes()))->not->toContain('PRIVATE', 'UNSELECTED');
});

it('preserves a legacy empty settings map without accepting nonempty list containers', function () {
    DB::table('forms')->where('id', $this->sourceForm->id)->update(['seo_meta' => '[]']);
    $form = Form::query()->select(['id', 'workspace_id'])->findOrFail($this->sourceForm->id);
    storedReadSource()->hydrateForm($form, true);
    expect((array) $form->seo_meta)->toBe([]);
    DB::table('forms')->where('id', $form->id)->update(['seo_meta' => '[{"page_title":"not-a-map"}]']);
    try {
        storedReadSource()->hydrateForm($form, true);
        test()->fail('Nonempty setting lists cannot become an empty success.');
    } catch (ContractViolation $exception) {
        expect($exception->errorCode)->toBe(ErrorCode::InvalidOutput);
    }
});

it('rejects an oversized selected setting before its Eloquent JSON cast is populated', function () {
    DB::table('forms')->where('id', $this->sourceForm->id)->update([
        'seo_meta' => json_encode(['page_title' => str_repeat('selected', 100000)], JSON_THROW_ON_ERROR),
    ]);
    $form = Form::query()->select(['id', 'workspace_id'])->findOrFail($this->sourceForm->id);
    assertStoredReadLimit(fn () => storedReadSource()->hydrateForm($form, true));
    expect($form->getAttributes())->not->toHaveKey('seo_meta');
});

it('does not choose an earlier duplicate SQLite metadata key as a different field definition', function () {
    DB::table('forms')->where('id', $this->sourceForm->id)->update([
        'properties' => '[{"id":"field","type":"text","name":"first","name":"second"}]',
    ]);
    $form = Form::query()->select(['id', 'workspace_id'])->findOrFail($this->sourceForm->id);
    try {
        storedReadSource()->properties($form, ['field']);
        test()->fail('Ambiguous legacy metadata cannot be projected.');
    } catch (ContractViolation $exception) {
        expect($exception->errorCode)->toBe(ErrorCode::InvalidOutput);
    }
});
