<?php

namespace Tests\Helpers;

use App\Http\Middleware\Mcp\AuthenticateMcp;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Mcp\Artifacts\EncryptedArtifactStore;
use App\Service\Mcp\Artifacts\ExportLifecycleRegistration;
use App\Service\Mcp\Artifacts\McpArtifactAccess;
use App\Service\Mcp\Auth\McpAuthorizationService;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpTokenService;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Exports\ExportLimits;
use App\Service\Mcp\Exports\ExportModule;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use Composer\Autoload\ClassLoader;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Events\Dispatcher;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use Illuminate\Support\Testing\Fakes\EventFake;
use League\Flysystem\Filesystem;
use League\Flysystem\Local\LocalFilesystemAdapter;
use Nyholm\Psr7\ServerRequest;
use ReflectionProperty;
use RuntimeException;
use stdClass;
use ZipStream\ZipStream;

final class McpExports
{
    public const SERVICE_DOWNLOAD_PATH = '/mcp/__tests/export-service/artifacts/{artifact}/content';

    public static function configure(
        string $root,
        ExportLimits $limits = new ExportLimits(),
        bool $registerRoute = true,
        ?FilesystemAdapter $disk = null,
    ): array {
        $events = Event::getFacadeRoot();
        while ($events instanceof EventFake) {
            $events = $events->dispatcher;
        }
        if (! $events instanceof Dispatcher) {
            throw new RuntimeException('Export qualification requires actual native model and privacy listeners.');
        }
        Event::swap($events);
        Model::setEventDispatcher($events);
        app()->instance(OperationRegistry::class, OperationRegistry::application());
        app()->instance(OperationSchemaRegistry::class, OperationSchemaRegistry::application());
        if ($disk === null) {
            $local = new LocalFilesystemAdapter($root.'/objects');
            $disk = new McpExportTestDisk(new Filesystem($local), $local, [
                'root' => $root.'/objects', 'visibility' => 'private', 'serve' => false, 'throw' => true,
            ]);
        }
        $store = new EncryptedArtifactStore($disk, app('encrypter'), $limits);
        $components = (new ExportModule())->register(app(), $store, $limits);
        ExportLifecycleRegistration::install(app());
        if ($registerRoute) {
            Route::get(self::SERVICE_DOWNLOAD_PATH, function (Request $request, string $artifact) {
                return app(McpArtifactAccess::class)->download(McpCredentialContext::fromRequest($request), $artifact)->response();
            })->middleware(AuthenticateMcp::class);
        }

        return [$components, $store, $disk];
    }

    public static function fixture(?array $grants = null, ?array $fields = null, string $role = 'admin', string $format = 'json'): array
    {
        $user = User::factory()->create([
            'email' => 'mcp-export-'.Str::uuid().'@example.test',
            'password' => Hash::make('Abcd@1234'),
        ]);
        $workspace = Workspace::create(['name' => 'Synthetic private export workspace']);
        $user->workspaces()->attach($workspace, ['role' => $role]);
        $form = Form::factory()->forWorkspace($workspace)->createdBy($user)->create([
            'slug' => 'export-'.Str::uuid(), 'title' => 'Synthetic private export',
            'description' => null, 'properties' => McpSafeFixtures::properties(), 'visibility' => 'draft',
        ]);
        $rowId = self::row($form);
        $rowRevision = $form->submissions()->findOrFail($rowId)->submission_revision;
        $grants ??= self::grants();
        $fields ??= ['name', 'amount', 'secret', 'lines', 'lines::amount', 'lines::old', 'upload'];
        McpOAuth::resetAuth();
        $browser = auth('api')->login($user);
        $tokens = self::tokens($user, $workspace, $form, $browser, $grants, $fields);

        return [
            'user' => $user, 'workspace' => $workspace, 'form' => $form->fresh(),
            'row_id' => $rowId, 'row_revision' => $rowRevision, 'export_format' => $format,
            'browser' => $browser, ...$tokens, 'context' => McpOAuth::context($tokens['tokens']['access_token']),
        ];
    }

    public static function tokens(User $user, Workspace $workspace, Form $form, string $browser, array $grants, ?array $fields, ?array $replacement = null): array
    {
        $client = $replacement['client'] ?? McpOAuth::client();
        $verifier = Str::random(64);
        $service = app(McpAuthorizationService::class);
        $redirect = $service->begin((new ServerRequest('GET', '/mcp/oauth/authorize'))->withQueryParams([
            'client_id' => $client['client_id'], 'redirect_uri' => $client['redirect_uris'][0],
            'response_type' => 'code', 'scope' => 'mcp:use '.implode(' ', $grants),
            'state' => Str::random(40), 'resource' => config('mcp.formy.resource_url'),
            'code_challenge_method' => 'S256',
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        ]));
        parse_str(parse_url($redirect, PHP_URL_QUERY), $query);
        parse_str(parse_url($redirect, PHP_URL_FRAGMENT), $fragment);
        $browserHash = hash('sha256', $browser);
        $bound = $service->bind($user, $query['request_id'], $fragment['handoff'], $browserHash);
        $decision = $service->decide($user, $query['request_id'], $browserHash, [
            'decision' => 'approve', 'decision_token' => $bound['decision_token'],
            ...($replacement === null ? [] : [
                'connection_id' => $replacement['connection_id'],
                'consent_version' => $replacement['consent_version'],
            ]),
            'authority' => ['account_grants' => [], 'workspaces' => [[
                'workspace_id' => $workspace->id, 'grants' => $grants,
                'forms' => [['form_id' => $form->id, 'field_ids' => $fields]],
            ]]],
        ]);
        parse_str(parse_url($decision['redirect_url'], PHP_URL_QUERY), $callback);
        $issued = app(McpTokenService::class)->exchange((new ServerRequest('POST', '/mcp/oauth/token'))->withParsedBody([
            'grant_type' => 'authorization_code', 'client_id' => $client['client_id'],
            'redirect_uri' => $client['redirect_uris'][0], 'resource' => config('mcp.formy.resource_url'),
            'code' => $callback['code'], 'code_verifier' => $verifier,
        ]));

        return ['client' => $client, 'tokens' => json_decode((string) $issued->getBody(), true, 32, JSON_THROW_ON_ERROR)];
    }

    public static function grants(): array
    {
        $requirements = OperationRegistry::application()->get('submissions.export')->authorization;

        return array_values(array_unique(array_map(
            fn (Grant $grant) => $grant->value,
            [...$requirements->grants, ...$requirements->disclosureGrants, Grant::SensitiveDataRead, Grant::ArtifactsRead],
        )));
    }

    public static function input(array $fixture, array $overrides = []): stdClass
    {
        return (object) ($overrides + [
            'workspace_id' => $fixture['workspace']->id, 'form_id' => $fixture['form']->id,
            'expected_revision' => $fixture['form']->definition_revision, 'idempotency_key' => (string) Str::uuid(),
            'format' => $fixture['export_format'] ?? 'json', 'fields' => ['name', 'amount'], 'status' => 'completed',
            'selection' => (object) ['kind' => 'ids', 'submission_ids' => [$fixture['row_id']], 'order' => []],
        ]);
    }

    public static function row(Form $form, string $data = '{"name":"PRIVATE_EXPORT_CANARY","amount":999999999999999999.999999}', array $meta = []): int
    {
        return DB::table('form_submissions')->insertGetId([
            'form_id' => $form->id, 'data' => $data, 'meta' => json_encode((object) $meta, JSON_THROW_ON_ERROR),
            'status' => 'completed', 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    public static function disableXlsxEncoder(): void
    {
        if (class_exists(ZipStream::class, false)) {
            throw new RuntimeException('Missing-encoder qualification requires a fresh process.');
        }
        $loader = ClassLoader::getRegisteredLoaders()[dirname(__DIR__, 2).'/vendor']
            ?? throw new RuntimeException('The owned test autoloader is required.');
        $map = $loader->getClassMap();
        foreach (array_keys($map) as $class) {
            if (str_starts_with($class, 'ZipStream\\')) {
                unset($map[$class]);
            }
        }
        (new ReflectionProperty($loader, 'classMap'))->setValue($loader, $map);
        $loader->setPsr4('ZipStream\\', []);
        if (class_exists(ZipStream::class)) {
            throw new RuntimeException('The encoder must actually be unavailable to the process.');
        }
    }
}
