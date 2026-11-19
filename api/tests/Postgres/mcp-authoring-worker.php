<?php

use App\Models\AdminAlert;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Admin\AdminAlertMailManager;
use App\Service\Admin\AdminAlertNotification;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Authoring\DraftAuthoringPolicy;
use App\Service\Mcp\Authoring\DraftAuthoringAdapter;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Http\Request;
use Illuminate\Mail\Transport\ArrayTransport;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Symfony\Component\Mailer\Envelope;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mime\RawMessage;
use Tests\Helpers\McpAuthoring;
use Tests\Helpers\McpPostgresHarness;
use Tests\Helpers\NativeEntitlementPostgresTestCase;

require dirname(__DIR__, 2).'/vendor/autoload.php';

try {
    McpPostgresHarness::boot();
    NativeEntitlementPostgresTestCase::nativeEvents();
    McpAuthoring::configure(adoptConfiguration: false);
    $input = json_decode(trim(fgets(STDIN)), true, 32, JSON_THROW_ON_ERROR);
    config($input['config']);
    echo 'READY:'.DB::selectOne('SELECT pg_backend_pid() AS pid')->pid."\n";
    flush();
    if (trim(fgets(STDIN)) !== 'GO') {
        throw new RuntimeException('Missing native authoring process barrier.');
    }
    $payload = $input['payload'];
    try {
        $vetoed = 0;
        if (in_array($input['action'], ['held-start', 'held-result'], true)) {
            $held = false;
            Event::listen('eloquent.retrieved: '.Form::class, static function (Form $form) use ($payload, &$held): void {
                if ($held || $form->id !== ($payload['arguments']['form_id'] ?? $payload['form_id'])) {
                    return;
                }
                foreach (debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS, 96) as $frame) {
                    if (($frame['class'] ?? null) !== DraftAuthoringAdapter::class || $frame['function'] !== 'projectResult') {
                        continue;
                    }
                    $scope = app(NativeEntitlementRoots::class)->current()
                        ?? throw new RuntimeException('Projection must hold the actual native scope.');
                    $scope->assertUnchanged();
                    $held = true;
                    echo "HELD\n";
                    flush();
                    if (trim(fgets(STDIN)) !== 'CONTINUE') {
                        throw new RuntimeException('Missing native projection barrier release.');
                    }

                    return;
                }
            });
        }
        if ($input['action'] === 'vetoed-decision') {
            Event::except(['eloquent.saving: '.Form::class]);
            Event::listen('eloquent.saving: '.Form::class, static function (Form $form) use ($payload, &$vetoed): ?bool {
                if ($form->id === $payload['form_id']) {
                    $vetoed++;

                    return false;
                }

                return null;
            });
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
        $result = match ($input['action']) {
            'start', 'held-start', 'logic-start' => (function () use ($input, $payload, $context) {
                $arguments = json_decode(json_encode($payload['arguments'], JSON_THROW_ON_ERROR), false, 32, JSON_THROW_ON_ERROR);
                $operation = $input['action'] === 'logic-start' ? 'forms.logic.draft' : 'forms.fields.draft';

                return app(OperationLedger::class)->startDurableProjected($context(), $operation, $arguments, $arguments->idempotency_key);
            })(),
            'result', 'held-result' => app(OperationLedger::class)->result($context(), $payload['operation_id']),
            'status' => app(OperationLedger::class)->status($context(), $payload['operation_id']),
            'owner-entitlement' => app(AdminSubscriptionService::class)->grantTier(User::findOrFail($payload['user_id']), 'pro', 30)->id,
            'global-entitlement' => FeatureFlags::set(User::findOrFail($payload['user_id']), 'morning_integration', true)->id,
            'discover' => (function () use ($payload, $context): array {
                $context();
                $arguments = json_decode(json_encode($payload['arguments'], JSON_THROW_ON_ERROR), false, 32, JSON_THROW_ON_ERROR);
                $readSet = app(DraftAuthoringPolicy::class)->entitlementReadSet(
                    OperationRegistry::application()->get('forms.fields.draft'),
                    get_object_vars($arguments),
                    null,
                    McpAuthorityPhase::Admission,
                );

                return [
                    'profile' => $readSet->profile->value,
                    'workspace_ids' => $readSet->workspaceIds,
                    'form_workspaces' => $readSet->formWorkspaces,
                ];
            })(),
            'decision', 'vetoed-decision' => (function () use ($payload): array {
                $request = Request::create('/mcp/approvals/'.$payload['approval_id'].'/decision', 'POST', [], [], [], [
                    'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
                    'HTTP_ORIGIN' => 'https://formy.example.test', 'HTTP_AUTHORIZATION' => 'Bearer '.$payload['browser'],
                ], json_encode($payload['body'], JSON_THROW_ON_ERROR));
                $kernel = app(Kernel::class);
                $response = $kernel->handle($request);
                $kernel->terminate($request, $response);

                return ['status' => $response->getStatusCode(), 'body' => json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR)];
            })(),
            'alert-intent' => (function () use ($payload): bool {
                DB::transaction(fn () => app(AdminAlertNotification::class)->enqueue(AdminAlert::findOrFail($payload['alert_id'])));

                return true;
            })(),
            'alert-send' => (function () use ($payload): bool {
                config(['mail.default' => 'array', 'formy.moderation.recipient' => 'synthetic-operator@example.test']);
                $manager = new AdminAlertMailManager(app());
                $manager->extend('array', fn () => new class ($payload['delivery_id']) extends ArrayTransport {
                    public function __construct(private string $id)
                    {
                        parent::__construct();
                    }

                    public function send(RawMessage $message, ?Envelope $envelope = null): ?SentMessage
                    {
                        DB::table('mcp_authoring_test_sends')->insert(['delivery_id' => $this->id]);

                        return parent::send($message, $envelope);
                    }
                });
                app()->instance(AdminAlertMailManager::class, $manager);
                app(McpPrivateExecution::class)->run(static function () use ($payload): void {
                    app(AdminAlertNotification::class)->send($payload['delivery_id']);
                });

                return true;
            })(),
            default => throw new RuntimeException('Unknown native authoring qualification action.'),
        };
        if ($input['action'] === 'vetoed-decision') {
            $result['vetoed'] = $vetoed;
        }
        echo json_encode(['result' => $result], JSON_THROW_ON_ERROR)."\n";
    } catch (OperationException $exception) {
        echo json_encode(['error' => $exception->failure->value], JSON_THROW_ON_ERROR)."\n";
    } catch (McpOAuthException $exception) {
        echo json_encode(['error' => $exception->error], JSON_THROW_ON_ERROR)."\n";
    } catch (ContractViolation $exception) {
        echo json_encode(['error' => $exception->errorCode->value], JSON_THROW_ON_ERROR)."\n";
    }
    DB::disconnect();
} catch (Throwable $exception) {
    fwrite(STDERR, 'Native authoring worker failed: '.$exception::class.' '.basename($exception->getFile()).':'.$exception->getLine()."\n");
    exit(1);
}
