<?php

namespace App\Service\Forms\Submissions\Files;

use Illuminate\Support\Str;

final readonly class SubmissionFileConfiguration
{
    public const DISK = 'native-submission-files-v1';
    public const STRIPES = 64;
    public const MAX_OBJECT_BYTES = 67108864;

    private function __construct(
        public string $hostId,
        public string $root,
        private array $limits,
    ) {
    }

    public static function admission(): self
    {
        if (config('submission-files.enabled') !== true) {
            throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
        }
        $backend = self::backend();
        $limits = [];
        foreach ([
            'objects_per_write' => 100,
            'workspace_pending_objects' => 10000,
            'global_pending_objects' => 100000,
            'global_pending_bytes' => 9007199254740991,
            'object_bytes' => self::MAX_OBJECT_BYTES,
            'adoption_seconds' => 86400,
            'cleanup_seconds' => 604800,
        ] as $name => $maximum) {
            $value = config('submission-files.limits.'.$name);
            if ((!is_int($value) && !is_string($value))
                || !preg_match('/\A[1-9][0-9]{0,15}\z/', (string) $value)
                || (int) $value > $maximum) {
                throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
            }
            $limits[$name] = (int) $value;
        }
        if ($limits['workspace_pending_objects'] > $limits['global_pending_objects']
            || $limits['object_bytes'] > $limits['global_pending_bytes']
            || $limits['adoption_seconds'] > $limits['cleanup_seconds']) {
            throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
        }

        return new self($backend->hostId, $backend->root, $limits);
    }

    public static function backend(): self
    {
        $host = config('submission-files.host_id');
        $root = config('submission-files.root');
        if (config('submission-files.backend') !== 'local_posix_single_host_v1'
            || !is_string($host) || !Str::isUuid($host)
            || !is_string($root) || !str_starts_with($root, '/') || strlen($root) > 2048
            || preg_match('~[\x00-\x1f\x7f\\\\]|(?:\A|/)\.\.?(?:/|\z)~', $root)
            || rtrim($root, '/') === '') {
            throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
        }

        return new self(strtolower($host), rtrim($root, '/'), []);
    }

    public function limit(string $name): int
    {
        return $this->limits[$name] ?? throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
    }
}
