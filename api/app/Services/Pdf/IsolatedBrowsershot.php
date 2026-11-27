<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use Spatie\Browsershot\Browsershot;

/**
 * Browsershot for documents built from customer-written text.
 *
 * - Chromium is driven by Formy's runner (resources/pdf/isolated-browser.cjs),
 *   which sets the document as page content and aborts every request except
 *   data:/blob: URLs and https images on the allowlist passed as the
 *   `allowedHosts` and `allowedPathPrefixes` options. Fonts arrive embedded
 *   in the document.
 * - Node, and the Chromium it starts, get a minimal environment instead of
 *   the PHP worker's: only the search paths they need, and as HOME and
 *   TMPDIR a private directory (privateDirectory()) created for that one
 *   render and released (releaseDirectory()) when it ends, however it ends.
 *   Nothing on disk is shared between two renders.
 * - In a batch (BrowsershotPdfDriver::withSharedBrowser) the runner's `serve`
 *   action keeps one Chromium for the batch, started by the same `env -i`
 *   command with a private directory of its own, and each render connects to
 *   it with a fresh browser context.
 */
class IsolatedBrowsershot extends Browsershot
{
    /** How long processes may outlive their render before they are killed. */
    private const LINGER_SECONDS = 2.0;

    /**
     * Time Browsershot's process timeout gives the runner beyond its own
     * budget. The runner stops itself when the render's time is up (see
     * `run` in isolated-browser.cjs), closing its Chromium on the way; the
     * PHP-side kill, which would orphan that Chromium, is only the backstop
     * for a runner that cannot.
     */
    private const RUNNER_GRACE_SECONDS = 5;

    /** HOME and TMPDIR of the node process being started; set only while one is. */
    private ?string $scratchDirectory = null;

    public function __construct(string $url = '', bool $deviceEmulate = false)
    {
        parent::__construct($url, $deviceEmulate);
        $this->setBinPath(resource_path('pdf/isolated-browser.cjs'));
    }

    /**
     * Requests the runner refused during the last call, as
     * [url, reason, type] entries: its own refusals, and loads the
     * document's CSP blocked (reason `csp`, type the directive).
     *
     * @return list<array{url: string, reason: string, type: string}>
     */
    public function refusedRequests(): array
    {
        return array_values(array_map(
            fn (array $entry) => ['url' => (string) ($entry['url'] ?? ''), 'reason' => (string) ($entry['reason'] ?? ''), 'type' => (string) ($entry['type'] ?? '')],
            array_filter($this->runnerEntries(), fn (array $entry) => ($entry['reason'] ?? null) !== 'image_not_loaded'),
        ));
    }

    /**
     * Images in the printed document that had a source but did not load
     * (refused, blocked, missing or undecodable): Chromium printed a
     * broken-image icon in their place. `required` marks the ones the driver
     * asked for by selector (signatures).
     *
     * @return list<array{url: string, required: bool}>
     */
    public function unloadedImages(): array
    {
        return array_values(array_map(
            fn (array $entry) => ['url' => (string) ($entry['url'] ?? ''), 'required' => ($entry['required'] ?? false) === true],
            array_filter($this->runnerEntries(), fn (array $entry) => ($entry['reason'] ?? null) === 'image_not_loaded'),
        ));
    }

    /** @return list<array<string, mixed>> */
    private function runnerEntries(): array
    {
        return array_values(array_filter(
            $this->chromiumResult?->getFailedRequests() ?? [],
            fn ($entry) => is_array($entry) && ($entry['status'] ?? null) === 0,
        ));
    }

    /**
     * The command that starts the batch's shared Chromium: the runner's
     * `serve` action, launched from the same `env -i` environment and with the
     * same launch options (executable, arguments, timeouts) as a render of
     * this instance, with $directory as HOME and TMPDIR. Chromium's profile
     * and temporary files live there.
     */
    public function sharedBrowserCommand(string $directory): string
    {
        if ($this->isWindows()) {
            throw new \RuntimeException('A shared Chromium is not supported on Windows.');
        }

        $previous = $this->scratchDirectory;
        $this->scratchDirectory = $directory;
        try {
            return $this->getFullCommand($this->createCommand('', 'serve'));
        } finally {
            $this->scratchDirectory = $previous;
        }
    }

    /**
     * The render's budget, in seconds. The runner enforces it (see
     * RUNNER_GRACE_SECONDS); Browsershot's process timeout, which kills the
     * runner with SIGKILL and so would leave its Chromium running, comes
     * RUNNER_GRACE_SECONDS later.
     */
    public function timeout(int $timeout): static
    {
        parent::timeout($timeout);
        $this->timeout = $timeout + self::RUNNER_GRACE_SECONDS;

        return $this;
    }

    /**
     * Every render runs with a private HOME and TMPDIR of its own, released
     * when it ends: on success, on failure and on timeout.
     */
    protected function callBrowser(array $command): string
    {
        $directory = self::privateDirectory();
        $this->scratchDirectory = $directory;

        try {
            return parent::callBrowser($command);
        } finally {
            $this->scratchDirectory = null;
            self::releaseDirectory($directory);
        }
    }

    /**
     * A new directory only this process's user can enter (0700), for one
     * render or one batch. mkdir() fails rather than reuse an existing path.
     */
    public static function privateDirectory(): string
    {
        $directory = rtrim(sys_get_temp_dir(), '/').'/formy-pdf-'.bin2hex(random_bytes(12));
        if (! @mkdir($directory, 0700) || ! chmod($directory, 0700)) {
            throw new \RuntimeException('Could not create a private PDF scratch directory: '.(error_get_last()['message'] ?? $directory));
        }

        return $directory;
    }

    /**
     * End a render's (or a batch's) use of its private directory.
     *
     * Every process a render starts carries the directory as its TMPDIR, so
     * one still running once the render is over is a leftover of it: a
     * Chromium whose runner was killed, or a helper that did not exit with
     * it. Those get LINGER_SECONDS to exit, are then killed, and are
     * reported; the directory is deleted, and reported if it cannot be. A
     * failure here never fails the render, whose PDF is already made, but it
     * is never silent either.
     */
    public static function releaseDirectory(string $directory): void
    {
        try {
            $leftovers = self::processesUsing($directory);
            $deadline = microtime(true) + self::LINGER_SECONDS;
            while ($leftovers !== [] && microtime(true) < $deadline) {
                usleep(50_000);
                $leftovers = self::processesUsing($directory);
            }

            if ($leftovers !== []) {
                $killed = [];
                foreach (array_keys($leftovers) as $pid) {
                    $killed[$pid] = function_exists('posix_kill') && posix_kill($pid, 9);
                }
                report(new PdfBrowserIncident('Processes of a PDF render outlived it and were killed.', [
                    'directory' => $directory,
                    'processes' => $leftovers,
                    'killed' => $killed,
                ]));

                // Killed processes stop writing before the directory goes.
                $deadline = microtime(true) + self::LINGER_SECONDS;
                while (self::processesUsing($directory) !== [] && microtime(true) < $deadline) {
                    usleep(50_000);
                }
            }
        } catch (\Throwable $e) {
            report(new PdfBrowserIncident('Could not check a PDF render for leftover processes.', ['directory' => $directory], $e));
        }

        (new \Illuminate\Filesystem\Filesystem())->deleteDirectory($directory);
        clearstatcache(true, $directory);
        if (file_exists($directory)) {
            report(new PdfBrowserIncident('A PDF render\'s private directory could not be removed.', [
                'directory' => $directory,
                'error' => error_get_last()['message'] ?? null,
            ]));
        }
    }

    /**
     * Live processes whose TMPDIR is $directory, as pid => command line.
     * Empty where /proc does not exist (no way to tell, nothing to clean).
     *
     * @return array<int, string>
     */
    public static function processesUsing(string $directory): array
    {
        if (! is_dir('/proc/self')) {
            return [];
        }

        $tag = 'TMPDIR='.$directory;
        $found = [];
        foreach (glob('/proc/[0-9]*', GLOB_ONLYDIR | GLOB_NOSORT) ?: [] as $path) {
            $pid = (int) basename($path);
            if ($pid === getmypid()) {
                continue;
            }
            // Other users' processes cannot be read, and a process can exit
            // between the glob and the read: neither is one of the render's.
            $environ = @file_get_contents($path.'/environ');
            if ($environ === false || ! in_array($tag, explode("\0", $environ), true)) {
                continue;
            }
            $stat = @file_get_contents($path.'/stat');
            $state = $stat === false ? 'X' : substr(ltrim(substr($stat, (int) strrpos($stat, ')') + 1)), 0, 1);
            if ($state === 'Z' || $state === 'X') {
                continue;
            }
            $found[$pid] = trim(str_replace("\0", ' ', (string) @file_get_contents($path.'/cmdline')));
        }

        return $found;
    }

    protected function getFullCommand(array $command): array|string
    {
        if ($this->isWindows()) {
            return parent::getFullCommand($command);
        }

        $nodeBinary = $this->nodeBinary ?: 'node';
        $binPath = $this->binPath ?: dirname((new \ReflectionClass(Browsershot::class))->getFileName()).'/../bin/browser.cjs';
        if ($this->scratchDirectory === null) {
            throw new \LogicException('A PDF runner is only started with a private directory (callBrowser(), sharedBrowserCommand()).');
        }
        $home = 'HOME='.escapeshellarg($this->scratchDirectory).' TMPDIR='.escapeshellarg($this->scratchDirectory);

        // The search paths are resolved in the shell first, then `env -i`
        // starts node from an empty environment holding only them and its
        // private HOME and TMPDIR. Chromium inherits node's environment.
        return 'PATH='.$this->includePath.'; '
            .$this->getNodePathCommand($nodeBinary).'; '
            .'export PATH NODE_PATH; '
            .'exec env -i '.$home.' PATH="$PATH" NODE_PATH="$NODE_PATH" '
            .$this->buildEnvVarsCommand().' '
            .escapeshellarg($nodeBinary).' '
            .escapeshellarg($binPath).' '
            .$this->getOptionsCommand(json_encode($command));
    }
}
