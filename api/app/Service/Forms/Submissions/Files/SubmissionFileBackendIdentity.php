<?php

namespace App\Service\Forms\Submissions\Files;

/** Recorded metadata, not authority to open a backend or a file. */
final readonly class SubmissionFileBackendIdentity
{
    /** Each node is [device, inode, uid, gid, mode, link count]. */
    public function __construct(
        public string $binding,
        public array $root,
        public array $locks,
        public array $initialized,
        public array $stripes,
    ) {
        if (!preg_match('/\A[a-f0-9]{64}\z/', $binding)
            || !array_is_list($stripes) || count($stripes) !== SubmissionFileConfiguration::STRIPES) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
        self::assertNode($root, true);
        self::assertNode($locks, true);
        self::assertNode($initialized, false);
        foreach ($stripes as $node) {
            if (!is_array($node)) {
                throw new SubmissionFileException(SubmissionFileFailure::Tampered);
            }
            self::assertNode($node, false);
        }
    }

    public function record(): array
    {
        return [
            'binding' => $this->binding,
            'root' => $this->root,
            'locks' => $this->locks,
            'initialized' => $this->initialized,
            'stripes' => $this->stripes,
        ];
    }

    public function matches(self $actual): bool
    {
        // Creating the allowed objects directory changes the root's link count, not its identity.
        return $this->binding === $actual->binding
            && array_slice($this->root, 0, 5) === array_slice($actual->root, 0, 5)
            && $this->locks === $actual->locks
            && $this->initialized === $actual->initialized
            && $this->stripes === $actual->stripes;
    }

    public static function fromRecord(array $record): self
    {
        $keys = ['binding', 'root', 'locks', 'initialized', 'stripes'];
        if (count($record) !== count($keys) || array_diff(array_keys($record), $keys) !== []
            || !is_string($record['binding'] ?? null)) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
        foreach (['root', 'locks', 'initialized', 'stripes'] as $key) {
            if (!is_array($record[$key] ?? null)) {
                throw new SubmissionFileException(SubmissionFileFailure::Tampered);
            }
        }

        return new self($record['binding'], $record['root'], $record['locks'], $record['initialized'], $record['stripes']);
    }

    private static function assertNode(array $node, bool $directory): void
    {
        if (!array_is_list($node) || count($node) !== 6) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
        foreach ($node as $value) {
            if (!is_int($value) || $value < 0) {
                throw new SubmissionFileException(SubmissionFileFailure::Tampered);
            }
        }
        if (($node[4] & 0170000) !== ($directory ? 0040000 : 0100000)
            || ($node[4] & 07777) !== ($directory ? 0700 : 0600)
            || ($directory ? $node[5] < 1 : $node[5] !== 1)) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
    }
}
