<?php

use App\Models\Forms\Form;
use App\Models\Journey\JourneyContext;
use App\Models\Journey\JourneyVisit;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOperation;
use App\Models\User;
use App\Service\Forms\FormLifecycleOperations;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Operations\StoredOperation;
use Illuminate\Database\Events\TransactionBeginning;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Tests\FormRevisionPostgresTestCase;
use Tests\Helpers\FormParentRace;
use Tests\Helpers\JourneyIngress;
use Tests\Helpers\McpFormLifecycle;
use Tests\Helpers\McpOperations;

uses(FormRevisionPostgresTestCase::class);

it('serializes actual guest collection and genuine approved trash in both orders', function (string $first) {
    McpFormLifecycle::configure();
    JourneyIngress::configure();
    $fixture = McpFormLifecycle::fixture();
    $fixture['form']->update(['visibility' => 'public']);
    $journey = JourneyIngress::fixture($fixture['form']);
    $revision = $fixture['form']->definition_revision;
    $started = McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    $results = FormParentRace::run($fixture['form']->id, $first, [
        'collector' => function () use ($journey): Closure {
            JourneyIngress::authenticate(null);

            return function () use ($journey): array {
                $response = $this->postJson('/journey/events', JourneyIngress::payload($journey));

                return ['status' => $response->status(), 'body' => $response->json()];
            };
        },
        'trash' => fn () => function () use ($fixture, $started, $bound): array {
            $response = McpOperations::approve($fixture, $started, $bound);

            return ['status' => $response->status(), 'body' => $response->json()];
        },
    ]);
    $form = Form::withTrashed()->findOrFail($fixture['form']->id);
    $operation = McpOperation::findOrFail($started->receipt->operation_id);
    if ($first === 'collector') {
        expect($results['collector']['status'])->toBe(202)
            ->and($results['trash']['status'])->toBe(409)
            ->and($results['trash']['body']['error'])->toBe('stale_proposal')
            ->and($operation->state)->toBe('stale')
            ->and($form->trashed())->toBeFalse()
            ->and($form->definition_revision)->toBe($revision)
            ->and(JourneyVisit::where('form_id', $form->id)->count())->toBe(1)
            ->and(McpExecutionGrant::where('operation_id', $operation->id)->count())->toBe(0);
    } else {
        expect($results['trash']['status'])->toBe(200)
            ->and($results['collector']['status'])->toBe(422)
            ->and($operation->state)->toBe('succeeded')
            ->and($form->trashed())->toBeTrue()
            ->and($form->definition_revision)->toBe($revision + 1)
            ->and(JourneyVisit::where('form_id', $form->id)->count())->toBe(0);
    }
    expect($operation->effects()->count())->toBe(0)
        ->and(DB::table('journey_blob_deletions')->count())->toBe(0);
})->with(['collector', 'trash']);

it('retains native form deletion semantics in both actual collector orders', function (string $first) {
    JourneyIngress::configure();
    $owner = $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), ['visibility' => 'public']);
    $journey = JourneyIngress::fixture($form);
    $results = FormParentRace::run($form->id, $first, [
        'collector' => function () use ($journey): Closure {
            JourneyIngress::authenticate(null);

            return function () use ($journey): array {
                $response = $this->postJson('/journey/events', JourneyIngress::payload($journey));

                return ['status' => $response->status()];
            };
        },
        'trash' => function () use ($form, $owner): Closure {
            $observed = Form::findOrFail($form->id);
            $actor = $owner->fresh();

            return function () use ($observed, $actor): array {
                app(FormLifecycleOperations::class)->trash($actor, $observed, $observed->definition_revision);

                return ['status' => 200];
            };
        },
    ]);
    expect($results['trash']['status'])->toBe(200)
        ->and($results['collector']['status'])->toBe($first === 'collector' ? 202 : 422)
        ->and(Form::withTrashed()->findOrFail($form->id)->trashed())->toBeTrue()
        ->and(JourneyVisit::count())->toBe(0)
        ->and(JourneyContext::count())->toBe(1);
})->with(['collector', 'trash']);

it('locks the actual visitor before own or foreign form targets during native user deletion', function (string $first, bool $ownsForm) {
    JourneyIngress::configure();
    $owner = $this->createUser();
    $visitor = $ownsForm ? $owner : $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), ['visibility' => 'public']);
    $journey = JourneyIngress::fixture($form, $visitor);
    $results = FormParentRace::run($form->id, $first, [
        'collector' => function () use ($journey, $visitor): Closure {
            JourneyIngress::authenticate($visitor->fresh());

            return function () use ($journey): array {
                $transactions = 0;
                DB::getEventDispatcher()->listen(TransactionBeginning::class, function () use (&$transactions): void {
                    $transactions++;
                });
                $response = $this->postJson('/journey/events', JourneyIngress::payload($journey));

                return ['status' => $response->status(), 'transactions' => $transactions];
            };
        },
        'delete' => function () use ($visitor): Closure {
            $observed = User::findOrFail($visitor->id);

            return function () use ($observed): array {
                expect($observed->delete())->toBeTrue();

                return ['status' => 200];
            };
        },
    ], fn () => User::whereKey($visitor->id)->lockForUpdate()->firstOrFail());
    expect($results['delete']['status'])->toBe(200)
        ->and($results['collector']['status'])->toBe($first === 'collector' ? 202 : 409)
        ->and($results['collector']['transactions'])->toBe(1, 'A deadlock retry must not mask inverted Context/User locking.')
        ->and(User::find($visitor->id))->toBeNull()
        ->and(JourneyVisit::count())->toBe(0)
        ->and(JourneyContext::count())->toBe(0);
    if ($ownsForm) {
        expect(Form::withTrashed()->find($form->id))->toBeNull();
    } else {
        expect(Form::findOrFail($form->id)->definition_revision)->toBe(1);
    }
})->with(['collector', 'delete'])->with(['own target' => true, 'foreign target' => false]);

it('replans a moved parent before any collector callback instead of extending locked roots', function (string $first) {
    JourneyIngress::configure();
    $owner = $this->createUser();
    $source = $this->createUserWorkspace($owner);
    $destination = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $source, ['visibility' => 'public']);
    $journey = JourneyIngress::fixture($form);
    $results = FormParentRace::run($form->id, $first, [
        'collector' => function () use ($journey): Closure {
            JourneyIngress::authenticate(null);

            return function () use ($journey): array {
                $transactions = 0;
                $workspaceLocks = [];
                DB::getEventDispatcher()->listen(TransactionBeginning::class, function () use (&$transactions): void {
                    $transactions++;
                });
                DB::listen(function (QueryExecuted $query) use (&$workspaceLocks): void {
                    if (str_contains($query->sql, '"workspaces"') && str_contains($query->sql, 'for share')) {
                        $workspaceLocks[] = array_map('intval', $query->bindings);
                    }
                });
                $response = $this->postJson('/journey/events', JourneyIngress::payload($journey));

                return ['status' => $response->status(), 'transactions' => $transactions, 'workspace_locks' => $workspaceLocks];
            };
        },
        'move' => function () use ($owner, $form, $destination): Closure {
            JourneyIngress::authenticate($owner->fresh());

            return function () use ($form, $destination): array {
                $response = $this->postJson("/open/forms/{$form->id}/workspace/{$destination->id}", [
                    'expected_revision' => $form->definition_revision,
                ]);

                return ['status' => $response->status(), 'body' => $response->json()];
            };
        },
    ]);
    expect($results['move']['status'])->toBe(200, json_encode($results, JSON_THROW_ON_ERROR))
        ->and($results['collector']['status'])->toBe(202)
        ->and($results['collector']['transactions'])->toBe($first === 'move' ? 2 : 1)
        ->and($results['collector']['workspace_locks'])->toBe(
            $first === 'move' ? [[$source->id], [$destination->id]] : [[$source->id]],
        )
        ->and(Form::findOrFail($form->id)->workspace_id)->toBe($destination->id)
        ->and(Form::findOrFail($form->id)->definition_revision)->toBe(2)
        ->and(JourneyVisit::where('form_id', $form->id)->count())->toBe(1);
})->with(['collector', 'move']);

it('rejects a real collector starting after final trash checks but before outer commit', function () {
    McpFormLifecycle::configure();
    JourneyIngress::configure();
    $fixture = McpFormLifecycle::fixture();
    $fixture['form']->update(['visibility' => 'public']);
    $journey = JourneyIngress::fixture($fixture['form']);
    $started = McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    $sockets = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
    expect($sockets)->toBeArray()->and(DB::transactionLevel())->toBe(0);
    $name = 'journey-final-check-'.getmypid();
    DB::disconnect('pgsql');
    $pid = pcntl_fork();
    expect($pid)->not->toBe(-1);
    if ($pid === 0) {
        fclose($sockets[0]);
        DB::purge('pgsql');
        DB::select("select set_config('application_name', ?, false)", [$name]);
        DB::statement("set lock_timeout = '15s'");
        DB::statement("set statement_timeout = '20s'");
        JourneyIngress::authenticate(null);
        fwrite($sockets[1], "ready\n");
        try {
            $signal = fgets($sockets[1]);
            if ($signal === false) {
                fwrite(STDERR, "The final-check parent closed before releasing its collector.\n");
                fclose($sockets[1]);
                DB::disconnect('pgsql');
                exit(1);
            }
            if (trim($signal) !== 'go') {
                throw new RuntimeException('Missing final-check collector barrier.');
            }
            $response = $this->postJson('/journey/events', JourneyIngress::payload($journey));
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
    try {
        expect(fgets($sockets[0]))->toBe("ready\n");
        $operation = McpOperations::operation($started);
        $stored = app(StoredOperation::class);
        app(McpAuthorityPhases::class)->run(
            $fixture['context'],
            $operation->operation_type,
            get_object_vars($stored->arguments($operation)),
            McpAuthorityPhase::Approval,
            function () use ($fixture, $started, $bound, $sockets, $name): void {
                McpOperations::approve($fixture, $started, $bound)->assertOk();
                expect(McpOperation::findOrFail($started->receipt->operation_id)->state)->toBe('succeeded');
                fwrite($sockets[0], "go\n");
                FormParentRace::waitForLocks([$name], 1);
            },
            $stored->proposal($operation),
        );
        $result = json_decode((string) fgets($sockets[0]), true, flags: JSON_THROW_ON_ERROR);
        expect($result['status'])->toBe(422)
            ->and(JourneyVisit::count())->toBe(0)
            ->and(JourneyContext::count())->toBe(1)
            ->and(DB::table('journey_blob_deletions')->count())->toBe(0);
    } finally {
        while (DB::transactionLevel() > 0) {
            DB::rollBack();
        }
        fclose($sockets[0]);
        pcntl_waitpid($pid, $status);
    }
});

it('retains its parent lease after actual proof validation and before the visit insert', function () {
    McpFormLifecycle::configure();
    JourneyIngress::configure();
    $fixture = McpFormLifecycle::fixture();
    $fixture['form']->update(['visibility' => 'public']);
    $journey = JourneyIngress::fixture($fixture['form']);
    $started = McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    $sockets = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
    expect($sockets)->toBeArray();
    $parentName = 'journey-admitted-trash-'.getmypid();
    DB::disconnect('pgsql');
    $pid = pcntl_fork();
    expect($pid)->not->toBe(-1);
    if ($pid === 0) {
        fclose($sockets[0]);
        DB::purge('pgsql');
        DB::statement("set lock_timeout = '15s'");
        DB::statement("set statement_timeout = '20s'");
        JourneyIngress::authenticate(null);
        JourneyVisit::setEventDispatcher(clone JourneyVisit::getEventDispatcher());
        JourneyVisit::creating(function (JourneyVisit $visit) use ($fixture, $sockets, $parentName): void {
            expect($visit->form_id)->toBe($fixture['form']->id)
                ->and(DB::transactionLevel())->toBeGreaterThan(0);
            fwrite($sockets[1], "admitted\n");
            stream_set_timeout($sockets[1], 25);
            if (trim((string) fgets($sockets[1])) !== 'watch') {
                throw new RuntimeException('Missing approved-trash observer barrier.');
            }
            FormParentRace::waitForLocks([$parentName], 1);
        });
        try {
            $response = $this->postJson('/journey/events', JourneyIngress::payload($journey));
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
    try {
        expect(fgets($sockets[0]))->toBe("admitted\n");
        DB::select("select set_config('application_name', ?, false)", [$parentName]);
        fwrite($sockets[0], "watch\n");
        $response = McpOperations::approve($fixture, $started, $bound);
        $result = json_decode((string) fgets($sockets[0]), true, flags: JSON_THROW_ON_ERROR);
        expect($result['status'])->toBe(202, $result['body']['message'] ?? $result['error_class'] ?? 'Collector failed.');
        $response->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        expect($result['status'])->toBe(202)
            ->and($operation->state)->toBe('stale')
            ->and($operation->approval->consumed_at)->toBeNull()
            ->and(McpExecutionGrant::where('operation_id', $operation->id)->count())->toBe(0)
            ->and(Form::findOrFail($fixture['form']->id)->definition_revision)->toBe($fixture['form']->definition_revision)
            ->and(JourneyVisit::count())->toBe(1)
            ->and(DB::table('journey_blob_deletions')->count())->toBe(0);
    } finally {
        fclose($sockets[0]);
        pcntl_waitpid($pid, $status);
    }
});

it('bounds actual move-driven prefix churn without running a collection callback', function () {
    JourneyIngress::configure();
    $owner = $this->createUser();
    $source = $this->createUserWorkspace($owner);
    $destination = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $source, ['visibility' => 'public']);
    $journey = JourneyIngress::fixture($form);
    $sockets = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
    expect($sockets)->toBeArray();
    DB::disconnect('pgsql');
    $pid = pcntl_fork();
    expect($pid)->not->toBe(-1);
    if ($pid === 0) {
        fclose($sockets[0]);
        stream_set_timeout($sockets[1], 25);
        DB::purge('pgsql');
        DB::statement("set lock_timeout = '15s'");
        DB::statement("set statement_timeout = '20s'");
        JourneyIngress::authenticate(null);
        $attempts = $inserts = 0;
        DB::connection()->beforeExecuting(function (string $sql) use ($sockets, &$attempts): void {
            if (!str_contains($sql, '"workspaces"') || !str_contains($sql, 'for share')) {
                return;
            }
            $attempts++;
            fwrite($sockets[1], "prefix-{$attempts}\n");
            if (trim((string) fgets($sockets[1])) !== 'moved') {
                throw new RuntimeException('Missing actual workspace-move barrier.');
            }
        });
        JourneyVisit::setEventDispatcher(clone JourneyVisit::getEventDispatcher());
        JourneyVisit::creating(function () use (&$inserts): void {
            $inserts++;
        });
        try {
            $response = $this->postJson('/journey/events', JourneyIngress::payload($journey));
            $result = ['status' => $response->status(), 'attempts' => $attempts, 'inserts' => $inserts];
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
    try {
        JourneyIngress::authenticate($owner);
        $revision = $form->definition_revision;
        for ($attempt = 1; $attempt <= 3; $attempt++) {
            expect(fgets($sockets[0]))->toBe("prefix-{$attempt}\n");
            $workspace = $attempt % 2 === 1 ? $destination : $source;
            $revision = $this->postJson("/open/forms/{$form->id}/workspace/{$workspace->id}", [
                'expected_revision' => $revision,
            ])->assertOk()->json('form.definition_revision');
            fwrite($sockets[0], "moved\n");
        }
        $result = json_decode((string) fgets($sockets[0]), true, flags: JSON_THROW_ON_ERROR);
        expect($result)->toBe(['status' => 409, 'attempts' => 3, 'inserts' => 0])
            ->and(JourneyVisit::count())->toBe(0)
            ->and(JourneyContext::firstOrFail()->closed_at)->toBeNull()
            ->and(Form::findOrFail($form->id)->workspace_id)->toBe($destination->id)
            ->and(Form::findOrFail($form->id)->definition_revision)->toBe(4);
    } finally {
        fclose($sockets[0]);
        pcntl_waitpid($pid, $status);
    }
});

it('releases old roots before locking a newly associated stored context owner', function (string $first) {
    JourneyIngress::configure();
    $owner = $this->createUser();
    $visitor = $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), ['visibility' => 'public']);
    $journey = JourneyIngress::fixture($form);
    $this->postJson('/journey/events', JourneyIngress::payload($journey))->assertStatus(202);
    $journey['event']['active_ms'] = 2000;
    $contextId = JourneyContext::firstOrFail()->id;
    $results = FormParentRace::run($form->id, $first, [
        'collector' => function () use ($journey): Closure {
            JourneyIngress::authenticate(null);

            return function () use ($journey): array {
                $transactions = 0;
                $users = [];
                DB::getEventDispatcher()->listen(TransactionBeginning::class, function () use (&$transactions): void {
                    $transactions++;
                });
                DB::listen(function (QueryExecuted $query) use (&$users, &$transactions): void {
                    if (str_contains($query->sql, '"users"') && str_contains($query->sql, 'for no key update')) {
                        $users[] = ['transaction' => $transactions, 'ids' => array_map('intval', $query->bindings)];
                    }
                });
                $response = $this->postJson('/journey/events', JourneyIngress::payload($journey));

                return ['status' => $response->status(), 'transactions' => $transactions, 'users' => $users];
            };
        },
        'associate' => function () use ($journey, $visitor): Closure {
            JourneyIngress::authenticate($visitor->fresh());

            return function () use ($journey): array {
                $response = $this->postJson('/journey/events', JourneyIngress::payload($journey, [
                    'associate' => true, 'events' => [],
                ]));

                return ['status' => $response->status()];
            };
        },
    ], fn () => JourneyContext::whereKey($contextId)->lockForUpdate()->firstOrFail());
    expect($results['associate']['status'])->toBe(202)
        ->and($results['collector']['status'])->toBe(202)
        ->and($results['collector']['transactions'])->toBe($first === 'associate' ? 2 : 1)
        ->and($results['collector']['users'])->toBe(
            $first === 'associate' ? [['transaction' => 2, 'ids' => [$visitor->id]]] : [],
        )
        ->and(JourneyContext::firstOrFail()->user_id)->toBe($visitor->id)
        ->and(JourneyVisit::firstOrFail()->actor_id)->toBeNull()
        ->and(JourneyVisit::firstOrFail()->active_ms)->toBe(2000)
        ->and($form->fresh()->definition_revision)->toBe(1);
})->with(['collector', 'associate']);

it('serializes native authenticated context creation with account deletion', function (string $first) {
    JourneyIngress::configure();
    $user = $this->createUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $results = FormParentRace::run($form->id, $first, [
        'create' => function () use ($user): Closure {
            JourneyIngress::authenticate($user->fresh());

            return function (): array {
                $response = $this->postJson('/journey/contexts');

                return ['status' => $response->status()];
            };
        },
        'delete' => function () use ($user): Closure {
            $observed = $user->fresh();

            return function () use ($observed): array {
                expect($observed->delete())->toBeTrue();

                return ['status' => 200];
            };
        },
    ], fn () => User::whereKey($user->id)->lockForUpdate()->firstOrFail());
    expect($results['delete']['status'])->toBe(200)
        ->and($results['create']['status'])->toBe($first === 'create' ? 200 : 409)
        ->and(User::find($user->id))->toBeNull()
        ->and(JourneyContext::count())->toBe(0);
})->with(['create', 'delete']);

it('does not make no-new-reference closure wait for an unrelated historical form', function (string $kind) {
    JourneyIngress::configure();
    $owner = $this->createUser();
    $other = $this->createUser();
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), ['visibility' => 'public']);
    $journey = JourneyIngress::fixture($form, $kind === 'cross-account' ? $owner : null);
    $this->postJson('/journey/events', JourneyIngress::payload($journey))->assertStatus(202);
    $form->update(['privacy_preset' => 'protected']);
    $payload = JourneyIngress::payload($journey, ['events' => [], 'close' => true]);
    if ($kind === 'cross-account') {
        $journey['event']['form_context'] = 'not-a-proof';
        $payload = JourneyIngress::payload($journey);
    }
    $sockets = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
    expect($sockets)->toBeArray();
    DB::disconnect('pgsql');
    $pid = pcntl_fork();
    expect($pid)->not->toBe(-1);
    if ($pid === 0) {
        fclose($sockets[0]);
        DB::purge('pgsql');
        DB::statement("set lock_timeout = '3s'");
        JourneyIngress::authenticate($kind === 'cross-account' ? $other : null);
        fwrite($sockets[1], "ready\n");
        try {
            if (trim((string) fgets($sockets[1])) !== 'go') {
                throw new RuntimeException('Missing no-new-reference closure barrier.');
            }
            $response = $this->postJson('/journey/events', $payload);
            $result = ['status' => $response->status()];
        } catch (Throwable $exception) {
            $result = ['status' => 500, 'error_class' => $exception::class];
        }
        fwrite($sockets[1], json_encode($result, JSON_THROW_ON_ERROR)."\n");
        fclose($sockets[1]);
        DB::disconnect('pgsql');
        exit(0);
    }
    fclose($sockets[1]);
    stream_set_timeout($sockets[0], 10);
    try {
        expect(fgets($sockets[0]))->toBe("ready\n");
        DB::beginTransaction();
        Form::whereKey($form->id)->lockForUpdate()->firstOrFail();
        fwrite($sockets[0], "go\n");
        $result = json_decode((string) fgets($sockets[0]), true, flags: JSON_THROW_ON_ERROR);
        expect($result['status'])->toBe($kind === 'cross-account' ? 409 : 202)
            ->and(DB::transactionLevel())->toBe(1)
            ->and(JourneyContext::firstOrFail()->closed_at)->not->toBeNull()
            ->and(JourneyVisit::count())->toBe(1)
            ->and($form->fresh()->definition_revision)->toBe(2);
    } finally {
        while (DB::transactionLevel() > 0) {
            DB::rollBack();
        }
        fclose($sockets[0]);
        pcntl_waitpid($pid, $status);
    }
})->with(['withdrawal', 'cross-account']);
