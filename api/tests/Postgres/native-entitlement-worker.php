<?php

use App\Http\Controllers\Webhook\PaddleController;
use App\Models\License;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpExecutionGrants;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\OutboxWorker;
use App\Service\Mcp\Runtime\McpReadDiscovery;
use App\Service\Mcp\Runtime\McpReadRegistry;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Models\Mcp\McpOperation;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\EntitlementWritesFrozen;
use App\Service\Plans\NativeEntitlementFreeze;
use App\Service\Plans\NativeEntitlementState;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\WorkspaceMemberships;
use Illuminate\Http\Request;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Tests\Helpers\McpEntitledReads;
use Tests\Helpers\McpOperations;
use Tests\Helpers\McpNativeAuthority;
use Tests\Helpers\McpPostgresHarness;
use Tests\Helpers\NativeEntitlementPostgresTestCase;

require dirname(__DIR__, 2).'/vendor/autoload.php';

try {
    McpPostgresHarness::boot();
    $input = json_decode(trim(fgets(STDIN)), true, 32, JSON_THROW_ON_ERROR);
    McpOperations::configure();
    config($input['config']);
    NativeEntitlementPostgresTestCase::nativeEvents();
    $payload = $input['payload'];
    if (in_array($input['action'], ['read', 'hold_read', 'read_discovery', 'hold_read_discovery'], true)) {
        McpEntitledReads::configure(adoptConfiguration: false);
        config($input['config']);
    }
    $probe = str_starts_with($input['action'], 'mcp_')
        ? McpNativeAuthority::configure(bootstrap: false, adoptConfiguration: false)
        : null;
    if ($input['action'] === 'mcp_hold_projected') {
        config(['mcp_test.hold_native_projection' => true]);
    }
    $context = static function () use ($payload) {
        $reference = $payload['reference'];

        return app(McpCredentialValidator::class)->fromReference(new McpCredentialReference(
            $reference['identifiers'],
            $reference['tokenId'],
            $reference['familyId'],
            $reference['tokenScopes'],
            $reference['authorityFingerprint'],
        ));
    };
    $callbacks = 0;
    $hold = static function (): void {
        echo "HELD\n";
        flush();
        if (trim(fgets(STDIN)) !== 'CONTINUE') {
            throw new RuntimeException('Missing native root release barrier.');
        }
    };
    if ($input['action'] === 'hold_read_discovery') {
        $held = false;
        Event::listen('eloquent.retrieved: '.Workspace::class, static function (Workspace $workspace) use (&$held, $payload, $hold): void {
            $scope = app(NativeEntitlementRoots::class)->current();
            if (! $held && $scope !== null && $workspace->id === $payload['workspace_id']) {
                $scope->witness();
                $held = true;
                $hold();
            }
        });
    }
    if ($input['action'] === 'prefix_scope') {
        $stops = 0;
        DB::listen(static function ($query) use ($payload, &$stops, $hold): void {
            if ($stops < $payload['stops'] && str_contains($query->sql, 'for no key update')
                && str_contains($query->sql, '"users"')
                && in_array($payload['prefix'][0], $query->bindings, true)) {
                echo 'PREFIX:'.(++$stops)."\n";
                $hold();
            }
        });
    }
    echo 'READY:'.DB::selectOne('SELECT pg_backend_pid() AS pid')->pid."\n";
    flush();
    if (trim(fgets(STDIN)) !== 'GO') {
        throw new RuntimeException('Missing native race start barrier.');
    }
    try {
        $result = match ($input['action']) {
            'read', 'hold_read' => McpEntitledReads::read(
                $context(),
                $payload['operation'],
                json_decode(json_encode($payload['arguments'], JSON_THROW_ON_ERROR), false, 32, JSON_THROW_ON_ERROR),
                $input['action'] === 'hold_read' ? $hold : null,
            ),
            'read_discovery', 'hold_read_discovery' => app(McpReadDiscovery::class)->discoverable(
                $context(),
                app(McpReadRegistry::class)->all()[$payload['operation']]->adapter,
            ),
            'mcp_projected', 'mcp_hold_projected' => app(OperationLedger::class)->startDurableProjected(
                $context(),
                $payload['operation'] ?? 'forms.fields.draft',
                json_decode(json_encode($payload['arguments'], JSON_THROW_ON_ERROR), false, 32, JSON_THROW_ON_ERROR),
                $payload['key'],
            ),
            'mcp_result' => app(OperationLedger::class)->result($context(), $payload['operation_id']),
            'mcp_status' => app(OperationLedger::class)->status($context(), $payload['operation_id']),
            'mcp_hold_claim' => app(McpExecutionGrants::class)->withLocked(
                McpOperation::findOrFail($payload['operation_id']),
                static function () use ($hold, $payload) {
                    $hold();

                    return app(OutboxWorker::class)->claim($payload['effect_id']);
                },
            ),
            'mcp_decision' => (static function () use ($payload): array {
                $request = Request::create('/mcp/approvals/'.$payload['approval_id'].'/decision', 'POST', [], [], [], [
                    'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
                    'HTTP_ORIGIN' => 'https://formy.example.test', 'HTTP_AUTHORIZATION' => 'Bearer '.$payload['browser'],
                ], json_encode($payload['body'], JSON_THROW_ON_ERROR));
                $kernel = app(Kernel::class);
                $response = $kernel->handle($request);
                $kernel->terminate($request, $response);

                return ['status' => $response->getStatusCode(), 'body' => json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR)];
            })(),
            'scope', 'hold_scope', 'prefix_scope' => app(NativeEntitlementRoots::class)->run(
                new EntitlementReadSet(
                    EntitlementProfile::from($payload['profile'] ?? EntitlementProfile::FormDefinition->value),
                    $payload['workspaces'],
                    $payload['forms'],
                ),
                $payload['prefix'],
                function ($scope) use ($input, &$callbacks, $hold) {
                    $callbacks++;
                    if ($input['action'] === 'hold_scope') {
                        $hold();
                    }

                    return $scope->witness()->value();
                },
            ),
            'flag' => FeatureFlags::set(
                User::findOrFail($payload['user_id']),
                'native_analytics',
                $payload['enabled'],
                isset($payload['grantor_id']) ? User::findOrFail($payload['grantor_id']) : null,
            )->id,
            'license' => License::findOrFail($payload['id'])->fill($payload['changes'])->save(),
            'email' => User::findOrFail($payload['user_id'])->fill(['email' => $payload['email']])->save(),
            'delete_user' => User::findOrFail($payload['user_id'])->delete(),
            'membership' => app(WorkspaceMemberships::class)->locked(
                User::findOrFail($payload['user_id']),
                Workspace::findOrFail($payload['workspace_id']),
                static function ($user, $workspace) use ($payload): bool {
                    app(WorkspaceMemberships::class)->changeRoleLocked($user, $workspace, $payload['role']);

                    return true;
                },
            ),
            'grant' => app(AdminSubscriptionService::class)->grantTier(
                User::findOrFail($payload['user_id']),
                $payload['tier'],
                30,
            )->id,
            'paddle' => app(PaddleController::class)(Request::create(
                '/paddle/webhook',
                'POST',
                [],
                [],
                [],
                ['CONTENT_TYPE' => 'application/json'],
                json_encode($payload, JSON_THROW_ON_ERROR),
            ))->getStatusCode(),
            // A billing route or job inside the writer fence, held mid-way as if
            // its Paddle call were still out, or run straight through.
            'hold_fence', 'fenced' => app(NativeEntitlementFreeze::class)->whileWritable(function () use ($input, &$callbacks, $hold) {
                $callbacks++;
                if ($input['action'] === 'hold_fence') {
                    $hold();
                }

                return 'ran';
            }),
            'freeze' => app(NativeEntitlementFreeze::class)->freeze(
                $payload['holder'],
                $payload['minutes'] ?? 30,
                extendOnly: $payload['extend_only'] ?? false,
            )->toIso8601String(),
            'advance_under_freeze' => app(NativeEntitlementState::class)->advanceUnderFreeze($payload['holder']),
            default => throw new RuntimeException('Unknown native entitlement race action.'),
        };
        echo json_encode(['result' => $result, 'callbacks' => $callbacks, ...($probe === null ? [] : ['native_calls' => $probe->calls])], JSON_THROW_ON_ERROR)."\n";
    } catch (OperationException|McpOAuthException $exception) {
        echo json_encode([
            'error' => $exception instanceof OperationException ? $exception->failure->value : $exception->error,
            ...($probe === null ? [] : ['native_calls' => $probe->calls]),
        ], JSON_THROW_ON_ERROR)."\n";
    } catch (EntitlementException $exception) {
        echo json_encode(['error' => $exception->failure->value, 'callbacks' => $callbacks], JSON_THROW_ON_ERROR)."\n";
    } catch (EntitlementWritesFrozen) {
        echo json_encode(['error' => EntitlementWritesFrozen::CODE, 'callbacks' => $callbacks], JSON_THROW_ON_ERROR)."\n";
    } catch (ContractViolation|McpRuntimeFailure $exception) {
        echo json_encode([
            'error' => $exception instanceof ContractViolation ? $exception->errorCode->value : $exception->reason,
        ], JSON_THROW_ON_ERROR)."\n";
    }
} catch (Throwable $exception) {
    fwrite(STDERR, get_class($exception).': '.$exception->getMessage()."\n");
    exit(1);
}
