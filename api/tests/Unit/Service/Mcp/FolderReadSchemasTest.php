<?php

use App\Http\Controllers\Forms\FolderController;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\SafeContractValidator;
use Tests\Helpers\McpContractSources;
use Tests\Helpers\McpSafeFixtures;

function folderReadItem(array $overrides = []): stdClass
{
    return (object) ($overrides + [
        'folder_id' => 42, 'workspace_id' => 12, 'name' => 'Folder', 'color' => 'brand', 'position' => 0,
    ]);
}

function folderReadArguments(array $overrides = []): stdClass
{
    return (object) ($overrides + ['workspace_id' => 12, 'limit' => 1, 'cursor' => null]);
}

beforeEach(function () {
    $this->folderSchemas = McpSafeFixtures::registry();
    $this->folderContracts = new SafeContractValidator($this->folderSchemas);
});

it('implements only the inventoried folder list without adding grants or mutable contracts', function () {
    $operations = McpContractSources::registry();
    $operation = $operations->get('workspaces.folders.read');
    $schema = $this->folderSchemas->get($operation->id);
    expect($operations->all())->toHaveCount(227)
        ->and(Grant::cases())->toHaveCount(71)
        ->and($operation->version)->toBe(1)
        ->and($operation->plannedTool)->toBe('formy_list_folders')
        ->and($operation->authorization->grants)->toBe([Grant::WorkspacesRead])
        ->and($operation->semantics->target)->toBe('workspace')
        ->and($operation->semantics->mutates)->toBeFalse()
        ->and($operation->semantics->provider)->toBe('none')
        ->and($operation->semantics->job)->toBe('none')
        ->and($schema->variants)->toBe(['list'])
        ->and(array_keys($schema->output->cases))->toBe(['read'])
        ->and($schema->requiresFields)->toBeFalse()
        ->and($schema->inputJsonSchema()['additionalProperties'])->toBeFalse();
    foreach (['workspaces.folders.manage', 'workspaces.folders.delete'] as $id) {
        expect($this->folderSchemas->readiness($id)['schema'])->toBe('planned');
    }
});

it('accepts only the exact bounded folder query at the minimum and maximum', function (int $limit) {
    $arguments = folderReadArguments(['limit' => $limit]);
    expect($this->folderContracts->input('workspaces.folders.read', $arguments))->toEqual($arguments)->not->toBe($arguments);
})->with([1, 50]);

it('rejects unknown or malformed folder selectors instead of broadening the read', function (array $overrides) {
    expect(fn () => $this->folderContracts->input('workspaces.folders.read', folderReadArguments($overrides)))
        ->toThrow(fn (ContractViolation $failure) => expect($failure->errorCode)->toBe(ErrorCode::InvalidInput));
})->with([
    [['workspace_id' => 0]], [['workspace_id' => -1]], [['workspace_id' => '12']], [['workspace_id' => 12.0]],
    [['workspace_id' => null]], [['workspace_id' => 9007199254740992]], [['limit' => 0]], [['limit' => 51]],
    [['limit' => '1']], [['limit' => true]], [['limit' => 1.0]], [['cursor' => '']], [['cursor' => []]],
    [['filters' => []]], [['search' => 'secret']], [['sort' => 'name']], [['order' => 'desc']],
    [['where' => '1=1']], [['form_id' => 42]], [['folder_id' => 42]], [['include_counts' => true]],
]);

it('requires all three folder query fields without silently supplying defaults', function (string $missing) {
    $arguments = folderReadArguments();
    unset($arguments->{$missing});
    expect(fn () => $this->folderContracts->input('workspaces.folders.read', $arguments))
        ->toThrow(fn (ContractViolation $failure) => expect($failure->errorCode)->toBe(ErrorCode::InvalidInput));
})->with(['workspace_id', 'limit', 'cursor']);

it('preserves Unicode names and every canonical folder palette token without normalization', function (string $name) {
    $projector = new MetadataProjector($this->folderSchemas);
    foreach (FolderController::COLORS as $color) {
        $row = ['id' => 42, 'workspace_id' => 12, 'name' => $name, 'color' => $color, 'position' => 0];
        $folder = $projector->folder($row + ['forms_count' => 3, 'forms' => ['private'], 'private' => 'CANARY']);
        expect($folder)->toEqual(folderReadItem(['name' => $name, 'color' => $color]))
            ->and(array_keys(get_object_vars($folder)))->toBe(['folder_id', 'workspace_id', 'name', 'color', 'position']);
        $page = McpSafeFixtures::envelope('workspaces.folders.read', (object) ['items' => [$folder], 'next_cursor' => null]);
        expect($this->folderContracts->output('workspaces.folders.read', $page, arguments: folderReadArguments()))->toEqual($page);
    }
})->with(['A', "\u{05EA}\u{05D9}\u{05E7}\u{05D9}\u{05D4}", str_repeat("\u{1F4C2}", 80)]);

it('fails malformed persisted folder values as InvalidOutput rather than defaulting or casting', function (array $overrides) {
    $row = $overrides + ['id' => 42, 'workspace_id' => 12, 'name' => 'Folder', 'color' => 'brand', 'position' => 0];
    expect(fn () => (new MetadataProjector($this->folderSchemas))->folder($row))
        ->toThrow(fn (ContractViolation $failure) => expect($failure->errorCode)->toBe(ErrorCode::InvalidOutput));
})->with([
    [['id' => '42']], [['id' => 0]], [['workspace_id' => '12']],
    [['name' => '']], [['name' => str_repeat("\u{05D0}", 81)]], [['name' => null]], [['name' => false]],
    [['color' => null]], [['color' => 'Brand']], [['color' => '#fff']], [['color' => '']],
    [['position' => null]], [['position' => -1]], [['position' => '0']], [['position' => 0.5]],
    [['position' => 9007199254740992]],
]);

it('refuses missing persisted folder metadata even where a native default exists', function (string $missing) {
    $row = ['id' => 42, 'workspace_id' => 12, 'name' => 'Folder', 'color' => 'brand', 'position' => 0];
    unset($row[$missing]);
    expect(fn () => (new MetadataProjector($this->folderSchemas))->folder($row))
        ->toThrow(fn (ContractViolation $failure) => expect($failure->errorCode)->toBe(ErrorCode::InvalidOutput));
})->with(['id', 'workspace_id', 'name', 'color', 'position']);

it('binds folder outputs to the workspace page limit identities and ascending order', function (string $fault) {
    $data = (object) ['items' => [folderReadItem()], 'next_cursor' => null];
    $arguments = folderReadArguments(['limit' => 2]);
    match ($fault) {
        'foreign' => $data->items[0]->workspace_id = 99,
        'duplicate' => $data->items[] = folderReadItem(),
        'order' => $data->items[] = folderReadItem(['folder_id' => 41]),
        'limit' => $arguments->limit = 1,
        'count' => $data->items[0]->forms_count = 1,
        'forms' => $data->items[0]->forms = [],
        'missing-cursor' => null,
        'empty-cursor' => $data->next_cursor = 'v1.YQ==',
        'short-page' => $data->next_cursor = 'v1.YQ==',
    };
    if ($fault === 'limit') {
        $data->items[] = folderReadItem(['folder_id' => 43]);
    } elseif ($fault === 'missing-cursor') {
        unset($data->next_cursor);
    } elseif ($fault === 'empty-cursor') {
        $data->items = [];
    }
    expect(fn () => $this->folderContracts->output(
        'workspaces.folders.read',
        McpSafeFixtures::envelope('workspaces.folders.read', $data),
        arguments: $arguments,
    ))->toThrow(fn (ContractViolation $failure) => expect($failure->errorCode)->toBe(ErrorCode::InvalidOutput));
})->with(['foreign', 'duplicate', 'order', 'limit', 'count', 'forms', 'missing-cursor', 'empty-cursor', 'short-page']);

it('accepts a genuine empty folder page and a complete maximum-sized page', function () {
    foreach ([[], array_map(fn (int $id) => folderReadItem(['folder_id' => $id]), range(1, 50))] as $items) {
        $result = McpSafeFixtures::envelope('workspaces.folders.read', (object) ['items' => $items, 'next_cursor' => null]);
        expect($this->folderContracts->output('workspaces.folders.read', $result, arguments: folderReadArguments(['limit' => 50])))->toEqual($result);
    }
});
