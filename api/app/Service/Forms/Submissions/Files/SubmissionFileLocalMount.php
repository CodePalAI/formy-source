<?php

namespace App\Service\Forms\Submissions\Files;

use Symfony\Component\Process\Process;
use Symfony\Component\Process\Exception\ProcessTimedOutException;

/** A fixed local mount probe; no caller-selected command or remote backend. */
final class SubmissionFileLocalMount
{
    public function assertLocal(string $root): void
    {
        SubmissionFileStripes::assertOutside();
        $mounts = match (PHP_OS_FAMILY) {
            'Linux' => $this->linux(),
            'Darwin' => $this->darwin(),
            default => throw new SubmissionFileException(SubmissionFileFailure::Unavailable),
        };
        uksort($mounts, fn (string $a, string $b) => strlen($b) <=> strlen($a));
        foreach ($mounts as $path => $type) {
            if ($path === '/' || $root === $path || str_starts_with($root, rtrim($path, '/').'/')) {
                if (!in_array($type, ['apfs', 'hfs', 'ext4', 'xfs', 'btrfs', 'tmpfs', 'overlay'], true)) {
                    throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
                }

                return;
            }
        }
        throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
    }

    private function linux(): array
    {
        $contents = @file_get_contents('/proc/self/mountinfo', length: 1048577);
        if (!is_string($contents) || strlen($contents) > 1048576) {
            throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
        }
        $mounts = [];
        foreach (explode("\n", $contents) as $line) {
            $parts = explode(' - ', $line, 2);
            $fields = explode(' ', $parts[0]);
            $type = isset($parts[1]) ? explode(' ', $parts[1])[0] : null;
            if (isset($fields[4]) && is_string($type)) {
                $mounts[preg_replace_callback('/\\\\([0-7]{3})/', fn ($m) => chr(octdec($m[1])), $fields[4])] = $type;
            }
        }

        return $mounts;
    }

    private function darwin(): array
    {
        $process = new Process(['/sbin/mount'], timeout: 2);
        try {
            $process->run();
        } catch (ProcessTimedOutException) {
            throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
        }
        if (!$process->isSuccessful() || strlen($process->getOutput()) > 1048576) {
            throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
        }
        $mounts = [];
        foreach (explode("\n", $process->getOutput()) as $line) {
            if (preg_match('/ on (.+) \\(([a-z0-9]+), (.*)\\)\z/', $line, $match)) {
                $mounts[$match[1]] = in_array('local', explode(', ', $match[3]), true) ? $match[2] : 'unqualified';
            }
        }

        return $mounts;
    }
}
