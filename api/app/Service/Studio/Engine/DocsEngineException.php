<?php

namespace App\Service\Studio\Engine;

use App\Service\Studio\StudioEngineText;
use Illuminate\Support\Facades\Lang;
use RuntimeException;
use Throwable;

/**
 * The docs engine could not do what was asked.
 *
 * `errorCode` is stable and machine-readable: the engine's own code when it
 * answered (`unsupported_format`, `corrupt_input`, `input_too_large`, …), or
 * one of ours when it did not (`not_configured`, `unavailable`, `timeout`,
 * `invalid_response`). `userMessage()` is Hebrew and safe to show a user.
 */
class DocsEngineException extends RuntimeException
{
    public function __construct(
        public readonly string $errorCode,
        string $message,
        public readonly ?int $status = null,
        public readonly ?string $engineMessageHe = null,
        ?Throwable $previous = null,
    ) {
        parent::__construct($message, 0, $previous);
    }

    public static function notConfigured(): self
    {
        return new self('not_configured', 'FORMY_DOCS_ENGINE_URL is not set.');
    }

    public static function unavailable(string $endpoint, ?Throwable $previous = null): self
    {
        $timedOut = $previous !== null && str_contains(strtolower($previous->getMessage()), 'timed out');

        return new self(
            $timedOut ? 'timeout' : 'unavailable',
            sprintf('Docs engine %s %s: %s', $endpoint, $timedOut ? 'timed out' : 'is unreachable', $previous?->getMessage() ?? ''),
            null,
            null,
            $previous,
        );
    }

    public static function invalidResponse(string $endpoint, string $detail): self
    {
        return new self('invalid_response', "Docs engine {$endpoint} returned an unusable response: {$detail}");
    }

    /**
     * From an engine error body: `{code, message, message_he, status}`, at the
     * top level or under `error`/`detail` (FastAPI's default envelope).
     */
    public static function fromResponse(string $endpoint, int $status, mixed $body): self
    {
        $error = is_array($body) ? ($body['error'] ?? $body['detail'] ?? $body) : [];
        if (! is_array($error)) {
            $error = ['message' => (string) $error];
        }

        $code = is_string($error['code'] ?? null) ? $error['code'] : ($status >= 500 ? 'engine_error' : 'rejected');

        return new self(
            $code,
            sprintf('Docs engine %s answered %d: %s', $endpoint, $status, is_string($error['message'] ?? null) ? $error['message'] : 'no message'),
            $status,
            is_string($error['message_he'] ?? null) && $error['message_he'] !== '' ? $error['message_he'] : null,
        );
    }

    /** Studio was asleep or its engine still starting: woken, and worth asking again in a moment. */
    public function isStarting(): bool
    {
        return $this->errorCode === StudioStartingException::CODE;
    }

    /** Worth trying again later: the engine was away, not the input at fault. */
    public function isTransient(): bool
    {
        return in_array($this->errorCode, ['unavailable', 'timeout', 'engine_error'], true)
            || in_array($this->status, [502, 503, 504], true);
    }

    /** Hebrew, for the `_he` fields a person reads. */
    public function userMessage(): string
    {
        if ($this->engineMessageHe !== null) {
            return (string) StudioEngineText::generic($this->engineMessageHe);
        }

        $key = 'studio.engine.' . $this->errorCode;

        return Lang::has($key, 'he') ? trans($key, [], 'he') : trans('studio.engine.failed', [], 'he');
    }
}
