<?php

use App\Exceptions\FormRevisionException;
use App\Models\Forms\Form;
use App\Models\Mcp\McpOperation;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormLifecycleOperations;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Operations\OperationLedger;
use Illuminate\Support\Facades\DB;
use Tests\FormRevisionPostgresTestCase;
use Tests\Helpers\FormParentRace;
use Tests\Helpers\McpFormUnpublish;
use Tests\Helpers\McpOperations;

uses(FormRevisionPostgresTestCase::class);

it('serializes approved unpublish against each real native writer without accepting a stale no-op', function (string $nativeWriter, string $first) {
    McpFormUnpublish::configure();
    $fixture = McpFormUnpublish::fixture();
    $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    $id = $fixture['form']->id;
    $actorId = $fixture['user']->id;
    $results = FormParentRace::run($id, $first, [
        'native' => function () use ($id, $actorId, $nativeWriter) {
            $form = Form::findOrFail($id);
            $actor = User::findOrFail($actorId);
            $data = app(FormDefinitionOperations::class)->editableData($form);
            $data['title'] = 'Independent native edit';

            return function () use ($form, $actor, $data, $nativeWriter): array {
                if ($nativeWriter === 'shared') {
                    try {
                        app(FormLifecycleOperations::class)->unpublish($actor, $form, 1);

                        return ['status' => 200, 'committed' => true];
                    } catch (FormRevisionException $exception) {
                        return ['status' => 412, 'committed' => false, 'code' => $exception->errorCode];
                    }
                }
                $this->actingAs($actor, 'api');
                $response = match ($nativeWriter) {
                    'replacement' => $this->putJson(route('open.forms.update', $form), $data, ['If-Match' => $form->definitionEtag()]),
                    'dashboard' => $this->patchJson(route('open.dashboard.forms.visibility', $form), [
                        'visibility' => 'draft', 'expected_revision' => 1,
                    ]),
                    'bulk' => $this->postJson(route('open.forms.bulk', $form->workspace_id), [
                        'action' => 'draft', 'ids' => [$form->id], 'expected_revisions' => [$form->id => 1],
                    ]),
                };

                return [
                    'status' => $response->status(),
                    'committed' => $response->status() === 200 && ($nativeWriter !== 'bulk' || $response->json('updated') === 1),
                    'body' => $response->json(),
                ];
            };
        },
        'approved' => fn () => function () use ($fixture, $started, $bound): array {
            $response = McpOperations::approve($fixture, $started, $bound);

            return ['status' => $response->status(), 'committed' => $response->status() === 200, 'body' => $response->json()];
        },
    ]);

    expect(array_sum(array_column($results, 'committed')))->toBe(1, json_encode($results, JSON_THROW_ON_ERROR))
        ->and($results[$first]['committed'])->toBeTrue();
    $form = Form::findOrFail($id);
    $operation = McpOperation::findOrFail($started->receipt->operation_id);
    expect($form->definition_revision)->toBe(2)
        ->and($form->published_at->equalTo($fixture['form']->published_at))->toBeTrue();
    if ($first === 'native') {
        expect($results['approved']['status'])->toBe(409)
            ->and($results['approved']['body']['error'])->toBe('stale_proposal')
            ->and($operation->state)->toBe('stale')
            ->and($operation->committed_at)->toBeNull()
            ->and($operation->approval->consumed_at)->toBeNull()
            ->and($form->visibility)->toBe($nativeWriter === 'replacement' ? 'public' : 'draft');
    } else {
        expect($form->visibility)->toBe('draft')
            ->and($operation->state)->toBe('succeeded')
            ->and($operation->approval->consumed_at)->not->toBeNull();
        if ($nativeWriter === 'bulk') {
            expect($results['native']['status'])->toBe(200)
                ->and($results['native']['body']['updated'])->toBe(0)
                ->and($results['native']['body']['failed'])->toBe([$id])
                ->and($results['native']['body']['failures'][0]['code'])->toBe('form_revision_conflict');
        } else {
            expect($results['native']['status'])->toBe(412);
        }
    }
    expect($operation->effects()->count())->toBe(0);
})->with(['replacement', 'dashboard', 'bulk', 'shared'])->with(['native', 'approved']);

it('serializes the actual native role endpoint with approval under the shared actor prefix', function (string $first) {
    McpFormUnpublish::configure();
    $fixture = McpFormUnpublish::fixture();
    $administrator = $this->createUser();
    $fixture['workspace']->users()->attach($administrator->id, ['role' => 'admin']);
    $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    $workspaceId = $fixture['workspace']->id;
    $actorId = $fixture['user']->id;
    $adminId = $administrator->id;
    $id = $fixture['form']->id;
    $results = FormParentRace::run($id, $first, [
        'role' => function () use ($actorId, $adminId, $workspaceId) {
            $administrator = User::findOrFail($adminId);

            return function () use ($administrator, $actorId, $workspaceId): array {
                $this->actingAs($administrator, 'api');
                $response = $this->putJson(route('open.workspaces.users.update-role', [$workspaceId, $actorId]), ['role' => 'readonly']);

                return ['status' => $response->status(), 'body' => $response->json()];
            };
        },
        'approved' => fn () => function () use ($fixture, $started, $bound): array {
            $response = McpOperations::approve($fixture, $started, $bound);

            return ['status' => $response->status(), 'body' => $response->json()];
        },
    ], fn () => Workspace::whereKey($workspaceId)->lockForUpdate()->firstOrFail());

    expect($results['role']['status'])->toBe(200, json_encode($results, JSON_THROW_ON_ERROR));
    $form = Form::findOrFail($id);
    $operation = McpOperation::findOrFail($started->receipt->operation_id);
    $membership = DB::table('user_workspace')->where('user_id', $actorId)->where('workspace_id', $workspaceId)->first();
    expect($membership->role)->toBe('readonly')
        ->and((int) $membership->authorization_revision)->toBe(2);
    if ($first === 'role') {
        expect($results['approved']['status'])->toBe(403)
            ->and($form->visibility)->toBe('public')
            ->and($form->definition_revision)->toBe(1)
            ->and($operation->committed_at)->toBeNull();
    } else {
        expect($results['approved']['status'])->toBe(200)
            ->and($form->visibility)->toBe('draft')
            ->and($form->definition_revision)->toBe(2)
            ->and($operation->state)->toBe('succeeded')
            ->and(fn () => app(OperationLedger::class)->result($fixture['context'], $operation->id))
            ->toThrow(McpOAuthException::class);
    }
})->with(['role', 'approved']);

it('does not unpublish through a retired parent or delete a newer unpublish revision', function (string $first) {
    McpFormUnpublish::configure();
    $fixture = McpFormUnpublish::fixture();
    $started = McpFormUnpublish::start($fixture, McpFormUnpublish::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    $id = $fixture['form']->id;
    $actorId = $fixture['user']->id;
    $results = FormParentRace::run($id, $first, [
        'delete' => function () use ($id, $actorId) {
            $form = Form::findOrFail($id);
            $actor = User::findOrFail($actorId);

            return function () use ($form, $actor): array {
                $this->actingAs($actor, 'api');
                $response = $this->deleteJson(route('open.forms.destroy', $form), ['expected_revision' => 1]);

                return ['status' => $response->status(), 'body' => $response->json()];
            };
        },
        'approved' => fn () => function () use ($fixture, $started, $bound): array {
            $response = McpOperations::approve($fixture, $started, $bound);

            return ['status' => $response->status(), 'body' => $response->json()];
        },
    ]);
    $form = Form::withTrashed()->findOrFail($id);
    expect($results[$first]['status'])->toBe(200, json_encode($results, JSON_THROW_ON_ERROR))
        ->and($form->definition_revision)->toBe(2);
    if ($first === 'delete') {
        expect($results['approved']['status'])->toBe(403)
            ->and($form->trashed())->toBeTrue()
            ->and(McpOperation::findOrFail($started->receipt->operation_id)->committed_at)->toBeNull();
    } else {
        expect($results['delete']['status'])->toBe(412)
            ->and($form->trashed())->toBeFalse()
            ->and($form->visibility)->toBe('draft');
    }
})->with(['delete', 'approved']);
