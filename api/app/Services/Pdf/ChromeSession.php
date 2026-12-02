<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use RuntimeException;
use Symfony\Component\Process\InputStream;
use Symfony\Component\Process\Process;
use Throwable;

/**
 * One Chromium kept alive across a batch of renders.
 *
 * Launching Chromium (and tearing it down) is the single largest fixed cost
 * of a render. A bulk export renders dozens of documents back to back, so it
 * starts one browser here and every render connects to it over the DevTools
 * websocket instead of launching its own.
 *
 * The browser is started by the isolated runner's `serve` action, through the
 * same `env -i` command and with the same launch options as a per-render
 * launch (IsolatedBrowsershot::sharedBrowserCommand()). It gets a private
 * directory as HOME and TMPDIR, so its profile and temporary files are
 * nobody else's and are deleted with the session. Each render still runs in
 * a fresh browser context of its own (see resources/pdf/isolated-browser.cjs).
 *
 * The runner lives as long as its stdin pipe: closing it (or this PHP process
 * exiting for any reason, which closes the pipe) closes the browser.
 */
final class ChromeSession
{
    private bool $closed = false;

    private function __construct(
        private readonly Process $process,
        private readonly InputStream $input,
        private readonly string $directory,
        public readonly string $wsEndpoint,
    ) {
    }

    /**
     * @param  IsolatedBrowsershot  $configured  A render configured like the batch's renders; only its launch options are used.
     */
    public static function start(IsolatedBrowsershot $configured, float $startupTimeoutSeconds = 30.0): self
    {
        $directory = IsolatedBrowsershot::privateDirectory();

        try {
            $process = Process::fromShellCommandline(
                $configured->sharedBrowserCommand($directory),
                null,
                null,
                $input = new InputStream(),
                null,
            );
        } catch (Throwable $e) {
            IsolatedBrowsershot::releaseDirectory($directory);

            throw $e;
        }

        $stdout = '';
        $deadline = microtime(true) + $startupTimeoutSeconds;
        $process->start();

        $fail = static function (string $message) use ($process, $input, $directory): RuntimeException {
            $input->close();
            if ($process->isRunning()) {
                // SIGTERM lets the runner close a Chromium it already launched;
                // SIGKILL after 5s. releaseDirectory() kills and reports anything left.
                $process->stop(5);
            }
            IsolatedBrowsershot::releaseDirectory($directory);

            return new RuntimeException($message);
        };

        // Polled rather than Process::waitUntil(): the open stdin pipe keeps
        // waitUntil() blocked after the runner has already exited, which
        // would turn an instant launch failure into a startup timeout and hide
        // the runner's own error.
        while (! str_contains($stdout, "\n")) {
            $running = $process->isRunning();
            $stdout .= $process->getIncrementalOutput();

            if (str_contains($stdout, "\n")) {
                break;
            }

            if (! $running) {
                throw $fail(
                    'Shared Chromium exited before it was ready (exit code '.var_export($process->getExitCode(), true).'): '
                    .trim($process->getErrorOutput()),
                );
            }

            if (microtime(true) >= $deadline) {
                throw $fail('Shared Chromium did not start within '.$startupTimeoutSeconds.'s: '.trim($process->getErrorOutput()));
            }

            usleep(20_000);
        }

        $line = strtok($stdout, "\n");
        $endpoint = json_decode((string) $line, true)['wsEndpoint'] ?? null;
        if (! is_string($endpoint) || ! str_starts_with($endpoint, 'ws://')) {
            throw $fail('Shared Chromium printed no websocket endpoint: '.trim((string) $line));
        }

        return new self($process, $input, $directory, $endpoint);
    }

    public function isRunning(): bool
    {
        return $this->process->isRunning();
    }

    public function errorOutput(): string
    {
        return trim($this->process->getErrorOutput());
    }

    /** The batch's private HOME and TMPDIR. */
    public function directory(): string
    {
        return $this->directory;
    }

    public function close(): void
    {
        if ($this->closed) {
            return;
        }
        $this->closed = true;

        $this->input->close();

        if ($this->process->isRunning()) {
            // The runner closes Chromium when stdin closes (or on SIGTERM); SIGKILL after 10s.
            $this->process->stop(10);
        }

        // Also kills, and reports, any Chromium process that outlived the runner.
        IsolatedBrowsershot::releaseDirectory($this->directory);

        // The renders of the batch are done by now, so a runner that failed to close
        // its Chromium, or lost it mid-batch, would otherwise go unnoticed.
        $exitCode = $this->process->getExitCode();
        if ($exitCode !== null && $exitCode !== 0) {
            report(new RuntimeException(
                'Shared Chromium runner ended with exit code '.$exitCode
                .($this->process->hasBeenSignaled() ? ' (signal '.$this->process->getTermSignal().')' : '')
                .': '.$this->errorOutput(),
            ));
        }
    }

    public function __destruct()
    {
        $this->close();
    }
}
