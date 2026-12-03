<?php

use App\Models\User;
use App\Service\Auth\UserAuthorizationLock;
use Illuminate\Database\ConnectionResolver;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\MariaDbConnection;
use Illuminate\Database\MySqlConnection;
use Illuminate\Database\PostgresConnection;
use Illuminate\Database\SQLiteConnection;
use Illuminate\Support\Facades\DB;

it('returns the current canonical actor under an existing transaction', function () {
    $user = User::factory()->create(['name' => 'Before']);
    DB::table('users')->where('id', $user->id)->update(['name' => 'Current']);

    $locked = DB::transaction(fn () => app(UserAuthorizationLock::class)->acquire($user->id));

    expect($locked)->toBeInstanceOf(User::class)->not->toBe($user)
        ->and($locked->id)->toBe($user->id)
        ->and($locked->name)->toBe('Current')
        ->and($user->name)->toBe('Before');
});

it('does not fabricate a missing actor', function () {
    expect(fn () => DB::transaction(fn () => app(UserAuthorizationLock::class)->acquire(-1)))
        ->toThrow(ModelNotFoundException::class);
});

it('uses the exact supported-driver lock on the write connection', function (string $driver, string $class, ?string $suffix) {
    $original = Model::getConnectionResolver();
    $connection = Mockery::mock($class.'[transactionLevel,select]', [null, 'lock-test', '', [
        'driver' => $driver, 'name' => 'lock-test',
    ]]);
    $connection->shouldReceive('transactionLevel')->once()->andReturn(1);
    $connection->shouldReceive('select')->once()->withArgs(function ($sql, $bindings, $read) use ($suffix) {
        expect($bindings)->toBe([42])
            ->and($read)->toBeFalse();
        if ($suffix === null) {
            expect($sql)->not->toContain('for update', 'for no key update');
        } else {
            expect($sql)->toEndWith($suffix);
        }

        return true;
    })->andReturn([(object) ['id' => 42, 'name' => 'Current']]);
    $resolver = new ConnectionResolver(['lock-test' => $connection]);
    $resolver->setDefaultConnection('lock-test');
    Model::setConnectionResolver($resolver);

    try {
        expect(app(UserAuthorizationLock::class)->acquire(42)->id)->toBe(42);
    } finally {
        Model::setConnectionResolver($original);
    }
})->with([
    'PostgreSQL' => ['pgsql', PostgresConnection::class, 'for no key update'],
    'MySQL' => ['mysql', MySqlConnection::class, 'for update'],
    'MariaDB' => ['mariadb', MariaDbConnection::class, 'for update'],
    'SQLite' => ['sqlite', SQLiteConnection::class, null],
]);

it('rejects absent transactions and unqualified drivers before selecting an actor', function (string $driver, int $level, string $message) {
    $original = Model::getConnectionResolver();
    $connection = Mockery::mock(SQLiteConnection::class.'[transactionLevel,select]', [null, 'lock-test', '', [
        'driver' => $driver, 'name' => 'lock-test',
    ]]);
    $connection->shouldReceive('transactionLevel')->once()->andReturn($level);
    $connection->shouldNotReceive('select');
    $resolver = new ConnectionResolver(['lock-test' => $connection]);
    $resolver->setDefaultConnection('lock-test');
    Model::setConnectionResolver($resolver);

    try {
        expect(fn () => app(UserAuthorizationLock::class)->acquire(42))->toThrow(LogicException::class, $message);
    } finally {
        Model::setConnectionResolver($original);
    }
})->with([
    'outside transaction' => ['sqlite', 0, 'User authorization locks require an active transaction.'],
    'unqualified driver' => ['sqlsrv', 1, 'Unsupported user authorization lock driver.'],
]);
