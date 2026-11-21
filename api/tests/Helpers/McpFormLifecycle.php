<?php

namespace Tests\Helpers;

use App\Models\Forms\Form;
use App\Models\Journey\JourneyContext;
use App\Models\Journey\JourneyReplaySegment;
use App\Models\Journey\JourneyVisit;
use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Lifecycle\FormLifecycleModule;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashSchemas;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Plans\NativeEntitlementManifest;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use LogicException;
use stdClass;

final class McpFormLifecycle
{
    public static function configure(): void
    {
        McpOperations::configure(durable: true);
        config(['native-entitlements.authority_generation' => 1]);
        self::adoptNativeFixtureConfiguration();
        foreach ([
            OperationRegistry::class => static fn () => OperationRegistry::application(),
            OperationSchemaRegistry::class => static fn () => OperationSchemaRegistry::application(),
        ] as $class => $factory) {
            if (! app()->bound($class)) {
                app()->singleton($class, $factory);
            }
        }
        (new FormLifecycleModule())->register(app());
    }

    public static function adoptNativeFixtureConfiguration(): void
    {
        if (DB::transactionLevel() !== 0 || McpOperation::exists()) {
            throw new LogicException('Native fixture configuration must precede all lifecycle admissions.');
        }
        DB::table('native_entitlement_policy_state')->where('id', 1)->update([
            'config_fingerprint' => app(NativeEntitlementManifest::class)->fingerprint(),
        ]);
    }

    public static function fixture(
        array|Closure|null $fields = null,
        bool $operationRead = true,
        string $operation = TrashSchemas::OPERATION,
        array $formAttributes = [],
    ): array {
        [$user, $browser] = McpOAuth::login();
        $workspace = test()->createUserWorkspace($user);
        $form = test()->createForm($user, $workspace, array_replace(['visibility' => 'draft'], $formAttributes));
        $fields = $fields instanceof Closure ? $fields($form) : $fields;
        $client = McpOAuth::client();
        $authorization = OperationRegistry::application()->get($operation)->authorization;
        $grants = array_values(array_unique([
            'operations.read', 'operations.cancel',
            ...array_map(fn ($grant) => $grant->value, [...$authorization->grants, ...$authorization->disclosureGrants]),
        ]));
        if (! $operationRead) {
            $grants = array_values(array_diff($grants, ['operations.read']));
        }
        $tokens = McpOAuth::tokens($client, $browser, [
            'account_grants' => [],
            'workspaces' => [[
                'workspace_id' => $workspace->id,
                'grants' => $grants,
                'forms' => $fields === null ? null : [['form_id' => $form->id, 'field_ids' => $fields]],
            ]],
        ], ['scope' => 'mcp:use '.implode(' ', $grants)]);
        Queue::fake();

        return [
            'user' => $user, 'browser' => $browser, 'workspace' => $workspace, 'form' => $form,
            'client' => $client, 'tokens' => $tokens, 'context' => McpOAuth::context($tokens['access_token']),
        ];
    }

    public static function arguments(array $fixture, array $overrides = []): stdClass
    {
        return (object) array_replace([
            'variant' => 'single',
            'workspace_id' => $fixture['workspace']->id,
            'targets' => [(object) [
                'form_id' => $fixture['form']->id,
                'expected_revision' => $fixture['form']->definition_revision,
            ]],
            'idempotency_key' => (string) Str::uuid(),
        ], $overrides);
    }

    public static function start(array $fixture, stdClass $arguments): stdClass
    {
        return app(OperationLedger::class)->startDurable(
            $fixture['context'],
            TrashSchemas::OPERATION,
            $arguments,
            $arguments->idempotency_key,
        );
    }

    public static function journey(Form $form): JourneyVisit
    {
        $context = JourneyContext::create([
            'id' => (string) Str::uuid(),
            'token_hash' => hash('sha256', (string) Str::uuid()),
            'user_id' => $form->creator_id,
            'issued_authenticated' => true,
            'expires_at' => now()->addHour(),
        ]);
        $sessionId = (string) Str::uuid();
        DB::table('journey_sessions')->insert(['id' => $sessionId, 'context_id' => $context->id]);
        $visit = JourneyVisit::create([
            'id' => (string) Str::uuid(), 'context_id' => $context->id, 'session_id' => $sessionId,
            'tab_id' => (string) Str::uuid(), 'form_id' => $form->id, 'surface' => 'form',
            'path' => '/forms/'.$form->slug, 'route' => 'forms-show',
            'started_at' => now(), 'observed_at' => now(),
        ]);
        $key = 'mcp-trash-test/'.$visit->id.'.json';
        $contents = '{"synthetic":"retained-replay"}';
        Storage::disk('journey')->put($key, $contents);
        JourneyReplaySegment::create([
            'id' => (string) Str::uuid(), 'visit_id' => $visit->id, 'sequence' => 0,
            'storage_key' => $key, 'content_hash' => hash('sha256', $contents),
            'bytes' => strlen($contents), 'created_at' => now(),
        ]);

        return $visit;
    }
}
