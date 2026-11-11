<?php

use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpExecutionAuthorizationLocks;
use App\Service\Mcp\Auth\McpExecutionGrantValidator;
use App\Service\Mcp\Auth\McpExecutionGrants;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Auth\McpTokenService;
use App\Service\Mcp\Operations\EffectClaim;
use App\Service\Mcp\Operations\EffectOutcome;
use App\Service\Mcp\Operations\EffectState;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\OutboxWorker;
use App\Service\Mcp\Operations\StoredOperation;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use App\Models\Mcp\McpOperation;
use App\Models\User;
use Nyholm\Psr7\ServerRequest;
use Tests\Helpers\McpOperations;
use Tests\Helpers\McpPostgresHarness;

require dirname(__DIR__, 2).'/vendor/autoload.php';

try {
    McpPostgresHarness::boot();
    $input = json_decode(trim(fgets(STDIN)), true, 32, JSON_THROW_ON_ERROR);
    McpOperations::configure(durable: (bool) ($input['config']['mcp_test.durable'] ?? false));
    config($input['config']);
    if (config('mcp_test.native_events')) {
        McpOperations::nativeModelEvents();
    }
    echo 'READY:'.DB::selectOne('SELECT pg_backend_pid() AS pid')->pid."\n";
    flush();
    if (trim(fgets(STDIN)) !== 'GO') {
        throw new RuntimeException('Missing operation race barrier.');
    }
    $payload = $input['payload'];
    try {
        $result = match ($input['action']) {
            'start' => (function () use ($payload) {
                $reference = $payload['reference'];
                $context = app(McpCredentialValidator::class)->fromReference(new McpCredentialReference(
                    $reference['identifiers'],
                    $reference['tokenId'],
                    $reference['familyId'],
                    $reference['tokenScopes'],
                    $reference['authorityFingerprint'],
                ));

                $method = config('mcp_test.durable') ? 'startDurable' : 'start';

                return app(OperationLedger::class)->{$method}(
                    $context,
                    'sending.dispatch',
                    json_decode(json_encode($payload['arguments'], JSON_THROW_ON_ERROR), false, 32, JSON_THROW_ON_ERROR),
                    $payload['key'],
                )->receipt;
            })(),
            'decision', 'decision_stale' => (function () use ($payload, $input): array {
                if ($input['action'] === 'decision_stale') {
                    config(['mcp_test.stale_commit' => true, 'mcp_test.hold_stale_commit' => true]);
                }
                $request = Request::create('/mcp/approvals/'.$payload['approval_id'].'/decision', 'POST', [], [], [], [
                    'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
                    'HTTP_ORIGIN' => 'https://formy.example.test', 'HTTP_AUTHORIZATION' => 'Bearer '.$payload['browser'],
                ], json_encode($payload['body'], JSON_THROW_ON_ERROR));
                $kernel = app(Kernel::class);
                $response = $kernel->handle($request);
                $kernel->terminate($request, $response);

                return ['status' => $response->getStatusCode(), 'body' => json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR)];
            })(),
            'claim' => app(OutboxWorker::class)->claim($payload['effect_id']),
            'hold_claim' => app(McpExecutionGrants::class)->withLocked(
                McpOperation::findOrFail($payload['operation_id']),
                function () use ($payload) {
                    echo "HELD\n";
                    flush();
                    if (trim(fgets(STDIN)) !== 'CONTINUE') {
                        throw new RuntimeException('Missing held-authorization barrier release.');
                    }

                    return app(OutboxWorker::class)->claim($payload['effect_id']);
                },
            ),
            'result', 'hold_result' => (function () use ($payload, $input): bool {
                $reference = $payload['reference'];
                $context = app(McpCredentialValidator::class)->fromReference(new McpCredentialReference(
                    $reference['identifiers'],
                    $reference['tokenId'],
                    $reference['familyId'],
                    $reference['tokenScopes'],
                    $reference['authorityFingerprint'],
                ));

                return app(McpCredentialValidator::class)->withLocked($context, function (McpCredentialContext $fresh) use ($payload, $input): bool {
                    $operation = McpOperation::findOrFail($payload['operation_id']);
                    $stored = app(StoredOperation::class);
                    $stored->assertOwner($fresh, $operation);
                    $arguments = $stored->arguments($operation);
                    $adapter = app(OperationAdapters::class)->get($operation->operation_type, $operation->operation_version);
                    $adapter->lockTargets($fresh, $arguments, $stored->proposal($operation));
                    app(McpExecutionAuthorizationLocks::class)->acquire($fresh, $operation->operation_type, get_object_vars($arguments));
                    if ($input['action'] === 'hold_result') {
                        echo "HELD\n";
                        flush();
                        if (trim(fgets(STDIN)) !== 'CONTINUE') {
                            throw new RuntimeException('Missing retained-result barrier release.');
                        }
                    }
                    app(McpExecutionGrantValidator::class)->assertResultAuthority($fresh, $operation);
                    $adapter->revalidateDispatch($fresh, $stored->proposal($operation), app(OperationPayloads::class)->open(
                        $operation->result_ciphertext,
                        app(OperationLimits::class)->get('result_bytes'),
                    ));

                    return true;
                });
            })(),
            'begin_send' => app(OutboxWorker::class)->beginSend(new EffectClaim($payload['effect_id'], $payload['fence'])) !== null,
            'revoke_access' => app(McpRevocationService::class)->accessToken($payload['token_id']),
            'revoke_connection' => app(McpRevocationService::class)->connection($payload['connection_id']),
            'refresh' => (function () use ($payload): int {
                return app(McpTokenService::class)->exchange(
                    (new ServerRequest('POST', '/mcp/oauth/token'))->withParsedBody($payload)
                )->getStatusCode();
            })(),
            'mfa_enroll' => (function () use ($payload): bool {
                User::findOrFail($payload['user_id'])->createTwoFactorAuth();

                return true;
            })(),
            'security_change' => (function () use ($payload): int {
                $user = User::findOrFail($payload['user_id']);
                $user->forceFill(['email' => $payload['email']])->save();

                // save() leaves the revision it wrote under the user lock on the
                // model. A fresh query, after the lock is gone, can already see
                // the other worker's revision and report it twice.
                return $user->security_revision;
            })(),
            'native_role' => (function () use ($payload): int {
                $member = User::findOrFail($payload['user_id']);
                $workspace = \App\Models\Workspace::findOrFail($payload['workspace_id']);

                // Read the revision while the membership locks are held, for the
                // same reason as security_change.
                return app(\App\Service\WorkspaceMemberships::class)->locked($member, $workspace, function ($member, $workspace) use ($payload): int {
                    app(\App\Service\WorkspaceMemberships::class)->changeRoleLocked($member, $workspace, $payload['role']);

                    return \App\Models\UserWorkspace::where('user_id', $member->id)->where('workspace_id', $workspace->id)
                        ->firstOrFail()->authorization_revision;
                });
            })(),
            'delete_user' => (function () use ($payload): bool {
                $user = User::findOrFail($payload['user_id']);
                auth('api')->setUser($user);
                User::deleting(static function (User $current): void {
                    DB::table('mcp_test_lifecycle_callbacks')->insert(['user_id' => $current->id, 'kind' => 'deleting']);
                });

                return $user->delete();
            })(),
            'hold_definition' => (function () use ($payload): int {
                $user = User::findOrFail($payload['user_id']);
                $form = \App\Models\Forms\Form::findOrFail($payload['form_id']);
                auth('api')->setUser($user);

                return app(\App\Service\Forms\FormDefinitionOperations::class)->locked($user, $form, $form->definition_revision, function ($current) use ($user): int {
                    echo "HELD\n";
                    flush();
                    if (trim(fgets(STDIN)) !== 'CONTINUE') {
                        throw new RuntimeException('Missing native definition barrier release.');
                    }
                    app(\App\Service\Forms\FormDraftChangeService::class)->apply(
                        $user,
                        $current,
                        $current->definition_revision,
                        ['title' => 'Native deletion race'],
                    );

                    return $current->fresh()->definition_revision;
                });
            })(),
            'hold_workspace_delete' => (function () use ($payload): bool {
                auth('api')->setUser(User::findOrFail($payload['user_id']));
                $workspace = \App\Models\Workspace::findOrFail($payload['workspace_id']);
                \App\Models\Workspace::deleting(static function ($current) use ($payload): void {
                    if ($current->id !== $payload['workspace_id']) {
                        return;
                    }
                    echo "HELD\n";
                    flush();
                    if (trim(fgets(STDIN)) !== 'CONTINUE') {
                        throw new RuntimeException('Missing native workspace barrier release.');
                    }
                });

                return $workspace->delete();
            })(),
            'hold_audit_reference' => DB::transaction(function () use ($payload): bool {
                $user = User::findOrFail($payload['user_id']);
                $audit = \App\Service\Audit\AuditLogger::record('form.native_reference_race', ['actor' => $user]);
                if ($audit === null) {
                    throw new RuntimeException('The native audit-reference writer did not persist.');
                }
                echo "HELD\n";
                flush();
                if (trim(fgets(STDIN)) !== 'CONTINUE') {
                    throw new RuntimeException('Missing native audit barrier release.');
                }

                return true;
            }),
            'hold_membership' => (function () use ($payload): int {
                $user = User::findOrFail($payload['user_id']);
                $workspace = \App\Models\Workspace::findOrFail($payload['workspace_id']);

                return app(\App\Service\WorkspaceMemberships::class)->locked($user, $workspace, function () use ($payload): int {
                    echo "HELD\n";
                    flush();
                    if (trim(fgets(STDIN)) !== 'CONTINUE') {
                        throw new RuntimeException('Missing native membership barrier release.');
                    }
                    \Tests\Helpers\McpOAuth::resetAuth();
                    $request = Request::create('/open/workspaces/'.$payload['workspace_id'].'/users/add', 'POST', [], [], [], [
                        'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
                        'HTTP_AUTHORIZATION' => 'Bearer '.$payload['browser'],
                    ], json_encode(['email' => $payload['email'], 'role' => 'user'], JSON_THROW_ON_ERROR));
                    $kernel = app(Kernel::class);
                    $response = $kernel->handle($request);
                    $kernel->terminate($request, $response);

                    return $response->getStatusCode();
                });
            })(),
            'register_invite' => (function () use ($payload): int {
                \Tests\Helpers\McpOAuth::resetAuth();
                $request = Request::create('/register', 'POST', [], [], [], [
                    'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
                ], json_encode($payload, JSON_THROW_ON_ERROR));
                $kernel = app(Kernel::class);
                $response = $kernel->handle($request);
                $kernel->terminate($request, $response);

                return $response->getStatusCode();
            })(),
            'role' => DB::table('user_workspace')->where('user_id', $payload['user_id'])
                ->where('workspace_id', $payload['workspace_id'])->update(['role' => 'readonly']),
            'entitlement' => DB::table('mcp_test_entitlements')->where('workspace_id', $payload['workspace_id'])
                ->update(['entitled' => false, 'revision' => 2]),
            'client_retire' => DB::table('mcp_oauth_clients')->where('id', $payload['client_id'])->update(['revoked' => true]),
            'definition' => (function () use ($payload): int {
                $form = \App\Models\Forms\Form::findOrFail($payload['form_id']);
                app(\App\Service\Forms\FormDraftChangeService::class)->apply(
                    User::findOrFail($payload['user_id']),
                    $form,
                    $form->definition_revision,
                    ['title' => 'Changed through shared definition operation'],
                );

                return $form->fresh()->definition_revision;
            })(),
            'recover' => app(OutboxWorker::class)->recover($payload['effect_id']),
            'complete' => app(OutboxWorker::class)->complete(
                new EffectClaim($payload['effect_id'], $payload['fence']),
                new EffectOutcome(EffectState::Accepted, (object) ['receipt_id' => 'test-late-receipt']),
            ),
            'insert_operation' => DB::transaction(fn () => DB::table('mcp_operations')->insert($payload['attributes'])),
            'insert_effect' => DB::transaction(fn () => DB::table('mcp_outbox_effects')->insert($payload['attributes'])),
            'insert_grant' => DB::transaction(fn () => DB::table('mcp_execution_grants')->insert($payload['attributes'])),
            default => throw new RuntimeException('Unknown operation qualification action.'),
        };
        echo json_encode(['result' => $result], JSON_THROW_ON_ERROR)."\n";
    } catch (OperationException $exception) {
        echo json_encode(['error' => $exception->failure->value], JSON_THROW_ON_ERROR)."\n";
    } catch (McpOAuthException $exception) {
        echo json_encode(['error' => $exception->error], JSON_THROW_ON_ERROR)."\n";
    } catch (\Illuminate\Database\Eloquent\ModelNotFoundException) {
        echo json_encode(['native_error' => 'not_found'], JSON_THROW_ON_ERROR)."\n";
    } catch (QueryException $exception) {
        echo json_encode([
            'sqlstate' => $exception->errorInfo[0],
            'connection_usable' => DB::transactionLevel() === 0 && DB::selectOne('SELECT 1 AS value')->value === 1,
        ], JSON_THROW_ON_ERROR)."\n";
    }
    DB::disconnect();
} catch (Throwable $exception) {
    fwrite(STDERR, 'MCP operation worker failed: '.$exception::class.' '.basename($exception->getFile()).':'.$exception->getLine()."\n");
    exit(1);
}
