<?php

namespace Tests\Unit\Helpers;

use LogicException;
use PHPUnit\Framework\AssertionFailedError;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\Process\Exception\ProcessTimedOutException;
use Symfony\Component\Process\InputStream;
use Symfony\Component\Process\Process;
use Tests\Helpers\McpOperationsPostgresTestCase;
use Tests\Helpers\McpWorkerOutput;

final class McpWorkerOutputTest extends McpOperationsPostgresTestCase
{
    protected function setUp(): void
    {
        // Exercise the real shared caller without booting Laravel or PostgreSQL.
    }

    public function test_shared_holding_caller_recognizes_already_buffered_stdout(): void
    {
        $input = new InputStream();
        $process = new Process([
            PHP_BINARY, '-r', 'fwrite(STDOUT, "HELD\n"); fflush(STDOUT); fgets(STDIN);',
        ], timeout: 2);
        $process->setInput($input);
        $process->start();
        $this->workers[] = ['process' => $process, 'input' => $input];
        do {
            $process->checkTimeout();
            $output = $process->getOutput();
            $this->assertTrue($process->isRunning(), 'Controlled worker exited before its barrier.');
            if ($output !== "HELD\n") {
                usleep(10000);
            }
        } while ($output !== "HELD\n");

        $this->assertHolding(0);
    }

    #[DataProvider('markers')]
    public function test_recognizes_prebuffered_complete_stdout(string $first, string $second, string $pattern): void
    {
        [$process] = $this->worker($first.$second);
        $this->buffer($process, $first.$second);
        $started = $process->getStartTime();

        $this->assertTrue(McpWorkerOutput::waitFor($process, $pattern));
        $this->assertSame($started, $process->getStartTime());
        $this->assertSame(2.0, $process->getTimeout());
        $this->assertTrue($process->isRunning());
    }

    #[DataProvider('markers')]
    public function test_joins_a_buffered_prefix_and_new_suffix(string $first, string $second, string $pattern): void
    {
        [$process, $input] = $this->worker($first, second: $second);
        $this->buffer($process, $first);
        $this->assertSame(0, preg_match($pattern, $process->getOutput()));
        $input->write("NEXT\n");

        $this->assertTrue(McpWorkerOutput::waitFor($process, $pattern));
        $this->assertSame($first.$second, $process->getOutput());
    }

    public static function markers(): array
    {
        return [
            'database readiness' => ['READY:1', "7\n", McpWorkerOutput::READY],
            'held transaction' => ['HEL', "D\n", McpWorkerOutput::HELD],
            'discovery prefix' => ['PREFIX:', "2\n", '/^PREFIX:2\n/m'],
            'metadata fixture' => ['{"port":', "1234}\n", '/\n/'],
        ];
    }

    #[DataProvider('invalidMarkers')]
    public function test_rejects_incomplete_foreign_or_stderr_markers(string $stdout, string $stderr, string $pattern): void
    {
        [$process] = $this->worker($stdout, $stderr, timeout: 0.5);
        $this->buffer($process, $stdout, $stderr);

        $this->expectException(ProcessTimedOutException::class);
        McpWorkerOutput::waitFor($process, $pattern);
    }

    public static function invalidMarkers(): array
    {
        return [
            'stderr alone' => ['', "HELD\n", McpWorkerOutput::HELD],
            'held suffix' => ["NOT-HELD\n", '', McpWorkerOutput::HELD],
            'held prefix' => ["HELD extra\n", '', McpWorkerOutput::HELD],
            'incomplete held line' => ['HELD', '', McpWorkerOutput::HELD],
            'zero database pid' => ["READY:0\n", '', McpWorkerOutput::READY],
            'missing database pid' => ["READY:\n", '', McpWorkerOutput::READY],
            'incomplete database pid' => ['READY:17', '', McpWorkerOutput::READY],
            'foreign discovery attempt' => ["PREFIX:12\n", '', '/^PREFIX:2\n/m'],
        ];
    }

    #[DataProvider('terminalWorkers')]
    public function test_completed_workers_do_not_satisfy_live_barriers(string $stdout, int $exit): void
    {
        [$process] = $this->worker($stdout, exit: $exit);
        $this->assertSame($exit, $process->wait());

        $this->assertFalse(McpWorkerOutput::waitFor($process, McpWorkerOutput::HELD));
    }

    public static function terminalWorkers(): array
    {
        return [
            'successful exit without marker' => ['', 0],
            'failed exit without marker' => ['', 7],
            'successful exit after marker' => ["HELD\n", 0],
            'failed exit after marker' => ["HELD\n", 7],
        ];
    }

    public function test_shared_holding_caller_rejects_a_terminal_marker(): void
    {
        [$process] = $this->worker("HELD\n", exit: 7);
        $this->assertSame(7, $process->wait());

        $this->expectException(AssertionFailedError::class);
        $this->assertHolding(0);
    }

    public function test_barrier_observation_does_not_conceal_a_later_failure(): void
    {
        [$process, $input] = $this->worker("HELD\n");
        $this->assertTrue(McpWorkerOutput::waitFor($process, McpWorkerOutput::HELD));
        $input->write("FAIL\n");
        $input->close();

        $this->assertSame(7, $process->wait());
        $this->assertFalse(McpWorkerOutput::waitFor($process, McpWorkerOutput::HELD));
    }

    public function test_an_expired_original_timeout_refuses_even_a_buffered_marker(): void
    {
        [$process] = $this->worker("HELD\n", timeout: 0.2);
        $this->buffer($process, "HELD\n");
        $started = $process->getStartTime();
        usleep(210000);

        try {
            McpWorkerOutput::waitFor($process, McpWorkerOutput::HELD);
            $this->fail('Expired original process deadline was accepted.');
        } catch (ProcessTimedOutException $error) {
            $this->assertSame($process, $error->getProcess());
            $this->assertSame($started, $process->getStartTime());
            $this->assertSame(0.2, $process->getTimeout());
            $this->assertFalse($process->isRunning());
        }
    }

    public function test_a_wait_does_not_add_a_budget_after_observing_nonmatching_output(): void
    {
        [$process] = $this->worker("WAITING\n", timeout: 0.2);
        $this->buffer($process, "WAITING\n");
        $started = $process->getStartTime();

        try {
            McpWorkerOutput::waitFor($process, McpWorkerOutput::HELD);
            $this->fail('Missing worker marker did not time out.');
        } catch (ProcessTimedOutException $error) {
            $this->assertSame($process, $error->getProcess());
            $this->assertSame($started, $process->getStartTime());
            $this->assertSame(0.2, $process->getTimeout());
            $this->assertFalse($process->isRunning());
        }
    }

    public function test_refuses_an_unbounded_process(): void
    {
        [$process] = $this->worker("HELD\n", timeout: null);

        $this->expectException(LogicException::class);
        McpWorkerOutput::waitFor($process, McpWorkerOutput::HELD);
    }

    public function test_refuses_an_unstarted_process(): void
    {
        $process = new Process([PHP_BINARY, '-r', 'exit(0);'], timeout: 1);

        $this->expectException(LogicException::class);
        McpWorkerOutput::waitFor($process, McpWorkerOutput::HELD);
    }

    public function test_refuses_disabled_output(): void
    {
        $input = new InputStream();
        $process = new Process([PHP_BINARY, '-r', 'fgets(STDIN);'], timeout: 1);
        $process->disableOutput();
        $process->setInput($input);
        $process->start();
        $this->workers[] = ['process' => $process, 'input' => $input];

        $this->expectException(LogicException::class);
        McpWorkerOutput::waitFor($process, McpWorkerOutput::HELD);
    }

    private function worker(string $stdout, string $stderr = '', string $second = '', ?int $exit = null, ?float $timeout = 2): array
    {
        $input = new InputStream();
        $process = new Process([
            PHP_BINARY, '-r', <<<'PHP'
                fwrite(STDOUT, $argv[1]);
                fwrite(STDERR, $argv[2]);
                fflush(STDOUT);
                fflush(STDERR);
                if ($argv[4] !== 'hold') {
                    exit((int) $argv[4]);
                }
                while (($command = fgets(STDIN)) !== false) {
                    if ($command === "NEXT\n") {
                        fwrite(STDOUT, $argv[3]);
                        fflush(STDOUT);
                    } elseif ($command === "FAIL\n") {
                        exit(7);
                    }
                }
                PHP,
            '--', $stdout, $stderr, $second, $exit === null ? 'hold' : (string) $exit,
        ], timeout: $timeout);
        $process->setInput($input);
        $process->start();
        $this->workers[] = ['process' => $process, 'input' => $input];

        return [$process, $input];
    }

    private function buffer(Process $process, string $stdout, string $stderr = ''): void
    {
        do {
            $process->checkTimeout();
            $this->assertTrue($process->isRunning(), 'Controlled worker exited before its output was buffered.');
            $ready = $process->getOutput() === $stdout && $process->getErrorOutput() === $stderr;
            if (! $ready) {
                usleep(10000);
            }
        } while (! $ready);
    }
}
