<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

/**
 * Formy JCS encoder/parser. PHP lists encode as JSON arrays; JsonObject encodes as
 * an object. Plain non-list arrays passed to encode() are objects, while [] is an
 * empty array, so callers building evidence use JsonObject::empty() when {} matters.
 */
final class CanonicalJson
{
    private const MAX_SAFE_INTEGER = 9007199254740991;

    public static function encode(mixed $value): string
    {
        return self::encodeValue($value);
    }

    public static function decode(string $bytes): mixed
    {
        if (str_starts_with($bytes, "\xEF\xBB\xBF")) {
            throw new EvidenceCoreException('invalid_json', 'BOM is not allowed');
        }

        $parser = new CanonicalJsonParser($bytes);
        return $parser->parseDocument();
    }

    public static function decodeCanonical(string $bytes): mixed
    {
        $value = self::decode($bytes);
        if (self::encode($value) !== $bytes) {
            throw new EvidenceCoreException('non_canonical');
        }

        return $value;
    }

    private static function encodeValue(mixed $value): string
    {
        if ($value instanceof JsonObject) {
            return self::encodeObjectEntries($value->entries());
        }
        if ($value === null) {
            return 'null';
        }
        if (is_bool($value)) {
            return $value ? 'true' : 'false';
        }
        if (is_int($value)) {
            if (abs($value) > self::MAX_SAFE_INTEGER) {
                throw new EvidenceCoreException('invalid_json', 'Unsafe integer');
            }

            return (string) $value;
        }
        if (is_float($value)) {
            throw new EvidenceCoreException('invalid_json', 'Floats are not allowed');
        }
        if (is_string($value)) {
            return self::encodeString($value);
        }
        if (is_array($value)) {
            if (array_is_list($value)) {
                return '[' . implode(',', array_map(self::encodeValue(...), $value)) . ']';
            }

            return self::encodeObject($value);
        }

        throw new EvidenceCoreException('invalid_json', 'Unsupported JSON value');
    }

    /** @param array<mixed> $members */
    private static function encodeObject(array $members): string
    {
        $entries = [];
        foreach ($members as $key => $value) {
            $entries[] = [(string) $key, $value];
        }

        return self::encodeObjectEntries($entries);
    }

    /**
     * @param list<array{0: string, 1: mixed}> $entries
     */
    private static function encodeObjectEntries(array $entries): string
    {
        usort($entries, static fn (array $a, array $b): int => strcmp(
            mb_convert_encoding($a[0], 'UTF-16BE', 'UTF-8'),
            mb_convert_encoding($b[0], 'UTF-16BE', 'UTF-8')
        ));

        $encoded = [];
        foreach ($entries as [$key, $value]) {
            $encoded[] = self::encodeString($key) . ':' . self::encodeValue($value);
        }

        return '{' . implode(',', $encoded) . '}';
    }

    private static function encodeString(string $value): string
    {
        if (! mb_check_encoding($value, 'UTF-8')) {
            throw new EvidenceCoreException('invalid_json', 'Invalid UTF-8 string');
        }

        $out = '"';
        $length = strlen($value);
        for ($i = 0; $i < $length;) {
            $byte = ord($value[$i]);
            if ($byte < 0x20) {
                $out .= match ($byte) {
                    0x08 => '\\b',
                    0x09 => '\\t',
                    0x0A => '\\n',
                    0x0C => '\\f',
                    0x0D => '\\r',
                    default => '\\u' . str_pad(dechex($byte), 4, '0', STR_PAD_LEFT),
                };
                $i++;
                continue;
            }
            if ($value[$i] === '"') {
                $out .= '\\"';
                $i++;
                continue;
            }
            if ($value[$i] === '\\') {
                $out .= '\\\\';
                $i++;
                continue;
            }
            $charLength = self::utf8CharLength($byte);
            $out .= substr($value, $i, $charLength);
            $i += $charLength;
        }

        return $out . '"';
    }

    private static function utf8CharLength(int $byte): int
    {
        return match (true) {
            $byte < 0x80 => 1,
            ($byte & 0xE0) === 0xC0 => 2,
            ($byte & 0xF0) === 0xE0 => 3,
            ($byte & 0xF8) === 0xF0 => 4,
            default => throw new EvidenceCoreException('invalid_json', 'Invalid UTF-8 string'),
        };
    }
}

final class CanonicalJsonParser
{
    private const MAX_SAFE_INTEGER_STRING = '9007199254740991';

    private int $offset = 0;
    private int $length;

    public function __construct(private readonly string $bytes)
    {
        $this->length = strlen($bytes);
    }

    public function parseDocument(): mixed
    {
        $this->skipWhitespace();
        $value = $this->parseValue();
        $this->skipWhitespace();
        if ($this->offset !== $this->length) {
            throw new EvidenceCoreException('invalid_json', 'Trailing data');
        }

        return $value;
    }

    private function parseValue(): mixed
    {
        if ($this->offset >= $this->length) {
            throw new EvidenceCoreException('invalid_json', 'Unexpected end');
        }

        return match ($this->bytes[$this->offset]) {
            '{' => $this->parseObject(),
            '[' => $this->parseArray(),
            '"' => $this->parseString(),
            't' => $this->consumeLiteral('true', true),
            'f' => $this->consumeLiteral('false', false),
            'n' => $this->consumeLiteral('null', null),
            default => $this->parseNumber(),
        };
    }

    private function parseObject(): JsonObject
    {
        $this->offset++;
        $this->skipWhitespace();
        $members = [];
        if ($this->peek('}')) {
            $this->offset++;
            return JsonObject::empty();
        }

        while (true) {
            if (! $this->peek('"')) {
                throw new EvidenceCoreException('invalid_json', 'Expected object key');
            }
            $key = $this->parseString();
            if (array_key_exists($key, $members)) {
                throw new EvidenceCoreException('invalid_json', 'Duplicate object key');
            }
            $this->skipWhitespace();
            $this->expect(':');
            $this->skipWhitespace();
            $value = $this->parseValue();
            $members[$key] = true;
            $entries[] = [$key, $value];
            $this->skipWhitespace();
            if ($this->peek('}')) {
                $this->offset++;
                break;
            }
            $this->expect(',');
            $this->skipWhitespace();
        }

        return JsonObject::fromEntries($entries ?? []);
    }

    /** @return list<mixed> */
    private function parseArray(): array
    {
        $this->offset++;
        $this->skipWhitespace();
        $items = [];
        if ($this->peek(']')) {
            $this->offset++;
            return [];
        }

        while (true) {
            $items[] = $this->parseValue();
            $this->skipWhitespace();
            if ($this->peek(']')) {
                $this->offset++;
                break;
            }
            $this->expect(',');
            $this->skipWhitespace();
        }

        return $items;
    }

    private function parseString(): string
    {
        $this->expect('"');
        $out = '';
        while ($this->offset < $this->length) {
            $byte = ord($this->bytes[$this->offset]);
            if ($byte === 0x22) {
                $this->offset++;
                if (! mb_check_encoding($out, 'UTF-8')) {
                    throw new EvidenceCoreException('invalid_json', 'Invalid UTF-8');
                }

                return $out;
            }
            if ($byte < 0x20) {
                throw new EvidenceCoreException('invalid_json', 'Raw control character');
            }
            if ($byte === 0x5C) {
                $this->offset++;
                $out .= $this->parseEscape();
                continue;
            }
            $charLength = $this->utf8CharLength($byte);
            $chunk = substr($this->bytes, $this->offset, $charLength);
            if (! mb_check_encoding($chunk, 'UTF-8')) {
                throw new EvidenceCoreException('invalid_json', 'Invalid UTF-8');
            }
            $out .= $chunk;
            $this->offset += $charLength;
        }

        throw new EvidenceCoreException('invalid_json', 'Unterminated string');
    }

    private function parseEscape(): string
    {
        if ($this->offset >= $this->length) {
            throw new EvidenceCoreException('invalid_json', 'Bad escape');
        }
        $escaped = $this->bytes[$this->offset++];

        return match ($escaped) {
            '"' => '"',
            '\\' => '\\',
            '/' => '/',
            'b' => "\x08",
            'f' => "\x0c",
            'n' => "\n",
            'r' => "\r",
            't' => "\t",
            'u' => $this->parseUnicodeEscape(),
            default => throw new EvidenceCoreException('invalid_json', 'Bad escape'),
        };
    }

    private function parseUnicodeEscape(): string
    {
        $code = $this->readHex4();
        if ($code >= 0xD800 && $code <= 0xDBFF) {
            if (! $this->peek('\\') || ($this->offset + 1 >= $this->length) || $this->bytes[$this->offset + 1] !== 'u') {
                throw new EvidenceCoreException('invalid_json', 'Lone surrogate');
            }
            $this->offset += 2;
            $low = $this->readHex4();
            if ($low < 0xDC00 || $low > 0xDFFF) {
                throw new EvidenceCoreException('invalid_json', 'Lone surrogate');
            }
            $code = 0x10000 + (($code - 0xD800) << 10) + ($low - 0xDC00);
        } elseif ($code >= 0xDC00 && $code <= 0xDFFF) {
            throw new EvidenceCoreException('invalid_json', 'Lone surrogate');
        }

        return $this->codePointToUtf8($code);
    }

    private function readHex4(): int
    {
        if ($this->offset + 4 > $this->length) {
            throw new EvidenceCoreException('invalid_json', 'Bad unicode escape');
        }
        $hex = substr($this->bytes, $this->offset, 4);
        if (preg_match('/^[0-9A-Fa-f]{4}$/', $hex) !== 1) {
            throw new EvidenceCoreException('invalid_json', 'Bad unicode escape');
        }
        $this->offset += 4;

        return hexdec($hex);
    }

    private function parseNumber(): int
    {
        $start = $this->offset;
        if ($this->peek('-')) {
            $this->offset++;
        }
        if ($this->offset >= $this->length || ! ctype_digit($this->bytes[$this->offset])) {
            throw new EvidenceCoreException('invalid_json', 'Invalid number');
        }
        if ($this->bytes[$this->offset] === '0') {
            $this->offset++;
            if ($this->offset < $this->length && ctype_digit($this->bytes[$this->offset])) {
                throw new EvidenceCoreException('invalid_json', 'Leading zero');
            }
        } else {
            while ($this->offset < $this->length && ctype_digit($this->bytes[$this->offset])) {
                $this->offset++;
            }
        }
        if ($this->offset < $this->length && ($this->bytes[$this->offset] === '.' || $this->bytes[$this->offset] === 'e' || $this->bytes[$this->offset] === 'E')) {
            throw new EvidenceCoreException('invalid_json', 'Non-integer number');
        }
        $token = substr($this->bytes, $start, $this->offset - $start);
        $negative = str_starts_with($token, '-');
        $digits = $negative ? substr($token, 1) : $token;
        $limit = self::MAX_SAFE_INTEGER_STRING;
        if (strlen($digits) > strlen($limit) || (strlen($digits) === strlen($limit) && strcmp($digits, $limit) > 0)) {
            throw new EvidenceCoreException('invalid_json', 'Unsafe integer');
        }

        return (int) $token;
    }

    private function consumeLiteral(string $literal, mixed $value): mixed
    {
        if (substr($this->bytes, $this->offset, strlen($literal)) !== $literal) {
            throw new EvidenceCoreException('invalid_json', 'Invalid literal');
        }
        $this->offset += strlen($literal);

        return $value;
    }

    private function skipWhitespace(): void
    {
        while ($this->offset < $this->length) {
            $byte = ord($this->bytes[$this->offset]);
            if ($byte !== 0x20 && $byte !== 0x0A && $byte !== 0x0D && $byte !== 0x09) {
                return;
            }
            $this->offset++;
        }
    }

    private function expect(string $char): void
    {
        if (! $this->peek($char)) {
            throw new EvidenceCoreException('invalid_json', "Expected {$char}");
        }
        $this->offset++;
    }

    private function peek(string $char): bool
    {
        return $this->offset < $this->length && $this->bytes[$this->offset] === $char;
    }

    private function utf8CharLength(int $byte): int
    {
        return match (true) {
            $byte < 0x80 => 1,
            ($byte & 0xE0) === 0xC0 => 2,
            ($byte & 0xF0) === 0xE0 => 3,
            ($byte & 0xF8) === 0xF0 => 4,
            default => throw new EvidenceCoreException('invalid_json', 'Invalid UTF-8'),
        };
    }

    private function codePointToUtf8(int $code): string
    {
        if ($code <= 0x7F) {
            return chr($code);
        }
        if ($code <= 0x7FF) {
            return chr(0xC0 | ($code >> 6)) . chr(0x80 | ($code & 0x3F));
        }
        if ($code <= 0xFFFF) {
            return chr(0xE0 | ($code >> 12)) . chr(0x80 | (($code >> 6) & 0x3F)) . chr(0x80 | ($code & 0x3F));
        }

        return chr(0xF0 | ($code >> 18)) . chr(0x80 | (($code >> 12) & 0x3F)) . chr(0x80 | (($code >> 6) & 0x3F)) . chr(0x80 | ($code & 0x3F));
    }
}
