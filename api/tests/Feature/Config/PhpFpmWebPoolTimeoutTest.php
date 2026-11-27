<?php

use Symfony\Component\Process\Process;

/**
 * Runs the entrypoint's apply_php_fpm_pool_configuration with its pool files
 * redirected into a temporary directory, and returns the [www] pool file.
 */
function webPoolConfiguration(array $env = []): string
{
    $dir = sys_get_temp_dir().'/formy-fpm-pool-'.bin2hex(random_bytes(4));
    mkdir($dir);
    $definitions = preg_replace('/\nmain "\$@"\s*$/', '', file_get_contents(base_path('../docker/php-fpm-entrypoint')));
    $definitions = str_replace('/usr/local/etc/php-fpm.d/', $dir.'/', $definitions, $replaced);
    expect($replaced)->toBe(2);

    try {
        (new Process(['bash', '-c', $definitions."\napply_php_fpm_pool_configuration\n"], env: $env))->mustRun();

        return file_get_contents($dir.'/zzz-formy-pool.conf');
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
