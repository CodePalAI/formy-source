<?php

namespace Tests\Helpers;

use LogicException;
use Symfony\Component\Process\Process;

final class McpWorkerOutput
{
    public const READY = '/^READY:([1-9][0-9]*)\n/m';

    public const HELD = '/^HELD\n/m';

    public static function waitFor(Process $process, string $pattern): bool
    {
        $timeout = $process->getTimeout();
        if (! $process->isStarted() || $process->isOutputDisabled()
            || $timeout === null || ! is_finite($timeout) || $timeout <= 0) {
            throw new LogicException('Worker output waits require a started process, captured output and a finite timeout.');
        }

        while (true) {
            $process->checkTimeout();
            // isRunning() and getOutput() can buffer bytes before a wait begins.
            $output = $process->getOutput();
            $running = $process->isRunning();
            $process->checkTimeout();
            if (! $running) {
                return false;
            }
            if (preg_match($pattern, $output) === 1) {
                return true;
            }
            usleep(10000);
        }
    }
}
