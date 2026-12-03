<?php

it('consumes only buffered reserved write transfer codings in every nginx configuration', function (
    string $configuration,
    int $locations,
    string $request,
    bool $consumed,
) {
    $source = file_get_contents(dirname(__DIR__, 6).'/docker/'.$configuration);
    $uri = $configuration === 'nginx.prod.conf' ? 'uri' : 'original_uri';
    $map = '/map "\$request_method:\$'.$uri.'" \$mcp_fastcgi_transfer_encoding \{\s*'
        .'default \$http_transfer_encoding;\s*~\*(?<pattern>[^\s]+) "";\s*\}/';
    expect(preg_match($map, $source, $matches))->toBe(1);
    expect(preg_match('#'.$matches['pattern'].'#i', $request))->toBe($consumed ? 1 : 0)
        ->and(substr_count($source, 'fastcgi_param HTTP_TRANSFER_ENCODING $mcp_fastcgi_transfer_encoding if_not_empty;'))
        ->toBe($locations)
        ->and(substr_count($source, 'fastcgi_request_buffering on;'))->toBe($locations);
    if ($uri === 'original_uri') {
        expect(preg_match('/set \$original_uri \$uri;\s*try_files/', $source))->toBe(1);
    }
})->with([
    'production' => ['nginx.prod.conf', 2],
    'self-hosted' => ['nginx.conf', 1],
    'development' => ['nginx.dev.conf', 1],
])->with([
    'resource post' => ['POST:/mcp', true],
    'prefixed resource post' => ['POST:/api/mcp', true],
    'control post' => ['POST:/mcp/oauth/token', true],
    'case-insensitive control' => ['POST:/mcp/OAUTH/token', true],
    'control put' => ['PUT:/mcp/connections/id', true],
    'control patch' => ['PATCH:/mcp/connections/id', true],
    'control delete' => ['DELETE:/mcp/connections/id', true],
    'resource metadata write' => ['POST:/.well-known/oauth-protected-resource/mcp', true],
    'issuer metadata write' => ['POST:/api/.well-known/oauth-authorization-server', true],
    'artifact read' => ['GET:/mcp/artifacts/id/content', false],
    'prefixed artifact read' => ['GET:/api/mcp/artifacts/id/content', false],
    'artifact head' => ['HEAD:/mcp/artifacts/id/content', false],
    'metadata read' => ['GET:/.well-known/oauth-protected-resource/mcp', false],
    'resource read' => ['GET:/mcp', false],
    'resource preflight' => ['OPTIONS:/mcp', false],
    'ordinary api' => ['POST:/api/forms/id', false],
    'ordinary metadata' => ['POST:/.well-known/unrelated', false],
    'not a reserved prefix' => ['POST:/mcpp', false],
]);
