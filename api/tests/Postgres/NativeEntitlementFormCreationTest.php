<?php

namespace Tests\Postgres;

use App\Models\Forms\Form;
use App\Models\Mcp\McpFormCreationClaim;
use App\Models\Mcp\McpOperation;
use App\Models\User;
use App\Service\Mcp\Lifecycle\FormCreateTool;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Foundation\Application;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use stdClass;
use Tests\Helpers\FormParentRace;
use Tests\Helpers\McpExports;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\NativeEntitlementHttpTestCase;
use Tests\Helpers\NativeEntitlementInstallation;

final class NativeEntitlementFormCreationTest extends NativeEntitlementHttpTestCase
{
    private const GRANTS = [
        'forms.metadata.read', 'forms.drafts.write', 'operations.read',
    ];

    public function createApplication(): Application
    {
        return NativeEntitlementInstallation::boot([
            'mcp.formy.operations.modules' => ['draft_authoring', 'form_lifecycle', 'submission_exports', 'cancellation'],
            'mcp.formy.runtime.max_response_bytes' => 65536,
            'mcp.formy.artifacts.enabled' => true,
            'mcp.formy.artifacts.disk' => 'mcp-private',
            'filesystems.disks.mcp-private.root' => dirname(getenv('APP_CONFIG_CACHE')).'/creation-artifacts',
        ], installed: true);
    }

    #[DataProvider('eras')]
    public function test_real_sdk_blank_creation_replay_reconsent_and_untouched_catalog_pages(string $era): void
    {
        $fixture = $this->creationFixture();
        $token = $fixture['tokens']['access_token'];
        $this->assertTrue(app(FormCreateTool::class)->ready());
        [$tools, $pages] = $this->catalog($token, $era);
        $this->assertContains($this->toolName('forms.create'), array_column($tools, 'name'));
        $this->assertContains($this->toolName('forms.fields.draft'), array_column($tools, 'name'));
        $this->assertContains($this->toolName('account.profile.read'), array_column($tools, 'name'));
        $this->assertContains($this->toolName('workspaces.folders.read'), array_column($tools, 'name'));
        $this->assertContains($this->toolName('submissions.export'), array_column($tools, 'name'));
        $input = $this->creationInput($fixture);
        $beforeCount = Form::where('workspace_id', $fixture['workspace']->id)->count();
        $calls = [];
        $scope = null;
        $rootEvidence = [];
        Event::listen('eloquent.updated: '.McpOperation::class, function (McpOperation $operation) use (&$scope, &$rootEvidence): void {
            if ($operation->operation_type !== 'forms.create' || $operation->state !== 'succeeded') {
                return;
            }
            $claim = McpFormCreationClaim::where('source_operation_id', $operation->id)->first();
            if ($claim === null) {
                return;
            }
            $scope = app(NativeEntitlementRoots::class)->active(new EntitlementReadSet(
                EntitlementProfile::FormDefinition,
                [$claim->workspace_id],
                [$claim->form_id => $claim->workspace_id],
            ));
            $rootEvidence = [
                'driver' => DB::connection()->getDriverName(),
                'pdo_transaction' => DB::connection()->getPdo()->inTransaction(),
                'level' => DB::transactionLevel(),
                'scope_level' => $scope->transactionLevel(),
            ];
        });
        $response = $this->capturedCall($token, 'forms.create', $input, $era, $calls)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.state', 'succeeded')
            ->assertJsonPath('result.structuredContent.data.approval', null)
            ->assertJsonPath('result.structuredContent.data.result.outcome', 'created');
        $this->textParity($response);
        $created = $response->json('result.structuredContent.data');
        $id = $created['receipt']['operation_id'];
        $form = Form::findOrFail($created['result']['form_id']);
        $this->assertSame($beforeCount + 1, Form::where('workspace_id', $fixture['workspace']->id)->count());
        $this->assertSame($fixture['user']->id, $form->creator_id);
        $this->assertSame('draft', $form->visibility);
        $this->assertSame([], $form->properties);
        $this->assertSame('he', $form->language);
        $this->assertNull($form->published_at);
        $this->assertSame(1, $form->definition_revision);
        $this->assertSame($form->definitionEtag(), $created['result']['initial_etag']);
        $this->assertSame('pgsql', $rootEvidence['driver']);
        $this->assertTrue($rootEvidence['pdo_transaction']);
        $this->assertGreaterThanOrEqual(2, $rootEvidence['scope_level']);
        $this->assertGreaterThanOrEqual($rootEvidence['scope_level'], $rootEvidence['level']);
        $this->assertNull(app(NativeEntitlementRoots::class)->current());
        try {
            $scope->assertOpen();
            $this->fail('The newborn scope outlived its first Result transaction.');
        } catch (EntitlementException) {
            $this->assertTrue(true);
        }
        $operation = McpOperation::findOrFail($id);
        $this->assertSame('form_initialization', app(StoredOperation::class)->proposal($operation)->targets[0]->type);
        $this->assertSame(0, $operation->effects()->count());
        $this->assertFalse($operation->approval()->exists());
        $this->assertTrue($operation->executionGrant()->exists());
        $jobs = DB::table('jobs')->count();
        $this->capturedCall($token, 'forms.create', $input, $era, $calls)->assertOk()
            ->assertJsonPath('result.structuredContent.data.receipt.operation_id', $id)
            ->assertJsonPath('result.structuredContent.data.result', $created['result']);
        $this->capturedCall($token, 'operations.status', (object) ['operation_id' => $id], $era, $calls)->assertOk()
            ->assertJsonPath('result.structuredContent.data.state', 'succeeded');
        $result = $this->capturedCall($token, 'operations.result', (object) ['operation_id' => $id], $era, $calls)->assertOk()
            ->assertJsonPath('result.structuredContent.data.result', $created['result']);
        $this->textParity($result);
        foreach ([
            ['variant' => 'template'], ['properties' => []], ['expected_revision' => 0],
            ['workspace_id' => (string) $fixture['workspace']->id], ['title' => ''], ['title' => str_repeat('x', 256)],
        ] as $invalid) {
            $bad = (object) array_replace(get_object_vars($input), $invalid);
            $this->capturedCall($token, 'forms.create', $bad, $era, $calls)->assertOk()
                ->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'invalid_input');
        }
        $conflict = clone $input;
        $conflict->title = 'Changed request';
        $this->capturedCall($token, 'forms.create', $conflict, $era, $calls)->assertOk()
            ->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'idempotency_conflict');
        $current = $this->wholeWorkspaceConsent($fixture, replace: true);
        $recovered = $this->capturedCall($current['tokens']['access_token'], 'forms.create', $input, $era, $calls)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.result.form_id', $form->id)
            ->assertJsonPath('result.structuredContent.data.result.outcome', 'recovered')
            ->assertJsonPath('result.structuredContent.data.result.effect', 'not_reexecuted')
            ->json('result.structuredContent.data');
        $this->assertNotSame($id, $recovered['receipt']['operation_id']);
        $this->assertSame($jobs, DB::table('jobs')->count());
        $this->assertSame($beforeCount + 1, Form::where('workspace_id', $fixture['workspace']->id)->count());
        $this->assertSame(1, McpFormCreationClaim::where('user_id', $fixture['user']->id)->count());
        $this->capturedCall($current['tokens']['access_token'], 'operations.result', (object) ['operation_id' => $id], $era, $calls)
            ->assertOk()->assertJsonPath('result.isError', true)->assertJsonMissingPath('result.structuredContent.data.result');
        $this->capture($era, $tools, $pages, $calls, $rootEvidence);
    }

    #[DataProvider('sameOrNewConsent')]
    public function test_real_user_root_serializes_same_key_creations_without_retroactive_form_adoption(bool $differentConsent): void
    {
        $first = $this->creationFixture();
        $second = $differentConsent ? $this->wholeWorkspaceConsent($first, replace: false) : $first;
        $input = $this->creationInput($first);
        $before = Form::where('workspace_id', $first['workspace']->id)->count();
        $actions = [];
        foreach (['first' => $first, 'second' => $second] as $name => $fixture) {
            $actions[$name] = fn () => function () use ($fixture, $input): array {
                $response = $this->tool($fixture['tokens']['access_token'], 'forms.create', $input);

                return ['status' => $response->status(), 'body' => $response->json()];
            };
        }
        $results = FormParentRace::run(
            $first['form']->id,
            'first',
            $actions,
            fn () => User::whereKey($first['user']->id)->lockForUpdate()->firstOrFail(),
        );
        $this->assertSame(200, $results['first']['status'], json_encode($results, JSON_THROW_ON_ERROR));
        $this->assertFalse($results['first']['body']['result']['isError']);
        $winner = $results['first']['body']['result']['structuredContent']['data'];
        if ($differentConsent) {
            $this->assertSame('idempotency_conflict', $results['second']['body']['result']['structuredContent']['code']);
            $this->tool($second['tokens']['access_token'], 'forms.create', $input)->assertOk()
                ->assertJsonPath('result.structuredContent.data.result.form_id', $winner['result']['form_id'])
                ->assertJsonPath('result.structuredContent.data.result.outcome', 'recovered');
        } else {
            $this->assertFalse($results['second']['body']['result']['isError']);
            $this->assertSame($winner['receipt']['operation_id'], $results['second']['body']['result']['structuredContent']['data']['receipt']['operation_id']);
        }
        $this->assertSame($before + 1, Form::where('workspace_id', $first['workspace']->id)->count());
        $this->assertSame(1, McpFormCreationClaim::where('user_id', $first['user']->id)->count());
    }

    #[DataProvider('rootRollbacks')]
    public function test_real_postgres_savepoint_or_result_failure_rolls_back_the_native_create_and_all_admission_records(string $failure): void
    {
        $fixture = $this->creationFixture();
        $before = Form::where('workspace_id', $fixture['workspace']->id)->count();
        $jobs = DB::table('jobs')->count();
        $reached = false;
        Event::listen('eloquent.updated: '.McpOperation::class, function (McpOperation $operation) use ($failure, &$reached): void {
            if ($operation->operation_type !== 'forms.create' || $operation->state !== 'succeeded') {
                return;
            }
            $this->assertTrue(DB::connection()->getPdo()->inTransaction());
            if ($failure === 'savepoint') {
                $level = DB::transactionLevel();
                DB::beginTransaction();
                DB::rollBack();
                $this->assertSame($level, DB::transactionLevel());
                $this->assertTrue(McpFormCreationClaim::where('source_operation_id', $operation->id)->exists());
            } else {
                DB::table('mcp_form_creation_claims')->where('source_operation_id', $operation->id)
                    ->update(['result_hash' => str_repeat('0', 64)]);
            }
            $reached = true;
        });
        $this->tool($fixture['tokens']['access_token'], 'forms.create', $this->creationInput($fixture))->assertOk()
            ->assertJsonPath('result.isError', true)->assertJsonMissingPath('result.structuredContent.data.result');
        $this->assertTrue($reached);
        $this->assertSame($before, Form::where('workspace_id', $fixture['workspace']->id)->count());
        $this->assertSame(0, McpOperation::where('user_id', $fixture['user']->id)->count());
        $this->assertSame(0, McpFormCreationClaim::where('user_id', $fixture['user']->id)->count());
        $this->assertSame($jobs, DB::table('jobs')->count());
        $this->assertNull(app(NativeEntitlementRoots::class)->current());
    }

    public function test_pausing_admissions_preserves_authorized_creation_status_and_results(): void
    {
        $fixture = $this->creationFixture();
        $input = $this->creationInput($fixture);
        $created = $this->tool($fixture['tokens']['access_token'], 'forms.create', $input)->assertOk()
            ->assertJsonPath('result.isError', false)->json('result.structuredContent.data');
        config(['mcp.formy.operations.admission_enabled' => false]);
        [$tools] = $this->catalog($fixture['tokens']['access_token'], '2026-07-28');
        $this->assertNotContains($this->toolName('forms.create'), array_column($tools, 'name'));
        $this->assertContains($this->toolName('operations.result'), array_column($tools, 'name'));
        $this->tool($fixture['tokens']['access_token'], 'forms.create', $input)->assertBadRequest();
        $this->tool($fixture['tokens']['access_token'], 'operations.result', (object) [
            'operation_id' => $created['receipt']['operation_id'],
        ])->assertOk()->assertJsonPath('result.structuredContent.data.result', $created['result']);
    }

    public function test_real_creation_readiness_requires_the_unique_claim_index_without_erasing_retained_formats(): void
    {
        $fixture = $this->creationFixture();
        $this->assertTrue(app(FormCreateTool::class)->ready());
        Schema::table('mcp_form_creation_claims', fn ($table) => $table->dropUnique('mcp_form_creation_identity'));
        try {
            $this->assertFalse(app(FormCreateTool::class)->ready());
            [$tools] = $this->catalog($fixture['tokens']['access_token'], '2026-07-28');
            $this->assertNotContains($this->toolName('forms.create'), array_column($tools, 'name'));
            $record = collect($tools)->firstWhere('name', $this->toolName('operations.result'));
            $this->assertNotNull($record);
            $this->assertCount(10, $record->outputSchema->oneOf);
            $this->tool($fixture['tokens']['access_token'], 'forms.create', $this->creationInput($fixture))->assertBadRequest();
            $this->assertSame(0, McpFormCreationClaim::where('user_id', $fixture['user']->id)->count());
        } finally {
            Schema::table('mcp_form_creation_claims', fn ($table) => $table->unique(
                ['identity_scope', 'key_hash'],
                'mcp_form_creation_identity',
            ));
        }
        $this->assertTrue(app(FormCreateTool::class)->ready());
    }

    private function creationFixture(): array
    {
        $fixture = $this->fixture(grants: self::GRANTS);

        return $this->wholeWorkspaceConsent($fixture, replace: true);
    }

    private function wholeWorkspaceConsent(array $fixture, bool $replace): array
    {
        $context = McpOAuth::context($fixture['tokens']['access_token']);
        $ids = $context->identifiers();
        $grants = array_values(array_unique([
            ...self::GRANTS, ...McpExports::grants(),
            'forms.history.read', 'forms.delete', 'forms.publish', 'operations.cancel',
            'workspaces.read', 'integrations.read', 'submissions.aggregate',
        ]));
        $client = $fixture['client'];
        $verifier = Str::random(64);
        $state = Str::random(40);
        McpOAuth::resetAuth();
        $redirect = $this->get('/mcp/oauth/authorize?'.http_build_query([
            'client_id' => $client['client_id'], 'redirect_uri' => $client['redirect_uris'][0],
            'response_type' => 'code', 'scope' => 'mcp:use '.implode(' ', [...$grants, 'account.read', 'context.read']),
            'state' => $state, 'resource' => config('mcp.formy.resource_url'), 'code_challenge_method' => 'S256',
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        ]))->assertRedirect()->headers->get('Location');
        parse_str(parse_url($redirect, PHP_URL_QUERY), $query);
        parse_str(parse_url($redirect, PHP_URL_FRAGMENT), $fragment);
        $bound = $this->browser($fixture['browser'], '/mcp/consent-requests/'.$query['request_id'].'/bind', [
            'handoff' => $fragment['handoff'],
        ])->assertOk();
        $decision = $this->browser($fixture['browser'], '/mcp/consent-requests/'.$query['request_id'].'/decision', [
            'decision' => 'approve', 'decision_token' => $bound->json('decision_token'),
            ...($replace ? [
                'connection_id' => $ids['connection_id'], 'consent_version' => $ids['consent_version'],
            ] : []),
            'authority' => [
                'account_grants' => ['account.read', 'context.read'], 'workspaces' => [[
                    'workspace_id' => $fixture['workspace']->id, 'grants' => $grants, 'forms' => null,
                ]],
            ],
        ])->assertOk()->json();
        parse_str(parse_url($decision['redirect_url'], PHP_URL_QUERY), $callback);
        $this->assertSame($state, $callback['state']);
        $this->assertSame(config('mcp.authorization_server'), $callback['iss']);
        $tokens = $this->formPost('/mcp/oauth/token', [
            'grant_type' => 'authorization_code', 'client_id' => $client['client_id'],
            'redirect_uri' => $client['redirect_uris'][0], 'resource' => config('mcp.formy.resource_url'),
            'code' => $callback['code'], 'code_verifier' => $verifier,
        ])->assertOk()->json();
        $tokens['connection_id'] = $decision['connection_id'];

        return array_replace($fixture, ['tokens' => $tokens]);
    }

    private function creationInput(array $fixture): stdClass
    {
        return (object) [
            'operation' => 'forms.create', 'variant' => 'blank', 'workspace_id' => $fixture['workspace']->id,
            'title' => 'Real native blank creation', 'idempotency_key' => (string) Str::uuid(),
        ];
    }

    private function catalog(string $token, string $era): array
    {
        $this->assertSame(65536, config('mcp.formy.runtime.max_response_bytes'));
        $tools = $pages = [];
        $cursor = null;
        do {
            $response = $this->rpc($token, 'tools/list', $cursor === null ? [] : ['cursor' => $cursor], $era)->assertOk();
            $raw = $response->getContent();
            $this->assertLessThanOrEqual(65536, strlen($raw));
            $pages[] = $raw;
            array_push($tools, ...json_decode($raw, false, 128, JSON_THROW_ON_ERROR)->result->tools);
            $cursor = $response->json('result.nextCursor');
            $this->assertLessThan(32, count($pages));
        } while ($cursor !== null);
        $this->assertSame(count($tools), count(array_unique(array_column($tools, 'name'))));

        return [$tools, $pages];
    }

    private function capturedCall(string $token, string $operation, stdClass $input, string $era, array &$calls): TestResponse
    {
        $response = $this->tool($token, $operation, $input, $era);
        $calls[] = [
            'operation' => $operation, 'request_body' => app('request')->getContent(),
            'response_body' => $response->getContent(), 'http_status' => $response->status(),
        ];

        return $response;
    }

    private function textParity(TestResponse $response): void
    {
        $this->assertSame(
            json_encode($response->json('result.structuredContent'), JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE),
            $response->json('result.content.0.text'),
        );
    }

    private function capture(string $era, array $tools, array $pages, array $calls, array $rootEvidence): void
    {
        $directory = getenv('MCP_CREATION_WIRE_DIRECTORY');
        if ($directory === false || $directory === '') {
            return;
        }
        $this->assertTrue(is_dir($directory) && ! is_link($directory));
        $path = $directory.'/blank-create-'.$era.'.json';
        $stream = fopen($path, 'x');
        $this->assertIsResource($stream);
        try {
            $data = json_encode([
                'era' => $era, 'tools' => $tools, 'raw_pages' => $pages,
                'calls' => $calls, 'native_root' => $rootEvidence,
                'scope' => 'all_installed_whole_workspace_and_account',
            ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            $this->assertSame(strlen($data), fwrite($stream, $data));
        } finally {
            fclose($stream);
        }
    }

    public static function eras(): array
    {
        return [['2026-07-28'], ['2025-11-25'], ['2025-06-18']];
    }

    public static function sameOrNewConsent(): array
    {
        return [[false], [true]];
    }

    public static function rootRollbacks(): array
    {
        return [['savepoint'], ['result']];
    }
}
