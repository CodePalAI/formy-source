<?php

use App\Jobs\Forms\CheckFormSafety;
use App\Listeners\Email\AnnounceFormLifecycle;
use App\Listeners\Email\AnnounceUserRegistered;
use App\Service\Mcp\Clients\McpClientConfiguration;
use App\Service\Mcp\Clients\McpClientProfiles;
use Illuminate\Config\Repository;
use Illuminate\Container\Container;
use Illuminate\Foundation\Application;
use Illuminate\Http\Request;
use Tests\Helpers\McpLiveBrowser;
use Tests\Helpers\McpNativeIngress;

function nativeIngressSourceSelection(): array
{
    return [
        'primary' => ['user_id' => 1, 'workspace_id' => 2, 'form_id' => 3],
        'secondary' => ['user_id' => 4, 'workspace_id' => 5, 'form_id' => 6],
    ];
}

function nativeFramingBody(): string
{
    return '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"native-framing-caf'."\u{00e9}".'","version":"1"}}}';
}

function nativeFramingRequest(): Request
{
    return Request::create('/mcp', 'POST', server: [
        'CONTENT_TYPE' => 'application/json', 'CONTENT_LENGTH' => '165', 'HTTP_CONTENT_LENGTH' => '165',
    ], content: nativeFramingBody());
}

function nativeFramingWire(array $samples): string
{
    return json_encode(['version' => 1, 'samples' => $samples], JSON_THROW_ON_ERROR);
}

function withNativeLaunchProfile(array $values, Closure $action): mixed
{
    $names = ['FORMY_MCP_NATIVE_FRONTEND_PROFILE', 'FORMY_MCP_NATIVE_TIMING_MODE', 'JWT_TTL'];
    $previous = [];
    foreach ($names as $name) {
        // Laravel ranks the $_SERVER/$_ENV adapters above putenv(), so a name
        // that .env already defines -- JWT_TTL does -- ignores a putenv()
        // override entirely. Drive all three so the override actually decides
        // the value whether or not the surrounding environment declares it.
        $previous[$name] = [getenv($name), $_ENV[$name] ?? null, $_SERVER[$name] ?? null,
            array_key_exists($name, $_ENV), array_key_exists($name, $_SERVER)];
        if (array_key_exists($name, $values)) {
            putenv($name.'='.$values[$name]);
            $_ENV[$name] = $values[$name];
            $_SERVER[$name] = $values[$name];
        } else {
            putenv($name);
            unset($_ENV[$name], $_SERVER[$name]);
        }
    }
    try {
        return $action();
    } finally {
        foreach ($previous as $name => [$env, $envValue, $serverValue, $hadEnv, $hadServer]) {
            putenv($env === false ? $name : $name.'='.$env);
            unset($_ENV[$name], $_SERVER[$name]);
            if ($hadEnv) {
                $_ENV[$name] = $envValue;
            }
            if ($hadServer) {
                $_SERVER[$name] = $serverValue;
            }
        }
    }
}

it('preserves the API-only recipe and admits only the fixed browser cancellation recipe', function () {
    withNativeLaunchProfile([], function () {
        expect(McpNativeIngress::launchProfile())->toBe([
            'frontend_profile' => 'none', 'timing_mode' => 'source-default',
            'modules' => ['draft_authoring', 'form_lifecycle', 'submission_exports'],
        ]);
    });
    foreach (['source-default', 'short-session'] as $timing) {
        withNativeLaunchProfile([
            'FORMY_MCP_NATIVE_FRONTEND_PROFILE' => 'approval-browser',
            'FORMY_MCP_NATIVE_TIMING_MODE' => $timing,
            ...($timing === 'short-session' ? ['JWT_TTL' => '4'] : []),
        ], function () use ($timing) {
            expect(McpNativeIngress::launchProfile())->toBe([
                'frontend_profile' => 'approval-browser', 'timing_mode' => $timing,
                'modules' => ['draft_authoring', 'form_lifecycle', 'submission_exports', 'cancellation'],
            ]);
        });
    }
});

it('matches actual source module canonicalization and preboot JWT configuration without booting an app', function (string $frontend, string $timing) {
    withNativeLaunchProfile($frontend === 'none' ? [] : [
        'FORMY_MCP_NATIVE_FRONTEND_PROFILE' => $frontend,
        'FORMY_MCP_NATIVE_TIMING_MODE' => $timing,
        ...($timing === 'short-session' ? ['JWT_TTL' => '4'] : []),
    ], function () use ($frontend, $timing) {
        $jwt = require __DIR__.'/../../../config/jwt.php';
        expect($jwt['ttl'])->toBe($timing === 'short-session' ? 4 : 10080);
        $modules = McpNativeIngress::launchProfile()['modules'];
        expect($modules)->toBe($frontend === 'none'
            ? ['draft_authoring', 'form_lifecycle', 'submission_exports']
            : ['draft_authoring', 'form_lifecycle', 'submission_exports', 'cancellation']);
        foreach (['native-provision', 'native-http', 'native-worker'] as $surface) {
            $config = new Repository([
                'jwt' => $jwt,
                'mcp' => ['formy' => ['operations' => ['modules' => $surface === 'native-provision' ? [] : $modules]]],
            ]);
            McpNativeIngress::assertLaunchConfiguration($config, $surface);
            $config->set('jwt.ttl', $timing === 'short-session' ? 5 : 4);
            expect(fn () => McpNativeIngress::assertLaunchConfiguration($config, $surface))->toThrow(RuntimeException::class);
        }
    });
})->with([
    'unchanged none' => ['none', 'source-default'],
    'browser source default' => ['approval-browser', 'source-default'],
    'browser short session' => ['approval-browser', 'short-session'],
]);

it('rejects missing or expanded native module composition before any provider or Auth use', function () {
    withNativeLaunchProfile([
        'FORMY_MCP_NATIVE_FRONTEND_PROFILE' => 'approval-browser', 'FORMY_MCP_NATIVE_TIMING_MODE' => 'source-default',
    ], function () {
        $config = new Repository([
            'jwt' => require __DIR__.'/../../../config/jwt.php',
            'mcp' => ['formy' => ['operations' => ['modules' => ['submission_exports', 'cancellation']]]],
        ]);
        expect(fn () => McpNativeIngress::assertLaunchConfiguration($config, 'native-http'))->toThrow(RuntimeException::class)
            ->and(fn () => McpNativeIngress::assertLaunchConfiguration($config, 'native-provision'))->toThrow(RuntimeException::class)
            ->and(fn () => McpNativeIngress::assertLaunchConfiguration($config, 'reader'))->toThrow(RuntimeException::class);
    });
});

it('refuses partial expanded and timing-incoherent fixture profiles before application boot', function (array $values) {
    withNativeLaunchProfile($values, function () {
        expect(fn () => McpNativeIngress::launchProfile())->toThrow(RuntimeException::class);
    });
})->with([
    'frontend only' => [['FORMY_MCP_NATIVE_FRONTEND_PROFILE' => 'approval-browser']],
    'timing only' => [['FORMY_MCP_NATIVE_TIMING_MODE' => 'source-default']],
    'unknown frontend' => [[
        'FORMY_MCP_NATIVE_FRONTEND_PROFILE' => 'arbitrary', 'FORMY_MCP_NATIVE_TIMING_MODE' => 'source-default',
    ]],
    'unknown timing' => [[
        'FORMY_MCP_NATIVE_FRONTEND_PROFILE' => 'approval-browser', 'FORMY_MCP_NATIVE_TIMING_MODE' => '5',
    ]],
    'none with short session' => [[
        'FORMY_MCP_NATIVE_FRONTEND_PROFILE' => 'none', 'FORMY_MCP_NATIVE_TIMING_MODE' => 'short-session', 'JWT_TTL' => '4',
    ]],
    'missing short TTL' => [[
        'FORMY_MCP_NATIVE_FRONTEND_PROFILE' => 'approval-browser', 'FORMY_MCP_NATIVE_TIMING_MODE' => 'short-session',
    ]],
    'alternate short TTL' => [[
        'FORMY_MCP_NATIVE_FRONTEND_PROFILE' => 'approval-browser', 'FORMY_MCP_NATIVE_TIMING_MODE' => 'short-session', 'JWT_TTL' => '5',
    ]],
    'noncanonical short TTL' => [[
        'FORMY_MCP_NATIVE_FRONTEND_PROFILE' => 'approval-browser', 'FORMY_MCP_NATIVE_TIMING_MODE' => 'short-session', 'JWT_TTL' => '4.0',
    ]],
    'default TTL override' => [[
        'FORMY_MCP_NATIVE_FRONTEND_PROFILE' => 'approval-browser', 'FORMY_MCP_NATIVE_TIMING_MODE' => 'source-default', 'JWT_TTL' => '4',
    ]],
    'none TTL override' => [['JWT_TTL' => '10080']],
]);

it('observes only primitive framing facts without changing the captured request', function () {
    $request = nativeFramingRequest();
    $server = $request->server->all();
    $headers = $request->headers->all();
    $sample = McpNativeIngress::framingSample($request);
    expect(strlen($request->getContent()))->toBe(165)
        ->and($sample)->toBe([
            'cgi_length_kind' => 'decimal', 'cgi_length_value' => 165,
            'http_length_kind' => 'decimal', 'http_length_value' => 165,
            'header_length_kind' => 'decimal', 'header_length_value' => 165,
            'raw_transfer_present' => false, 'raw_transfer_chunked' => false,
            'header_transfer_present' => false, 'header_transfer_chunked' => false,
            'body_bytes' => 165, 'body_sha256' => '3dae99669e0d074746df8bc1210bea63a7a919c9e90a9541c6c63158ac9e4b07',
            'real_method' => 'POST', 'effective_method' => 'POST',
        ])->and($request->server->all())->toBe($server)
        ->and($request->headers->all())->toBe($headers)
        ->and($request->getContent())->toBe(nativeFramingBody())
        ->and(json_encode($sample, JSON_THROW_ON_ERROR))->not->toContain('clientInfo', 'capabilities', 'native-framing-caf');
});

it('excludes every non-eligible request from observation', function (string $change) {
    $request = nativeFramingRequest();
    match ($change) {
        'other path' => $request->server->set('REQUEST_URI', '/mcp/'),
        'API alias' => $request->server->set('REQUEST_URI', '/api/mcp'),
        'query suffix' => $request->server->set('REQUEST_URI', '/mcp?'),
        'raw query' => $request->server->set('QUERY_STRING', 'private-canary'),
        'query bag' => $request->query->set('private-canary', 'secret'),
        'GET' => $request->setMethod('GET'),
        'noncanonical method' => $request->server->set('REQUEST_METHOD', 'post'),
        'override' => $request->headers->set('X-HTTP-Method-Override', 'DELETE'),
        'Authorization' => $request->headers->set('Authorization', ''),
        'Cookie' => $request->headers->set('Cookie', ''),
        'cookie bag' => $request->cookies->set('private-canary', 'secret'),
        'raw auth' => $request->server->set('HTTP_AUTHORIZATION', 'private-canary'),
        'redirect auth' => $request->server->set('REDIRECT_HTTP_AUTHORIZATION', 'private-canary'),
        'basic user' => $request->server->set('PHP_AUTH_USER', 'private-canary'),
        'basic password' => $request->server->set('PHP_AUTH_PW', 'private-canary'),
        'raw cookie' => $request->server->set('HTTP_COOKIE', 'private-canary'),
        'different digest' => $request = Request::create('/mcp', 'POST', content: str_replace('native-framing', 'native-framinx', nativeFramingBody())),
        'different size' => $request = Request::create('/mcp', 'POST', content: nativeFramingBody().' '),
    };
    expect(McpNativeIngress::framingSample($request))->toBeNull();
})->with(['other path', 'API alias', 'query suffix', 'raw query', 'query bag', 'GET', 'noncanonical method', 'override',
    'Authorization', 'Cookie', 'cookie bag', 'raw auth', 'redirect auth', 'basic user', 'basic password',
    'raw cookie', 'different digest', 'different size']);

it('distinguishes source length categories without disclosing invalid values', function (mixed $length, string $kind, ?int $canonical) {
    $request = nativeFramingRequest();
    $request->server->set('CONTENT_LENGTH', $length);
    $sample = McpNativeIngress::framingSample($request);
    expect($sample['cgi_length_kind'])->toBe($kind)
        ->and($sample['cgi_length_value'])->toBe($canonical)
        ->and($sample['http_length_value'])->toBe(165)
        ->and($sample['header_length_value'])->toBe(165)
        ->and(json_encode($sample, JSON_THROW_ON_ERROR))->not->toContain('private-canary');
})->with([
    [null, 'null', null], ['', 'empty', null], ['0', 'decimal', 0], [165, 'decimal', 165],
    ['000165', 'decimal', 165], ['262144', 'decimal', 262144], ['262145', 'oversized', null],
    ['99999999999999999999999999', 'oversized', null], ['private-canary', 'invalid', null],
    [['private-canary'], 'invalid', null], [false, 'invalid', null], [165.0, 'invalid', null],
    [' 165', 'invalid', null], ['-1', 'invalid', null], [-1, 'invalid', null],
]);

it('keeps raw CGI HTTP and HeaderBag facts distinct', function () {
    $request = nativeFramingRequest();
    $request->server->remove('CONTENT_LENGTH');
    $request->server->remove('HTTP_CONTENT_LENGTH');
    $request->headers->set('Content-Length', '');
    $request->server->set('HTTP_TRANSFER_ENCODING', 'chunked');
    $request->headers->set('Transfer-Encoding', ['chunked', 'private-canary']);
    $sample = McpNativeIngress::framingSample($request);
    expect($sample['cgi_length_kind'])->toBe('absent')
        ->and($sample['http_length_kind'])->toBe('absent')
        ->and($sample['header_length_kind'])->toBe('empty')
        ->and($sample['raw_transfer_present'])->toBeTrue()
        ->and($sample['raw_transfer_chunked'])->toBeTrue()
        ->and($sample['header_transfer_present'])->toBeTrue()
        ->and($sample['header_transfer_chunked'])->toBeFalse()
        ->and(json_encode($sample, JSON_THROW_ON_ERROR))->not->toContain('private-canary');
    $request->headers->set('Transfer-Encoding', 'chunked');
    expect(McpNativeIngress::framingSample($request)['header_transfer_chunked'])->toBeTrue();
});

it('requires the owned FPM fixture guard before observer file access', function () {
    expect(fn () => McpNativeIngress::observeFraming(nativeFramingRequest()))
        ->toThrow(RuntimeException::class, 'The owned live-browser runtime guard failed.');
});

it('rejects unknown duplicate surplus or privacy-bearing artifact shapes', function (string $change) {
    $sample = ['ordinal' => 1, ...McpNativeIngress::framingSample(nativeFramingRequest())];
    $artifact = ['version' => 1, 'samples' => [$sample]];
    match ($change) {
        'extra field' => $artifact['private-canary'] = 'secret',
        'extra sample field' => $artifact['samples'][0]['body'] = 'private-canary',
        'wrong version' => $artifact['version'] = 2,
        'wrong method' => $artifact['samples'][0]['effective_method'] = 'DELETE',
        'wrong digest' => $artifact['samples'][0]['body_sha256'] = str_repeat('a', 64),
        'wrong body size' => $artifact['samples'][0]['body_bytes'] = 164,
        'raw length' => $artifact['samples'][0]['cgi_length_value'] = '165',
        'unknown kind' => $artifact['samples'][0]['cgi_length_kind'] = 'private-canary',
        'out of range' => $artifact['samples'][0]['cgi_length_value'] = 262145,
        'invalid with value' => $artifact['samples'][0]['cgi_length_kind'] = 'invalid',
        'nonboolean' => $artifact['samples'][0]['raw_transfer_present'] = 1,
        'impossible transfer' => $artifact['samples'][0]['raw_transfer_chunked'] = true,
        'duplicate ordinal' => $artifact['samples'][] = $sample,
        'surplus' => $artifact['samples'] = [$sample, ['ordinal' => 2, ...array_slice($sample, 1)], ['ordinal' => 3, ...array_slice($sample, 1)]],
    };
    expect(fn () => McpNativeIngress::framingArtifact(json_encode($artifact, JSON_THROW_ON_ERROR)))
        ->toThrow(RuntimeException::class);
})->with(['extra field', 'extra sample field', 'wrong version', 'wrong method', 'wrong digest', 'wrong body size',
    'raw length', 'unknown kind', 'out of range', 'invalid with value', 'nonboolean', 'impossible transfer', 'duplicate ordinal', 'surplus']);

it('rejects duplicate JSON keys whitespace and bytes beyond the private artifact bound', function () {
    foreach (['{"version":1,"version":1,"samples":[]}', '{"version":1,"samples":[]} ', str_repeat('x', 2049)] as $wire) {
        expect(fn () => McpNativeIngress::framingArtifact($wire))->toThrow(RuntimeException::class);
    }
    expect(McpNativeIngress::framingArtifact('{"version":1,"samples":[]}'))->toBe(['version' => 1, 'samples' => []]);
});

it('appends at most two canonical samples under an exclusive private-file lock', function () {
    $path = realpath(tempnam(sys_get_temp_dir(), 'formy-native-framing-'));
    $append = new ReflectionMethod(McpNativeIngress::class, 'appendFramingSample');
    $sample = McpNativeIngress::framingSample(nativeFramingRequest());
    try {
        chmod($path, 0600);
        file_put_contents($path, nativeFramingWire([]));
        $lock = fopen($path, 'r+b');
        try {
            expect(flock($lock, LOCK_EX | LOCK_NB))->toBeTrue()
                ->and(fn () => $append->invoke(null, $path, $sample))->toThrow(RuntimeException::class)
                ->and(file_get_contents($path))->toBe(nativeFramingWire([]));
        } finally {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
        $append->invoke(null, $path, $sample);
        $append->invoke(null, $path, $sample);
        $wire = file_get_contents($path);
        expect(array_column(McpNativeIngress::framingArtifact($wire)['samples'], 'ordinal'))->toBe([1, 2])
            ->and(strlen($wire))->toBeLessThanOrEqual(2048)
            ->and(fileperms($path) & 07777)->toBe(0600)
            ->and(fn () => $append->invoke(null, $path, $sample))->toThrow(RuntimeException::class)
            ->and(file_get_contents($path))->toBe($wire);
        chmod($path, 0644);
        expect(fn () => $append->invoke(null, $path, $sample))->toThrow(RuntimeException::class)
            ->and(file_get_contents($path))->toBe($wire);
    } finally {
        unlink($path);
    }
});

it('reports only bounded source hashes and line numbers without exception data', function () {
    $diagnostic = McpNativeIngress::failureDiagnostic(new RuntimeException('private-password-and-query-canary'));
    expect(array_keys($diagnostic))->toBe(['class_sha256', 'frames'])
        ->and($diagnostic['class_sha256'])->toBe(hash('sha256', RuntimeException::class))
        ->and($diagnostic['frames'][0]['file_sha256'])->toBe(hash('sha256', 'api/tests/Unit/McpNativeIngress/McpNativeIngressSourceTest.php'))
        ->and(count($diagnostic['frames']))->toBeLessThanOrEqual(6)
        ->and(json_encode($diagnostic, JSON_THROW_ON_ERROR))->not->toContain('private-password', 'RuntimeException', __FILE__);
    foreach ($diagnostic['frames'] as $frame) {
        expect(array_keys($frame))->toBe(['file_sha256', 'line'])
            ->and($frame['line'])->toBeInt()->toBeGreaterThan(0)->toBeLessThan(1000000);
    }
});

it('keeps a finite native profile with the maintained IPv4 callback policy', function () {
    $input = McpNativeIngress::clientProfile();
    $config = new McpClientConfiguration(new Repository([
        'mcp' => ['formy' => ['clients' => ['profiles' => [$input], 'cache_store' => 'database']]],
        'cache' => ['stores' => ['database' => ['driver' => 'database']]],
    ]));
    $profile = $config->profiles()->get('native-ingress');
    expect($profile->scopeCeiling)->toBe([
        'mcp:use', 'context.read', 'forms.metadata.read', 'data.export', 'submissions.read',
        'operations.read', 'artifacts.read', 'data.sensitive.read', 'operations.cancel',
    ])->and($config->cacheStore())->toBe('database')
        ->and($profile->applicationType)->toBe('native')
        ->and($profile->tokenEndpointAuthMethod)->toBe('none')
        ->and($profile->dynamic)->toBeTrue()
        ->and($profile->localhostPorts)->toBeFalse()
        ->and($profile->cimdIdentifiers)->toBe([])
        ->and($profile->maxClients)->toBe(20)
        ->and($profile->acceptsRedirect('http://127.0.0.1:32123/callback'))->toBeTrue()
        ->and($profile->acceptsRedirect('http://localhost:32123/callback'))->toBeFalse()
        ->and($profile->acceptsRedirect('http://[::1]:32123/callback'))->toBeFalse()
        ->and($profile->acceptsRedirect('http://127.0.0.1:32123/complete'))->toBeFalse();
    $input['scope_ceiling'][] = 'workspace.admin';
    expect(McpNativeIngress::clientProfile()['scope_ceiling'])->not->toContain('workspace.admin');
});

it('accepts only an empty object for the closed no-input actions', function (string $action) {
    expect(McpNativeIngress::commandInput($action, '{}'))->toBe([]);
    foreach (['[]', 'null', 'true', '1', '""', '{"operation":"anything"}', '{"force":true}'] as $wire) {
        expect(fn () => McpNativeIngress::commandInput($action, $wire))->toThrow(RuntimeException::class);
    }
})->with(['database', 'migrate', 'initialize-empty', 'describe-runtime']);

it('requires the exact two named actors without selecting a policy or grant', function () {
    $input = ['actors' => ['primary' => str_repeat('a', 32), 'secondary' => str_repeat('b', 100)], 'sentinel' => str_repeat('f', 64)];
    expect(McpNativeIngress::commandInput('seed', json_encode($input, JSON_THROW_ON_ERROR)))->toBe($input);
});

it('rejects malformed or expanded actor source inputs', function (array $input) {
    expect(fn () => McpNativeIngress::commandInput('seed', json_encode($input, JSON_THROW_ON_ERROR)))
        ->toThrow(RuntimeException::class);
})->with([
    'empty actors' => [['actors' => [], 'sentinel' => str_repeat('f', 64)]],
    'missing secondary' => [['actors' => ['primary' => str_repeat('a', 32)], 'sentinel' => str_repeat('f', 64)]],
    'unknown actor' => [['actors' => ['primary' => str_repeat('a', 32), 'admin' => str_repeat('b', 32)], 'sentinel' => str_repeat('f', 64)]],
    'short password' => [['actors' => ['primary' => str_repeat('a', 31), 'secondary' => str_repeat('b', 32)], 'sentinel' => str_repeat('f', 64)]],
    'oversized password' => [['actors' => ['primary' => str_repeat('a', 101), 'secondary' => str_repeat('b', 32)], 'sentinel' => str_repeat('f', 64)]],
    'nonstring password' => [['actors' => ['primary' => true, 'secondary' => str_repeat('b', 32)], 'sentinel' => str_repeat('f', 64)]],
    'wrong sentinel' => [['actors' => ['primary' => str_repeat('a', 32), 'secondary' => str_repeat('b', 32)], 'sentinel' => str_repeat('F', 64)]],
    'policy override' => [['actors' => ['primary' => str_repeat('a', 32), 'secondary' => str_repeat('b', 32)], 'sentinel' => str_repeat('f', 64), 'profile' => 'all']],
]);

it('accepts finite source coordinates but no caller row payload', function () {
    $input = ['selected_forms' => nativeIngressSourceSelection()];
    expect(McpNativeIngress::commandInput('seed-export-rows', json_encode($input, JSON_THROW_ON_ERROR)))->toBe($input);
});

it('rejects altered or ambiguous source-row selections', function (string $change) {
    $input = ['selected_forms' => nativeIngressSourceSelection()];
    match ($change) {
        'extra root' => $input['rows'] = [],
        'extra coordinate' => $input['selected_forms']['primary']['field_ids'] = ['name'],
        'extra actor' => $input['selected_forms']['admin'] = $input['selected_forms']['primary'],
        'same actor' => $input['selected_forms']['secondary']['user_id'] = 1,
        'same workspace' => $input['selected_forms']['secondary']['workspace_id'] = 2,
        'same form' => $input['selected_forms']['secondary']['form_id'] = 3,
        'string' => $input['selected_forms']['primary']['user_id'] = '1',
        'zero' => $input['selected_forms']['primary']['user_id'] = 0,
        'negative' => $input['selected_forms']['primary']['user_id'] = -1,
        'unsafe integer' => $input['selected_forms']['primary']['user_id'] = 9007199254740992,
        'array' => $input['selected_forms']['primary'] = [1, 2, 3],
        'missing' => $input['selected_forms']['primary'] = ['user_id' => 1, 'form_id' => 3],
    };
    expect(fn () => McpNativeIngress::commandInput('seed-export-rows', json_encode($input, JSON_THROW_ON_ERROR)))
        ->toThrow(RuntimeException::class);
})->with(['extra root', 'extra coordinate', 'extra actor', 'same actor', 'same workspace', 'same form',
    'string', 'zero', 'negative', 'unsafe integer', 'array', 'missing']);

it('limits worker input to a canonical operation identifier', function () {
    $id = '11111111-1111-4111-8111-111111111111';
    expect(McpNativeIngress::commandInput('worker-once', json_encode(['operation_id' => $id], JSON_THROW_ON_ERROR)))
        ->toBe(['operation_id' => $id]);
    foreach ([
        '{}', '[]', '{"operation_id":true}', '{"operation_id":"../worker"}',
        json_encode(['operation_id' => $id, 'approved' => true], JSON_THROW_ON_ERROR),
        json_encode(['operation_id' => $id."\n"], JSON_THROW_ON_ERROR),
    ] as $wire) {
        expect(fn () => McpNativeIngress::commandInput('worker-once', $wire))->toThrow(RuntimeException::class);
    }
});

it('rejects unsupported actions oversize input and malformed JSON without booting an application', function () {
    expect(fn () => McpNativeIngress::commandInput('activate', '{}'))->toThrow(RuntimeException::class)
        ->and(fn () => McpNativeIngress::commandInput('migrate', str_repeat(' ', 4095).'{}'))->toThrow(RuntimeException::class)
        ->and(fn () => McpNativeIngress::commandInput('migrate', '{'))->toThrow(JsonException::class)
        ->and(fn () => McpNativeIngress::commandInput('seed', '{"actors":[[[[[[[[]]]]]]]]}'))->toThrow(JsonException::class)
        ->and(McpNativeIngress::commandInput('migrate', str_repeat(' ', 4094).'{}'))->toBe([]);
});

it('keeps the fixed exact-byte source recipe separate from command input', function () {
    $rows = McpNativeIngress::sourceRows();
    expect($rows)->toHaveCount(4)
        ->and(array_column($rows, 'name'))->toBe(['comma,value', 'quote"value', "line one\r\nline two\ncaf\u{00e9}", ''])
        ->and(array_map(static fn (array $row): mixed => $row['lines'][0]['amount'], $rows))->toBe([0, 12.5, -2, null])
        ->and(bin2hex($rows[2]['name']))->toBe('6c696e65206f6e650d0a6c696e652074776f0a636166c3a9');
    $rows[0]['name'] = 'caller change';
    expect(McpNativeIngress::sourceRows()[0]['name'])->toBe('comma,value');
});

function nativeIngressSourceQueue(): array
{
    $jobs = [];
    foreach ([
        AnnounceUserRegistered::class => 2,
        AnnounceFormLifecycle::class => 4,
        CheckFormSafety::class => 4,
    ] as $name => $count) {
        for ($index = 0; $index < $count; $index++) {
            $jobs[] = (object) ['id' => count($jobs) + 1, 'queue' => 'default', 'attempts' => 0, 'reserved_at' => null,
                'payload' => json_encode(['displayName' => $name], JSON_THROW_ON_ERROR)];
        }
    }

    return $jobs;
}

it('requires the exact ordinary source callback queue without executing or discarding it', function () {
    $jobs = nativeIngressSourceQueue();
    $before = serialize($jobs);
    McpNativeIngress::assertSourceQueue($jobs);
    expect(serialize($jobs))->toBe($before);
});

it('reports real known callback counts without callback names or payloads on mismatch', function () {
    $jobs = nativeIngressSourceQueue();
    array_pop($jobs);
    try {
        McpNativeIngress::assertSourceQueue($jobs);
        test()->fail('The incomplete queue must be rejected.');
    } catch (RuntimeException $exception) {
        $diagnostic = McpNativeIngress::failureDiagnostic($exception);
        expect($diagnostic['queue_counts'])->toBe([
            'total' => 9, 'registration' => 2, 'form_lifecycle' => 4, 'form_safety' => 3, 'unknown' => 0,
        ])->and(json_encode($diagnostic, JSON_THROW_ON_ERROR))->not->toContain('payload', 'displayName', AnnounceUserRegistered::class);
    }
});

it('rejects absent changed reserved or MCP source callbacks', function (string $change) {
    $jobs = nativeIngressSourceQueue();
    match ($change) {
        'empty' => $jobs = [],
        'extra' => $jobs[] = clone $jobs[0],
        'duplicate id' => $jobs[1]->id = $jobs[0]->id,
        'reserved' => $jobs[0]->reserved_at = 1,
        'attempted' => $jobs[0]->attempts = 1,
        'mcp queue' => $jobs[0]->queue = 'mcp-effects',
        'wrong count' => $jobs[0]->payload = $jobs[2]->payload,
        'unreviewed callback' => $jobs[0]->payload = '{"displayName":"unreviewed"}',
    };
    expect(fn () => McpNativeIngress::assertSourceQueue($jobs))->toThrow(RuntimeException::class);
})->with(['empty', 'extra', 'duplicate id', 'reserved', 'attempted', 'mcp queue', 'wrong count', 'unreviewed callback']);

it('refuses a prebound client authority before resolving auth or touching the database', function () {
    $previous = Container::getInstance();
    try {
        $app = new Application();
        $app->bind('auth', static fn () => throw new LogicException('Auth must not resolve in this unit.'));
        $app->bind('db', static fn () => throw new LogicException('Database must not resolve in this unit.'));
        $app->instance(McpClientProfiles::class, new McpClientProfiles([]));
        expect(fn () => McpNativeIngress::configureBeforeProviders($app, 'native-worker'))
            ->toThrow(RuntimeException::class, 'The owned live-browser runtime guard failed.')
            ->and($app->resolved('auth'))->toBeFalse()
            ->and($app->resolved('db'))->toBeFalse();
    } finally {
        Container::setInstance($previous);
    }
});

it('does not initialize seed describe or work through an unbooted application', function () {
    $previous = Container::getInstance();
    try {
        $app = new Application();
        $app->bind('db', static fn () => throw new LogicException('Database must not resolve in this unit.'));
        expect(fn () => McpNativeIngress::initializeEmptyPolicy($app))->toThrow(RuntimeException::class)
            ->and(fn () => McpNativeIngress::seedExportRows($app, nativeIngressSourceSelection()))->toThrow(RuntimeException::class)
            ->and(fn () => McpNativeIngress::describeRuntime($app))->toThrow(RuntimeException::class)
            ->and(fn () => McpNativeIngress::workOne($app, '11111111-1111-4111-8111-111111111111'))->toThrow(RuntimeException::class)
            ->and($app->resolved('db'))->toBeFalse();
    } finally {
        Container::setInstance($previous);
    }
});

it('keeps real fixture lifecycle policy and row-write seams without a deployed fixture route', function () {
    $helper = file_get_contents((new ReflectionClass(McpNativeIngress::class))->getFileName());
    $fixture = file_get_contents(__DIR__.'/../../Mcp/Fixtures/native-ingress.php');
    expect($helper)->toContain(
        '$row->save()',
        'RepeaterSnapshot::capture',
        "'mcp:oauth-policy'",
        "'initialize-empty'",
        'new NullOutput',
        "'catalogue_kind' => 'registered-contracts-not-credential-discovery'",
        "'native_generation' => 0"
    )
        ->not->toContain('McpClientScopes::known', 'McpOperation::factory', 'Queue::fake', '->boot(')
        ->and($fixture)->toContain(
            '$request = Request::capture();',
            'McpNativeIngress::observeFraming($request);',
            '$kernel->handle($request)',
            '$response->send()',
            '$kernel->terminate($request, $response)',
            'FORMY_MCP_NATIVE_PROVISION',
            'McpNativeIngress::launchProfile();',
            'stream_get_contents(STDIN, 4097)'
        )
        ->and(McpNativeIngress::ACTIONS)->toBe([
            'database', 'migrate', 'seed', 'initialize-empty', 'seed-export-rows', 'describe-runtime', 'worker-once',
        ]);
    expect(strpos($fixture, 'McpNativeIngress::observeFraming($request);'))
        ->toBeLessThan(strpos($fixture, '$kernel->handle($request)'));
    expect(strpos($fixture, 'McpNativeIngress::launchProfile();'))
        ->toBeLessThan(strpos($fixture, 'McpLiveBrowser::application('));
    $application = new ReflectionMethod(McpLiveBrowser::class, 'application');
    $lines = file($application->getFileName());
    $method = implode('', array_slice($lines, $application->getStartLine() - 1, $application->getEndLine() - $application->getStartLine() + 1));
    expect($method)->toContain(
        "['reader', 'native-http', 'native-worker', 'native-provision']",
        'McpNativeIngress::configureBeforeProviders($app, $surface)',
        'afterBootstrapping(LoadConfiguration::class'
    );
});
