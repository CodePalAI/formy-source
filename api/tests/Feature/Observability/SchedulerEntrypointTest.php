<?php

use Symfony\Component\Process\Process;

it('releases orphaned schedule mutexes without ever blocking the scheduler', function (string $artisanExit, bool $warned) {
    $entrypoint = file_get_contents(base_path('../docker/php-fpm-entrypoint'));
    $definitions = preg_replace('/\nmain "\$@"\s*$/', '', $entrypoint);
    $probe = <<<'BASH'

php() {
    printf 'ARTISAN:%s\n' "$*"
    return "$ARTISAN_EXIT"
}
release_orphaned_schedule_mutexes
printf 'STATUS:%s\n' "$?"
BASH;
    $process = new Process(['bash', '-c', $definitions.$probe], env: ['ARTISAN_EXIT' => $artisanExit]);
    $process->run();

    expect($process->getOutput())->toContain('ARTISAN:./artisan schedule:clear-cache')
        ->toContain('STATUS:0')
        ->and(str_contains($process->getErrorOutput(), 'could not release schedule mutexes'))->toBe($warned);
})->with([
    'released' => ['0', false],
    'cache unavailable' => ['1', true],
]);

it('releases orphaned schedule mutexes only in the scheduler role, before it starts', function () {
    $entrypoint = file_get_contents(base_path('../docker/php-fpm-entrypoint'));

    preg_match('/if \[ "\$ROLE" = "api" \]; then(.*?)exec "\$@"/s', $entrypoint, $api);
    preg_match('/elif \[ "\$ROLE" = "scheduler" \]; then(.*?)exec "\$@"/s', $entrypoint, $scheduler);
    preg_match('/elif \[ "\$ROLE" = "worker" \]; then(.*?)exec "\$@"/s', $entrypoint, $worker);

    expect($scheduler[1])->toContain('release_orphaned_schedule_mutexes')
        ->and($api[1])->not->toContain('release_orphaned_schedule_mutexes')
        ->and($worker[1])->not->toContain('release_orphaned_schedule_mutexes');
});

it('checks the native entitlement state on boot without ever blocking the scheduler', function (string $artisanExit, bool $warned) {
    $entrypoint = file_get_contents(base_path('../docker/php-fpm-entrypoint'));
    $definitions = preg_replace('/\nmain "\$@"\s*$/', '', $entrypoint);
    $probe = <<<'BASH'

php() {
    printf 'ARTISAN:%s\n' "$*"
    return "$ARTISAN_EXIT"
}
check_native_entitlement_state
printf 'STATUS:%s\n' "$?"
BASH;
    $process = new Process(['bash', '-c', $definitions.$probe], env: ['ARTISAN_EXIT' => $artisanExit]);
    $process->run();

    expect($process->getOutput())->toContain('ARTISAN:./artisan native-entitlements:check')
        ->toContain('STATUS:0')
        ->and(str_contains($process->getErrorOutput(), 'native entitlement state is stale'))->toBe($warned);
})->with([
    'current' => ['0', false],
    'stale' => ['1', true],
]);

it('checks the native entitlement state only in the scheduler role, before it starts', function () {
    // A scheduled command's output goes to /dev/null, so this boot run is the
    // one CloudWatch sees, and the scheduler restarts on every deploy.
    $entrypoint = file_get_contents(base_path('../docker/php-fpm-entrypoint'));

    preg_match('/if \[ "\$ROLE" = "api" \]; then(.*?)exec "\$@"/s', $entrypoint, $api);
    preg_match('/elif \[ "\$ROLE" = "scheduler" \]; then(.*?)exec "\$@"/s', $entrypoint, $scheduler);
    preg_match('/elif \[ "\$ROLE" = "worker" \]; then(.*?)exec "\$@"/s', $entrypoint, $worker);

    expect($scheduler[1])->toContain('check_native_entitlement_state')
        ->and($api[1])->not->toContain('check_native_entitlement_state')
        ->and($worker[1])->not->toContain('check_native_entitlement_state');
});

it('gives only the scheduler a revalidating CLI file cache', function (string $role, array $env, bool $cached) {
    $entrypoint = file_get_contents(base_path('../docker/php-fpm-entrypoint'));
    $definitions = preg_replace('/\nmain "\$@"\s*$/', '', $entrypoint);
    $dir = sys_get_temp_dir().'/formy-opcache-test-'.bin2hex(random_bytes(4));
    $ini = $dir.'.ini';
    $probe = "\nPHP_CUSTOM_CONFIG_FILE=".escapeshellarg($ini)."\napply_opcache_configuration ".escapeshellarg($role)."\n";
    $process = new Process(['bash', '-c', $definitions.$probe], env: $env + [
        'APP_ENV' => 'production',
        'PHP_OPCACHE_CLI_FILE_CACHE_DIR' => $dir,
    ]);
    $process->mustRun();
    $config = file_get_contents($ini);
    @unlink($ini);

    if ($cached) {
        expect($config)->toContain('opcache.enable_cli = 1')
            ->toContain("opcache.file_cache = {$dir}")
            ->toContain('opcache.file_cache_only = 1')
            ->toContain('opcache.validate_timestamps = 1')
            ->toContain('opcache.revalidate_freq = 0')
            ->and(is_dir($dir))->toBeTrue();
        @rmdir($dir);
    } else {
        expect($config)->toContain('opcache.enable_cli = 0')
            ->not->toContain('opcache.file_cache')
            ->toContain('opcache.validate_timestamps = 0')
            ->and(is_dir($dir))->toBeFalse();
    }
})->with([
    'scheduler' => ['scheduler', [], true],
    'scheduler, switched off' => ['scheduler', ['PHP_OPCACHE_CLI_FILE_CACHE' => '0'], false],
    'api' => ['api', [], false],
    'worker' => ['worker', [], false],
]);
