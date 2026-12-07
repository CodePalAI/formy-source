<?php

namespace Tests\Helpers;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Plans\PlanPolicy;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Bootstrap\LoadConfiguration;
use Illuminate\Support\Facades\Hash;
use PDO;
use RuntimeException;

final class McpLiveBrowser
{
    public static function require(bool $condition): void
    {
        if (! $condition) {
            throw new RuntimeException('The owned live-browser runtime guard failed.');
        }
    }

    public static function identity(): array
    {
        $root = realpath(__DIR__.'/../../..');
        $run = getenv('MCP_LIVE_RUN');
        self::require(PHP_VERSION_ID >= 80300 && PHP_VERSION_ID < 80400
            && is_string($run) && preg_match('/\A[a-f0-9]{20}\z/D', $run) === 1
            && getenv('APP_ENV') === 'local' && getenv('APP_BASE_PATH') === $root.'/api'
            && is_file($root.'/.git'));
        $runtime = $root.'/.e2e/mcp-live/'.$run;
        foreach ([$root.'/.e2e', $root.'/.e2e/mcp-live', $runtime, $runtime.'/data'] as $directory) {
            self::require(is_dir($directory) && ! is_link($directory) && realpath($directory) === $directory);
        }
        $owner = json_decode(file_get_contents($runtime.'/owner'), true, 8, JSON_THROW_ON_ERROR);
        self::require($owner === ['root' => $root, 'id' => $run]
            && getenv('MCP_LIVE_RUNTIME') === $runtime
            && getenv('DB_CONNECTION') === 'pgsql' && getenv('DB_HOST') === '127.0.0.1'
            && getenv('DB_DATABASE') === 'formy_mcp_test_'.$run && getenv('DB_USERNAME') === 'mcp_tests'
            && ctype_digit((string) getenv('DB_PORT')) && (int) getenv('DB_PORT') > 1024 && (int) getenv('DB_PORT') <= 65535
            && strlen((string) getenv('DB_PASSWORD')) >= 32
            && getenv('DATABASE_URL') === '' && getenv('DB_URL') === '');
        foreach (['CONFIG', 'EVENTS', 'PACKAGES', 'SERVICES', 'ROUTES'] as $cache) {
            self::require(getenv('APP_'.$cache.'_CACHE') === $runtime.'/'.strtolower($cache).'.php');
        }

        return ['root' => $root, 'run' => $run, 'runtime' => $runtime, 'database' => 'formy_mcp_test_'.$run];
    }

    private static function connect(string $database, array $identity): PDO
    {
        $pdo = new PDO(
            'pgsql:host=127.0.0.1;port='.getenv('DB_PORT').';dbname='.$database.';connect_timeout=3',
            'mcp_tests',
            getenv('DB_PASSWORD'),
            [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION],
        );
        self::require($pdo->query('SHOW data_directory')->fetchColumn() === $identity['runtime'].'/data'
            && $pdo->query('SELECT current_user')->fetchColumn() === 'mcp_tests'
            && $pdo->query('SHOW TimeZone')->fetchColumn() === 'UTC');

        return $pdo;
    }

    public static function initializeDatabase(): array
    {
        $identity = self::identity();
        $pdo = self::connect('postgres', $identity);
        $database = $identity['database'];
        $exists = $pdo->prepare('SELECT oid FROM pg_database WHERE datname = ?');
        $exists->execute([$database]);
        self::require($exists->fetchColumn() === false);
        $pdo->exec('CREATE DATABASE "'.$database.'"');
        $marker = 'formy-mcp-live:'.$identity['run'].':'.hash('sha256', $identity['root']);
        $pdo->exec('COMMENT ON DATABASE "'.$database.'" IS '.$pdo->quote($marker));
        $exists->execute([$database]);

        return ['oid' => (string) $exists->fetchColumn(), 'server_version' => $pdo->query('SHOW server_version')->fetchColumn()];
    }

    public static function verifyDatabase(): array
    {
        $identity = self::identity();
        $pdo = self::connect($identity['database'], $identity);
        $row = $pdo->query("SELECT oid, datname, pg_get_userbyid(datdba) AS owner,
            shobj_description(oid, 'pg_database') AS marker FROM pg_database WHERE datname = current_database()")
            ->fetch(PDO::FETCH_ASSOC);
        self::require($row && $row['datname'] === $identity['database'] && $row['owner'] === 'mcp_tests'
            && ctype_digit((string) getenv('MCP_LIVE_PG_OID'))
            && (string) $row['oid'] === getenv('MCP_LIVE_PG_OID')
            && hash_equals('formy-mcp-live:'.$identity['run'].':'.hash('sha256', $identity['root']), (string) $row['marker']));

        return $identity;
    }

    public static function application(string $surface = 'reader'): Application
    {
        self::require(in_array($surface, ['reader', 'native-http', 'native-worker', 'native-provision'], true));
        if ($surface !== 'reader') {
            self::require(getenv('FORMY_MCP_NATIVE_INGRESS_E2E') === '1'
                && getenv('APP_DEBUG') === 'false'
                && PHP_SAPI === ($surface === 'native-http' ? 'fpm-fcgi' : 'cli'));
            self::require($surface === 'native-provision'
                ? getenv('FORMY_MCP_NATIVE_PROVISION') === '1'
                : getenv('FORMY_MCP_NATIVE_PROVISION') === '0');
        }
        $identity = self::verifyDatabase();
        if ($surface !== 'reader') {
            $storage = $identity['runtime'].'/storage';
            self::require(is_dir($storage) && ! is_link($storage) && realpath($storage) === $storage
                && (fileperms($storage) & 0777) === 0700);
            $root = $storage.'/mcp-private';
            if (! file_exists($root) && ! is_link($root)) {
                self::require(mkdir($root, 0700));
            }
            self::require(is_dir($root) && ! is_link($root) && realpath($root) === $root
                && (fileperms($root) & 0777) === 0700);
        }
        $app = require $identity['root'].'/api/bootstrap/app.php';
        $app->useEnvironmentPath($identity['runtime']);
        $app->useStoragePath($identity['runtime'].'/storage');
        $app->afterBootstrapping(LoadConfiguration::class, static function (Application $app) use ($identity, $surface): void {
            $config = $app->make('config');
            self::require($config->get('database.default') === 'pgsql'
                && $config->get('database.connections.pgsql.database') === $identity['database']
                && $config->get('database.connections.pgsql.host') === '127.0.0.1'
                && (string) $config->get('database.connections.pgsql.port') === getenv('DB_PORT')
                && ! $config->get('database.connections.pgsql.url')
                && $config->get('cache.default') === 'file'
                && $config->get('cache.stores.file.path') === $identity['runtime'].'/storage/framework/cache/data'
                && $config->get('logging.default') === 'null'
                && $config->get('mcp.formy.enabled') === in_array($surface, ['reader', 'native-http'], true)
                && $config->get('mcp.formy.oauth.enabled') === ($surface !== 'native-provision'));
            $pageSize = getenv('MCP_LIVE_CATALOGUE_PAGE_SIZE');
            self::require(is_string($pageSize) && ctype_digit($pageSize) && (int) $pageSize >= 1 && (int) $pageSize <= 50);
            $config->set('mcp.formy.transport.limits.default_page_size', (int) $pageSize);
            if ($surface !== 'reader') {
                McpNativeIngress::configureBeforeProviders($app, $surface);

                return;
            }
            // DCR has no profile environment variable. Only this reviewed test client is enrolled.
            $config->set('mcp.formy.oauth.registration_enabled', true);
            $config->set('mcp.formy.oauth.registration_profiles', [
                'live-e2e-native' => [
                    'redirect_uris' => ['http://127.0.0.1/callback'],
                    'application_type' => 'native',
                    'token_endpoint_auth_method' => 'none',
                    'dynamic' => true,
                    'max_clients' => 20,
                ],
            ]);
        });

        return $app;
    }

    public static function seed(array $input): array
    {
        $identity = self::verifyDatabase();
        self::require(User::query()->count() === 0 && isset($input['actors'], $input['sentinel'])
            && is_array($input['actors']) && count($input['actors']) >= 2 && count($input['actors']) <= 20
            && is_string($input['sentinel']) && strlen($input['sentinel']) === 64);
        $actors = [];
        foreach ($input['actors'] as $key => $password) {
            self::require(is_string($key) && preg_match('/\A[a-z][a-z0-9-]{2,30}\z/D', $key) === 1
                && is_string($password) && strlen($password) >= 32 && strlen($password) <= 100);
            $user = User::factory()->create([
                'name' => 'MCP live '.$key,
                'email' => $key.'-'.$identity['run'].'@example.test',
                'password' => Hash::make($password),
                'email_verified_at' => now(),
            ]);
            $secret = $user->createTwoFactorAuth();
            $user->enableTwoFactorAuth();
            $workspace = Workspace::factory()->create(['name' => 'MCP live workspace '.$key, 'icon' => null]);
            $user->workspaces()->attach($workspace->id, ['role' => User::ROLE_ADMIN]);
            self::require(PlanPolicy::tierForWorkspace($workspace) === PlanPolicy::TIER_FREE);
            $form = Form::factory()->forWorkspace($workspace)->createdBy($user)->create([
                'title' => 'MCP live selected '.$key,
                'description' => '',
                'properties' => [
                    ['id' => 'name', 'type' => 'text', 'name' => 'Allowed name', 'prefill' => $input['sentinel']],
                    ['id' => 'private', 'type' => 'text', 'name' => 'Denied root'],
                    ['id' => 'secret', 'type' => 'text', 'name' => 'Secret input', 'secret_input' => true],
                    ['id' => 'password', 'type' => 'password', 'name' => 'Password input'],
                    ['id' => 'lines', 'type' => 'repeater', 'name' => 'Allowed group', 'repeater' => [
                        'version' => 2,
                        'fields' => [
                            ['id' => 'amount', 'type' => 'number', 'name' => 'Allowed amount'],
                            ['id' => 'hidden', 'type' => 'text', 'name' => 'Denied child'],
                        ],
                        'removed_fields' => [['id' => 'old', 'type' => 'text', 'name' => 'Archived allowed', 'archived' => true]],
                    ]],
                    ['id' => 'other', 'type' => 'repeater', 'name' => 'Denied group', 'repeater' => [
                        'version' => 2, 'fields' => [['id' => 'amount', 'type' => 'number', 'name' => 'Denied amount']],
                    ]],
                ],
                'password' => $input['sentinel'],
                'custom_code' => $input['sentinel'],
                'theme' => 'default', 'size' => 'md', 'width' => 'centered',
                'dark_mode' => 'light', 'border_radius' => 'small',
            ]);
            $denied = Form::factory()->forWorkspace($workspace)->createdBy($user)->create([
                'title' => 'MCP live unselected '.$key,
                'description' => '',
                'properties' => [['id' => 'denied', 'type' => 'text', 'name' => 'Denied form field']],
            ]);
            $revision = $form->fresh()->definition_revision;
            self::require(is_int($revision) && $revision > 0);
            $actors[$key] = [
                'id' => $user->id, 'name' => $user->name, 'email' => $user->email,
                'workspace_id' => $workspace->id, 'workspace_name' => $workspace->name,
                'form_id' => $form->id, 'form_title' => $form->title, 'denied_form_id' => $denied->id,
                'revision' => $revision,
                'totp' => [
                    'secret' => $secret->shared_secret, 'digits' => $secret->digits,
                    'seconds' => $secret->seconds, 'algorithm' => $secret->algorithm,
                ],
            ];
        }
        $tools = [];
        foreach (['context.current', 'workspaces.read', 'forms.list', 'forms.read', 'forms.fields.inspect', 'forms.history.read', 'integrations.read'] as $operation) {
            $tools[$operation] = OperationRegistry::application()->get($operation)->plannedTool;
        }

        return [
            'actors' => $actors, 'tools' => $tools,
            'field_ids' => [
                'selected' => ['name', 'lines', 'lines::amount', 'lines::old', 'secret', 'password'],
                'safe_roots' => ['lines', 'name'], 'safe_children' => ['lines::amount', 'lines::old'],
                'denied' => ['private', 'lines::hidden', 'other', 'other::amount'],
                'sensitive' => ['secret', 'password'],
            ],
        ];
    }
}
