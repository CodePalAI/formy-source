<?php

namespace App\Service\AI;

use UnexpectedValueException;

/**
 * The generator produced user-facing copy that is still English.
 *
 * The message names the offending key so the report is actionable, while the
 * blueprint path and the copy itself stay off the message: Sentry groups on the
 * message, and a value in there would fan one issue out into one per form.
 */
final class UntranslatedCopyException extends UnexpectedValueException
{
    private function __construct(
        string $message,
        public readonly string $key,
        public readonly string $path,
        public readonly string $value,
    ) {
        parent::__construct($message);
    }

    public static function forKey(string $key, string $path, string $value): self
    {
        return new self(
            "Generated user-facing copy must be Hebrew. Offending key: {$key}.",
            $key,
            $path,
            $value,
        );
    }

    /**
     * Log context for the failure, with the copy truncated: it is model output
     * rather than anything the respondent typed, but there is no reason to ship
     * a whole paragraph to make the point.
     *
     * @return array<string, string>
     */
    public function context(): array
    {
        return [
            'copy_key' => $this->key,
            'copy_path' => $this->path,
            'copy_value' => mb_substr($this->value, 0, 120),
        ];
    }
}
