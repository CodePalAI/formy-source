<?php

namespace Tests\Helpers;

use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Cancellation\CancellationModule;
use App\Service\Mcp\Cancellation\CancellationTool;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Operations\ProjectedOperationOutcome;
use App\Service\Mcp\Runtime\McpOperationInstallation;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use Closure;
use Illuminate\Filesystem\Filesystem;
use Illuminate\Foundation\Application;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use RuntimeException;
use stdClass;

/** Real source HTTP and browser approvals; cancellation admission remains a component/core call. */
abstract class McpCancellationHttpTestCase extends NativeEntitlementHttpTestCase
{
    use McpCancellationProcesses;

    protected string $privateRoot;
    protected CancellationTool $cancellationTool;

    public function createApplication(): Application
    {
        $this->privateRoot = dirname(getenv('APP_CONFIG_CACHE')).'/cancellation-'.bin2hex(random_bytes(12));
        if (! mkdir($this->privateRoot, 0700) || file_put_contents($this->privateRoot.'/.owner', hash('sha256', __FILE__)) === false) {
            throw new RuntimeException('Cannot create owned cancellation qualification storage.');
        }

        return NativeEntitlementInstallation::boot([
            'mcp.formy.operations.modules' => ['draft_authoring', 'form_lifecycle', 'submission_exports'],
            'mcp.formy.artifacts.disk' => 'mcp-private',
            'filesystems.disks.mcp-private.root' => $this->privateRoot.'/objects',
            'mcp-operations.queue' => 'mcp-cancellation-'.basename($this->privateRoot),
        ], installed: true);
    }

    protected function setUp(): void
    {
        parent::setUp();
        $this->cancellationTool = (new CancellationModule())->register($this->app);
        $this->assertTrue($this->cancellationTool->ready());
        $installed = app(McpOperationInstallation::class);
        $this->assertCount(8, $installed->registry->all());
        $this->assertNull($installed->registry->registered('operations.cancel', 1));
        $this->assertTrue($installed->registry->registered('forms.trash', 1)->tool->ready());
        $this->assertTrue($installed->registry->registered('forms.visibility', 1)->tool->ready());
        $this->assertTrue($installed->registry->registered('forms.create', 1)->tool->ready());
    }

    protected function tearDown(): void
    {
        try {
            $this->stopCancellationWorkers();
            if (isset($this->app)) {
                Storage::forgetDisk('mcp-private');
            }
            if (isset($this->privateRoot) && is_dir($this->privateRoot)) {
                $this->assertFalse(is_link($this->privateRoot));
                $this->assertSame(hash('sha256', __FILE__), file_get_contents($this->privateRoot.'/.owner'));
                $this->assertTrue((new Filesystem())->deleteDirectory($this->privateRoot));
            }
        } finally {
            parent::tearDown();
        }
    }

    protected function fixture(array $formAttributes = [], ?array $grants = null, int $formCount = 1, bool $mfa = false): array
    {
        if ($grants === null) {
            $grants = [Grant::JobsRead->value, Grant::JobsCancel->value, Grant::ArtifactsRead->value, Grant::FormsRead->value];
            foreach (CancellationSchemas::ORIGINS as $origin) {
                $authorization = app(OperationRegistry::class)->get($origin)->authorization;
                foreach ([...$authorization->grants, ...$authorization->disclosureGrants, ...$authorization->conditionalGrants] as $grant) {
                    $grants[] = $grant->value;
                }
            }
            $grants = array_values(array_unique([...$grants, Grant::FormsHistoryRead->value]));
            sort($grants, SORT_STRING);
        }
        $fixture = parent::fixture($formAttributes, $grants, $formCount, $mfa);

        return [...$fixture, 'grants' => $grants, 'row_id' => $fixture['rows']['completed']];
    }

    protected function source(array $fixture, string $kind = 'native', bool $committed = false): stdClass
    {
        $origin = $kind === 'native' ? 'forms.fields.draft' : 'submissions.export';
        $input = $kind === 'native' ? $this->arguments($fixture, changes: ['changes' => [[
            'kind' => 'update', 'field_id' => 'name', 'patch' => ['help' => 'Read https://example.test/terms'],
        ]]]) : (object) ['operation' => $origin, ...get_object_vars(McpExports::input($fixture, [
            'format' => $kind === 'xlsx' ? 'xlsx' : 'json',
        ]))];
        $data = $this->tool($fixture['tokens']['access_token'], $origin, $input)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.receipt.state', 'awaiting_approval')
            ->json('result.structuredContent.data');
        $started = json_decode(json_encode($data, JsonValue::FLAGS), false, 64, JSON_THROW_ON_ERROR);
        if ($committed) {
            $this->approve($fixture, $this->bind($fixture, $started))->assertOk()
                ->assertJsonPath('state', $kind === 'native' ? 'succeeded' : 'queued');
        }

        return $started;
    }

    protected function cancel(array $fixture, string $targetId, ?string $key = null): ProjectedOperationOutcome
    {
        $key ??= (string) Str::uuid();

        return app(OperationLedger::class)->startDurableProjected(
            McpOAuth::context($fixture['tokens']['access_token']),
            'operations.cancel',
            (object) ['operation_id' => $targetId, 'idempotency_key' => $key],
            $key,
        );
    }

    protected function bind(array $fixture, stdClass|ProjectedOperationOutcome $started): stdClass
    {
        parse_str(parse_url($started->approval->url, PHP_URL_FRAGMENT), $fragment);
        $response = $this->browser($fixture['browser'], '/mcp/approvals/'.$started->approval->approval_id.'/bind', [
            'handoff' => $fragment['handoff'],
        ])->assertOk();

        return json_decode($response->getContent(), false, 64, JSON_THROW_ON_ERROR);
    }

    protected function approve(array $fixture, stdClass $bound, string $decision = 'approve'): TestResponse
    {
        return $this->browser($fixture['browser'], '/mcp/approvals/'.$bound->approval_id.'/decision', [
            'decision' => $decision, 'decision_token' => $bound->decision_token, 'password' => 'Abcd@1234',
        ]);
    }

    protected function controlResult(array $fixture, string $id): stdClass
    {
        return app(OperationLedger::class)->result(McpOAuth::context($fixture['tokens']['access_token']), $id)->result;
    }

    protected function decisionBody(array $fixture, stdClass $bound, ?string $targetId = null): array
    {
        return [
            'browser' => $fixture['browser'], 'approval_id' => $bound->approval_id, 'target_id' => $targetId,
            'body' => ['decision' => 'approve', 'decision_token' => $bound->decision_token, 'password' => 'Abcd@1234'],
        ];
    }

    protected function rotate(array $fixture, ?array $scopes = null): array
    {
        $tokens = $this->formPost('/mcp/oauth/token', [
            'grant_type' => 'refresh_token', 'client_id' => $fixture['client']['client_id'],
            'refresh_token' => $fixture['tokens']['refresh_token'], 'resource' => config('mcp.formy.resource_url'),
            ...($scopes === null ? [] : ['scope' => 'mcp:use '.implode(' ', $scopes)]),
        ])->assertOk()->json();
        $tokens['connection_id'] = $fixture['tokens']['connection_id'];
        McpManagedInstallation::assertToken($fixture['client'], $tokens, 'native-qualification');

        return [...$fixture, 'tokens' => $tokens];
    }

    protected function assertFailure(Closure $action, OperationFailure $expected): void
    {
        try {
            $action();
            $this->fail('The cancellation authority boundary unexpectedly admitted the operation.');
        } catch (OperationException $failure) {
            $this->assertSame($expected, $failure->failure);
        }
    }

    protected function counts(): array
    {
        return [
            'operations' => McpOperation::count(),
            'approvals' => DB::table('mcp_approvals')->count(),
            'grants' => DB::table('mcp_execution_grants')->count(),
            'effects' => DB::table('mcp_outbox_effects')->count(),
            'jobs' => DB::table('jobs')->count(),
        ];
    }
}
