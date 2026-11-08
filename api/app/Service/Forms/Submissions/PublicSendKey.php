<?php

namespace App\Service\Forms\Submissions;

use App\Exceptions\SubmissionRevisionException;

/**
 * The name a browser gives one response it sends to a public form, and which
 * try of that send a request is.
 *
 * A send can arrive while its reply is lost (a dropped connection, a timeout,
 * a gateway that gave up). The browser then cannot know whether it was
 * stored, so it sends again under the same key and a higher attempt, and the
 * server answers with the response the first try stored instead of storing a
 * second one. See "Repeated sends" in docs/development/submission-revisions.mdx.
 */
final class PublicSendKey
{
    public const LIFETIME_DAYS = 7;

    public const MAX_ATTEMPT = 10000;

    private function __construct(
        public readonly string $key,
        public readonly int $attempt,
    ) {
    }

    /**
     * Null when the request names no send (an older browser, a non-browser
     * client); a malformed name is refused rather than ignored, because a
     * browser that sent one is counting on it.
     */
    public static function fromInput(mixed $key, mixed $attempt): ?self
    {
        if ($key === null && $attempt === null) {
            return null;
        }
        if (!is_string($key)
            || !preg_match('/\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z/i', $key)
            || (!is_int($attempt) && !is_string($attempt))
            || !preg_match('/\A[1-9][0-9]{0,4}\z/', (string) $attempt)
            || (int) $attempt > self::MAX_ATTEMPT) {
            throw new SubmissionRevisionException('submission_revision_invalid', 422);
        }

        return new self(strtolower($key), (int) $attempt);
    }

    /** A try after the first: the first may already have been stored. */
    public function isRetry(): bool
    {
        return $this->attempt > 1;
    }
}
