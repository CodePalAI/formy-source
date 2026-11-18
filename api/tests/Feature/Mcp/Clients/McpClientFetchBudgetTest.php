<?php

use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Clients\McpClientFetchBudget;
use App\Service\Mcp\Clients\McpClientMetadataLimits;
use App\Service\Mcp\Clients\McpClientProfiles;
use App\Service\Mcp\Clients\McpClientsRegistration;
use Illuminate\Cache\ArrayStore;
use Illuminate\Cache\Repository;
use Tests\Helpers\McpOAuth;

beforeEach(fn () => McpOAuth::configure());

it('enforces single-flight and global concurrency while releasing only its own leases', function () {
    $budget = new McpClientFetchBudget(
        new Repository(new ArrayStore()),
        new McpClientMetadataLimits(maxConcurrent: 1),
        app(McpOAuthConfig::class)
    );
    $first = hash('sha256', 'first');
    $second = hash('sha256', 'second');
    $value = $budget->run($first, function ($deadline, $assertLease) use ($budget, $first, $second) {
        expect(fn () => $budget->run($first, fn () => 'must-not-run'))->toThrow(McpOAuthException::class, 'request_limit_exceeded');
        expect(fn () => $budget->run($second, fn () => 'must-not-run'))->toThrow(McpOAuthException::class, 'request_limit_exceeded');
        $assertLease();

        return 'first-finished';
    });
    expect($value)->toBe('first-finished')
        ->and($budget->run($second, fn () => 'second-finished'))->toBe('second-finished');
});

it('applies the exact finite per-issuer fetch admission limit', function () {
    $budget = new McpClientFetchBudget(
        new Repository(new ArrayStore()),
        new McpClientMetadataLimits(fetchesPerMinute: 2),
        app(McpOAuthConfig::class)
    );
    expect($budget->run(hash('sha256', 'one'), fn () => 1))->toBe(1);
    expect($budget->run(hash('sha256', 'two'), fn () => 2))->toBe(2);
    expect(fn () => $budget->run(hash('sha256', 'three'), fn () => 3))->toThrow(McpOAuthException::class, 'request_limit_exceeded');
});

it('refuses to publish a result after an expired cache lease is replaced', function () {
    $budget = new McpClientFetchBudget(
        new Repository(new ArrayStore()),
        new McpClientMetadataLimits(),
        app(McpOAuthConfig::class)
    );
    expect(fn () => $budget->run(hash('sha256', 'expired'), function ($deadline, $assertLease) use ($budget) {
        $this->travel(8)->seconds();
        $budget->run(hash('sha256', 'expired'), fn () => 'replacement');
        $assertLease();
    }))->toThrow(McpOAuthException::class, 'server_error');
});

it('rejects a physically expired deadline even if the cache still retains its owner', function () {
    $budget = new McpClientFetchBudget(
        new Repository(new ArrayStore()),
        new McpClientMetadataLimits(dnsMilliseconds: 50, connectMilliseconds: 50, totalMilliseconds: 100),
        app(McpOAuthConfig::class)
    );
    expect(fn () => $budget->run(hash('sha256', 'late'), function ($deadline, $assertLease) {
        usleep(150000);
        $assertLease();
    }))->toThrow(McpOAuthException::class, 'server_error');
});

it('does not accept a process-local production cache or create any route as a registration side effect', function () {
    $before = array_keys(app('router')->getRoutes()->getRoutesByName());
    expect(fn () => McpClientsRegistration::register(
        app(),
        new McpClientProfiles(),
        new McpClientMetadataLimits(),
        new Repository(new ArrayStore())
    ))->toThrow(LogicException::class);
    expect(array_keys(app('router')->getRoutes()->getRoutesByName()))->toBe($before);
});
