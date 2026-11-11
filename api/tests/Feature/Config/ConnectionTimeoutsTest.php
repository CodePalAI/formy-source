<?php

use Illuminate\Database\Connectors\PostgresConnector;

/*
| FORMY-REL-1: with no timeouts, phpredis waits PHP's 60 s socket default and
| libpq 30 s to connect, so an unreachable Redis or database held every PHP
| worker past the load balancer's 10 s health check.
*/

it('bounds the PostgreSQL connect wait', function (string $connection) {
    $config = config("database.connections.{$connection}");

    expect($config['options'][PDO::ATTR_TIMEOUT] ?? null)->toBe(5)
        ->and((new PostgresConnector())->getOptions($config)[PDO::ATTR_TIMEOUT] ?? null)->toBe(5);
})->with(['pgsql', 'readonly']);

it('bounds the Redis connect and read waits', function (string $connection) {
    $config = config("database.redis.{$connection}");

    expect($config['timeout'] ?? null)->toBe(2.0)
        ->and($config['read_timeout'] ?? null)->toBe(10.0);
})->with(['default', 'cache', 'studio_power']);

it('keeps the queue from blocking on Redis', function () {
    expect(config('queue.connections.redis.connection'))->toBe('default')
        ->and(config('queue.connections.redis.block_for'))->toBeNull();
});
