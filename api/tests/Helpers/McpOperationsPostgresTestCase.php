<?php

namespace Tests\Helpers;

use App\Models\Forms\Form;
use App\Models\Mcp\McpOperation;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Mcp\Auth\McpAuthorizationService;
use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpTokenService;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Bootstrap\HandleExceptions;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Nyholm\Psr7\ServerRequest;
use PDO;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Process\InputStream;
use Symfony\Component\Process\Process;

abstract class McpOperationsPostgresTestCase extends TestCase
{
    protected Application $app;

    protected array $workers = [];

    protected bool $durable = false;

    protected bool $nativeEvents = false;

    protected function setUp(): void
    {
        parent::setUp();
        if (! getenv('MCP_TEST_PG_DATABASE')) {
            $this->markTestSkipped('Run the owned PostgreSQL launcher with the operations or authority suite.');
        }
        $this->app = McpPostgresHarness::boot();
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame('pgsql', DB::connection()->getPdo()->getAttribute(PDO::ATTR_DRIVER_NAME));
        $this->assertSame(getenv('MCP_TEST_PG_DATABASE'), DB::selectOne('SELECT current_database() AS name')->name);
        McpOperations::configure(durable: $this->durable);
        if ($this->nativeEvents) {
            McpOperations::nativeModelEvents();
        }
        if (! Schema::hasTable('mcp_test_targets')) {
            McpOperations::schema();
        }
    }

    protected function tearDown(): void
    {
        try {
            foreach ($this->workers as $worker) {
                $worker['input']->close();
                if ($worker['process']->isRunning()) {
                    $worker['process']->stop(0.2);
                }
            }
            if (isset($this->app)) {
                while (DB::transactionLevel() > 0) {
                    DB::rollBack();
                }
                DB::disconnect();
                $this->app->flush();
                HandleExceptions::flushState($this);
            }
        } finally {
            parent::tearDown();
        }
    }

    protected function fixture(): array
    {
        $user = User::factory()->create(['password' => Hash::make('Abcd@1234')]);
        $workspace = Workspace::create(['name' => 'Synthetic operation workspace']);
        $user->workspaces()->attach($workspace, ['role' => 'admin']);
        $form = Form::factory()->forWorkspace($workspace)->createdBy($user)->create([
            'slug' => 'mcp-'.Str::uuid(), 'title' => 'Synthetic operation form',
            'description' => null, 'properties' => [], 'visibility' => 'draft',
        ]);
        McpOperations::target($form);
        $client = McpOAuth::client();
        $grants = McpOperations::grants();
        $verifier = Str::random(64);
        $params = [
            'client_id' => $client['client_id'], 'redirect_uri' => $client['redirect_uris'][0],
            'response_type' => 'code', 'scope' => 'mcp:use '.implode(' ', $grants),
            'state' => Str::random(40), 'resource' => config('mcp.formy.resource_url'),
            'code_challenge_method' => 'S256',
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        ];
        $service = app(McpAuthorizationService::class);
        $url = $service->begin((new ServerRequest('GET', '/mcp/oauth/authorize'))->withQueryParams($params));
        parse_str(parse_url($url, PHP_URL_QUERY), $query);
        parse_str(parse_url($url, PHP_URL_FRAGMENT), $fragment);
        McpOAuth::resetAuth();
        $browser = auth('api')->login($user);
        $browserHash = hash('sha256', $browser);
        $bound = $service->bind($user, $query['request_id'], $fragment['handoff'], $browserHash);
        $decision = $service->decide($user, $query['request_id'], $browserHash, [
            'decision' => 'approve', 'decision_token' => $bound['decision_token'],
            'authority' => ['account_grants' => [], 'workspaces' => [[
                'workspace_id' => $workspace->id, 'grants' => $grants, 'forms' => null,
            ]]],
        ]);
        parse_str(parse_url($decision['redirect_url'], PHP_URL_QUERY), $redirect);
        $tokens = json_decode((string) app(McpTokenService::class)->exchange(
            (new ServerRequest('POST', '/mcp/oauth/token'))->withParsedBody([
                'grant_type' => 'authorization_code', 'client_id' => $client['client_id'],
                'redirect_uri' => $client['redirect_uris'][0], 'resource' => config('mcp.formy.resource_url'),
                'code' => $redirect['code'], 'code_verifier' => $verifier,
            ])
        )->getBody(), true, 32, JSON_THROW_ON_ERROR);

        return [
            'user' => $user, 'browser' => $browser, 'form' => $form, 'workspace' => $workspace,
            'client' => $client, 'tokens' => $tokens, 'context' => McpOAuth::context($tokens['access_token']),
        ];
    }

    protected function startBody(array $fixture): array
    {
        return [
            'reference' => get_object_vars(McpCredentialReference::fromContext($fixture['context'])),
            'arguments' => ['form_id' => $fixture['form']->id, 'value' => 'synthetic-private-value'],
            'key' => 'operation-key-0001',
        ];
    }

    protected function assertCommitTimeStaleFencesContender(): void
    {
        $fixture = $this->fixture();
        $started = $this->durable ? McpOperations::startDurable($fixture) : McpOperations::start($fixture);
        $decision = $this->decisionBody($fixture, $started);
        $stale = $this->startWorkers([['decision_stale', $decision]])[0];
        $this->assertHolding($stale);
        $contenders = $this->startWorkers([['decision', $decision]]);
        $this->assertBlocked($contenders);
        $this->releaseWorker($stale);
        $failure = $this->results([$stale])[0]['result'];
        $contender = $this->results($contenders)[0]['result'];
        $this->assertSame(409, $failure['status']);
        $this->assertSame('stale_proposal', $failure['body']['error']);
        $this->assertSame(409, $contender['status']);
        $this->assertSame('approval_consumed', $contender['body']['error']);
        $operation = McpOperations::operation($started);
        $this->assertSame('stale', $operation->state);
        $this->assertNull($operation->committed_at);
        $this->assertSame(\App\Service\Mcp\Approvals\ApprovalState::Stale, $operation->approval->state);
        $this->assertSame(1, $operation->approval->decision_attempts);
        $this->assertNull($operation->approval->consumed_at);
        $this->assertNull($operation->approval->decision_hash);
        $this->assertNull($operation->approval->handoff_ciphertext);
        $this->assertSame(0, $operation->executionGrant()->count());
        $this->assertSame(0, $operation->effects()->count());
        $this->assertSame(0, DB::table('mcp_test_commits')->where('operation_id', $operation->id)->count());
    }

    protected function decisionBody(array $fixture, \stdClass $started): array
    {
        parse_str(parse_url($started->approval->url, PHP_URL_FRAGMENT), $fragment);
        $response = $this->browser($fixture['browser'], '/mcp/approvals/'.$started->approval->approval_id.'/bind', ['handoff' => $fragment['handoff']]);
        $this->assertSame(200, $response['status']);

        return [
            'approval_id' => $started->approval->approval_id, 'browser' => $fixture['browser'],
            'body' => ['decision' => 'approve', 'decision_token' => $response['body']['decision_token'], 'password' => 'Abcd@1234'],
        ];
    }

    protected function approved(array $fixture): McpOperation
    {
        $started = $this->durable ? McpOperations::startDurable($fixture) : McpOperations::start($fixture);
        $decision = $this->decisionBody($fixture, $started);
        $response = $this->browser($fixture['browser'], '/mcp/approvals/'.$decision['approval_id'].'/decision', $decision['body']);
        $this->assertSame(200, $response['status']);

        return McpOperations::operation($started);
    }

    protected function browser(string $token, string $path, array $body): array
    {
        McpOAuth::resetAuth();
        $request = Request::create($path, 'POST', [], [], [], [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
            'HTTP_ORIGIN' => 'https://formy.example.test', 'HTTP_AUTHORIZATION' => 'Bearer '.$token,
        ], json_encode($body, JSON_THROW_ON_ERROR));
        $kernel = app(Kernel::class);
        $response = $kernel->handle($request);
        $kernel->terminate($request, $response);

        return ['status' => $response->getStatusCode(), 'body' => json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR)];
    }

    protected function startWorkers(array $actions): array
    {
        $workers = [];
        foreach ($actions as [$action, $payload]) {
            $input = new InputStream();
            $process = new Process([PHP_BINARY, '-d', 'memory_limit=-1', $this->workerScript()], base_path(), timeout: 25);
            $process->setInput($input);
            $input->write(json_encode([
                'action' => $action, 'payload' => $payload,
                'config' => [
                    'mcp' => config('mcp'), 'mcp-operations' => config('mcp-operations'),
                    'mcp_test.durable' => $this->durable,
                    'mcp_test.native_events' => $this->nativeEvents,
                    'audit' => config('audit'),
                    'mcp_test.fail_commit' => (bool) config('mcp_test.fail_commit', false),
                    ...$this->additionalWorkerConfiguration(),
                ],
            ], JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION)."\n");
            $process->start();
            $index = count($this->workers);
            $this->workers[$index] = ['process' => $process, 'input' => $input];
            $this->assertTrue(McpWorkerOutput::waitFor($process, McpWorkerOutput::READY), 'Operation worker did not reach its database barrier: '.$process->getErrorOutput());
            preg_match(McpWorkerOutput::READY, $process->getOutput(), $matches);
            $this->workers[$index]['pid'] = (int) $matches[1];
            $workers[] = $index;
        }
        foreach ($workers as $index) {
            $this->workers[$index]['input']->write("GO\n");
            $this->workers[$index]['process']->isRunning();
        }

        return $workers;
    }

    protected function workerScript(): string
    {
        return 'tests/Postgres/mcp-operations-worker.php';
    }

    protected function additionalWorkerConfiguration(): array
    {
        return [];
    }

    protected function assertHolding(int $index): void
    {
        $process = $this->workers[$index]['process'];
        $this->assertTrue(McpWorkerOutput::waitFor($process, McpWorkerOutput::HELD), 'Worker did not reach the owned transaction barrier.');
    }

    protected function releaseWorker(int $index): void
    {
        $this->workers[$index]['input']->write("CONTINUE\n");
        $this->workers[$index]['input']->close();
        $this->workers[$index]['process']->isRunning();
    }

    protected function assertBlocked(array $workers): void
    {
        $pids = array_map(fn ($index) => $this->workers[$index]['pid'], $workers);
        $deadline = microtime(true) + 5;
        do {
            foreach ($workers as $index) {
                $this->workers[$index]['process']->isRunning();
            }
            DB::select('SELECT pg_stat_clear_snapshot()');
            $count = DB::table('pg_stat_activity')->where('datname', getenv('MCP_TEST_PG_DATABASE'))
                ->whereIn('pid', $pids)->where('wait_event_type', 'Lock')
                ->whereRaw('cardinality(pg_blocking_pids(pid)) > 0')->count();
            if ($count === count($workers)) {
                break;
            }
            usleep(20000);
        } while (microtime(true) < $deadline);
        $this->assertSame(count($workers), $count, 'Separate PostgreSQL processes must demonstrably block on the database lock.');
    }

    protected function results(array $workers): array
    {
        return array_map(function ($index): array {
            $process = $this->workers[$index]['process'];
            $process->wait();
            $this->assertSame(0, $process->getExitCode(), $process->getErrorOutput());
            $lines = explode("\n", trim($process->getOutput()));

            return json_decode($lines[array_key_last($lines)], true, 32, JSON_THROW_ON_ERROR);
        }, $workers);
    }
}
