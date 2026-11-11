<?php

namespace Tests\Postgres;

use App\Exceptions\Handler;
use App\Http\Middleware\Mcp\McpArtifactHttpBoundary;
use App\Logging\RedactMcpLogs;
use App\Models\Mcp\McpArtifact;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use App\Models\UserWorkspace;
use App\Service\Mcp\Artifacts\ArtifactState;
use App\Service\Mcp\Artifacts\EncryptedArtifactStore;
use App\Service\Mcp\Artifacts\McpArtifactAccess;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpGuard;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Auth\McpTokenService;
use App\Service\Mcp\Exports\ExportComponents;
use App\Service\Mcp\Exports\SubmissionExportAdapter;
use App\Service\Mcp\Http\McpArtifactRequest;
use App\Service\Mcp\Http\McpArtifactRoutes;
use App\Service\Mcp\Operations\EffectState;
use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use Illuminate\Contracts\Debug\ExceptionHandler;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Filesystem\Filesystem;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Http\Request;
use Illuminate\Queue\WorkerOptions;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use League\Flysystem\Filesystem as Flysystem;
use League\Flysystem\Local\LocalFilesystemAdapter;
use Monolog\Handler\TestHandler;
use Monolog\LogRecord;
use Nyholm\Psr7\ServerRequest;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Symfony\Component\HttpFoundation\Response;
use Tests\Helpers\McpExports;
use Tests\Helpers\McpExportTestDisk;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpOperationsPostgresTestCase;
use Tests\Helpers\McpXlsxOracle;

final class McpArtifactHttpTest extends McpOperationsPostgresTestCase
{
    protected bool $durable = true;

    private string $root;

    private ExportComponents $components;

    private EncryptedArtifactStore $store;

    private FilesystemAdapter $disk;

    private ?Request $lastRequest = null;

    protected function setUp(): void
    {
        parent::setUp();
        $this->root = dirname(getenv('APP_CONFIG_CACHE')).'/artifact-http-'.bin2hex(random_bytes(12));
        $this->assertTrue(mkdir($this->root, 0700));
        file_put_contents($this->root.'/.test-owner', hash('sha256', __FILE__));
        config([
            'app.debug' => false,
            'app.jwt_skip_ip_ua_validation' => false,
            'queue.default' => 'database',
            'queue.connections.database.connection' => 'pgsql',
            'queue.failed.database' => 'pgsql',
            'mcp.formy.oauth.registration_profiles.synthetic-web.max_clients' => 100,
            'mcp.formy.runtime.requests_per_ip_per_minute' => 1000,
            'mcp.formy.runtime.requests_per_user_per_minute' => 1000,
            'mcp.formy.runtime.requests_per_connection_per_minute' => 1000,
            'mcp.formy.transport.allowed_origins' => ['https://client.example.test'],
            'mcp.formy.artifacts.enabled' => true,
            'logging.channels.exceptions' => [
                'driver' => 'monolog',
                'handler' => TestHandler::class,
                'tap' => [RedactMcpLogs::class],
            ],
        ]);
        Log::forgetChannel('exceptions');
        app()->forgetInstance('queue');
        Queue::clearResolvedInstance('queue');
        $this->assertSame(Handler::class, app(ExceptionHandler::class)::class);
        $this->assertSame(McpGuard::class, auth('mcp')::class);
    }

    protected function tearDown(): void
    {
        try {
            if (isset($this->root) && is_dir($this->root)) {
                $this->assertSame(hash('sha256', __FILE__), file_get_contents($this->root.'/.test-owner'));
                $this->assertTrue((new Filesystem())->deleteDirectory($this->root));
            }
        } finally {
            parent::tearDown();
        }
    }

    #[DataProvider('formats')]
    public function test_actual_default_handler_oauth_approval_export_and_plain_local_file_pipeline(string $format, string $mime): void
    {
        [$fixture, $artifact, $operation] = $this->completeFixture($format);
        $this->assertSame(FilesystemAdapter::class, $this->disk::class);
        $this->assertSame(SubmissionExportAdapter::class, $this->components->adapter::class);
        $this->assertSame(1, $operation->execution_authority_version);
        $this->assertTrue($operation->executionGrant()->exists());
        $this->assertSame(EffectState::Succeeded, $operation->effects()->sole()->state);
        $this->assertSame(ArtifactState::Available, $artifact->state);
        $files = $this->disk->allFiles();
        $this->assertCount(1, $files);
        $this->assertSame('private', $this->disk->getVisibility($files[0]));
        $this->assertFalse(str_contains($this->disk->get($files[0]), 'PRIVATE_EXPORT_CANARY'));
        $before = $artifact->getRawOriginal();

        $response = $this->download($fixture['tokens']['access_token'], $artifact->id, ['HTTP_ACCEPT' => $mime]);

        $this->assertSame(200, $response->getStatusCode(), 'The real named artifact route must return the approved file.');
        $this->assertSecurityHeaders($response);
        $this->assertSame($mime.($format === 'xlsx' ? '' : '; charset=UTF-8'), $response->headers->get('Content-Type'));
        $this->assertSame((string) strlen($response->getContent()), $response->headers->get('Content-Length'));
        $this->assertSame($artifact->bytes, strlen($response->getContent()));
        $this->assertSame($artifact->content_hash, hash('sha256', $response->getContent()));
        $this->assertStringContainsString('attachment;', $response->headers->get('Content-Disposition'));
        $this->assertStringContainsString('formy-submissions-'.$artifact->id.'.'.$format, $response->headers->get('Content-Disposition'));
        $this->assertSame($before, $artifact->fresh()->getRawOriginal());
        $this->assertInstanceOf(McpArtifactRequest::class, $this->lastRequest->attributes->get(McpArtifactHttpBoundary::CAPTURE_ATTRIBUTE));
        $this->assertFalse($this->lastRequest->attributes->has(McpCredentialContext::REQUEST_ATTRIBUTE));
        $this->assertSame('application/json', $this->lastRequest->header('Accept'));
        if ($format === 'json') {
            $document = json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR);
            $this->assertSame('PRIVATE_EXPORT_CANARY', $document['rows'][0]['fields'][0]['value']['value']);
            $this->assertSame('999999999999999999.999999', $document['rows'][0]['fields'][1]['value']['value']);
        } elseif ($format === 'xlsx') {
            $table = McpXlsxOracle::read($response->getContent());
            $this->assertSame('PRIVATE_EXPORT_CANARY', json_decode($table['rows'][0][3], true, 32, JSON_THROW_ON_ERROR)['value']['value']);
            $this->assertSame('999999999999999999.999999', json_decode($table['rows'][0][4], true, 32, JSON_THROW_ON_ERROR)['value']['value']);
        } else {
            $this->assertStringContainsString('PRIVATE_EXPORT_CANARY', $response->getContent());
            $this->assertStringContainsString('999999999999999999.999999', $response->getContent());
        }
    }

    public static function formats(): array
    {
        return [
            ['json', 'application/json'], ['csv', 'text/csv'],
            ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
        ];
    }

    public function test_head_and_all_other_methods_fail_before_artifact_access(): void
    {
        [$fixture, $artifact] = $this->completeFixture();
        foreach (['HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as $method) {
            $response = $this->download($fixture['tokens']['access_token'], $artifact->id, method: $method);
            $this->assertSame(405, $response->getStatusCode(), $method.' must not become a download.');
            $this->assertSame('GET', $response->headers->get('Allow'));
            $this->assertSecurityHeaders($response);
            $this->assertFalse($response->headers->has('Content-Disposition'));
            $this->assertFalse(str_contains($response->getContent(), 'PRIVATE_EXPORT_CANARY'));
            if ($method === 'HEAD') {
                $this->assertSame('', $response->getContent());
                $this->assertNotSame((string) $artifact->bytes, $response->headers->get('Content-Length'));
            }
        }
    }

    public function test_request_shape_limits_range_and_conditions_cannot_bypass_the_real_pipeline(): void
    {
        [$fixture, $artifact] = $this->completeFixture();
        $cases = [
            [['CONTENT_LENGTH' => '1'], 'x', '', 413],
            [['CONTENT_LENGTH' => '0'], 'x', '', 413],
            [[], 'x', '', 413],
            [['CONTENT_LENGTH' => '00'], '', '', 400],
            [['CONTENT_LENGTH' => '0, 0'], '', '', 400],
            [['HTTP_TRANSFER_ENCODING' => 'chunked'], '', '', 400],
            [['CONTENT_LENGTH' => '0', 'HTTP_TRANSFER_ENCODING' => 'chunked'], '', '', 400],
            [['HTTP_CONTENT_ENCODING' => 'gzip'], '', '', 415],
            [['HTTP_X_HTTP_METHOD_OVERRIDE' => 'GET'], '', '', 400],
            [[], '', '?access_token=synthetic-private-value', 400],
            [[], '', '?', 400],
            [['HTTP_RANGE' => 'bytes=0-10'], '', '', 400],
            [['HTTP_ACCEPT' => 'application/json;q=2'], '', '', 400],
            [['HTTP_ACCEPT' => str_repeat(' ', 1024).'*/*'], '', '', 431],
            [['HTTP_X_OVERSIZE' => str_repeat('x', 4097)], '', '', 431],
            [['HTTP_ACCEPT' => 'image/png'], '', '', 406],
            [['HTTP_ACCEPT' => 'application/json;q=0, */*;q=1'], '', '', 406],
        ];
        foreach (['IF_RANGE', 'IF_MATCH', 'IF_NONE_MATCH', 'IF_MODIFIED_SINCE', 'IF_UNMODIFIED_SINCE'] as $header) {
            $cases[] = [['HTTP_'.$header => '*'], '', '', 400];
        }
        foreach ($cases as $index => [$headers, $body, $suffix, $status]) {
            $response = $this->download($fixture['tokens']['access_token'], $artifact->id, $headers, body: $body, suffix: $suffix);
            $this->assertSame($status, $response->getStatusCode(), 'Artifact request case '.$index.' has the wrong fixed status.');
            $this->assertSecurityHeaders($response);
            $this->assertFalse($response->headers->has('Content-Disposition'));
            $this->assertFalse(str_contains($response->getContent(), 'PRIVATE_EXPORT_CANARY'));
            $this->assertFalse(str_contains($response->getContent(), 'synthetic-private-value'));
        }
    }

    public function test_original_accept_specificity_and_charset_survive_global_json_rewriting(): void
    {
        [$fixture, $artifact] = $this->completeFixture('csv');
        foreach ([
            ['text/*', 200],
            ['TEXT/CSV;CHARSET="UTF-8";q=0.5', 200],
            ['text/csv;q=0, */*;q=1', 406],
            ['text/csv;charset=iso-8859-1', 406],
            ['application/json', 406],
        ] as [$accept, $status]) {
            $response = $this->download($fixture['tokens']['access_token'], $artifact->id, ['HTTP_ACCEPT' => $accept]);
            $this->assertSame($status, $response->getStatusCode());
            $this->assertSecurityHeaders($response);
        }
    }

    public function test_binary_xlsx_negotiates_only_its_exact_charset_free_representation(): void
    {
        [$fixture, $artifact] = $this->completeFixture('xlsx');
        $mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        foreach ([
            [$mime, 200], ['application/*', 200], [$mime.';q=0, */*;q=1', 406],
            [$mime.';charset=UTF-8', 406], ['application/zip', 406],
            ['text/csv', 406], ['application/json', 406],
        ] as [$accept, $status]) {
            $response = $this->download($fixture['tokens']['access_token'], $artifact->id, ['HTTP_ACCEPT' => $accept]);
            $this->assertSame($status, $response->getStatusCode());
            $this->assertSecurityHeaders($response);
            if ($status === 200) {
                $this->assertSame($mime, $response->headers->get('Content-Type'));
                $this->assertSame($artifact->content_hash, hash('sha256', $response->getContent()));
            } else {
                $this->assertFalse($response->headers->has('Content-Disposition'));
                $this->assertStringNotContainsString('PRIVATE_EXPORT_CANARY', $response->getContent());
            }
        }
    }

    public function test_browser_jwt_real_pat_cookie_and_absent_credentials_never_authorize_an_artifact(): void
    {
        [$fixture, $artifact] = $this->completeFixture();
        $pat = $fixture['user']->createToken('Synthetic artifact negative PAT', ['*'])->plainTextToken;
        foreach ([$fixture['browser'], $pat, ''] as $token) {
            $response = $this->download($token, $artifact->id, ['HTTP_USER_AGENT' => 'ArtifactDifferentBrowser/1.0']);
            $this->assertAuthFailure($response);
        }
        $response = $this->download('', $artifact->id, cookies: ['token' => $fixture['browser']]);
        $this->assertAuthFailure($response);
    }

    public function test_missing_foreign_and_another_original_connection_are_identically_concealed(): void
    {
        [$fixture, $artifact] = $this->completeFixture();
        $sameUserOther = McpExports::tokens($fixture['user'], $fixture['workspace'], $fixture['form'], $fixture['browser'], McpExports::grants(), ['name', 'amount']);
        $foreign = McpExports::fixture();
        $missing = $this->download($fixture['tokens']['access_token'], (string) Str::uuid());
        $this->assertConcealed($missing);
        foreach ([$sameUserOther['tokens']['access_token'], $foreign['tokens']['access_token']] as $token) {
            $response = $this->download($token, $artifact->id);
            $this->assertConcealed($response);
            $this->assertSame($missing->getContent(), $response->getContent());
        }
    }

    #[DataProvider('unavailableStates')]
    public function test_expired_invalidated_incomplete_or_pruned_artifacts_are_not_downloaded(string $state): void
    {
        [$fixture, $artifact, $operation] = $this->completeFixture();
        match ($state) {
            'expired' => McpArtifact::whereKey($artifact->id)->update(['expires_at' => now()->subSecond()]),
            'invalidated' => McpArtifact::whereKey($artifact->id)->update(['invalidated_at' => now()]),
            'effect' => McpOutboxEffect::whereKey($artifact->effect_id)->update(['state' => EffectState::Pending->value]),
            'operation' => McpOperation::whereKey($operation->id)->update(['state' => 'queued']),
            'pruned' => McpOperation::whereKey($operation->id)->update(['payload_pruned_at' => now()]),
        };

        $this->assertConcealed($this->download($fixture['tokens']['access_token'], $artifact->id));
    }

    public static function unavailableStates(): array
    {
        return [['expired'], ['invalidated'], ['effect'], ['operation'], ['pruned']];
    }

    #[DataProvider('storageFailures')]
    public function test_missing_and_corrupted_actual_private_storage_never_disclose_a_path_or_file(string $failure): void
    {
        [$fixture, $artifact] = $this->completeFixture();
        $key = $this->disk->allFiles()[0];
        $sink = $this->exceptionSink();
        $sink->clear();
        if ($failure === 'missing') {
            $this->assertTrue($this->disk->delete($key));
        } else {
            $this->assertTrue($this->disk->put($key, 'PRIVATE_CORRUPT_FILE_CANARY', ['visibility' => 'private']));
        }

        $response = $this->download($fixture['tokens']['access_token'], $artifact->id);
        $this->assertConcealed($response);
        $events = array_map(fn (LogRecord $record) => $record->toArray(), $sink->getRecords());
        if ($failure === 'missing') {
            $this->assertNotEmpty($events, 'Recognized storage failure must still be privately reported.');
        }
        $this->assertPrivateValuesAbsent($response, $events, [$this->root, $key, $fixture['tokens']['access_token'], 'PRIVATE_CORRUPT_FILE_CANARY']);
    }

    public static function storageFailures(): array
    {
        return [['missing'], ['corrupt']];
    }

    public function test_revocation_requires_a_real_canonical_oauth_challenge_not_a_concealed_file_error(): void
    {
        [$fixture, $artifact] = $this->completeFixture();
        app(McpRevocationService::class)->accessToken($fixture['context']->tokenId);

        $this->assertAuthFailure($this->download($fixture['tokens']['access_token'], $artifact->id));
    }

    public function test_late_real_revocation_during_actual_file_read_preserves_revalidation401(): void
    {
        [$fixture, $artifact] = $this->completeFixture(instrumentRead: true);
        $this->assertInstanceOf(McpExportTestDisk::class, $this->disk);
        $this->disk->beforeRead = function () use ($fixture): void {
            $this->disk->beforeRead = null;
            app(McpRevocationService::class)->accessToken($fixture['context']->tokenId);
        };

        $response = $this->download($fixture['tokens']['access_token'], $artifact->id);
        $this->assertAuthFailure($response);
        $this->assertGreaterThan(0, $this->disk->reads);
        $this->assertCount(1, $this->disk->allFiles());
    }

    public function test_current_native_membership_loss_does_not_keep_a_previous_download_authorized(): void
    {
        [$fixture, $artifact] = $this->completeFixture();
        $this->assertSame(200, $this->download($fixture['tokens']['access_token'], $artifact->id)->getStatusCode());
        UserWorkspace::where('user_id', $fixture['user']->id)->where('workspace_id', $fixture['workspace']->id)->delete();

        $this->assertAuthFailure($this->download($fixture['tokens']['access_token'], $artifact->id));
    }

    public function test_genuinely_refreshed_narrow_token_is_valid_but_cannot_reuse_original_export_authority(): void
    {
        [$fixture, $artifact] = $this->completeFixture();
        $issued = app(McpTokenService::class)->exchange((new ServerRequest('POST', '/mcp/oauth/token'))->withParsedBody([
            'grant_type' => 'refresh_token',
            'client_id' => $fixture['client']['client_id'],
            'resource' => config('mcp.formy.resource_url'),
            'refresh_token' => $fixture['tokens']['refresh_token'],
            'scope' => 'mcp:use operations.read',
        ]));
        $tokens = json_decode((string) $issued->getBody(), true, 32, JSON_THROW_ON_ERROR);
        $context = McpOAuth::context($tokens['access_token']);
        $this->assertSame($fixture['context']->identifiers()['connection_id'], $context->identifiers()['connection_id']);
        $this->assertContains('operations.read', $context->tokenScopes);
        $this->assertNotContains('artifacts.read', $context->tokenScopes);
        try {
            app(McpArtifactAccess::class)->download($context, $artifact->id);
            $this->fail('The real source-bound export authorization must reject the narrowed token.');
        } catch (ContractViolation $failure) {
            $this->assertSame(ErrorCode::Forbidden, $failure->errorCode);
        }

        $this->assertConcealed($this->download($tokens['access_token'], $artifact->id));
    }

    public function test_changed_native_source_after_export_does_not_make_the_old_file_current(): void
    {
        [$fixture, $artifact] = $this->completeFixture();
        DB::table('form_submissions')->where('id', $fixture['row_id'])->update([
            'data' => '{"name":"PRIVATE_CHANGED_SOURCE","amount":1}',
        ]);

        $this->assertConcealed($this->download($fixture['tokens']['access_token'], $artifact->id));
    }

    public function test_missing_actual_export_readiness_remains503(): void
    {
        [$fixture, $artifact] = $this->completeFixture();
        app()->forgetInstance(ExportComponents::class);

        $response = $this->download($fixture['tokens']['access_token'], $artifact->id);
        $this->assertSame(503, $response->getStatusCode());
        $this->assertSecurityHeaders($response);
        $this->assertSame('not_configured', json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR)['error']);
    }

    #[DataProvider('rateScopes')]
    public function test_actual_registered_ip_user_and_connection_limiters_produce429(string $scope): void
    {
        [$fixture, $artifact] = $this->completeFixture();
        config(['mcp.formy.runtime.requests_per_'.$scope.'_per_minute' => 1]);
        $this->assertSame(200, $this->download($fixture['tokens']['access_token'], $artifact->id)->getStatusCode());
        $this->assertTrue($this->disk->delete($this->disk->allFiles()[0]));

        $response = $this->download($fixture['tokens']['access_token'], $artifact->id);
        $this->assertSame(429, $response->getStatusCode());
        $this->assertSecurityHeaders($response);
        $this->assertTrue(ctype_digit($response->headers->get('Retry-After', '')));
        $this->assertFalse($response->headers->has('Content-Disposition'));
    }

    public static function rateScopes(): array
    {
        return [['ip'], ['user'], ['connection']];
    }

    public function test_origin_denial_is403_and_permitted_origin_does_not_enable_browser_cors(): void
    {
        [$fixture, $artifact] = $this->completeFixture();
        foreach ([['https://untrusted.example', 403], ['null', 403], ['https://client.example.test', 200]] as [$origin, $status]) {
            $response = $this->download($fixture['tokens']['access_token'], $artifact->id, ['HTTP_ORIGIN' => $origin]);
            $this->assertSame($status, $response->getStatusCode());
            $this->assertSecurityHeaders($response);
            $this->assertFalse($response->headers->has('Access-Control-Allow-Origin'));
        }
    }

    public function test_disabled_and_unmatched_reserved_paths_keep_the_real_private_global_response_boundary(): void
    {
        [$fixture, $artifact] = $this->completeFixture();
        foreach (['not-a-uuid', strtoupper('abcdefab-abcd-4abc-8abc-abcdefabcdef'), $artifact->id.'/extra'] as $id) {
            $response = $this->download($fixture['tokens']['access_token'], $id);
            $this->assertSame(404, $response->getStatusCode());
            $this->assertSecurityHeaders($response);
            $this->assertFalse($response->headers->has('Content-Disposition'));
        }
        config(['mcp.formy.artifacts.enabled' => false]);
        $response = $this->download($fixture['tokens']['access_token'], $artifact->id);
        $this->assertSame(404, $response->getStatusCode());
        $this->assertSecurityHeaders($response);
        $this->assertFalse($response->headers->has('Content-Disposition'));
    }

    public function test_unexpected_download_failure_is_reported_privately_by_the_actual_default_handler(): void
    {
        [$fixture, $artifact] = $this->completeFixture();
        $sink = $this->exceptionSink();
        $sink->clear();
        $armed = true;
        DB::connection()->beforeExecuting(function (string $query) use (&$armed, $fixture): void {
            if ($armed && str_contains($query, 'from "mcp_artifacts"')) {
                $armed = false;
                throw new RuntimeException('PRIVATE_ARTIFACT_EXCEPTION '.$this->root.' '.$fixture['tokens']['access_token']);
            }
        });

        $response = $this->download($fixture['tokens']['access_token'], $artifact->id);
        $this->assertFalse($armed, 'The fault must come from the actual authorized artifact query.');
        $this->assertSame(500, $response->getStatusCode());
        $this->assertSecurityHeaders($response);
        $events = array_map(fn (LogRecord $record) => $record->toArray(), $sink->getRecords());
        $this->assertNotEmpty($events, 'The real Handler must report unexpected failures, not silently discard them.');
        $this->assertPrivateValuesAbsent($response, $events, ['PRIVATE_ARTIFACT_EXCEPTION', $this->root, $fixture['tokens']['access_token']]);
    }

    private function completeFixture(string $format = 'json', bool $instrumentRead = false): array
    {
        if (! isset($this->components)) {
            $local = new LocalFilesystemAdapter($this->root.'/objects');
            $configuration = ['root' => $this->root.'/objects', 'visibility' => 'private', 'serve' => false, 'url' => null, 'throw' => true];
            $disk = $instrumentRead
                ? new McpExportTestDisk(new Flysystem($local), $local, $configuration)
                : new FilesystemAdapter(new Flysystem($local), $local, $configuration);
            [$this->components, $this->store, $this->disk] = McpExports::configure($this->root, registerRoute: false, disk: $disk);
            $this->assertTrue($this->store->qualified());
            $this->assertTrue($this->components->tool->ready(), 'The real native export stack must be ready.');
            McpArtifactRoutes::register(app());
            $this->assertTrue(Route::has(McpArtifactRoutes::NAME));
        }
        $fixture = McpExports::fixture();
        $input = McpExports::input($fixture, ['format' => $format]);
        $started = app(OperationLedger::class)->startDurable($fixture['context'], 'submissions.export', $input, $input->idempotency_key);
        $operation = McpOperation::findOrFail($started->receipt->operation_id);
        $this->assertSame('awaiting_approval', $operation->state);
        $this->assertFalse($operation->executionGrant()->exists());
        $decision = $this->decisionBody($fixture, $started);
        $approval = $this->browser($fixture['browser'], '/mcp/approvals/'.$decision['approval_id'].'/decision', $decision['body']);
        $this->assertSame(200, $approval['status'], 'Real first-party approval must precede artifact execution.');
        $this->assertTrue($operation->fresh()->executionGrant()->exists());
        app('queue.worker')->runNextJob('database', 'mcp-effects', new WorkerOptions(sleep: 0, maxTries: 1));
        $this->assertSame(0, DB::transactionLevel());
        $this->assertSame('succeeded', $operation->fresh()->state, 'The actual native export effect must complete.');
        $artifact = McpArtifact::where('operation_id', $operation->id)->sole();

        return [$fixture, $artifact, $operation->fresh()];
    }

    private function download(
        string $token,
        string $artifactId,
        array $headers = [],
        string $method = 'GET',
        string $body = '',
        string $suffix = '',
        array $cookies = [],
    ): Response {
        McpOAuth::resetAuth();
        $path = '/mcp/artifacts/'.$artifactId.'/content'.$suffix;
        $request = Request::create($path, $method, cookies: $cookies, server: [
            'HTTP_ACCEPT' => '*/*',
            'HTTP_AUTHORIZATION' => $token === '' ? '' : 'Bearer '.$token,
            ...$headers,
        ], content: $body);
        $request->server->set('REQUEST_URI', $path);
        $this->lastRequest = $request;
        $kernel = app(Kernel::class);
        $response = $kernel->handle($request);
        $kernel->terminate($request, $response);

        return $response;
    }

    private function assertSecurityHeaders(Response $response): void
    {
        foreach (['private', 'no-store', 'max-age=0'] as $directive) {
            $this->assertStringContainsString($directive, $response->headers->get('Cache-Control', ''));
        }
        $this->assertSame('no-cache', $response->headers->get('Pragma'));
        $this->assertSame('0', $response->headers->get('Expires'));
        $this->assertSame('nosniff', $response->headers->get('X-Content-Type-Options'));
        $this->assertSame("sandbox; default-src 'none'", $response->headers->get('Content-Security-Policy'));
        $this->assertSame('none', $response->headers->get('Accept-Ranges'));
        foreach (['ETag', 'Last-Modified', 'Content-Range', 'Location', 'X-Sendfile', 'X-Accel-Redirect', 'Access-Control-Allow-Credentials'] as $header) {
            $this->assertFalse($response->headers->has($header), 'Private artifact response contains a prohibited header.');
        }
    }

    private function assertAuthFailure(Response $response): void
    {
        $this->assertSame(401, $response->getStatusCode());
        $this->assertSecurityHeaders($response);
        $body = json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR);
        $this->assertSame('invalid_token', $body['error']);
        $this->assertStringContainsString('resource_metadata="https://formy-mcp.example.test/.well-known/oauth-protected-resource/mcp"', $response->headers->get('WWW-Authenticate', ''));
        $this->assertFalse($response->headers->has('Content-Disposition'));
        $this->assertFalse(str_contains($response->getContent(), 'PRIVATE_EXPORT_CANARY'));
    }

    private function assertConcealed(Response $response): void
    {
        $this->assertSame(404, $response->getStatusCode());
        $this->assertSecurityHeaders($response);
        $this->assertSame(['error' => 'not_found', 'error_description' => 'Not found.'], json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR));
        $this->assertFalse($response->headers->has('Content-Disposition'));
    }

    private function assertPrivateValuesAbsent(Response $response, array $events, array $private): void
    {
        $encoded = json_encode($events, JSON_THROW_ON_ERROR);
        foreach ($private as $value) {
            $this->assertFalse(str_contains($response->getContent(), $value), 'A private diagnostic value reached the response.');
            $this->assertFalse(str_contains($encoded, $value), 'A private diagnostic value reached the logger.');
        }
    }

    private function exceptionSink(): TestHandler
    {
        $sink = Log::channel('exceptions')->getLogger()->getHandlers()[0];
        $this->assertInstanceOf(TestHandler::class, $sink);

        return $sink;
    }
}
