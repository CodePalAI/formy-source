<?php

namespace Tests\Helpers;

use Illuminate\Support\Facades\DB;
use Symfony\Component\Process\Process;

trait McpCancellationProcesses
{
    private array $cancellationWorkers = [];

    protected function startWorker(string $action, array $payload, ?string $gate = null, int $generation = 1): int
    {
        $index = count($this->cancellationWorkers);
        $prefix = $this->privateRoot.'/worker-'.$index;
        $request = [
            'action' => $action, 'payload' => $payload, 'gate' => $gate,
            'configuration' => [
                'native-entitlements.authority_generation' => $generation,
                'mcp.formy.operations.modules' => ['draft_authoring', 'form_lifecycle', 'submission_exports'],
                'mcp.formy.artifacts.disk' => 'mcp-private',
                'filesystems.disks.mcp-private.root' => $this->privateRoot.'/objects',
                'mcp-operations.queue' => config('mcp-operations.queue'),
                'mcp.formy.oauth.private_key' => config('mcp.formy.oauth.private_key'),
                'mcp.formy.oauth.public_key' => config('mcp.formy.oauth.public_key'),
            ],
        ];
        $this->assertNotFalse(file_put_contents($prefix.'.json', json_encode($request, JSON_THROW_ON_ERROR)));
        $this->assertTrue(chmod($prefix.'.json', 0600));
        $process = new Process([
            PHP_BINARY, '-d', 'memory_limit=-1', 'tests/Postgres/mcp-cancellation-worker.php', $prefix.'.json',
        ], base_path(), timeout: 45);
        $process->start();
        $this->cancellationWorkers[$index] = ['process' => $process, 'prefix' => $prefix];
        $this->waitForWorker($index, fn () => is_file($prefix.'.ready'));
        $ready = json_decode(file_get_contents($prefix.'.ready'), true, 32, JSON_THROW_ON_ERROR);
        $this->assertIsInt($ready['pid']);
        $this->cancellationWorkers[$index]['pid'] = $ready['pid'];

        return $index;
    }

    protected function heldWorker(int $index): void
    {
        $prefix = $this->cancellationWorkers[$index]['prefix'];
        $this->waitForWorker($index, fn () => is_file($prefix.'.held'));
        $this->assertTrue($this->cancellationWorkers[$index]['process']->isRunning());
    }

    protected function blockedWorker(int $index): void
    {
        $pid = $this->cancellationWorkers[$index]['pid'];
        $this->waitForWorker($index, fn () => DB::selectOne(
            "SELECT wait_event_type = 'Lock' AS blocked FROM pg_stat_activity WHERE pid = ?",
            [$pid],
        )?->blocked === true);
        $this->assertTrue($this->cancellationWorkers[$index]['process']->isRunning());
    }

    protected function releaseWorker(int $index): void
    {
        $this->assertNotFalse(file_put_contents($this->cancellationWorkers[$index]['prefix'].'.release', 'release'));
    }

    protected function workerResult(int $index): array
    {
        $process = $this->cancellationWorkers[$index]['process'];
        $process->wait();
        $this->assertTrue($process->isSuccessful(), $process->getErrorOutput());

        return json_decode(trim($process->getOutput()), true, 64, JSON_THROW_ON_ERROR);
    }

    protected function stopCancellationWorkers(): void
    {
        foreach ($this->cancellationWorkers as $worker) {
            if ($worker['process']->isRunning()) {
                file_put_contents($worker['prefix'].'.release', 'release');
                $worker['process']->stop(3);
            }
        }
        $this->cancellationWorkers = [];
    }

    private function waitForWorker(int $index, callable $condition): void
    {
        $deadline = microtime(true) + 12;
        $process = $this->cancellationWorkers[$index]['process'];
        do {
            clearstatcache();
            if ($condition()) {
                return;
            }
            if (! $process->isRunning()) {
                $this->fail('Cancellation worker exited before its verified barrier: '.$process->getErrorOutput());
            }
            usleep(10000);
        } while (microtime(true) < $deadline);
        $this->fail('Cancellation worker did not reach its bounded database/process barrier.');
    }
}
