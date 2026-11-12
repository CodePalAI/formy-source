<?php

namespace Tests\Helpers;

use App\Http\Middleware\Mcp\AuthenticateMcp;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Authoring\DraftAuthoringModule;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\OperationRecordPolicy;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Plans\NativeEntitlementManifest;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use stdClass;

final class McpAuthoring
{
    public static function configure(bool $adoptConfiguration = true): void
    {
        McpOAuth::configure();
        config([
            'app.key' => 'base64:'.base64_encode(str_repeat('k', 32)),
            'app.front_url' => 'https://formy.example.test',
        ]);
        app()->forgetInstance('encrypter');
        if ($adoptConfiguration) {
            DB::table('native_entitlement_policy_state')->where('id', 1)->update([
                'config_fingerprint' => app(NativeEntitlementManifest::class)->fingerprint(),
            ]);
        }
        Route::group([], base_path('routes/mcp-approvals.php'));
        app()->singleton(OperationSchemaRegistry::class, fn () => OperationSchemaRegistry::application());
        app()->singleton(OperationAdapters::class);
        app()->singleton(ApprovalPreviewContracts::class);
        (new DraftAuthoringModule())->register(app());
        foreach (['operations.status', 'operations.result', 'operations.cancel'] as $operation) {
            app(McpOperationPolicies::class)->register($operation, app(OperationRecordPolicy::class));
        }
        Route::post('/mcp/__tests/authoring/{operation}', function (Request $request, string $operation) {
            $arguments = json_decode($request->getContent(), false, 32, JSON_THROW_ON_ERROR);

            return response()->json(app(OperationLedger::class)->startDurableProjected(
                McpCredentialContext::fromRequest($request),
                $operation,
                $arguments,
                $arguments->idempotency_key,
            ));
        })->middleware(AuthenticateMcp::class);
        Http::preventStrayRequests();
        Mail::fake();
        Queue::fake();
    }

    public static function fixture(?array $fieldBounds = null, ?array $fields = null, ?array $grants = null): array
    {
        [$user, $browser] = McpOAuth::login(test()->createProUser());
        $workspace = test()->createUserWorkspace($user);
        $form = test()->createForm($user, $workspace, [
            'title' => 'Authoring example', 'visibility' => 'draft',
            'properties' => $fields ?? [
                ['id' => 'name', 'name' => 'Name', 'type' => 'text'],
                ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'],
                ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'formula' => '{amount} * 2'],
            ],
        ]);
        $definitions = app(FormDefinitionOperations::class);
        $definitions->replace($user, $form, $form->definition_revision, $definitions->editableData($form));
        $form->refresh();
        $client = McpOAuth::client();
        $grants ??= ['forms.drafts.write', 'forms.metadata.read', 'operations.read', 'operations.cancel'];
        $tokens = McpOAuth::tokens($client, $browser, [
            'account_grants' => [],
            'workspaces' => [[
                'workspace_id' => $workspace->id, 'grants' => $grants,
                'forms' => [['form_id' => $form->id, 'field_ids' => $fieldBounds]],
            ]],
        ], ['scope' => 'mcp:use '.implode(' ', $grants)]);

        return [
            'user' => $user, 'browser' => $browser, 'workspace' => $workspace, 'form' => $form,
            'client' => $client, 'tokens' => $tokens, 'context' => McpOAuth::context($tokens['access_token']),
        ];
    }

    public static function arguments(array $fixture, array $changes, ?string $key = null): stdClass
    {
        return json_decode(json_encode([
            'workspace_id' => $fixture['workspace']->id, 'form_id' => $fixture['form']->id,
            'expected_revision' => $fixture['form']->definition_revision,
            'idempotency_key' => $key ?? (string) Str::uuid(), ...$changes,
        ], JSON_THROW_ON_ERROR), false, 32, JSON_THROW_ON_ERROR);
    }

    public static function start(array $fixture, string $operation, stdClass $arguments): stdClass
    {
        return (object) get_object_vars(app(OperationLedger::class)->startDurableProjected(
            $fixture['context'],
            $operation,
            $arguments,
            $arguments->idempotency_key,
        ));
    }

    public static function http(array $fixture, string $operation, stdClass $arguments)
    {
        McpOAuth::resetAuth();

        return test()->call('POST', '/mcp/__tests/authoring/'.$operation, [], [], [], [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
            'HTTP_AUTHORIZATION' => 'Bearer '.$fixture['tokens']['access_token'],
        ], JsonValue::canonical($arguments));
    }

    public static function result(array $fixture, stdClass $started): stdClass
    {
        return app(OperationLedger::class)->result($fixture['context'], $started->receipt->operation_id)->result;
    }
}
