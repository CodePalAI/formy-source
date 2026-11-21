<?php

/*
 * Production's API access log (CloudWatch /ecs/formy/api) used nginx's
 * "combined" format, which records the full Referer. A public form page's
 * query string can carry a respondent's answers, and the browser sends that
 * URL as the Referer of every API call the page makes.
 */

function productionNginxConfiguration(): string
{
    return file_get_contents(base_path('../docker/nginx.prod.conf'));
}

/** @return list<array{0: string, 1: string}> the map's source/value pairs, unquoted */
function nginxMapEntries(string $config, string $source, string $variable): array
{
    $header = '~map\s+'.preg_quote($source, '~').'\s+'.preg_quote($variable, '~').'\s*\{([^}]*)\}~';
    expect(preg_match($header, $config, $block))->toBe(1);

    $token = '("(?:[^"\\\\]|\\\\.)*"|[^\s;"]+)';
    preg_match_all('~^\s*'.$token.'\s+'.$token.'\s*;~m', $block[1], $entries, PREG_SET_ORDER);
    $unquote = fn (string $value) => str_starts_with($value, '"') ? stripcslashes(substr($value, 1, -1)) : $value;

    return array_map(fn (array $entry) => [$unquote($entry[1]), $unquote($entry[2])], $entries);
}

/** nginx map semantics: exact strings first, then regexes in order, then default. */
function evaluateNginxMap(array $entries, string $input): ?string
{
    foreach ($entries as [$source, $value]) {
        if ($source !== 'default' && ! str_starts_with($source, '~') && $source === $input) {
            return $value;
        }
    }
    foreach ($entries as [$source, $value]) {
        if (! str_starts_with($source, '~')) {
            continue;
        }
        $insensitive = str_starts_with($source, '~*');
        $pattern = '~'.str_replace('~', '\~', substr($source, $insensitive ? 2 : 1)).'~'.($insensitive ? 'i' : '');
        if (preg_match($pattern, $input, $captures)) {
            return preg_replace_callback('~\$(\d)~', fn (array $index) => $captures[$index[1]] ?? '', $value);
        }
    }
    foreach ($entries as [$source, $value]) {
        if ($source === 'default') {
            return $value;
        }
    }

    return null;
}

function nginxLogFormat(string $config, string $name): string
{
    expect(preg_match('~log_format\s+'.preg_quote($name, '~').'\s+((?:\'[^\']*\'\s*)+);~', $config, $format))->toBe(1);
    preg_match_all("~'([^']*)'~", $format[1], $pieces);

    return implode('', $pieces[1]);
}

it('logs only the origin and path of a referer', function (string $referer, string $logged) {
    $entries = nginxMapEntries(productionNginxConfiguration(), '$http_referer', '$referer_without_query');

    expect(evaluateNginxMap($entries, $referer))->toBe($logged);
})->with([
    'public form answers' => [
        'https://formy.co.il/forms/x?6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f=Dana',
        'https://formy.co.il/forms/x',
    ],
    'several answers and a fragment' => [
        'https://formy.co.il/forms/x?6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f=Dana+Cohen&b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e=050#top',
        'https://formy.co.il/forms/x',
    ],
    'a fragment before a question mark' => ['https://formy.co.il/forms/x#a?b=Dana', 'https://formy.co.il/forms/x'],
    'an empty query' => ['https://formy.co.il/forms/x?', 'https://formy.co.il/forms/x'],
    'an encoded Hebrew slug' => [
        'https://formy.co.il/forms/%D7%98%D7%95%D7%A4%D7%A1?6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f=Dana',
        'https://formy.co.il/forms/%D7%98%D7%95%D7%A4%D7%A1',
    ],
    'a path without a query' => ['https://formy.co.il/templates/contact', 'https://formy.co.il/templates/contact'],
    'an origin' => ['https://formy.co.il/', 'https://formy.co.il/'],
    'no referer' => ['', '-'],
]);

it('writes ordinary access lines in the combined layout without the referer query, then the time taken', function () {
    $config = productionNginxConfiguration();
    $format = nginxLogFormat($config, 'combined_referer_path');

    expect($format)->toBe(
        '$remote_addr - $remote_user [$time_local] "$request" $status $body_bytes_sent '
        .'"$referer_without_query" "$http_user_agent" rt=$request_time'
    )->not->toContain('$http_referer');

    $referer = 'https://formy.co.il/forms/x?6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f=Dana';
    $line = strtr($format, [
        '$remote_addr' => '203.0.113.7',
        '$remote_user' => '-',
        '$time_local' => '16/Oct/2026:10:00:00 +0000',
        '$request' => 'GET /api/forms/x HTTP/1.1',
        '$status' => '200',
        '$body_bytes_sent' => '512',
        '$referer_without_query' => evaluateNginxMap(
            nginxMapEntries($config, '$http_referer', '$referer_without_query'),
            $referer,
        ),
        '$http_user_agent' => 'Mozilla/5.0',
        '$request_time' => '0.214',
    ]);

    expect($line)
        ->toBe('203.0.113.7 - - [16/Oct/2026:10:00:00 +0000] "GET /api/forms/x HTTP/1.1" 200 512 '
            .'"https://formy.co.il/forms/x" "Mozilla/5.0" rt=0.214')
        ->not->toContain('Dana')
        ->not->toContain('6f1c2d3e');
});

it('never falls back to a format that records the full referer', function () {
    $config = productionNginxConfiguration();
    preg_match_all('~^\s*access_log\s+([^;]+);~m', $config, $directives);

    expect($directives[1])->not->toBeEmpty();
    foreach ($directives[1] as $directive) {
        $arguments = preg_split('~\s+~', trim($directive));
        if ($arguments === ['off']) {
            continue;
        }
        // A directive without a format name uses nginx's built-in "combined".
        expect($arguments[1] ?? 'combined')->toBeIn(['combined_referer_path', 'mcp_safe']);
    }
    preg_match_all('~log_format\s+(\S+)\s+((?:\'[^\']*\'\s*)+);~', $config, $formats, PREG_SET_ORDER);
    foreach ($formats as $format) {
        expect($format[2])->not->toContain('$http_referer');
    }
});
