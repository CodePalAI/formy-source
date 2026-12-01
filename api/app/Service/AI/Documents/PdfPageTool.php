<?php

namespace App\Service\AI\Documents;

use Illuminate\Support\Facades\Log;
use Symfony\Component\Process\ExecutableFinder;
use Symfony\Component\Process\Process;

/**
 * Counts and cuts the pages of a PDF, so a long one can be read in parts.
 *
 * qpdf does the work. It is small, has no rendering stack behind it, and cuts
 * a page range into a new file without re-encoding anything - the fonts, the
 * text layer and the scanned images of the pages that remain are copied as
 * they are, so the part the model reads is the same document, only shorter.
 *
 * Every method degrades rather than throws. A PDF this class cannot open is
 * still a PDF the provider can, and the caller falls back to sending it whole.
 */
class PdfPageTool
{
    /** qpdf's exit status for "succeeded, with warnings" - a damaged but readable file. */
    private const EXIT_WARNINGS = 3;

    private const TIMEOUT_SECONDS = 60;

    private ?string $resolved = null;

    private bool $resolvedOnce = false;

    public function __construct(private readonly ?string $binary = null)
    {
    }

    public function available(): bool
    {
        return $this->executable() !== null;
    }

    /**
     * How many pages the file has, or null when that cannot be told.
     */
    public function pageCount(string $path): ?int
    {
        if ($this->available()) {
            $process = $this->run(['--show-npages', $path]);

            if ($process !== null && preg_match('/^\s*(\d+)\s*$/', $process->getOutput(), $match)) {
                $count = (int) $match[1];

                return $count > 0 ? $count : null;
            }
        }

        $contents = @file_get_contents($path);

        return is_string($contents) ? self::countPagesInBytes($contents) : null;
    }

    /**
     * A new PDF holding pages `$first` to `$last` (1-based, inclusive), or null.
     */
    public function extract(string $path, int $first, int $last): ?string
    {
        if (! $this->available() || $first < 1 || $last < $first) {
            return null;
        }

        $output = tempnam(sys_get_temp_dir(), 'formy-ai-pages-');

        if ($output === false) {
            return null;
        }

        try {
            // `--empty` builds the result from nothing but the chosen pages, so
            // it carries neither the rest of the document nor the source's
            // encryption; an owner-password-only PDF comes out readable.
            $process = $this->run(['--empty', '--pages', $path, "{$first}-{$last}", '--', $output]);

            if ($process === null) {
                return null;
            }

            $bytes = @file_get_contents($output);

            return is_string($bytes) && str_starts_with($bytes, '%PDF') ? $bytes : null;
        } finally {
            @unlink($output);
        }
    }

    /**
     * Count pages without any tool, for a deployment that has none.
     *
     * The page tree's root carries the total in `/Count`. Most generators write
     * it in the clear; PDF 1.5 files may tuck it into a compressed object
     * stream, which is inflated and searched the same way. Anything stranger
     * answers null, and the caller treats the document as one piece.
     */
    public static function countPagesInBytes(string $contents): ?int
    {
        if (! str_starts_with(ltrim(substr($contents, 0, 1024)), '%PDF')) {
            return null;
        }

        $count = self::largestPagesCount($contents);

        if ($count !== null) {
            return $count;
        }

        if (! preg_match_all('/\/Type\s*\/ObjStm\b.*?stream\r?\n(.*?)endstream/s', $contents, $streams)) {
            return null;
        }

        $largest = 0;

        foreach ($streams[1] as $stream) {
            $inflated = @gzuncompress($stream);

            if (! is_string($inflated)) {
                $inflated = @gzinflate(substr($stream, 2));
            }

            if (is_string($inflated)) {
                $largest = max($largest, self::largestPagesCount($inflated) ?? 0);
            }
        }

        return $largest > 0 ? $largest : null;
    }

    private static function largestPagesCount(string $contents): ?int
    {
        if (! preg_match_all('/\/Type\s*\/Pages\b/', $contents, $matches, PREG_OFFSET_CAPTURE)) {
            return null;
        }

        $largest = 0;

        foreach ($matches[0] as [, $offset]) {
            // The `/Count` of a pages node sits in the same dictionary, before
            // or after `/Type`; a window either side is enough to find it
            // without parsing the file.
            $window = substr($contents, max(0, $offset - 200), 400);

            if (preg_match_all('/\/Count\s+(\d+)/', $window, $counts)) {
                $largest = max($largest, ...array_map('intval', $counts[1]));
            }
        }

        return $largest > 0 ? $largest : null;
    }

    private function executable(): ?string
    {
        if ($this->resolvedOnce) {
            return $this->resolved;
        }

        $this->resolvedOnce = true;
        $binary = $this->binary ?? (string) config('services.openai.document_reading.qpdf_binary', 'qpdf');

        if ($binary === '') {
            return $this->resolved = null;
        }

        return $this->resolved = str_contains($binary, DIRECTORY_SEPARATOR)
            ? (is_executable($binary) ? $binary : null)
            : (new ExecutableFinder())->find($binary);
    }

    /**
     * @param  list<string>  $arguments
     */
    private function run(array $arguments): ?Process
    {
        $process = new Process([$this->executable(), ...$arguments]);
        $process->setTimeout(self::TIMEOUT_SECONDS);

        try {
            $process->run();
        } catch (\Throwable $exception) {
            Log::info('qpdf could not be run', ['exception' => $exception->getMessage()]);

            return null;
        }

        if (! in_array($process->getExitCode(), [0, self::EXIT_WARNINGS], true)) {
            Log::info('qpdf refused a document', [
                'exit_code' => $process->getExitCode(),
                'error' => mb_substr($process->getErrorOutput(), 0, 300),
            ]);

            return null;
        }

        return $process;
    }
}
