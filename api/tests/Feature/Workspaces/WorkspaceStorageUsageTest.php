<?php

use App\Http\Resources\FormResource;
use App\Http\Resources\WorkspaceResource;
use App\Models\Forms\Form;
use App\Service\Forms\Submissions\Files\SubmissionFileException;
use App\Service\Storage\WorkspaceStorageService;
use Illuminate\Http\Request;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;

function nativeUsageBudget(int $workspaceId, int $committed, int $pending = 0): void
{
    DB::table('submission_file_budgets')->insert([
        'workspace_id' => $workspaceId, 'committed_bytes' => $committed,
        'pending_bytes' => $pending, 'pending_objects' => $pending > 0 ? 1 : 0,
    ]);
}

it('batches exact committed workspace IDs without including pending or unrelated budgets', function () {
    $owner = $this->createUser();
    $first = $this->createUserWorkspace($owner);
    $second = $this->createUserWorkspace($owner);
    nativeUsageBudget($first->id, 25, 1000);
    nativeUsageBudget($second->id, 75, 2000);
    nativeUsageBudget(999999, 99999, 99999);
    $queries = [];
    DB::listen(function ($query) use (&$queries) {
        if (str_contains($query->sql, 'submission_file_budgets')) {
            $queries[] = $query;
        }
    });
    expect(WorkspaceStorageService::managedCommittedBytesFor([$first->id, $second->id, $first->id]))
        ->toBe([$first->id => 25, $second->id => 75])
        ->and($queries)->toHaveCount(1)
        ->and($queries[0]->bindings)->toBe([$first->id, $second->id]);
    $queries = [];
    expect(WorkspaceStorageService::managedCommittedBytesFor([]))->toBe([])->and($queries)->toBe([]);
    $values = WorkspaceStorageService::managedCommittedBytesFor(range(10000, 10500));
    expect($values)->toHaveCount(501)->and(array_sum($values))->toBe(0)
        ->and($queries)->toHaveCount(2)->and($queries[0]->bindings)->toHaveCount(500)
        ->and($queries[1]->bindings)->toHaveCount(1);
});

it('rejects invalid IDs and malformed committed counters instead of silently projecting zero', function () {
    foreach ([[0], [-1], ['1'], [1.5], ['named' => 1]] as $ids) {
        expect(fn () => WorkspaceStorageService::managedCommittedBytesFor($ids))->toThrow(SubmissionFileException::class);
    }
    $workspace = $this->createUserWorkspace($this->createUser());
    nativeUsageBudget($workspace->id, -1);
    expect(fn () => WorkspaceStorageService::managedCommittedBytesFor([$workspace->id]))->toThrow(SubmissionFileException::class)
        ->and(fn () => WorkspaceStorageService::committedUsageSummary(10))->toThrow(SubmissionFileException::class);
});

it('composes workspace list usage in one batch without altering model counters', function () {
    $owner = $this->actingAsProUser();
    $workspaces = collect();
    for ($index = 1; $index <= 4; $index++) {
        $workspace = $this->createUserWorkspace($owner);
        $workspace->forceFill(['storage_used_bytes' => $index * 100])->save();
        nativeUsageBudget($workspace->id, $index * 10, 9999);
        $workspaces->push($workspace);
    }
    $queries = 0;
    DB::listen(function ($query) use (&$queries) {
        if (str_contains($query->sql, 'submission_file_budgets')) {
            $queries++;
        }
    });
    $response = $this->getJson(route('open.workspaces.index'))->assertOk();
    $rows = collect($response->json())->keyBy('id');
    foreach ($workspaces as $index => $workspace) {
        expect($rows[$workspace->id]['storage_used_bytes'])->toBe(($index + 1) * 110)
            ->and($workspace->fresh()->storage_used_bytes)->toBe(($index + 1) * 100);
    }
    expect($queries)->toBe(1);
});

it('batches both repeated and distinct nested workspace projections without changing form visibility', function (string $mode) {
    $owner = $this->actingAsProUser();
    $forms = collect();
    $workspaces = collect();
    for ($index = 0; $index < 4; $index++) {
        $workspace = $mode === 'repeated' && $index > 0 ? $workspaces->first() : $this->createUserWorkspace($owner);
        if (!$workspaces->contains('id', $workspace->id)) {
            $workspace->forceFill(['storage_used_bytes' => 100])->save();
            nativeUsageBudget($workspace->id, 25, 999);
            $workspaces->push($workspace);
        }
        $forms->push($this->createForm($owner, $workspace, ['visibility' => 'public']));
    }
    Route::get('/__tests/native-usage/forms', fn () => FormResource::collection(
        Form::whereKey($forms->pluck('id'))->with('workspace.users')->get(),
    ));
    $queries = [];
    DB::listen(function ($query) use (&$queries) {
        if (str_contains($query->sql, 'submission_file_budgets')) {
            $queries[] = $query;
        }
    });
    $response = $this->getJson('/__tests/native-usage/forms')->assertOk()->assertJsonCount(4);
    foreach ($response->json() as $row) {
        expect($row['workspace']['storage_used_bytes'])->toBe(125);
    }
    expect($queries)->toHaveCount(1)
        ->and($queries[0]->bindings)->toBe($workspaces->pluck('id')->all());
})->with(['repeated', 'distinct']);

it('keeps protected and guest nested workspace shapes free of private usage queries', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    nativeUsageBudget($workspace->id, 99999);
    $public = $this->createForm($owner, $workspace, ['visibility' => 'public']);
    $protected = $this->createForm($owner, $workspace, ['visibility' => 'public', 'password' => 'private-password']);
    Route::get('/__tests/native-usage/guest', fn () => FormResource::collection(
        Form::whereKey([$public->id, $protected->id])->with('workspace.users')->orderBy('id')->get(),
    ));
    $queries = 0;
    DB::listen(function ($query) use (&$queries) {
        if (str_contains($query->sql, 'submission_file_budgets')) {
            $queries++;
        }
    });
    $this->getJson('/__tests/native-usage/guest')->assertOk()
        ->assertJsonMissingPath('0.workspace.storage_used_bytes')
        ->assertJsonMissingPath('1.workspace')
        ->assertJsonPath('1.is_password_protected', true);
    expect($queries)->toBe(0);
});

it('preserves paginator links metadata and keyed resource behavior', function () {
    $owner = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($owner);
    nativeUsageBudget($workspace->id, 7);
    $forms = collect([
        $this->createForm($owner, $workspace, ['visibility' => 'public']),
        $this->createForm($owner, $workspace, ['visibility' => 'public']),
    ]);
    Route::get('/__tests/native-usage/page', fn () => FormResource::collection(
        new LengthAwarePaginator($forms, 3, 2, 1, ['path' => '/__tests/native-usage/page']),
    ));
    $this->getJson('/__tests/native-usage/page')->assertOk()
        ->assertJsonCount(2, 'data')->assertJsonPath('meta.total', 3)
        ->assertJsonPath('meta.per_page', 2)->assertJsonPath('meta.last_page', 2)
        ->assertJsonPath('links.next', '/__tests/native-usage/page?page=2')
        ->assertJsonPath('data.0.workspace.storage_used_bytes', 7);
    $resource = new class ([]) extends WorkspaceResource {
        public $preserveKeys = true;
    };
    $collection = $resource::collection(collect(['kept-key' => $workspace]));
    expect(array_keys($collection->resolve(app('request'))))->toBe(['kept-key']);
});

it('keeps presentation snapshots request-local while post-write accounting always reads fresh values', function () {
    $owner = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($owner);
    $workspace->forceFill(['storage_used_bytes' => 20])->save();
    nativeUsageBudget($workspace->id, 5);
    $first = Request::create('/native-usage');
    $first->setUserResolver(fn () => $owner);
    expect((new WorkspaceResource($workspace))->resolve($first)['storage_used_bytes'])->toBe(25);
    DB::table('submission_file_budgets')->where('workspace_id', $workspace->id)->update(['committed_bytes' => 15]);
    expect(WorkspaceStorageService::usedBytes($workspace->fresh()))->toBe(35)
        ->and((new WorkspaceResource($workspace))->resolve($first)['storage_used_bytes'])->toBe(25);
    $next = Request::create('/native-usage');
    $next->setUserResolver(fn () => $owner);
    expect((new WorkspaceResource($workspace))->resolve($next)['storage_used_bytes'])->toBe(35)
        ->and($workspace->storage_used_bytes)->toBe(20)
        ->and($workspace->getAttributes())->not->toHaveKey('committed_bytes');
});

it('aggregates and orders composed live workspace usage in SQL without reassigning orphan budgets', function () {
    $owner = $this->createUser();
    $first = $this->createUserWorkspace($owner);
    $second = $this->createUserWorkspace($owner);
    $empty = $this->createUserWorkspace($owner);
    $first->forceFill(['name' => 'Legacy leader', 'storage_used_bytes' => 100])->save();
    $second->forceFill(['name' => 'Managed leader', 'storage_used_bytes' => 1])->save();
    nativeUsageBudget($first->id, 5, 100000);
    nativeUsageBudget($second->id, 199, 500000);
    nativeUsageBudget($empty->id, 0, 200000);
    nativeUsageBudget(999999, 9999999);
    $queries = 0;
    DB::listen(function ($query) use (&$queries) {
        if (str_contains($query->sql, 'submission_file_budgets')) {
            $queries++;
        }
    });
    expect(WorkspaceStorageService::committedUsageSummary(1))->toBe([
        'total_bytes' => 305, 'max_bytes' => 200, 'consuming_workspaces' => 2,
        'top' => [['key' => (string) $second->id, 'label' => 'Managed leader', 'count' => 200]],
    ])->and($queries)->toBe(2);
});
