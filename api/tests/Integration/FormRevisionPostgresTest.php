<?php

use App\Exceptions\FormRevisionException;
use App\Models\Forms\Form;
use App\Models\Forms\FormVersion;
use App\Models\User;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormDraftChangeService;
use App\Service\Forms\FormSpamService;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Queue;
use Tests\FormRevisionPostgresTestCase;

uses(FormRevisionPostgresTestCase::class);

function revisionRaceRequest($test, User $actor, Form $base, string $writer): array
{
    $test->actingAs($actor, 'api');
    $expected = $base->definition_revision;
    if ($writer === 'actor-locked-draft') {
        return DB::transaction(function () use ($actor, $base, $expected, $writer) {
            $actor = User::whereKey($actor->id)->lockForUpdate()->firstOrFail();
            $saved = app(FormDraftChangeService::class)->apply($actor, $base, $expected, ['title' => $writer]);

            return ['status' => 200, 'revision' => $saved['definition_revision']];
        });
    }
    if ($writer === 'quiet') {
        $base->title = 'quiet';
        $base->saveQuietly();
        return ['status' => 200, 'revision' => $base->definition_revision];
    }
    if ($writer === 'draft') {
        $saved = app(FormDraftChangeService::class)->apply($actor, $base, $expected, ['title' => $writer]);
        return ['status' => 200, 'revision' => $saved['definition_revision']];
    }
    if ($writer === 'signing') {
        $response = $test->putJson(route('open.forms.signing-steps.update', $base->id), [
            'expected_revision' => $expected,
            'signing_flow_enabled' => true,
            'steps' => [[
                'action' => 'approve', 'routing_order' => 1,
                'assignment_mode' => 'fixed', 'assigned_email' => 'manager@example.test',
            ]],
        ]);
    } else {
        $payload = app(FormDefinitionOperations::class)->editableData($base);
        $payload['title'] = $writer;
        $response = $test->putJson(route('open.forms.update', $base), $payload, ['If-Match' => $base->definitionEtag()]);
    }
    return ['status' => $response->status(), 'body' => $response->json()];
}

it('serializes actual overlapping PostgreSQL writers against the same revision', function (string $left, string $right) {
    $actor = $this->createProUser();
    $workspace = $this->createUserWorkspace($actor);
    $form = app(FormDefinitionOperations::class)->create($actor, $workspace, [
        'title' => 'Initial', 'visibility' => 'draft', 'properties' => [
            ['id' => 'name', 'type' => 'text', 'name' => 'Name'],
        ],
    ])['form'];
    $this->assertSame(0, DB::transactionLevel());
    $formId = $form->id;
    $actorId = $actor->id;
    $names = [];
    $children = [];
    DB::disconnect('pgsql');

    try {
        foreach ([$left, $right] as $index => $writer) {
            $name = 'revision-race-' . getmypid() . '-' . $index;
            $names[] = $name;
            $sockets = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
            $this->assertIsArray($sockets);
            $pid = pcntl_fork();
            $this->assertNotSame(-1, $pid);
            if ($pid === 0) {
                fclose($sockets[0]);
                DB::purge('pgsql');
                DB::select("select set_config('application_name', ?, false)", [$name]);
                DB::statement("set lock_timeout = '10s'");
                DB::statement("set statement_timeout = '15s'");
                try {
                    $actor = User::findOrFail($actorId);
                    $base = Form::findOrFail($formId);
                    fwrite($sockets[1], "ready\n");
                    if (trim((string) fgets($sockets[1])) !== 'go') {
                        exit(1);
                    }
                    $result = revisionRaceRequest($this, $actor, $base, $writer);
                } catch (FormRevisionException $exception) {
                    $result = ['status' => $exception->getStatusCode(), 'code' => $exception->errorCode];
                } catch (Throwable $exception) {
                    $result = ['status' => 500, 'error' => get_class($exception) . ': ' . $exception->getMessage()];
                }
                fwrite($sockets[1], json_encode($result, JSON_THROW_ON_ERROR) . "\n");
                fclose($sockets[1]);
                DB::disconnect('pgsql');
                exit(0);
            }
            fclose($sockets[1]);
            stream_set_timeout($sockets[0], 20);
            $children[] = ['pid' => $pid, 'socket' => $sockets[0], 'writer' => $writer];
        }
        foreach ($children as $child) {
            $this->assertSame("ready\n", fgets($child['socket']));
        }
        DB::beginTransaction();
        Form::whereKey($formId)->lockForUpdate()->firstOrFail();
        foreach ($children as $index => $child) {
            if ($index === 1 && $right === 'actor-locked-draft') {
                // REST must own its definition locks before the MCP-style
                // prefix starts; otherwise a User-FK inversion can go unseen.
                $deadline = microtime(true) + 8;
                do {
                    $waiting = DB::selectOne(
                        "select count(*) as total from pg_stat_activity where application_name = ? and wait_event_type = 'Lock'",
                        [$names[0]],
                    )->total;
                    if ((int) $waiting === 1) {
                        break;
                    }
                    usleep(20_000);
                } while (microtime(true) < $deadline);
                expect((int) $waiting)->toBe(1);
            }
            fwrite($child['socket'], "go\n");
        }
        $blocked = 0;
        $deadline = microtime(true) + 8;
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
        expect($blocked)->toBe(2, 'Both independent transactions must actually overlap and wait on PostgreSQL locks.');
        expect(collect($results)->pluck('status')->sort()->values()->all())->toBe([200, 412], json_encode($results));
        $winner = array_key_first(array_filter($results, fn ($result) => $result['status'] === 200));
        $current = $form->fresh();
        expect($current->definition_revision)->toBe(2)
            ->and($current->title)->toBe($winner === 'signing' ? 'Initial' : $winner)
            ->and($current->signingSteps()->count())->toBe($winner === 'signing' ? 1 : 0)
            ->and(FormVersion::where('form_id', $formId)->count())->toBe(in_array($winner, ['quiet', 'signing'], true) ? 0 : 1);
        $savedState = $current->getAttributes();
        expect(fn () => app(FormDraftChangeService::class)->apply(
            $actor,
            $current,
            1,
            ['title' => 'late browser response'],
        ))->toThrow(FormRevisionException::class);
        expect($current->fresh()->getAttributes())->toBe($savedState);
    } finally {
        while (DB::transactionLevel() > 0) {
            DB::rollBack();
        }
        foreach ($children as $child) {
            fclose($child['socket']);
            pcntl_waitpid($child['pid'], $status);
        }
    }
})->with([
    ['rest', 'draft'],
    ['browser-a', 'browser-b'],
    ['quiet', 'draft'],
    ['signing', 'draft'],
    ['rest', 'actor-locked-draft'],
]);

it('backfills existing PostgreSQL definitions without fabricating historical snapshot revisions', function () {
    $actor = $this->createProUser();
    $workspace = $this->createUserWorkspace($actor);
    $form = $this->createForm($actor, $workspace);
    app(\App\Service\Forms\FormVersionSnapshotter::class)->snapshot($form, $actor->id);
    Schema::table('forms', fn (Blueprint $table) => $table->dropColumn('definition_revision'));
    Schema::table('form_versions', fn (Blueprint $table) => $table->dropColumn('definition_revision'));
    $migration = require database_path('migrations/2026_09_20_200000_add_form_definition_revision.php');
    $migration->up();

    expect(Form::findOrFail($form->id)->definition_revision)->toBe(1)
        ->and(FormVersion::where('form_id', $form->id)->firstOrFail()->definition_revision)->toBeNull();
});

it('takes the workspace lock before cascading actual REST workspace deletion into definitions', function () {
    $actor = $this->createProUser();
    $workspace = $this->createUserWorkspace($actor);
    $this->createUserWorkspace($actor);
    $form = $this->createForm($actor, $workspace);
    $this->actingAs($actor, 'api');
    $locks = [];
    DB::listen(function (QueryExecuted $query) use (&$locks) {
        if (preg_match('/from "(workspaces|forms)".*for update/', $query->sql, $match)) {
            $locks[] = $match[1];
        }
    });

    $this->deleteJson(route('open.workspaces.delete', $workspace))->assertSuccessful();

    expect(array_slice($locks, 0, 2))->toBe(['workspaces', 'forms'])
        ->and(Form::withTrashed()->find($form->id))->toBeNull();
});

it('runs synchronous definition callbacks only after the outer PostgreSQL commit and discards rolled back callbacks', function () {
    $actor = $this->createProUser();
    $workspace = $this->createUserWorkspace($actor);
    $definitions = app(FormDefinitionOperations::class);
    $form = $definitions->create($actor, $workspace, [
        'title' => 'Before', 'visibility' => 'draft', 'properties' => [],
    ])['form'];
    $this->actingAs($actor, 'api');
    $levels = [];
    $this->mock(FormSpamService::class)->shouldReceive('checkForm')->once()
        ->andReturnUsing(function () use (&$levels) {
            $levels[] = DB::transactionLevel();
        });
    $environment = app()->environment();
    app()['env'] = 'production';
    Queue::swap($this->realQueue);

    try {
        DB::beginTransaction();
        $saved = $definitions->replace($actor, $form, 1, [
            ...$definitions->editableData($form), 'title' => 'Committed',
        ]);
        expect($levels)->toBe([]);
        DB::commit();
        expect($levels)->toBe([0]);

        DB::beginTransaction();
        $definitions->replace($actor, $form, $saved['definition_revision'], [
            ...$definitions->editableData($form), 'title' => 'Rolled back',
        ]);
        DB::rollBack();
        expect($levels)->toBe([0])
            ->and($form->fresh()->title)->toBe('Committed')
            ->and($form->fresh()->definition_revision)->toBe($saved['definition_revision']);
    } finally {
        while (DB::transactionLevel() > 0) {
            DB::rollBack();
        }
        app()['env'] = $environment;
        Queue::fake();
    }
});
