<?php

namespace Tests\Helpers;

use App\Jobs\Forms\CheckFormSafety;
use App\Listeners\Email\AnnounceFormLifecycle;
use App\Listeners\Email\AnnounceUserRegistered;
use App\Mcp\Tools\LedgerOperationTool;
use App\Mcp\Tools\OperationRecordTool;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Mcp\McpOAuthPolicyState;
use App\Models\Mcp\McpOperation;
use App\Models\User;
use App\Models\Workspace;
use App\Providers\McpServiceProvider;
use App\Service\Forms\RepeaterSnapshot;
use App\Service\Mcp\Artifacts\McpArtifactConfiguration;
use App\Service\Mcp\Auth\McpOAuthPolicy;
use App\Service\Mcp\Clients\McpClientBootstrap;
use App\Service\Mcp\Clients\McpClientConfiguration;
use App\Service\Mcp\Clients\McpClientProfiles;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Operations\EffectState;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Runtime\McpOperationConfiguration;
use App\Service\Mcp\Runtime\McpOperationInstallation;
use App\Service\Mcp\Runtime\McpRuntimeLimits;
use App\Service\Mcp\Schemas\JobState;
use App\Service\Mcp\Schemas\Scalars;
use Illuminate\Contracts\Config\Repository;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Foundation\Application;
use Illuminate\Http\Request;
use Illuminate\Queue\DatabaseQueue;
use Illuminate\Queue\Events\JobProcessed;
use Illuminate\Queue\WorkerOptions;
use Illuminate\Support\Str;
use stdClass;
use Symfony\Component\Console\Output\NullOutput;
use Throwable;

final class McpNativeIngress
{
    public const ACTIONS = ['database', 'migrate', 'seed', 'initialize-empty', 'seed-export-rows', 'describe-runtime', 'worker-once'];

    public const FRAMING_FILE = 'native-upstream-framing.json';

    public const FRAMING_FILE_BYTES = 2048;

    private const FRAMING_BODY_HASH = '3dae99669e0d074746df8bc1210bea63a7a919c9e90a9541c6c63158ac9e4b07';

    public static function failureDiagnostic(Throwable $exception): array
    {
        $root = realpath(__DIR__.'/../../..').'/';
        $frames = [];
        foreach ([['file' => $exception->getFile(), 'line' => $exception->getLine()], ...$exception->getTrace()] as $frame) {
            if (isset($frame['file'], $frame['line']) && is_string($frame['file']) && is_int($frame['line'])
                && str_starts_with($frame['file'], $root.'api/') && $frame['line'] > 0 && $frame['line'] < 1000000) {
                $frames[] = ['file_sha256' => hash('sha256', substr($frame['file'], strlen($root))), 'line' => $frame['line']];
                if (count($frames) === 6) {
                    break;
                }
            }
        }

        return [
            'class_sha256' => hash('sha256', $exception::class), 'frames' => $frames,
            ...($exception instanceof McpNativeSourceQueueMismatch ? ['queue_counts' => $exception->counts] : []),
        ];
    }

    public static function observeFraming(Request $request): void
    {
        McpLiveBrowser::require(PHP_SAPI === 'fpm-fcgi' && getenv('FORMY_MCP_NATIVE_INGRESS_E2E') === '1'
            && getenv('FORMY_MCP_NATIVE_PROVISION') === '0');
        $identity = McpLiveBrowser::identity();
        $sample = self::framingSample($request);
        if ($sample !== null) {
            self::appendFramingSample($identity['runtime'].'/'.self::FRAMING_FILE, $sample);
        }
    }

    public static function framingSample(Request $request): ?array
    {
        if ($request->getRequestUri() !== '/mcp' || $request->server->get('REQUEST_METHOD') !== 'POST' || $request->getRealMethod() !== 'POST'
            || $request->method() !== 'POST' || $request->server->get('QUERY_STRING', '') !== ''
            || $request->query->all() !== [] || $request->cookies->all() !== []
            || $request->headers->has('Authorization') || $request->headers->has('Cookie')) {
            return null;
        }
        foreach (['HTTP_AUTHORIZATION', 'REDIRECT_HTTP_AUTHORIZATION', 'PHP_AUTH_USER', 'PHP_AUTH_PW', 'HTTP_COOKIE'] as $key) {
            if ($request->server->has($key)) {
                return null;
            }
        }
        $body = $request->getContent();
        $bytes = strlen($body);
        $digest = hash('sha256', $body);
        if ($bytes !== 165 || ! hash_equals(self::FRAMING_BODY_HASH, $digest)) {
            return null;
        }
        $cgi = self::framingLength($request->server->has('CONTENT_LENGTH'), $request->server->get('CONTENT_LENGTH'));
        $http = self::framingLength($request->server->has('HTTP_CONTENT_LENGTH'), $request->server->get('HTTP_CONTENT_LENGTH'));
        $headers = $request->headers->all('Content-Length');
        $header = self::framingLength($request->headers->has('Content-Length'), count($headers) === 1 ? $headers[0] : $headers);

        return [
            'cgi_length_kind' => $cgi['kind'], 'cgi_length_value' => $cgi['value'],
            'http_length_kind' => $http['kind'], 'http_length_value' => $http['value'],
            'header_length_kind' => $header['kind'], 'header_length_value' => $header['value'],
            'raw_transfer_present' => $request->server->has('HTTP_TRANSFER_ENCODING'),
            'raw_transfer_chunked' => $request->server->get('HTTP_TRANSFER_ENCODING') === 'chunked',
            'header_transfer_present' => $request->headers->has('Transfer-Encoding'),
            'header_transfer_chunked' => $request->headers->all('Transfer-Encoding') === ['chunked'],
            'body_bytes' => $bytes, 'body_sha256' => $digest,
            'real_method' => $request->getRealMethod(), 'effective_method' => $request->method(),
        ];
    }

    private static function framingLength(bool $present, mixed $value): array
    {
        if (! $present || $value === null || $value === '') {
            return ['kind' => ! $present ? 'absent' : ($value === null ? 'null' : 'empty'), 'value' => null];
        }
        if ((! is_string($value) && ! is_int($value)) || preg_match('/\A[0-9]+\z/D', (string) $value) !== 1) {
            return ['kind' => 'invalid', 'value' => null];
        }
        $decimal = ltrim((string) $value, '0') ?: '0';
        if (strlen($decimal) > 6 || (int) $decimal > 262144) {
            return ['kind' => 'oversized', 'value' => null];
        }

        return ['kind' => 'decimal', 'value' => (int) $decimal];
    }

    public static function framingArtifact(string $wire): array
    {
        McpLiveBrowser::require(strlen($wire) <= self::FRAMING_FILE_BYTES);
        $value = json_decode($wire, true, 8, JSON_THROW_ON_ERROR);
        McpLiveBrowser::require(is_array($value) && array_keys($value) === ['version', 'samples']
            && $value['version'] === 1 && is_array($value['samples']) && array_is_list($value['samples'])
            && count($value['samples']) <= 2 && json_encode($value, JSON_THROW_ON_ERROR) === $wire);
        foreach ($value['samples'] as $index => $sample) {
            McpLiveBrowser::require(is_array($sample) && array_keys($sample) === [
                'ordinal', 'cgi_length_kind', 'cgi_length_value', 'http_length_kind', 'http_length_value',
                'header_length_kind', 'header_length_value', 'raw_transfer_present', 'raw_transfer_chunked',
                'header_transfer_present', 'header_transfer_chunked', 'body_bytes', 'body_sha256',
                'real_method', 'effective_method',
            ] && $sample['ordinal'] === $index + 1
                && $sample['body_bytes'] === 165 && $sample['body_sha256'] === self::FRAMING_BODY_HASH
                && $sample['real_method'] === 'POST' && $sample['effective_method'] === 'POST');
            foreach (['cgi', 'http', 'header'] as $source) {
                $kind = $sample[$source.'_length_kind'];
                $length = $sample[$source.'_length_value'];
                McpLiveBrowser::require(in_array($kind, ['absent', 'null', 'empty', 'decimal', 'invalid', 'oversized'], true)
                    && ($kind === 'decimal' ? is_int($length) && $length >= 0 && $length <= 262144 : $length === null));
            }
            foreach (['raw', 'header'] as $source) {
                McpLiveBrowser::require(is_bool($sample[$source.'_transfer_present']) && is_bool($sample[$source.'_transfer_chunked'])
                    && (! $sample[$source.'_transfer_chunked'] || $sample[$source.'_transfer_present']));
            }
        }

        return $value;
    }

    private static function framingFileStat(string $path): array
    {
        clearstatcache(true, $path);
        McpLiveBrowser::require(is_file($path) && ! is_link($path) && realpath($path) === $path);
        $stat = lstat($path);
        McpLiveBrowser::require(is_array($stat) && ($stat['mode'] & 0170000) === 0100000
            && ($stat['mode'] & 07777) === 0600 && $stat['uid'] === posix_geteuid()
            && $stat['nlink'] === 1 && $stat['size'] <= self::FRAMING_FILE_BYTES);

        return $stat;
    }

    private static function appendFramingSample(string $path, array $sample): void
    {
        $before = self::framingFileStat($path);
        $stream = fopen($path, 'r+b');
        McpLiveBrowser::require(is_resource($stream));
        try {
            McpLiveBrowser::require(flock($stream, LOCK_EX | LOCK_NB));
            $opened = fstat($stream);
            $current = self::framingFileStat($path);
            foreach (['dev', 'ino', 'mode', 'uid', 'nlink', 'size'] as $key) {
                McpLiveBrowser::require($opened[$key] === $before[$key] && $current[$key] === $before[$key]);
            }
            $wire = stream_get_contents($stream, self::FRAMING_FILE_BYTES + 1);
            McpLiveBrowser::require(is_string($wire) && strlen($wire) === $before['size']);
            $artifact = self::framingArtifact($wire);
            McpLiveBrowser::require(count($artifact['samples']) < 2);
            $artifact['samples'][] = ['ordinal' => count($artifact['samples']) + 1, ...$sample];
            $encoded = json_encode($artifact, JSON_THROW_ON_ERROR);
            self::framingArtifact($encoded);
            McpLiveBrowser::require(fseek($stream, 0) === 0 && ftruncate($stream, 0)
                && fwrite($stream, $encoded) === strlen($encoded) && fflush($stream) && fsync($stream));
            $after = self::framingFileStat($path);
            McpLiveBrowser::require($after['dev'] === $before['dev'] && $after['ino'] === $before['ino']
                && $after['size'] === strlen($encoded));
        } finally {
            $unlocked = flock($stream, LOCK_UN);
            $closed = fclose($stream);
            McpLiveBrowser::require($unlocked && $closed);
        }
    }

    public static function clientProfile(): array
    {
        return [
            'id' => 'native-ingress', 'application_type' => 'native',
            'redirect_uris' => ['http://127.0.0.1/callback'],
            'token_endpoint_auth_method' => 'none', 'cimd_identifiers' => [],
            'dynamic' => true, 'localhost_ports' => false, 'openai_plural_methods' => false,
            'max_clients' => 20,
            'scope_ceiling' => [
                'mcp:use', Grant::ContextRead->value, Grant::FormsRead->value,
                Grant::ExportsCreate->value, Grant::SubmissionsRead->value, Grant::JobsRead->value,
                Grant::ArtifactsRead->value, Grant::SensitiveDataRead->value, Grant::JobsCancel->value,
            ],
        ];
    }

    public static function launchProfile(): array
    {
        $frontend = getenv('FORMY_MCP_NATIVE_FRONTEND_PROFILE');
        $timing = getenv('FORMY_MCP_NATIVE_TIMING_MODE');
        McpLiveBrowser::require(($frontend === false) === ($timing === false));
        if ($frontend === false) {
            $frontend = 'none';
            $timing = 'source-default';
        }
        McpLiveBrowser::require(in_array($frontend, ['none', 'approval-browser'], true)
            && in_array($timing, ['source-default', 'short-session'], true)
            && ($timing !== 'short-session' || $frontend === 'approval-browser')
            && getenv('JWT_TTL') === ($timing === 'short-session' ? '4' : false));
        $modules = ['draft_authoring', 'form_lifecycle', 'submission_exports'];
        if ($frontend === 'approval-browser') {
            $modules[] = 'cancellation';
        }

        return ['frontend_profile' => $frontend, 'timing_mode' => $timing, 'modules' => $modules];
    }

    public static function assertLaunchConfiguration(Repository $config, string $surface): void
    {
        McpLiveBrowser::require(in_array($surface, ['native-provision', 'native-http', 'native-worker'], true));
        $profile = self::launchProfile();
        $modules = $surface === 'native-provision' ? [] : $profile['modules'];
        sort($modules);
        McpLiveBrowser::require((new McpOperationConfiguration($config))->modules() === $modules
            && $config->get('jwt.ttl') === ($profile['timing_mode'] === 'short-session' ? 4 : 10080));
    }

    public static function configureBeforeProviders(Application $app, string $surface): void
    {
        McpLiveBrowser::require(! $app->isBooted() && $app->getProvider(McpServiceProvider::class) === null
            && ! $app->bound(McpOperationInstallation::class) && ! $app->bound(McpClientProfiles::class)
            && ! $app->resolved(McpClientBootstrap::class) && ! $app->resolved('auth'));
        self::assertConfiguration($app, $surface);
        $config = $app->make('config');
        McpLiveBrowser::require($config->get('mcp.formy.clients.profiles') === null
            && $config->get('mcp.formy.clients.cache_store') === null
            && $config->get('mcp.formy.oauth.registration_profiles') === []
            && $config->get('cache.stores.database.driver') === 'database'
            && $config->get('cache.stores.database.table') === 'cache');
        $config->set([
            'mcp.formy.clients.profiles' => [self::clientProfile()],
            'mcp.formy.clients.cache_store' => 'database',
            'cache.stores.database.connection' => 'pgsql',
            'cache.stores.database.lock_connection' => 'pgsql',
            'mcp.formy.oauth.registration_enabled' => $surface !== 'native-provision',
        ]);
        $configuration = new McpClientConfiguration($config);
        McpLiveBrowser::require($configuration->configured() && $configuration->cacheStore() === 'database'
            && array_keys($configuration->profiles()->fingerprints()) === ['native-ingress']);
        // Normal provider boot installs this configuration; no Auth or cache is resolved here.
    }

    public static function commandInput(string $action, string $wire): array
    {
        McpLiveBrowser::require(in_array($action, self::ACTIONS, true) && strlen($wire) <= 4096);
        $value = json_decode($wire, false, 8, JSON_THROW_ON_ERROR);
        McpLiveBrowser::require($value instanceof stdClass);
        $input = get_object_vars($value);
        if ($action === 'worker-once') {
            McpLiveBrowser::require(array_keys($input) === ['operation_id'] && is_string($input['operation_id'])
                && preg_match('~'.Scalars::uuid()->jsonSchema()['pattern'].'~D', $input['operation_id']) === 1);
        } elseif ($action === 'seed') {
            McpLiveBrowser::require(array_keys($input) === ['actors', 'sentinel']
                && $input['actors'] instanceof stdClass && is_string($input['sentinel'])
                && preg_match('/\A[a-f0-9]{64}\z/D', $input['sentinel']) === 1);
            $input['actors'] = get_object_vars($input['actors']);
            McpLiveBrowser::require(array_keys($input['actors']) === ['primary', 'secondary']);
            foreach ($input['actors'] as $password) {
                McpLiveBrowser::require(is_string($password) && strlen($password) >= 32 && strlen($password) <= 100);
            }
        } elseif ($action === 'seed-export-rows') {
            McpLiveBrowser::require(array_keys($input) === ['selected_forms'] && $input['selected_forms'] instanceof stdClass);
            $input['selected_forms'] = get_object_vars($input['selected_forms']);
            McpLiveBrowser::require(array_keys($input['selected_forms']) === ['primary', 'secondary']);
            foreach ($input['selected_forms'] as &$target) {
                McpLiveBrowser::require($target instanceof stdClass);
                $target = get_object_vars($target);
                McpLiveBrowser::require(array_keys($target) === ['user_id', 'workspace_id', 'form_id']);
                foreach ($target as $id) {
                    McpLiveBrowser::require(is_int($id) && $id > 0 && $id <= 9007199254740991);
                }
            }
            unset($target);
            foreach (['user_id', 'workspace_id', 'form_id'] as $key) {
                McpLiveBrowser::require($input['selected_forms']['primary'][$key] !== $input['selected_forms']['secondary'][$key]);
            }
        } else {
            McpLiveBrowser::require($input === []);
        }

        return $input;
    }

    public static function initializeEmptyPolicy(Application $app): array
    {
        self::assertProvisioning($app);
        McpLiveBrowser::require(! McpOAuthPolicyState::query()->exists());
        McpLiveBrowser::require($app->make(Kernel::class)->call(
            'mcp:oauth-policy',
            ['action' => 'initialize-empty', '--no-interaction' => true],
            new NullOutput(),
        ) === 0);
        $revision = $app->make(McpOAuthPolicy::class)->assertActive();
        McpLiveBrowser::require($revision === 1);

        return ['initialized' => true, 'policy_revision' => $revision, 'profile_id' => 'native-ingress'];
    }

    public static function sourceRows(): array
    {
        return [
            ['name' => 'comma,value', 'lines' => [['amount' => 0]]],
            ['name' => 'quote"value', 'lines' => [['amount' => 12.5]]],
            ['name' => "line one\r\nline two\ncaf\u{00e9}", 'lines' => [['amount' => -2]]],
            ['name' => '', 'lines' => [['amount' => null]]],
        ];
    }

    public static function assertSourceQueue(array $jobs): void
    {
        if (count($jobs) !== 10) {
            $counts = ['total' => count($jobs), 'registration' => 0, 'form_lifecycle' => 0, 'form_safety' => 0, 'unknown' => 0];
            foreach ($jobs as $job) {
                $payload = is_string($job->payload ?? null) ? json_decode($job->payload, true, 32, JSON_THROW_ON_ERROR) : [];
                $kind = match ($payload['displayName'] ?? null) {
                    AnnounceUserRegistered::class => 'registration',
                    AnnounceFormLifecycle::class => 'form_lifecycle',
                    CheckFormSafety::class => 'form_safety',
                    default => 'unknown',
                };
                $counts[$kind]++;
            }
            throw new McpNativeSourceQueueMismatch($counts);
        }
        $counts = [AnnounceUserRegistered::class => 0, AnnounceFormLifecycle::class => 0, CheckFormSafety::class => 0];
        $ids = [];
        foreach ($jobs as $job) {
            McpLiveBrowser::require($job instanceof stdClass && is_int($job->id) && $job->id > 0
                && ! isset($ids[$job->id]) && $job->queue === 'default'
                && $job->attempts === 0 && $job->reserved_at === null && is_string($job->payload));
            $payload = json_decode($job->payload, true, 32, JSON_THROW_ON_ERROR);
            McpLiveBrowser::require(is_array($payload) && is_string($payload['displayName'] ?? null)
                && array_key_exists($payload['displayName'], $counts));
            $counts[$payload['displayName']]++;
            $ids[$job->id] = true;
        }
        McpLiveBrowser::require($counts === [
            AnnounceUserRegistered::class => 2, AnnounceFormLifecycle::class => 4, CheckFormSafety::class => 4,
        ]);
    }

    public static function seedExportRows(Application $app, array $selectedForms): array
    {
        self::assertProvisioning($app);
        self::commandInput('seed-export-rows', json_encode(['selected_forms' => $selectedForms], JSON_THROW_ON_ERROR));
        $identity = McpLiveBrowser::verifyDatabase();
        $database = $app->make('db')->connection();
        McpLiveBrowser::require($app->make(McpOAuthPolicy::class)->assertActive() === 1);
        McpLiveBrowser::require(User::query()->count() === 2 && Workspace::query()->count() === 2);
        McpLiveBrowser::require(Form::withTrashed()->count() === 4 && FormSubmission::query()->count() === 0);
        McpLiveBrowser::require(! McpOperation::query()->exists());
        $queued = $database->table('jobs')->orderBy('id')->limit(65)->get()->all();
        self::assertSourceQueue($queued);

        return $database->transaction(static function () use ($selectedForms, $identity, $database, $queued): array {
            $forms = [];
            foreach ($selectedForms as $name => $target) {
                $actor = User::query()->findOrFail($target['user_id']);
                McpLiveBrowser::require($actor->email === $name.'-'.$identity['run'].'@example.test'
                    && $actor->workspaces()->whereKey($target['workspace_id'])
                        ->wherePivot('role', User::ROLE_ADMIN)->exists());
                $form = Form::query()->where('workspace_id', $target['workspace_id'])
                    ->whereKey($target['form_id'])->lockForUpdate()->firstOrFail();
                McpLiveBrowser::require($form->creator_id === $actor->id && $form->title === 'MCP live selected '.$name
                    && ! $form->submissions()->exists() && is_int($form->definition_revision) && $form->definition_revision > 0
                    && array_column($form->properties, 'id') === ['name', 'private', 'secret', 'password', 'lines', 'other']);
                $ids = [];
                foreach (self::sourceRows() as $data) {
                    $row = $form->submissions()->make([
                        'data' => $data, 'status' => FormSubmission::STATUS_COMPLETED,
                        'completion_time' => 0, 'is_signed' => false, 'public_id' => Str::uuid()->toString(),
                        'meta' => [RepeaterSnapshot::META_KEY => RepeaterSnapshot::capture($form->properties)],
                    ]);
                    $row->completed_at = now();
                    McpLiveBrowser::require($row->save());
                    $row->refresh();
                    McpLiveBrowser::require($row->submission_revision === 1 && $row->data === $data
                        && $row->status === FormSubmission::STATUS_COMPLETED && $row->completed_at !== null
                        && ! $row->is_signed && $row->routing_status === null);
                    $ids[] = $row->id;
                }
                $forms[$name] = ['form_id' => $form->id, 'submission_ids' => $ids];
            }
            McpLiveBrowser::require(json_encode($database->table('jobs')->orderBy('id')->limit(65)->get()->all(), JSON_THROW_ON_ERROR)
                === json_encode($queued, JSON_THROW_ON_ERROR));

            return ['recipe' => 'exact-byte-v1', 'forms' => $forms];
        });
    }

    public static function describeRuntime(Application $app): array
    {
        McpLiveBrowser::require(PHP_SAPI === 'cli' && $app->isBooted() && Application::getInstance() === $app);
        McpLiveBrowser::verifyDatabase();
        self::assertConfiguration($app, 'native-worker');
        self::assertManagedInstallation($app);
        $installation = $app->make(McpOperationInstallation::class);
        $installation->assertCurrent($app);
        $groups = $tools = $descriptors = [];
        foreach ($installation->registry->all() as $binding) {
            $tools[$binding->operation->id] = $binding->operation->plannedTool;
            $groups[$binding->operation->plannedTool][] = $binding;
        }
        foreach ($groups as $bindings) {
            $descriptors[] = (new LedgerOperationTool($bindings))->toArray();
        }
        foreach ($installation->records as $contract) {
            $tools[$contract->operation->id] = $contract->operation->plannedTool;
            $descriptors[] = (new OperationRecordTool($contract, $app->make(McpRuntimeLimits::class)))->toArray();
        }
        $browser = self::launchProfile()['frontend_profile'] === 'approval-browser';
        McpLiveBrowser::require(isset($tools['submissions.export'], $tools['operations.status'], $tools['operations.result'])
            && isset($tools['operations.cancel']) === $browser && ! $installation->admissionsEnabled());

        return [
            'catalogue_kind' => 'registered-contracts-not-credential-discovery',
            'tools' => $tools, 'descriptors' => $descriptors,
            'modules' => (new McpOperationConfiguration($app->make('config')))->modules(),
            'native_generation' => 0,
            'profile_id' => 'native-ingress',
            'profile_fingerprint' => $app->make(McpClientProfiles::class)->get('native-ingress')->fingerprint(),
            'policy_revision' => $app->make(McpOAuthPolicy::class)->assertActive(),
        ];
    }

    public static function workOne(Application $app, string $operationId): array
    {
        McpLiveBrowser::require(PHP_SAPI === 'cli' && $app->isBooted() && Application::getInstance() === $app
            && preg_match('~'.Scalars::uuid()->jsonSchema()['pattern'].'~D', $operationId) === 1
            && $app->getProvider(McpServiceProvider::class) !== null);
        $identity = McpLiveBrowser::verifyDatabase();
        self::assertConfiguration($app, 'native-worker');
        self::assertManagedInstallation($app);
        McpLiveBrowser::require($app->bound(McpOperationInstallation::class));
        $installation = $app->make(McpOperationInstallation::class);
        $installation->assertCurrent($app);
        McpLiveBrowser::require(! $installation->admissionsEnabled()
            && $installation->registry->registered('submissions.export', 1) !== null);
        $routes = $app->make('router')->getRoutes();
        $routes->refreshNameLookups();
        McpLiveBrowser::require($routes->getByName('mcp.resource') === null
            && $routes->getByName('mcp.artifacts.content') === null
            && $routes->getByName('mcp.oauth.authorize') !== null
            && $routes->getByName('mcp.approvals.bind') !== null);
        $database = $app->make('db')->connection();
        McpLiveBrowser::require($database->getDriverName() === 'pgsql'
            && $database->getDatabaseName() === $identity['database']
            && $database->getConfig('host') === '127.0.0.1'
            && (string) $database->getConfig('port') === getenv('DB_PORT'));
        $operation = McpOperation::query()->findOrFail($operationId);
        McpLiveBrowser::require($operation->operation_type === 'submissions.export'
            && $operation->operation_version === 1 && $operation->state === JobState::Queued->value
            && $operation->committed_at !== null && $operation->effects()->sole()->state === EffectState::Pending);
        $queue = $app->make('queue')->connection('database');
        McpLiveBrowser::require($queue instanceof DatabaseQueue
            && $queue->getDatabase() === $database);
        $name = $app->make(OperationLimits::class)->queue();
        McpLiveBrowser::require($queue->size($name) === 1);
        $job = $queue->getDatabase()->table('jobs')->where('queue', $name)
            ->whereNull('reserved_at')->where('available_at', '<=', now()->timestamp)->sole(['id']);
        $processed = 0;
        $app->make('events')->listen(JobProcessed::class, static function (JobProcessed $event) use ($job, $name, &$processed): void {
            McpLiveBrowser::require($event->connectionName === 'database' && $event->job->getQueue() === $name
                && (string) $event->job->getJobId() === (string) $job->id && $processed === 0);
            $processed++;
        });
        $app->make('queue.worker')->runNextJob('database', $name, new WorkerOptions(sleep: 0, maxTries: 1));
        McpLiveBrowser::require($processed === 1);
        $operation->refresh();
        $remaining = $queue->size($name);
        self::assertConfiguration($app, 'native-worker');
        $installation->assertCurrent($app);
        $routes = $app->make('router')->getRoutes();
        $routes->refreshNameLookups();
        $resourceRoute = $routes->getByName('mcp.resource') !== null;
        $artifactRoute = $routes->getByName('mcp.artifacts.content') !== null;
        $admissions = $installation->admissionsEnabled();
        McpLiveBrowser::require($remaining >= 0 && $remaining <= 1 && ! $resourceRoute && ! $artifactRoute && ! $admissions);

        return [
            'processed_jobs' => $processed,
            'operation_state' => JobState::from($operation->state)->value,
            'effect_state' => $operation->effects()->sole()->state->value,
            'queued_jobs' => $remaining,
            'resource_route' => $resourceRoute,
            'artifact_route' => $artifactRoute,
            'admission_enabled' => $admissions,
        ];
    }

    private static function assertConfiguration(Application $app, string $surface): void
    {
        McpLiveBrowser::require(in_array($surface, ['native-http', 'native-worker', 'native-provision'], true)
            && getenv('FORMY_MCP_NATIVE_INGRESS_E2E') === '1'
            && PHP_SAPI === ($surface === 'native-http' ? 'fpm-fcgi' : 'cli')
            && getenv('FORMY_MCP_NATIVE_PROVISION') === ($surface === 'native-provision' ? '1' : '0'));
        $identity = McpLiveBrowser::identity();
        $config = $app->make('config');
        $http = $surface === 'native-http';
        $provision = $surface === 'native-provision';
        $operations = new McpOperationConfiguration($config);
        $artifacts = new McpArtifactConfiguration($config);
        self::assertLaunchConfiguration($config, $surface);
        $root = $app->storagePath('mcp-private');
        McpLiveBrowser::require($app->storagePath() === $identity['runtime'].'/storage'
            && $config->get('app.debug') === false
            && $config->get('native-entitlements.authority_generation') === 0
            && is_dir($root) && ! is_link($root) && realpath($root) === $root && (fileperms($root) & 0777) === 0700
            && $config->get('mcp.formy.enabled') === $http
            && $config->get('mcp.formy.oauth.enabled') === ! $provision
            && $config->get('mcp.formy.oauth.issuance_enabled') === ! $provision
            && $operations->admissionsEnabled() === $http
            && $config->get('mcp.formy.artifacts.enabled') === $http
            && $artifacts->diskName() === 'mcp-private'
            && $config->get('filesystems.disks.mcp-private.root') === $app->storagePath('mcp-private')
            && $config->get('queue.default') === 'database'
            && $config->get('queue.connections.database.driver') === 'database'
            && $config->get('queue.connections.database.table') === 'jobs'
            && $config->get('database.default') === 'pgsql'
            && $config->get('database.connections.pgsql.database') === $identity['database']
            && $config->get('database.connections.pgsql.host') === '127.0.0.1'
            && (string) $config->get('database.connections.pgsql.port') === getenv('DB_PORT')
            && $config->get('database.connections.pgsql.username') === 'mcp_tests'
            && $config->get('database.connections.pgsql.password') === getenv('DB_PASSWORD')
            && ! $config->get('database.connections.pgsql.url')
            && $config->get('logging.default') === 'null');
    }

    private static function assertManagedInstallation(Application $app): void
    {
        McpLiveBrowser::require($app->getProvider(McpServiceProvider::class) !== null
            && $app->make(McpClientBootstrap::class)->installed());
        $app->make(McpClientBootstrap::class)->register();
        $configuration = new McpClientConfiguration($app->make('config'));
        McpLiveBrowser::require($configuration->profiles()->fingerprints()
            === $app->make(McpClientProfiles::class)->fingerprints());
    }

    private static function assertProvisioning(Application $app): void
    {
        McpLiveBrowser::require(PHP_SAPI === 'cli' && $app->isBooted() && Application::getInstance() === $app);
        McpLiveBrowser::verifyDatabase();
        self::assertConfiguration($app, 'native-provision');
        self::assertManagedInstallation($app);
        McpLiveBrowser::require(! $app->bound(McpOperationInstallation::class)
            && $app->make('db')->connection()->transactionLevel() === 0);
    }
}

final class McpNativeSourceQueueMismatch extends \RuntimeException
{
    public function __construct(public readonly array $counts)
    {
        parent::__construct('Native source callback inventory differs.');
    }
}
