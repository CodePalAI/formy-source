<?php

use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\User;
use App\Service\Forms\FormDefinitionOperations;
use Illuminate\Support\Facades\DB;
use Tests\FormRevisionPostgresTestCase;
use Tests\Helpers\McpFormLifecycle;
use Tests\Helpers\McpOperations;

uses(FormRevisionPostgresTestCase::class);

it('serializes a genuine approved MCP trash against an independent native replacement', function (string $firstWriter) {
    McpFormLifecycle::configure();
    $fixture = McpFormLifecycle::fixture();
    $arguments = McpFormLifecycle::arguments($fixture);
    $started = McpFormLifecycle::start($fixture, $arguments);
    $bound = McpOperations::bind($fixture, $started);
    $formId = $fixture['form']->id;
    $actorId = $fixture['user']->id;
    $children = $names = [];
    expect(DB::transactionLevel())->toBe(0);
    DB::disconnect('pgsql');

    try {
        $writers = $firstWriter === 'native' ? ['native', 'approved-trash'] : ['approved-trash', 'native'];
        foreach ($writers as $index => $writer) {
            $name = 'mcp-trash-race-'.getmypid().'-'.$index;
            $names[] = $name;
            $sockets = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
            expect($sockets)->toBeArray();
            $pid = pcntl_fork();
            expect($pid)->not->toBe(-1);
            if ($pid === 0) {
                fclose($sockets[0]);
                DB::purge('pgsql');
                DB::select("select set_config('application_name', ?, false)", [$name]);
                DB::statement("set lock_timeout = '15s'");
                DB::statement("set statement_timeout = '20s'");
                try {
                    $base = Form::findOrFail($formId);
                    $actor = User::findOrFail($actorId);
                    fwrite($sockets[1], "ready\n");
                    if (trim((string) fgets($sockets[1])) !== 'go') {
                        throw new RuntimeException('Missing race barrier.');
                    }
                    if ($writer === 'native') {
                        $this->actingAs($actor, 'api');
                        $payload = app(FormDefinitionOperations::class)->editableData($base);
                        $payload['title'] = 'Concurrent native edit';
                        $response = $this->putJson(route('open.forms.update', $base), $payload, ['If-Match' => $base->definitionEtag()]);
                    } else {
                        $response = McpOperations::approve($fixture, $started, $bound);
                    }
                    $result = ['status' => $response->status(), 'body' => $response->json()];
                } catch (Throwable $exception) {
                    $result = ['status' => 500, 'error_class' => $exception::class];
                }
                fwrite($sockets[1], json_encode($result, JSON_THROW_ON_ERROR)."\n");
                fclose($sockets[1]);
                DB::disconnect('pgsql');
                exit(0);
            }
            fclose($sockets[1]);
            stream_set_timeout($sockets[0], 25);
            $children[] = ['pid' => $pid, 'socket' => $sockets[0], 'writer' => $writer];
        }
        foreach ($children as $child) {
            expect(fgets($child['socket']))->toBe("ready\n");
        }
        DB::beginTransaction();
        Form::whereKey($formId)->lockForUpdate()->firstOrFail();
        foreach ($children as $index => $child) {
            fwrite($child['socket'], "go\n");
            if ($index === 0) {
                $deadline = microtime(true) + 10;
                do {
                    $waiting = (int) DB::selectOne(
                        "select count(*) as total from pg_stat_activity where application_name = ? and wait_event_type = 'Lock'",
                        [$names[0]],
                    )->total;
                    if ($waiting === 1) {
                        break;
                    }
                    usleep(20_000);
                } while (microtime(true) < $deadline);
                expect($waiting)->toBe(1, 'The selected first writer must own its actor lock before its competitor starts.');
            }
        }
        $deadline = microtime(true) + 10;
        do {
            $blocked = (int) DB::selectOne(
                "select count(*) as total from pg_stat_activity where application_name in (?, ?) and wait_event_type = 'Lock'",
                $names,
            )->total;
            if ($blocked === 2) {
                break;
            }
            usleep(20_000);
        } while (microtime(true) < $deadline);
        DB::commit();

        $results = [];
        foreach ($children as $child) {
            $results[$child['writer']] = json_decode((string) fgets($child['socket']), true, flags: JSON_THROW_ON_ERROR);
        }
        expect($blocked)->toBe(2, 'Both independently connected real writers must overlap on PostgreSQL locks.');
        expect(count(array_filter($results, fn (array $result) => $result['status'] === 200)))
            ->toBe(1, json_encode($results, JSON_THROW_ON_ERROR));
        expect($results[$firstWriter]['status'])->toBe(200);
        $form = Form::withTrashed()->findOrFail($formId);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        expect($form->definition_revision)->toBe(2);
        if ($results['native']['status'] === 200) {
            expect($results['approved-trash']['status'])->toBe(409)
                ->and($results['approved-trash']['body']['error'])->toBe('stale_proposal')
                ->and($form->trashed())->toBeFalse()
                ->and($form->title)->toBe('Concurrent native edit')
                ->and($operation->state)->toBe('stale')
                ->and($operation->committed_at)->toBeNull();
        } else {
            expect($results['native']['status'])->toBe(412)
                ->and($form->trashed())->toBeTrue()
                ->and($operation->state)->toBe('succeeded')
                ->and($operation->approval->consumed_at)->not->toBeNull();
        }
        expect($operation->effects()->count())->toBe(0)
            ->and(DB::table('journey_blob_deletions')->count())->toBe(0);
    } finally {
        while (DB::transactionLevel() > 0) {
            DB::rollBack();
        }
        foreach ($children as $child) {
            fclose($child['socket']);
            pcntl_waitpid($child['pid'], $status);
        }
    }
})->with(['native', 'approved-trash']);

it('rolls back an unreviewed cascade introduced by an unfenced legacy SQL insert', function () {
    McpFormLifecycle::configure();
    $fixture = McpFormLifecycle::fixture();
    $started = McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    $formId = $fixture['form']->id;
    $before = $fixture['form']->fresh()->getAttributes();
    $dispatcher = Form::getEventDispatcher();
    $sockets = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
    expect($sockets)->toBeArray()->and(DB::transactionLevel())->toBe(0);
    DB::disconnect('pgsql');
    $pid = pcntl_fork();
    expect($pid)->not->toBe(-1);
    if ($pid === 0) {
        fclose($sockets[0]);
        DB::purge('pgsql');
        DB::statement("set lock_timeout = '5s'");
        DB::statement("set statement_timeout = '8s'");
        fwrite($sockets[1], "ready\n");
        try {
            if (trim((string) fgets($sockets[1])) !== 'go') {
                throw new RuntimeException('Missing dependency race barrier.');
            }
            // Deliberately emulates an old binary; current native writers are fenced separately.
            $integrationId = DB::table('form_integrations')->insertGetId([
                'form_id' => $formId, 'integration_id' => 'email', 'status' => 'inactive',
                'data' => '{}', 'logic' => '{}', 'created_at' => now(), 'updated_at' => now(),
            ]);
            $result = ['integration_id' => $integrationId];
        } catch (Throwable $exception) {
            $result = ['error_class' => $exception::class];
        }
        fwrite($sockets[1], json_encode($result, JSON_THROW_ON_ERROR)."\n");
        fclose($sockets[1]);
        DB::disconnect('pgsql');
        exit(0);
    }
    fclose($sockets[1]);
    stream_set_timeout($sockets[0], 12);
    $insertedId = null;
    try {
        expect(fgets($sockets[0]))->toBe("ready\n");
        Form::setEventDispatcher(clone $dispatcher);
        Form::deleting(function (Form $form) use ($formId, $sockets, &$insertedId): void {
            if ($form->id !== $formId || $insertedId !== null) {
                return;
            }
            expect(DB::transactionLevel())->toBeGreaterThan(0);
            fwrite($sockets[0], "go\n");
            $insert = json_decode((string) fgets($sockets[0]), true, flags: JSON_THROW_ON_ERROR);
            expect($insert)->toHaveKey('integration_id');
            $insertedId = $insert['integration_id'];
        });
        McpOperations::approve($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        expect($insertedId)->toBeInt()
            ->and(Form::findOrFail($formId)->getAttributes())->toBe($before)
            ->and(FormIntegration::withTrashed()->findOrFail($insertedId)->trashed())->toBeFalse()
            ->and($operation->state)->toBe('stale')
            ->and($operation->committed_at)->toBeNull()
            ->and($operation->approval->consumed_at)->toBeNull()
            ->and(McpExecutionGrant::query()->where('operation_id', $operation->id)->count())->toBe(0)
            ->and($operation->effects()->count())->toBe(0)
            ->and(DB::table('journey_blob_deletions')->count())->toBe(0);
    } finally {
        Form::setEventDispatcher($dispatcher);
        fclose($sockets[0]);
        pcntl_waitpid($pid, $status);
    }
});
