<?php

namespace Tests\TestHelpers;

trait McpCommittedDatabase
{
    public function refreshDatabase(): void
    {
        if (config('database.default') !== 'sqlite' || config('database.connections.sqlite.database') !== ':memory:') {
            throw new \RuntimeException('Committed MCP feature tests require isolated in-memory SQLite.');
        }
        $this->artisan('migrate:fresh', ['--force' => true])->assertSuccessful();
    }
}
