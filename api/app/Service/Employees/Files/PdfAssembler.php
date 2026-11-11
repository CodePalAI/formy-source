<?php

namespace App\Service\Employees\Files;

use Illuminate\Support\Facades\Log;
use Symfony\Component\Process\ExecutableFinder;
use Symfony\Component\Process\Process;

/**
 * Joins PDFs, or chosen pages of them, into one PDF with qpdf - the same
 * binary `PdfPageTool` cuts pages with. Nothing is re-rendered: a scanned
 * page or a text layer is copied as it is.
 */
class PdfAssembler
{
    private const EXIT_WARNINGS = 3;

    private const TIMEOUT_SECONDS = 120;

    private ?string $resolved = null;

    private bool $resolvedOnce = false;

    public function available(): bool
    {
        return $this->executable() !== null;
    }

    /**
     * One PDF of the parts in order, or null when qpdf is missing or refuses.
     *
     * @param  list<array{path: string, pages?: list<int>|null}>  $parts  local PDF paths, with 1-based page numbers or null for all
     */
    public function merge(array $parts): ?string
    {
        if ($parts === []) {
            return null;
        }

        if (count($parts) === 1 && empty($parts[0]['pages'])) {
            $bytes = @file_get_contents($parts[0]['path']);

            return is_string($bytes) && str_starts_with($bytes, '%PDF') ? $bytes : null;
        }

        if (! $this->available()) {
            return null;
        }

        $arguments = ['--empty', '--pages'];
        foreach ($parts as $part) {
            $arguments[] = $part['path'];
            $pages = array_values(array_filter(array_map('intval', $part['pages'] ?? []), fn ($n) => $n > 0));
            $arguments[] = $pages === [] ? '1-z' : implode(',', $pages);
        }

        $output = tempnam(sys_get_temp_dir(), 'emp-pdf-');
        if ($output === false) {
            return null;
        }
        $arguments[] = '--';
        $arguments[] = $output;

        try {
            $process = new Process([$this->executable(), ...$arguments]);
            $process->setTimeout(self::TIMEOUT_SECONDS);
            $process->run();

            if (! in_array($process->getExitCode(), [0, self::EXIT_WARNINGS], true)) {
                Log::info('qpdf could not join employee documents', ['exit_code' => $process->getExitCode()]);

                return null;
            }

            $bytes = @file_get_contents($output);

            return is_string($bytes) && str_starts_with($bytes, '%PDF') ? $bytes : null;
        } catch (\Throwable $exception) {
            Log::info('qpdf could not be run', ['exception' => $exception::class]);

            return null;
        } finally {
            @unlink($output);
        }
    }

    private function executable(): ?string
    {
        if ($this->resolvedOnce) {
            return $this->resolved;
        }
        $this->resolvedOnce = true;
        $binary = (string) config('services.openai.document_reading.qpdf_binary', 'qpdf');
        if ($binary === '') {
            return $this->resolved = null;
        }

        return $this->resolved = str_contains($binary, DIRECTORY_SEPARATOR)
            ? (is_executable($binary) ? $binary : null)
            : (new ExecutableFinder())->find($binary, null, ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']);
    }
}
