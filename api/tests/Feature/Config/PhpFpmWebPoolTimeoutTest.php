<?php

use Symfony\Component\Process\Process;

/**
 * Runs the entrypoint's apply_php_fpm_pool_configuration with its pool files
 * redirected into a temporary directory, and returns the named pool file
 * ([www] by default).
 */
function webPoolConfiguration(array $env = [], string $file = 'zzz-formy-pool.conf'): string
{
    $dir = sys_get_temp_dir().'/formy-fpm-pool-'.bin2hex(random_bytes(4));
    mkdir($dir);
    $definitions = preg_replace('/\nmain "\$@"\s*$/', '', file_get_contents(base_path('../docker/php-fpm-entrypoint')));
    $definitions = str_replace('/usr/local/etc/php-fpm.d/', $dir.'/', $definitions, $replaced);
    expect($replaced)->toBe(3);

    try {
        (new Process(['bash', '-c', $definitions."\napply_php_fpm_pool_configuration\n"], env: $env))->mustRun();

        return file_get_contents($dir.'/'.$file);
    } finally {
        array_map('unlink', glob($dir.'/*'));
        rmdir($dir);
    }
}

it('ends a [www] request that outlives every nginx wait for it', function () {
    $pool = webPoolConfiguration();
    preg_match('/^request_terminate_timeout = (\d+)s$/m', $pool, $terminate);
    expect($terminate)->not->toBeEmpty();

    preg_match_all('/fastcgi_read_timeout (\d+)s;/', file_get_contents(base_path('../docker/nginx.prod.conf')), $waits);
    expect($waits[1])->not->toBeEmpty()
        ->and((int) $terminate[1])->toBeGreaterThan(max(array_map('intval', $waits[1])));

    expect(webPoolConfiguration(['PHP_FPM_REQUEST_TERMINATE_TIMEOUT' => '200s']))
        ->toContain("request_terminate_timeout = 200s\n");
});

it('gives the MCP surface a small low-priority pool of its own that nginx routes it to', function () {
    $pool = webPoolConfiguration(file: 'zzz-formy-mcp-pool.conf');
    expect($pool)->toStartWith("[mcp]\n")
        ->toContain("listen = 127.0.0.1:9002\n", "pm = static\n", "pm.max_children = 2\n", "process.priority = 10\n")
        ->not->toContain('access.log');
    preg_match('/^request_terminate_timeout = (\d+)s$/m', $pool, $terminate);
    expect((int) ($terminate[1] ?? 0))->toBeGreaterThan(120);

    expect(webPoolConfiguration(['PHP_FPM_MCP_CHILDREN' => '3', 'PHP_FPM_MCP_PRIORITY' => '5'], 'zzz-formy-mcp-pool.conf'))
        ->toContain("pm.max_children = 3\n", "process.priority = 5\n");
    // The [www] pool keeps its own size.
    expect(webPoolConfiguration())->toContain("[www]\n", "pm.max_children = 10\n");

    // Every MCP location passes to that pool, and nothing else does.
    $nginx = file_get_contents(base_path('../docker/nginx.prod.conf'));
    preg_match_all('/location ([^{]+)\{(.*?)\n    \}/s', $nginx, $locations, PREG_SET_ORDER);
    $mcp = array_filter($locations, fn (array $location) => str_contains($location[2], 'access_log /dev/stdout mcp_safe;')
        && str_contains($location[2], 'fastcgi_pass'));
    expect($mcp)->toHaveCount(2);
    foreach ($mcp as $location) {
        expect($location[2])->toContain('fastcgi_pass 127.0.0.1:9002;');
    }
    expect(substr_count($nginx, 'fastcgi_pass 127.0.0.1:9002;'))->toBe(2);
});
