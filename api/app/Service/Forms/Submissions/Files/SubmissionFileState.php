<?php

namespace App\Service\Forms\Submissions\Files;

enum SubmissionFileState: string
{
    case Reserved = 'reserved';
    case Writing = 'writing';
    case Ready = 'ready';
    case Adopted = 'adopted';
    case CleanupPending = 'cleanup_pending';
    case Erased = 'erased';

    public function permits(self $next): bool
    {
        return $next === $this || in_array($next, match ($this) {
            self::Reserved => [self::Writing, self::CleanupPending],
            self::Writing => [self::Ready, self::CleanupPending],
            self::Ready => [self::Adopted, self::CleanupPending],
            self::Adopted => [self::CleanupPending],
            self::CleanupPending => [self::Erased],
            self::Erased => [],
        }, true);
    }
}
