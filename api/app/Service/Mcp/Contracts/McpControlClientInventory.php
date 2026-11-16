<?php

namespace App\Service\Mcp\Contracts;

use InvalidArgumentException;

final class McpControlClientInventory
{
    /** @return list<array{signature: string, line: int}> */
    public static function scan(string $source, string $file): array
    {
        $header = '~\bfunction\s+request\s*\(\s*path\s*,\s*\{\s*token\s*,\s*baseURL\s*,\s*signal\s*\}\s*,\s*\{\s*method\s*=\s*([\'"])GET\1\s*,\s*body\s*,\s*query\s*\}\s*=\s*\{\s*\}\s*\)\s*~';
        if (preg_match_all($header, $source, $helpers, PREG_SET_ORDER | PREG_OFFSET_CAPTURE) !== 1) {
            throw new InvalidArgumentException("{$file}: MCP control transport declaration needs explicit inventory review.");
        }
        $offset = $helpers[0][0][1];
        $bodyStart = $offset + strlen($helpers[0][0][0]);
        $cursor = $bodyStart;
        self::parts($source, $cursor, '{', $file);
        $body = substr($source, $bodyStart, $cursor - $bodyStart);
        $primitive = self::maskStrings(self::maskReviewedJsonHeader($body, $file));
        $lexical = self::maskStrings($source);
        if (preg_match_all('/(?:\$fetch|\bfetch|\baxios)\b/', $lexical) !== 1
            || preg_match('/\bapiService\b/', $lexical)
            || ! preg_match('/\breturn\s+\$fetch\s*\(\s*path\s*,\s*\{\s*baseURL\s*,\s*method\s*,\s*body\s*,\s*query\s*,\s*signal\s*,/', $body)
            || preg_match_all('/\bpath\b/', $primitive) !== 1
            || preg_match_all('/\bmethod\b/', $primitive) !== 1
            || str_contains($primitive, '...')) {
            throw new InvalidArgumentException("{$file}: MCP control transport HTTP primitive needs explicit inventory review.");
        }

        $lexical = substr_replace($lexical, self::blank(substr($lexical, $offset, $cursor - $offset)), $offset, $cursor - $offset);
        preg_match_all('/\brequest\b/', $lexical, $references, PREG_OFFSET_CAPTURE);
        $calls = [];
        foreach ($references[0] as [, $offset]) {
            $line = substr_count(substr($source, 0, $offset), "\n") + 1;
            $context = "{$file}:{$line}";
            $cursor = $offset + strlen('request');
            self::whitespace($source, $cursor);
            $arguments = self::parts($source, $cursor, '(', $context);
            if (count($arguments) < 2 || count($arguments) > 3 || $arguments[1] !== 'options') {
                throw new InvalidArgumentException("{$context}: indirect MCP request arguments need explicit inventory review.");
            }
            $literal = $arguments[0];
            $quote = $literal[0] ?? '';
            if (! in_array($quote, ["'", '"', '`'], true) || ! str_ends_with($literal, $quote)
                || str_contains(substr($literal, 1, -1), $quote) || str_contains($literal, '\\')) {
                throw new InvalidArgumentException("{$context}: MCP request path must be a reviewed literal or template.");
            }
            $path = substr($literal, 1, -1);
            if ($quote === '`') {
                $path = preg_replace('/\$\{[^{}]+\}/', '{}', $path);
            }
            if (! str_starts_with($path, '/mcp/') || str_contains($path, '$')) {
                throw new InvalidArgumentException("{$context}: MCP control request must have a finite reserved path.");
            }

            $method = 'GET';
            if (isset($arguments[2])) {
                $cursor = 0;
                $options = self::parts($arguments[2], $cursor, '{', $context);
                if ($cursor !== strlen($arguments[2])) {
                    throw new InvalidArgumentException("{$context}: compound MCP request options need explicit inventory review.");
                }
                $seen = [];
                foreach ($options as $option) {
                    if (! preg_match('/^(method|body|query)(?:\s*:|\s*$)/', $option, $property)
                        || isset($seen[$property[1]])) {
                        throw new InvalidArgumentException("{$context}: unsupported or duplicate MCP request option.");
                    }
                    $seen[$property[1]] = true;
                    if ($property[1] === 'method') {
                        if (! preg_match('/^method\s*:\s*([\'"])(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\1$/D', $option, $value)) {
                            throw new InvalidArgumentException("{$context}: MCP request method must be an explicit HTTP literal.");
                        }
                        $method = $value[2];
                    }
                }
            }
            $calls[] = ['signature' => $method.' '.ltrim($path, '/'), 'line' => $line];
        }

        return $calls;
    }

    private static function maskReviewedJsonHeader(string $body, string $file): string
    {
        $pattern = '~^\.\.\.\(\s*\[\s*([\'"])POST\1\s*,\s*([\'"])PUT\2\s*,\s*([\'"])PATCH\3\s*,\s*([\'"])DELETE\4\s*\]'
            .'\.includes\(\s*method\s*\)\s*\?\s*\{\s*([\'"])Content-Type\5\s*:\s*([\'"])application/json\6\s*\}'
            .'\s*:\s*\{\s*\}\s*\)$~D';
        if (preg_match_all('/\bheaders\s*:\s*\{/', self::maskStrings($body), $headers, PREG_SET_ORDER | PREG_OFFSET_CAPTURE) !== 1) {
            throw new InvalidArgumentException("{$file}: MCP control headers need explicit inventory review.");
        }
        $start = $headers[0][0][1] + strlen($headers[0][0][0]) - 1;
        $cursor = $start;
        $properties = self::parts($body, $cursor, '{', $file);
        $reviewed = array_values(array_filter($properties, static fn (string $property): bool => preg_match($pattern, $property) === 1));
        if (count($reviewed) !== 1) {
            throw new InvalidArgumentException("{$file}: MCP mutation JSON header needs explicit inventory review.");
        }
        $offset = strpos($body, $reviewed[0], $start);
        if ($offset === false || $offset + strlen($reviewed[0]) > $cursor) {
            throw new InvalidArgumentException("{$file}: MCP control header placement needs explicit inventory review.");
        }

        return substr_replace($body, self::blank($reviewed[0]), $offset, strlen($reviewed[0]));
    }

    /** @return list<string> */
    private static function parts(string $source, int &$cursor, string $opening, string $context): array
    {
        $pairs = ['(' => ')', '{' => '}', '[' => ']'];
        if (($source[$cursor] ?? '') !== $opening) {
            throw new InvalidArgumentException("{$context}: indirect MCP request syntax needs explicit inventory review.");
        }
        $closing = $pairs[$opening];
        $start = ++$cursor;
        $stack = [];
        $quote = null;
        $parts = [];
        for ($length = strlen($source); $cursor < $length; $cursor++) {
            $character = $source[$cursor];
            if ($quote !== null) {
                if ($character === '\\') {
                    $cursor++;
                } elseif ($character === $quote) {
                    $quote = null;
                }
                continue;
            }
            if (in_array($character, ["'", '"', '`'], true)) {
                $quote = $character;
            } elseif (isset($pairs[$character])) {
                $stack[] = $pairs[$character];
            } elseif (in_array($character, $pairs, true)) {
                if ($stack !== []) {
                    if (array_pop($stack) !== $character) {
                        break;
                    }
                } elseif ($character === $closing) {
                    $last = trim(substr($source, $start, $cursor++ - $start));
                    if ($last !== '') {
                        $parts[] = $last;
                    }

                    return $parts;
                } else {
                    break;
                }
            } elseif ($character === ',' && $stack === []) {
                $part = trim(substr($source, $start, $cursor - $start));
                if ($part === '') {
                    break;
                }
                $parts[] = $part;
                $start = $cursor + 1;
            }
        }

        throw new InvalidArgumentException("{$context}: unbalanced MCP request syntax needs explicit inventory review.");
    }

    private static function maskStrings(string $source): string
    {
        return preg_replace_callback(
            '~"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|`(?:\\\\.|[^`\\\\])*`~',
            fn (array $match) => self::blank($match[0]),
            $source,
        );
    }

    private static function blank(string $source): string
    {
        return preg_replace('/[^\n]/', ' ', $source);
    }

    private static function whitespace(string $source, int &$cursor): void
    {
        while (isset($source[$cursor]) && ctype_space($source[$cursor])) {
            $cursor++;
        }
    }
}
