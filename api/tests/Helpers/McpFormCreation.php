<?php

namespace Tests\Helpers;

use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Lifecycle\FormCreateAdapter;
use App\Service\Mcp\Lifecycle\FormCreatePlan;
use App\Service\Mcp\Lifecycle\FormCreationDiscovery;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\ProjectedOperationOutcome;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use Closure;
use Illuminate\Support\Str;
use stdClass;

final class McpFormCreation
{
    public static function configure(): void
    {
        config(['app.self_hosted' => false]);
        McpFormLifecycle::configure();
    }

    public static function fixture(?array $grants = null, ?array $forms = null): array
    {
        [$user, $browser] = McpOAuth::login();
        $workspace = test()->createUserWorkspace($user);
        $client = McpOAuth::client();
        $grants ??= array_column(FormCreatePlan::GRANTS, 'value');
        $selection = ['account_grants' => [], 'workspaces' => [[
            'workspace_id' => $workspace->id, 'grants' => $grants, 'forms' => $forms,
        ]]];
        $tokens = McpOAuth::tokens($client, $browser, $selection, ['scope' => 'mcp:use '.implode(' ', $grants)]);
        $context = McpOAuth::context($tokens['access_token']);

        return compact('user', 'workspace', 'browser', 'client', 'tokens', 'context', 'selection', 'grants');
    }

    public static function input(array $fixture, array $overrides = []): stdClass
    {
        return (object) array_replace([
            'variant' => 'blank', 'workspace_id' => $fixture['workspace']->id,
            'title' => '  New blank form  ', 'idempotency_key' => (string) Str::uuid(),
        ], $overrides);
    }

    public static function start(array $fixture, stdClass $input): ProjectedOperationOutcome
    {
        return app(OperationLedger::class)->startDurableProjected(
            $fixture['context'],
            CreateSchemas::OPERATION,
            $input,
            $input->idempotency_key,
        );
    }

    /** Real credential, lifecycle and native roots; never a substitute scope or witness. */
    public static function within(array $fixture, stdClass $input, Closure $work): mixed
    {
        $adapter = app(FormCreateAdapter::class);
        $hash = app(OperationPayloads::class)->digest($input, app(OperationLimits::class)->get('request_bytes'));

        return $adapter->withDiscovery($fixture['context'], $input, $hash, fn (McpCredentialContext $context) =>
            app(McpAuthorityPhases::class)->run(
                $context,
                CreateSchemas::OPERATION,
                get_object_vars($input),
                McpAuthorityPhase::Admission,
                function (McpCredentialContext $fresh) use ($adapter, $input, $work): mixed {
                    app(McpGrantAuthorizer::class)->authorize($fresh, CreateSchemas::OPERATION, get_object_vars($input));

                    return $work($fresh, $adapter, app(FormCreationDiscovery::class)->forArguments($input, $fresh));
                },
            ));
    }

    public static function renew(array $fixture, bool $replace = true, ?array $selection = null): array
    {
        $ids = $fixture['context']->identifiers();
        $selection ??= $fixture['selection'];
        $grants = array_values(array_unique([
            ...$selection['account_grants'],
            ...array_merge(...array_column($selection['workspaces'], 'grants')),
        ]));
        $code = McpOAuth::code(
            $fixture['client'],
            $fixture['browser'],
            $selection,
            ['scope' => 'mcp:use '.implode(' ', $grants)],
            $replace ? ['connection_id' => $ids['connection_id'], 'consent_version' => $ids['consent_version']] : [],
        );
        $tokens = McpOAuth::exchange($fixture['client'], $code)->assertOk()->json();
        $tokens['connection_id'] = $code['connection_id'];

        return array_replace($fixture, [
            'selection' => $selection, 'grants' => $grants, 'tokens' => $tokens,
            'context' => McpOAuth::context($tokens['access_token']),
        ]);
    }
}
