<?php

use App\Service\Mcp\Contracts\ClientApiInventory;

it('reads exact methods constants aliases and template parameters without executing JavaScript', function () {
    $source = <<<'JS'
import { apiService as api } from './base'
const BASE_PATH = '/open/forms'
// api.get('/not-a-real-call')
export const get = id => api.get(`${BASE_PATH}/${encodeURIComponent(id)}`)
export const patch = id => api.patch(`/open/forms/${id}`, {})
export const dynamic = url => api.get(url)
JS;
    expect(ClientApiInventory::scan($source, 'client/api/example.js'))->toBe([
        ['signature' => 'GET open/forms/{}', 'line' => 4],
        ['signature' => 'PATCH open/forms/{}', 'line' => 5],
        ['signature' => 'GET @url', 'line' => 6],
    ]);
    expect(ClientApiInventory::shape('GET open/forms/{form}/submissions/{submission_id}'))->toBe('GET open/forms/{}/submissions/{}');
});

it('fails closed on unsupported or indirect client HTTP calls', function (string $source, string $error) {
    expect(fn () => ClientApiInventory::scan($source, 'client/api/example.js'))
        ->toThrow(InvalidArgumentException::class, $error);
})->with([
    ["apiService.request('/arbitrary')", 'unsupported API method'],
    ["apiService[method]('/arbitrary')", 'unsupported API method'],
    ['const get = apiService.get', 'indirect API method'],
    ["apiService.get('/open/' + something)", 'compound API path'],
    ['apiService.get(resolvePath())', 'compound API path'],
    ["apiService('/new-route')", 'indirect API client'],
    ['const other = apiService;', 'indirect API client'],
    ["fetch('/new-route')", 'untracked HTTP primitive'],
    ["apiService.post({ url: '/new-route' })", 'unsupported API path'],
    ["apiService.get('/not-closed)", 'unterminated API path'],
]);

function mcpControlClientSource(): string
{
    return file_get_contents(dirname(__DIR__, 5).'/client/api/mcp.js');
}

it('inventories each isolated browser authority call rather than exempting its transport', function () {
    $calls = ClientApiInventory::scan(mcpControlClientSource(), 'client/api/mcp.js');
    expect(array_column($calls, 'signature'))->toBe([
        'POST mcp/approvals/{}/bind',
        'POST mcp/approvals/{}/decision',
        'POST mcp/consent-requests/{}/bind',
        'POST mcp/consent-requests/{}/decision',
        'GET mcp/connections',
        'GET mcp/connections/{}',
        'PUT mcp/connections/{}/grants',
        'DELETE mcp/connections/{}',
    ]);
    foreach ($calls as $call) {
        expect($call['line'])->toBeGreaterThan(0);
    }
});

it('does not mistake nested query data or quoted text for a request method', function () {
    $source = mcpControlClientSource()."\nrequest('/mcp/connections', options, {query: {method: 'POST', text: 'request(fake)'}})";
    $calls = ClientApiInventory::scan($source, 'client/api/mcp.js');
    expect($calls[array_key_last($calls)]['signature'])->toBe('GET mcp/connections');
});

it('fails closed when the isolated authority client adds an unreviewed transport or call style', function (string $addition) {
    expect(fn () => ClientApiInventory::scan(mcpControlClientSource()."\n".$addition, 'client/api/mcp.js'))
        ->toThrow(InvalidArgumentException::class);
})->with([
    "fetch('/mcp/connections')",
    "\$fetch('/mcp/connections')",
    'const send = $fetch',
    "apiService.post('/mcp/connections')",
    'const send = request',
    'request.call(null, "/mcp/connections", options)',
    'request(path, options)',
    "request('/outside', options)",
    "request('/mcp/' + resource, options)",
    "request('/mcp/connections', options, {method})",
    "request('/mcp/connections', options, {method: 'POST', method: 'DELETE'})",
    "request('/mcp/connections', options, {...settings})",
    "request('/mcp/connections', options, {headers: {}})",
    "request('/mcp/connections', options, settings)",
    "request('/mcp/connections', options, {}, unexpected)",
    "request('/mcp/connections', options, {method: 'post'})",
    "request('/mcp/connections', options, {method: 'POST'",
]);

it('requires review when the transport changes its default or rewrites the inventoried method or path', function (string $from, string $to) {
    $source = str_replace($from, $to, mcpControlClientSource());
    expect($source)->not->toBe(mcpControlClientSource());
    expect(fn () => ClientApiInventory::scan($source, 'client/api/mcp.js'))->toThrow(InvalidArgumentException::class);
})->with([
    ["method = 'GET'", "method = 'POST'"],
    ['$fetch(path,', '$fetch(changePath(path),'],
    ['baseURL, method, body, query, signal,', "baseURL, method: 'DELETE', body, query, signal,"],
    ['baseURL, method, body, query, signal,', 'baseURL, method, body, query, signal, ...other,'],
    ["'PATCH', 'DELETE'", "'PATCH'"],
    [".includes(method)", '.includes(changeMethod(method))'],
    ["'Content-Type': 'application/json'", "'Content-Type': 'text/plain'"],
    ["headers: {", 'headers: { ...extraHeaders,'],
    ["headers: {", "headers: { ...(['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? { 'Content-Type': 'application/json' } : {}),"],
]);

it('allows formatting but not relocation of the single reviewed JSON header branch', function () {
    $original = mcpControlClientSource();
    $formatted = str_replace("['POST', 'PUT', 'PATCH', 'DELETE']", "[\n'POST',\n'PUT',\n'PATCH',\n'DELETE'\n]", $original);
    expect(array_column(ClientApiInventory::scan($formatted, 'client/api/mcp.js'), 'signature'))
        ->toBe(array_column(ClientApiInventory::scan($original, 'client/api/mcp.js'), 'signature'));
    $branch = "...(['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? { 'Content-Type': 'application/json' } : {}),";
    $relocated = str_replace($branch, '', $original);
    $relocated = str_replace("cache: 'no-store',", $branch."\n    cache: 'no-store',", $relocated);
    expect(fn () => ClientApiInventory::scan($relocated, 'client/api/mcp.js'))->toThrow(InvalidArgumentException::class);
});
