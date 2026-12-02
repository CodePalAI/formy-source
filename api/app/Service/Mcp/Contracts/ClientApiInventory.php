<?php

namespace App\Service\Mcp\Contracts;

use InvalidArgumentException;

/**
 * Reads the repository's explicit API-call style without evaluating JavaScript.
 * Unsupported syntax fails for review instead of disappearing from coverage.
 */
final class ClientApiInventory
{
    /** @return list<array{signature: string, line: int}> */
    public static function scan(string $source, string $file): array
    {
        $source = preg_replace_callback(
            '~(?:"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|`(?:\\\\.|[^`\\\\])*`)(*SKIP)(*F)|//[^\n]*|/\*[\s\S]*?\*/~',
            fn (array $match) => preg_replace('/[^\n]/', ' ', $match[0]),
            $source,
        );
        if ($file === 'client/api/mcp.js') {
            return McpControlClientInventory::scan($source, $file);
        }
        if ($file !== 'client/api/base.js' && preg_match('/(?:\$fetch|\bfetch|\baxios)\s*[.(]/', $source)) {
            throw new InvalidArgumentException("{$file}: untracked HTTP primitive; add a reviewed inventory parser, not a silent exclusion.");
        }

        preg_match_all('/\bapiService\s+as\s+([A-Za-z_$][\w$]*)/', $source, $aliases);
        $receivers = implode('|', array_map(fn (string $alias) => preg_quote($alias, '/'), array_unique(['apiService', ...$aliases[1]])));
        if (preg_match('/\b(?:'.$receivers.')\s*\(|=\s*(?:'.$receivers.')\s*(?:;|$)/m', $source)) {
            throw new InvalidArgumentException("{$file}: indirect API client invocation/alias needs explicit inventory review.");
        }
        preg_match_all('/\bconst\s+([A-Z][A-Z0-9_]+)\s*=\s*([\'"])([^\'"\n]+)\2/', $source, $definitions, PREG_SET_ORDER);
        $constants = [];
        foreach ($definitions as $definition) {
            $constants[$definition[1]] = $definition[3];
        }
        preg_match_all('/\b(?:'.$receivers.')\s*(?:\.\s*([A-Za-z_]\w*)|\[([^\]]+)\])\s*/', $source, $matches, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
        $calls = [];
        foreach ($matches as $match) {
            $line = substr_count(substr($source, 0, $match[0][1]), "\n") + 1;
            $context = "{$file}:{$line}";
            $method = $match[1][0] ?? '';
            if (! in_array($method, ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'], true)) {
                throw new InvalidArgumentException("{$context}: unsupported API method/expression; explicitly inventory it.");
            }
            $cursor = $match[0][1] + strlen($match[0][0]);
            if (($source[$cursor] ?? '') !== '(') {
                throw new InvalidArgumentException("{$context}: indirect API method reference cannot be silently inventoried.");
            }
            $cursor++;
            self::skipWhitespace($source, $cursor);
            $quote = $source[$cursor] ?? '';
            if (in_array($quote, ["'", '"', '`'], true)) {
                $start = ++$cursor;
                while ($cursor < strlen($source) && $source[$cursor] !== $quote) {
                    if ($source[$cursor] === '\\') {
                        throw new InvalidArgumentException("{$context}: escaped API path needs explicit parser review.");
                    }
                    $cursor++;
                }
                if ($cursor === strlen($source)) {
                    throw new InvalidArgumentException("{$context}: unterminated API path.");
                }
                $path = substr($source, $start, $cursor++ - $start);
                if ($quote === '`') {
                    $path = preg_replace_callback('/\$\{([^{}]+)\}/', fn (array $part) => $constants[trim($part[1])] ?? '{}', $path);
                }
                if (str_contains($path, '$')) {
                    throw new InvalidArgumentException("{$context}: unsupported nested API path expression.");
                }
            } elseif (preg_match('/\G([A-Za-z_$][\w$]*)/', $source, $identifier, 0, $cursor)) {
                $path = $constants[$identifier[1]] ?? '@'.$identifier[1];
                $cursor += strlen($identifier[1]);
            } else {
                throw new InvalidArgumentException("{$context}: unsupported API path; add a finite reviewed mapping.");
            }
            self::skipWhitespace($source, $cursor);
            if (! in_array($source[$cursor] ?? '', [',', ')'], true)) {
                throw new InvalidArgumentException("{$context}: compound API path needs explicit parser review.");
            }
            $calls[] = [
                'signature' => strtoupper($method).' '.ltrim($path, '/'),
                'line' => $line,
            ];
        }

        return $calls;
    }

    public static function shape(string $signature): string
    {
        return preg_replace('/\{[^}]*\}/', '{}', $signature);
    }

    private static function skipWhitespace(string $source, int &$cursor): void
    {
        while (isset($source[$cursor]) && ctype_space($source[$cursor])) {
            $cursor++;
        }
    }
}
