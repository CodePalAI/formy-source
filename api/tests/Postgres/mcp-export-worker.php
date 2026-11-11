<?php

use App\Models\Forms\Form;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpArtifact;
use App\Models\User;
use App\Service\Forms\DeleteFormSubmission;
use App\Service\Mcp\Artifacts\EncryptedArtifactStore;
use App\Service\Mcp\Artifacts\ExportLifecycleRegistration;
use App\Service\Mcp\Artifacts\McpArtifactAccess;
use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpConsentService;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\OperationRecordPolicy;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Exports\ExportComponents;
use App\Service\Mcp\Exports\ExportReadiness;
use App\Service\Mcp\Cancellation\CancellationModule;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Schemas\ContractViolation;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Http\Request;
use Illuminate\Queue\WorkerOptions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use Tests\Helpers\McpExports;
use Tests\Helpers\McpOperations;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpPostgresHarness;

require dirname(__DIR__, 2).'/vendor/autoload.php';

$wire = fgets(STDIN, 262144);
if (! is_string($wire)) {
    throw new RuntimeException('Missing isolated export worker input.');
}
$input = json_decode($wire, false, 32, JSON_THROW_ON_ERROR);
if (in_array($input->action, ['retained_without_encoder', 'work_without_encoder'], true)) {
    McpExports::disableXlsxEncoder();
}
$maintenanceOnly = $input->action === 'maintain_without_domain';
$app = McpPostgresHarness::boot(fakeEvents: ! $maintenanceOnly);
if ($input->action === 'retained_without_encoder') {
    McpOAuth::configure();
    config(['app.key' => 'base64:'.base64_encode(str_repeat('k', 32)), 'app.front_url' => 'https://formy.example.test']);
    app()->forgetInstance('encrypter');
    Route::group([], base_path('routes/mcp-approvals.php'));
    foreach ([OperationAdapters::class, EffectExecutors::class, ApprovalPreviewContracts::class] as $class) {
        app()->singleton($class);
    }
    foreach (['operations.status', 'operations.result'] as $id) {
        app(McpOperationPolicies::class)->register($id, app(OperationRecordPolicy::class));
    }
} elseif (! $maintenanceOnly) {
    McpOperations::configure(durable: true);
}
config(json_decode($wire, true, 32, JSON_THROW_ON_ERROR)['config']);
$runtime = dirname(getenv('APP_CONFIG_CACHE'));
$root = $input->root;
if (! is_string($root) || dirname($root) !== $runtime || is_link($root)
    || ! preg_match('/\Aexports-[a-f0-9]{24}\z/', basename($root))
    || file_get_contents($root.'/.test-owner') !== hash('sha256', __DIR__.'/McpExportLifecycleTest.php')) {
    throw new RuntimeException('Export workers require the marked current-run storage directory.');
}
if ($maintenanceOnly) {
    config([
        'mcp.formy.artifacts.disk' => 'mcp-private',
        'filesystems.disks.mcp-private.root' => $root.'/objects',
    ]);
} else {
    [, , $disk] = McpExports::configure($root);
}
app()->forgetInstance('queue');
Queue::clearResolvedInstance('queue');
$held = function (): void {
    echo "HELD\n";
    fflush(STDOUT);
    if (trim((string) fgets(STDIN)) !== 'CONTINUE') {
        throw new RuntimeException('The owned export transaction barrier was not released.');
    }
};
$admit = function () use ($input): array {
    $reference = $input->payload->reference;
    $context = app(McpCredentialValidator::class)->fromReference(new McpCredentialReference(
        (array) $reference->identifiers,
        $reference->tokenId,
        $reference->familyId,
        $reference->tokenScopes,
        $reference->authorityFingerprint,
    ));
    $arguments = $input->payload->arguments;
    $started = app(OperationLedger::class)->startDurable($context, 'submissions.export', $arguments, $arguments->idempotency_key);

    return ['operation_id' => $started->receipt->operation_id];
};
$erase = function () use ($input): array {
    $actor = User::findOrFail($input->payload->actor_id);
    $form = Form::findOrFail($input->payload->form_id);

    return ['deleted' => app(DeleteFormSubmission::class)->deleteReviewed(
        $actor,
        $form,
        $input->payload->form_revision,
        (array) $input->payload->selection,
    )];
};
$reduce = function () use ($input): array {
    $connection = app(McpConsentService::class)->reduce(
        User::findOrFail($input->payload->actor_id),
        $input->payload->connection_id,
        $input->payload->consent_version,
        json_decode(json_encode($input->payload->selection, JSON_THROW_ON_ERROR), true, 32, JSON_THROW_ON_ERROR),
    );

    return ['consent_version' => $connection->consent_version, 'connection_active' => $connection->revoked_at === null];
};
$approve = function () use ($input): array {
    McpOAuth::resetAuth();
    $request = Request::create('/mcp/approvals/'.$input->payload->approval_id.'/decision', 'POST', [], [], [], [
        'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
        'HTTP_ORIGIN' => 'https://formy.example.test', 'HTTP_AUTHORIZATION' => 'Bearer '.$input->payload->browser,
    ], json_encode($input->payload->body, JSON_THROW_ON_ERROR));
    $kernel = app(Kernel::class);
    $response = $kernel->handle($request);
    $kernel->terminate($request, $response);
    $body = json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR);

    return ['status' => $response->getStatusCode(), 'error' => $body['error'] ?? null];
};
echo 'READY:'.DB::selectOne('SELECT pg_backend_pid() AS pid')->pid."\n";
fflush(STDOUT);
if (trim((string) fgets(STDIN)) !== 'GO') {
    throw new RuntimeException('The owned export worker was not released.');
}
try {
    $result = match ($input->action) {
        'retained_without_encoder' => (function () use ($input, $disk): array {
            $components = app(ExportComponents::class);
            $readiness = app(ExportReadiness::class);
            $context = McpOAuth::context($input->payload->access_token);
            $ledger = app(OperationLedger::class);
            $counts = static fn (): array => array_map(
                static fn (string $table): int => DB::table($table)->count(),
                ['mcp_operations', 'mcp_approvals', 'mcp_export_sources', 'mcp_artifacts', 'mcp_outbox_effects', 'jobs'],
            );
            $before = $counts();
            $arguments = $input->payload->arguments;
            $arguments->idempotency_key = (string) Str::uuid();
            try {
                $ledger->startDurable($context, 'submissions.export', $arguments, $arguments->idempotency_key);
                throw new RuntimeException('New admission must require the missing encoder.');
            } catch (OperationException $failure) {
                $admission = $failure->failure->value;
            }
            $operationId = $input->payload->operation_id;
            $artifactId = $input->payload->artifact_id;
            $metadataInput = (object) ['artifact_id' => $artifactId];
            $authorization = $components->metadata->authorize($context, $metadataInput);
            $metadata = $components->metadata->read($context, $metadataInput, $authorization);
            $download = app(McpArtifactAccess::class)->download($context, $artifactId)->response();
            $result = [
                'shared_ready' => $readiness->ready(), 'producer_ready' => $readiness->producerReady(),
                'discoverable' => $components->tool->discoverable($context), 'new_admission' => $admission,
                'new_admission_counts_unchanged' => $before === $counts(),
                'status' => $ledger->status($context, $operationId)->state,
                'result' => $ledger->result($context, $operationId)->result->state,
                'metadata_id' => $metadata->data->artifact_id,
                'digest' => hash('sha256', $download->getContent()),
                'mime' => $download->headers->get('Content-Type'),
            ];
            $cancellation = (new CancellationModule())->register(app());
            $result['cancellation_ready'] = $cancellation->ready();
            $browser = static function (string $path, array $body) use ($input): array {
                McpOAuth::resetAuth();
                $request = Request::create($path, 'POST', [], [], [], [
                    'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
                    'HTTP_ORIGIN' => 'https://formy.example.test',
                    'HTTP_AUTHORIZATION' => 'Bearer '.$input->payload->browser,
                ], json_encode($body, JSON_THROW_ON_ERROR));
                $kernel = app(Kernel::class);
                $response = $kernel->handle($request);
                $kernel->terminate($request, $response);
                if ($response->getStatusCode() !== 200) {
                    throw new RuntimeException('The real missing-encoder cancellation browser step failed: '.$response->getStatusCode());
                }

                return json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR);
            };
            $result['cancellations'] = [];
            foreach ($input->payload->cancel_ids as $id) {
                $key = (string) Str::uuid();
                $control = $ledger->startDurableProjected(
                    $context,
                    'operations.cancel',
                    (object) ['operation_id' => $id, 'idempotency_key' => $key],
                    $key,
                );
                parse_str(parse_url($control->approval->url, PHP_URL_FRAGMENT), $fragment);
                $path = '/mcp/approvals/'.$control->approval->approval_id;
                $bound = $browser($path.'/bind', ['handoff' => $fragment['handoff']]);
                $browser($path.'/decision', [
                    'decision' => 'approve', 'decision_token' => $bound['decision_token'], 'password' => 'Abcd@1234',
                ]);
                $outcome = $ledger->result($context, $control->receipt->operation_id)->result;
                $result['cancellations'][] = [
                    'outcome' => $outcome->outcome, 'source_state' => McpOperation::findOrFail($id)->state,
                    'control_state' => $ledger->status($context, $control->receipt->operation_id)->state,
                    'effects' => McpOperation::findOrFail($control->receipt->operation_id)->effects()->count(),
                    'pending' => $outcome->pending_approval_cancelled, 'unstarted' => $outcome->newly_cancelled_items,
                ];
            }
            $result['writes'] = $disk->writes;

            return $result;
        })(),
        'work_without_encoder' => (function () use ($input, $disk): array {
            app('queue.worker')->runNextJob('database', 'mcp-effects', new WorkerOptions(sleep: 0, maxTries: 1));
            $operation = McpOperation::findOrFail($input->payload->operation_id);
            $artifact = McpArtifact::where('operation_id', $operation->id)->sole();
            $effect = $operation->effects()->sole();

            return [
                'shared_ready' => app(ExportReadiness::class)->ready(),
                'producer_ready' => app(ExportReadiness::class)->producerReady(),
                'state' => $operation->state, 'effect_state' => $effect->state->value,
                'effect_failure' => $effect->failure_code?->value, 'artifact_state' => $artifact->state->value,
                'artifact_failure' => $artifact->failure_code?->value,
                'writes' => $disk->writes, 'files' => count($disk->allFiles()),
            ];
        })(),
        'maintain_without_domain' => (function () use ($input, $app): array {
            $later = CarbonImmutable::parse($input->payload->at);
            Carbon::setTestNow($later);
            CarbonImmutable::setTestNow($later);
            $code = Artisan::call('mcp:artifacts:maintain', ['--limit' => '100']);

            return [
                'exit_code' => $code,
                'counts' => json_decode(trim(Artisan::output()), true, 8, JSON_THROW_ON_ERROR),
                'domain_bound' => $app->bound(ExportComponents::class),
                'adapter_registered' => $app->make(OperationAdapters::class)->has('submissions.export', 1),
                'lifecycle_installed' => ExportLifecycleRegistration::installed($app),
                'store_qualified' => $app->make(EncryptedArtifactStore::class)->qualified(),
            ];
        })(),
        'admit' => $admit(),
        'admit_hold' => DB::transaction(function () use ($admit, $held): array {
            $result = $admit();
            $held();

            return $result;
        }),
        'delete' => $erase(),
        'delete_hold' => DB::transaction(function () use ($erase, $held): array {
            $result = $erase();
            $held();

            return $result;
        }),
        'reduce' => $reduce(),
        'reduce_hold_after_commit' => (function () use ($input, $reduce, $held): array {
            $paused = false;
            DB::connection()->beforeExecuting(function (string $query, array $bindings) use ($input, $held, &$paused): void {
                if (! $paused && DB::transactionLevel() === 0 && McpPrivateExecution::currentEvent() !== null
                    && str_starts_with($query, 'select exists(') && str_contains($query, 'from "mcp_operations"')
                    && in_array($input->payload->connection_id, $bindings, true) && in_array('submissions.export', $bindings, true)) {
                    $paused = true;
                    $held();
                }
            });

            return $reduce();
        })(),
        'approve_hold' => (function () use ($input, $held, $approve): array {
            $paused = false;
            Event::listen('eloquent.updated: '.McpOperation::class, function (McpOperation $operation) use ($input, $held, &$paused): void {
                if (! $paused && $operation->id === $input->payload->operation_id && $operation->committed_at !== null) {
                    if (DB::transactionLevel() < 1) {
                        throw new RuntimeException('The actual approval commit must still hold its roots.');
                    }
                    $paused = true;
                    $held();
                }
            });

            return $approve();
        })(),
        'work_hold_after_write' => (function () use ($disk, $held, $input): array {
            $disk->afterWrite = $held;
            app('queue.worker')->runNextJob('database', 'mcp-effects', new WorkerOptions(sleep: 0, maxTries: 1));

            return ['state' => McpOperation::findOrFail($input->payload->operation_id)->state, 'writes' => $disk->writes];
        })(),
        default => throw new RuntimeException('Unsupported isolated export race action.'),
    };
} catch (OperationException|ContractViolation|McpOAuthException $failure) {
    $result = ['failure' => match (true) {
        $failure instanceof OperationException => $failure->failure->value,
        $failure instanceof ContractViolation => $failure->errorCode->value,
        default => $failure->error,
    }];
}
echo json_encode($result, JSON_THROW_ON_ERROR)."\n";
DB::disconnect();
