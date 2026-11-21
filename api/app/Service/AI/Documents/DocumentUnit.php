<?php

namespace App\Service\AI\Documents;

/**
 * The smallest piece of an attachment a reading part can own.
 *
 * A PDF is cut into its pages, a very tall image into slices, a long Word file
 * into stretches of its text. Anything that is not cut - a photo, a two-page
 * PDF, a short letter - is one unit holding the whole file, and a file nobody
 * can open is a unit too, so the part that carries it can say so.
 */
final class DocumentUnit
{
    public const PAGE = 'page';

    public const SLICE = 'slice';

    public const TEXT = 'text';

    public const WHOLE = 'whole';

    public const UNREADABLE = 'unreadable';

    public function __construct(
        public readonly int $attachment,
        public readonly string $kind,
        public readonly int $number = 1,
        public readonly int $of = 1,
        public readonly ?string $reason = null,
    ) {
    }

    /**
     * Roughly one page of reading. A file that cannot be read costs nothing to
     * carry and is never a reason to start another part.
     */
    public function weight(): int
    {
        return $this->kind === self::UNREADABLE ? 0 : 1;
    }

    public function isCut(): bool
    {
        return in_array($this->kind, [self::PAGE, self::SLICE, self::TEXT], true);
    }
}
