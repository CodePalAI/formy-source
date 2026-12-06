<?php

declare(strict_types=1);

namespace App\Logging;

use Monolog\Formatter\LineFormatter;
use Monolog\LogRecord;

/**
 * Laravel's line format, with every record kept to one bounded line.
 *
 * CloudWatch takes each physical line a container writes as its own event,
 * and the metric filters in infra/terraform/alarms.tf count events by their
 * first fields. A line break inside a logged value (a header, an answer, a
 * receiver's reply) would therefore write a whole line of the sender's
 * choosing, and php-fpm splits a worker's line longer than its log_limit
 * (8192 bytes) into unprefixed lines that do the same. So:
 *
 * - control characters, line breaks among them, become spaces; traces print
 *   on the record's one line;
 * - a logged string keeps its first MAX_STRING_BYTES;
 * - the whole line keeps its first MAX_LINE_BYTES, under log_limit.
 *
 * The cuts say how much went. Only the start of a record is ever kept, which
 * is where the level and the event the filters read are. Sentry has its own
 * handler and still receives the whole record and trace.
 */
final class BoundedLineFormatter extends LineFormatter
{
    public const MAX_STRING_BYTES = 2048;

    public const MAX_LINE_BYTES = 8000;

    /** A copy of $formatter (its format, dates and trace settings), bounded. */
    public static function from(LineFormatter $formatter): self
    {
        $bounded = new self();
        foreach (get_object_vars($formatter) as $property => $value) {
            $bounded->{$property} = $value;
        }
        $bounded->allowInlineLineBreaks(false);

        return $bounded;
    }

    /**
     * Text that does not go through a formatter (console output, error_log),
     * kept to one bounded line: control characters and Unicode line and
     * paragraph separators become spaces, and the start is kept.
     */
    public static function oneLine(string $value, int $bytes = self::MAX_STRING_BYTES): string
    {
        $flat = preg_replace('/[\p{Cc}\p{Zl}\p{Zp}]+/u', ' ', $value)
            ?? (string) preg_replace('/[\x00-\x1F\x7F]+/', ' ', $value);

        return self::cut(trim($flat), $bytes);
    }

    public function format(LogRecord $record): string
    {
        $line = parent::format($record);
        if (str_ends_with($line, "\n")) {
            $line = substr($line, 0, -1);
        }
        // Byte-wise: none of these bytes occurs inside a UTF-8 sequence.
        $line = (string) preg_replace('/[\x00-\x08\x0A-\x1F\x7F]+/', ' ', $line);

        return self::cut($line, self::MAX_LINE_BYTES - 1)."\n";
    }

    protected function normalize(mixed $data, int $depth = 0): mixed
    {
        if (is_string($data)) {
            return self::cut($data, self::MAX_STRING_BYTES);
        }

        return parent::normalize($data, $depth);
    }

    private static function cut(string $value, int $bytes): string
    {
        $length = strlen($value);
        if ($length <= $bytes) {
            return $value;
        }
        $marker = ' [cut '.$length.' bytes]';
        $kept = mb_strcut($value, 0, $bytes - strlen($marker), 'UTF-8');

        return $kept.' [cut '.($length - strlen($kept)).' bytes]';
    }
}
