<?php

use App\Providers\AppServiceProvider;

it('keeps destructive database tests confined to explicitly safe connections', function (array $connection, bool $optedIn, bool $safe) {
    $originalDatabase = config('database');
    $originalOptIn = getenv('FORMY_EMAIL_TEST_DATABASE');

    try {
        putenv($optedIn ? 'FORMY_EMAIL_TEST_DATABASE=pgsql' : 'FORMY_EMAIL_TEST_DATABASE');
        config()->set('database.default', 'safety-probe');
        config()->set('database.connections.safety-probe', $connection);

        $provider = new AppServiceProvider(app());
        $guard = new ReflectionMethod($provider, 'ensureSafeTestingDatabase');
        $invoke = fn () => $guard->invoke($provider);

        if ($safe) {
            expect($invoke())->toBeNull();
        } else {
            expect($invoke)->toThrow(RuntimeException::class);
        }
    } finally {
        config()->set('database', $originalDatabase);
        putenv($originalOptIn === false
            ? 'FORMY_EMAIL_TEST_DATABASE'
            : 'FORMY_EMAIL_TEST_DATABASE='.$originalOptIn);
    }
})->with(function () {
    $postgres = [
        'driver' => 'pgsql',
        'host' => '127.0.0.1',
        'database' => 'formy_email_test',
        'url' => '',
    ];

    return [
        'in-memory SQLite remains allowed' => [['driver' => 'sqlite', 'database' => ':memory:'], false, true],
        'named SQLite test file remains allowed' => [['driver' => 'sqlite', 'database' => '/tmp/formy-test.sqlite'], false, true],
        'ordinary SQLite file remains forbidden' => [['driver' => 'sqlite', 'database' => '/tmp/formy.sqlite'], false, false],
        'SQLite URL override remains forbidden' => [['driver' => 'sqlite', 'database' => ':memory:', 'url' => 'sqlite:///tmp/formy.sqlite'], false, false],
        'requested Postgres cannot fall back to SQLite' => [['driver' => 'sqlite', 'database' => ':memory:'], true, false],
        'Postgres still requires explicit opt-in' => [$postgres, false, false],
        'explicit disposable Postgres database' => [$postgres, true, true],
        'localhost Postgres database' => [array_replace($postgres, ['host' => 'localhost']), true, true],
        'IPv6 loopback Postgres database' => [array_replace($postgres, ['host' => '::1']), true, true],
        'production database name is forbidden' => [array_replace($postgres, ['database' => 'formy']), true, false],
        'arbitrary test database is forbidden' => [array_replace($postgres, ['database' => 'another_test']), true, false],
        'remote host is forbidden' => [array_replace($postgres, ['host' => 'database.example.invalid']), true, false],
        'host array is forbidden' => [array_replace($postgres, ['host' => ['127.0.0.1']]), true, false],
        'URL override is forbidden' => [array_replace($postgres, ['url' => 'postgresql://database.example.invalid/formy']), true, false],
        'read replica override is forbidden' => [array_replace($postgres, ['read' => ['host' => 'database.example.invalid']]), true, false],
        'write replica override is forbidden' => [array_replace($postgres, ['write' => ['host' => 'database.example.invalid']]), true, false],
        'other drivers remain forbidden' => [array_replace($postgres, ['driver' => 'mysql']), true, false],
    ];
});
