<?php

use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormZapierWebhook;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOperation;
use App\Service\Forms\FormLifecycleOperations;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Operations\StoredOperation;
use Illuminate\Support\Facades\DB;
use Tests\FormRevisionPostgresTestCase;
use Tests\Helpers\FormParentRace;
use Tests\Helpers\McpFormLifecycle;
use Tests\Helpers\McpOperations;

uses(FormRevisionPostgresTestCase::class);

it('serializes current native topology writers with genuine approved trash in both orders', function (string $kind, string $first) {
    McpFormLifecycle::configure();
    $fixture = McpFormLifecycle::fixture();
    $formId = $fixture['form']->id;
    $legacy = null;
    if ($kind === 'legacy-restore') {
        $legacy = FormZapierWebhook::create(['form_id' => $formId, 'hook_url' => 'https://example.test/hook']);
        $legacy->delete();
    }
    $started = McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    $results = FormParentRace::run($formId, $first, [
        'native' => function () use ($fixture, $kind, $legacy, $formId): Closure {
            $observed = Form::findOrFail($formId);
            $hook = $legacy === null ? null : FormZapierWebhook::withTrashed()->findOrFail($legacy->id);

            return function () use ($fixture, $kind, $observed, $hook): array {
                if ($kind === 'rest-create') {
                    $this->actingAs($fixture['user']->fresh(), 'api');
                    $response = $this->postJson(route('open.forms.integrations.create', $observed), [
                        'integration_id' => 'email', 'status' => 'inactive', 'logic' => null,
                        'data' => [
                            'send_to' => $fixture['user']->email, 'sender_name' => 'Fixture',
                            'subject' => 'Fixture', 'email_content' => 'Fixture',
                            'include_submission_data' => false, 'include_hidden_fields_submission_data' => false,
                            'reply_to' => null,
                        ],
                    ]);

                    return ['status' => $response->status(), 'body' => $response->json()];
                }
                if ($kind === 'quiet-create') {
                    (new FormIntegration([
                        'form_id' => $observed->id, 'integration_id' => 'email', 'status' => 'inactive',
                        'data' => (object) [], 'logic' => (object) [],
                    ]))->saveQuietly();
                } elseif ($kind === 'legacy-create') {
                    FormZapierWebhook::create(['form_id' => $observed->id, 'hook_url' => 'https://example.test/hook']);
                } else {
                    $hook->restore();
                }

                return ['status' => 200];
            };
        },
        'trash' => fn () => function () use ($fixture, $started, $bound): array {
            $response = McpOperations::approve($fixture, $started, $bound);

            return ['status' => $response->status(), 'body' => $response->json()];
        },
    ]);
    $form = Form::withTrashed()->findOrFail($formId);
    $operation = McpOperation::findOrFail($started->receipt->operation_id);
    expect($results[$first]['status'])->toBe(200, json_encode($results, JSON_THROW_ON_ERROR));
    if ($first === 'native') {
        expect($results['trash']['status'])->toBe(409)
            ->and($results['trash']['body']['error'])->toBe('stale_proposal')
            ->and($operation->state)->toBe('stale')
            ->and($form->trashed())->toBeFalse()
            ->and($form->definition_revision)->toBe(1)
            ->and($form->integrations()->count() + $form->zappierHooks()->count())->toBe(1)
            ->and(McpExecutionGrant::where('operation_id', $operation->id)->count())->toBe(0);
    } else {
        expect($results['native']['status'])->toBe(404)
            ->and($operation->state)->toBe('succeeded')
            ->and($form->trashed())->toBeTrue()
            ->and($form->definition_revision)->toBe(2)
            ->and($form->integrations()->count() + $form->zappierHooks()->count())->toBe(0)
            ->and(McpExecutionGrant::where('operation_id', $operation->id)->count())->toBe(1);
    }
    expect($operation->effects()->count())->toBe(0);
})->with(['rest-create', 'quiet-create', 'legacy-create', 'legacy-restore'])->with(['native', 'trash']);

it('serializes low-level integration restore with native parent deletion', function (string $first) {
    McpFormLifecycle::configure();
    $fixture = McpFormLifecycle::fixture();
    $formId = $fixture['form']->id;
    $integration = FormIntegration::create([
        'form_id' => $formId, 'integration_id' => 'email', 'status' => 'inactive', 'data' => (object) [],
    ]);
    $integration->delete();
    $results = FormParentRace::run($formId, $first, [
        'native' => function () use ($integration): Closure {
            $observed = FormIntegration::withTrashed()->findOrFail($integration->id);

            return function () use ($observed): array {
                $observed->restoreQuietly();

                return ['status' => 200];
            };
        },
        'trash' => function () use ($fixture, $formId): Closure {
            $form = Form::findOrFail($formId);
            $actor = $fixture['user']->fresh();

            return function () use ($form, $actor): array {
                app(FormLifecycleOperations::class)->trash($actor, $form, $form->definition_revision);

                return ['status' => 200];
            };
        },
    ]);
    expect($results['trash']['status'])->toBe(200)
        ->and($results['native']['status'])->toBe($first === 'native' ? 200 : 404)
        ->and(Form::withTrashed()->findOrFail($formId)->trashed())->toBeTrue()
        ->and(FormIntegration::withTrashed()->findOrFail($integration->id)->trashed())->toBeTrue();
})->with(['native', 'trash']);

it('keeps the parent locked after the final dependency check until the trash transaction commits', function () {
    McpFormLifecycle::configure();
    $fixture = McpFormLifecycle::fixture();
    $formId = $fixture['form']->id;
    $started = McpFormLifecycle::start($fixture, McpFormLifecycle::arguments($fixture));
    $bound = McpOperations::bind($fixture, $started);
    $sockets = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
    expect($sockets)->toBeArray();
    $name = 'form-after-check-'.getmypid();
    DB::disconnect('pgsql');
    $pid = pcntl_fork();
    expect($pid)->not->toBe(-1);
    if ($pid === 0) {
        fclose($sockets[0]);
        DB::purge('pgsql');
        DB::select("select set_config('application_name', ?, false)", [$name]);
        DB::statement("set lock_timeout = '15s'");
        DB::statement("set statement_timeout = '20s'");
        fwrite($sockets[1], "ready\n");
        try {
            $signal = fgets($sockets[1]);
            if ($signal === false) {
                fwrite(STDERR, "The final-check parent closed before releasing its worker.\n");
                fclose($sockets[1]);
                DB::disconnect('pgsql');
                exit(1);
            }
            if (trim($signal) !== 'go') {
                throw new RuntimeException('Missing final-check barrier.');
            }
            FormIntegration::create([
                'form_id' => $formId, 'integration_id' => 'email', 'status' => 'inactive', 'data' => (object) [],
            ]);
            $result = ['status' => 200];
        } catch (\Illuminate\Database\Eloquent\ModelNotFoundException) {
            $result = ['status' => 404];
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
        expect($result['status'])->toBe(404)
            ->and(FormIntegration::withTrashed()->where('form_id', $formId)->count())->toBe(0)
            ->and(Form::withTrashed()->findOrFail($formId)->definition_revision)->toBe(2);
    } finally {
        while (DB::transactionLevel() > 0) {
            DB::rollBack();
        }
        fclose($sockets[0]);
        pcntl_waitpid($pid, $status);
    }
});
