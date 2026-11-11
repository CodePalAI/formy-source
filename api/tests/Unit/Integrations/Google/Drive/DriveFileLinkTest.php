<?php

use App\Integrations\Google\Drive\DriveClient;

it('accepts documented Google editor or Drive viewer URLs for the exact file ID', function (string $url) {
    expect(DriveClient::validFileLink($url, 'verified-file_123'))->toBeTrue();
})->with([
    'Drive viewer' => 'https://drive.google.com/file/d/verified-file_123/view',
    'Drive open' => 'https://drive.google.com/open?id=verified-file_123',
    'Drive open with sharing parameters' => 'https://drive.google.com/open?usp=drivesdk&id=verified-file_123&resourcekey=key',
    'Docs editor' => 'https://docs.google.com/document/d/verified-file_123/edit?usp=drivesdk&rtpof=true&sd=true',
    'Sheets editor' => 'https://docs.google.com/spreadsheets/d/verified-file_123/edit?gid=0#gid=0',
    'Slides editor' => 'https://docs.google.com/presentation/d/verified-file_123/edit#slide=id.p',
    'explicit HTTPS port' => 'https://docs.google.com:443/document/d/verified-file_123/edit',
]);

it('rejects hostile origins, ambiguous IDs and unapproved Google URL paths', function (mixed $url) {
    expect(DriveClient::validFileLink($url, 'verified-file_123'))->toBeFalse();
})->with([
    'foreign host' => 'https://evil.test/document/d/verified-file_123/edit',
    'host suffix' => 'https://docs.google.com.evil.test/document/d/verified-file_123/edit',
    'viewer host suffix' => 'https://drive.google.com.evil.test/file/d/verified-file_123/view',
    'misleading user info' => 'https://docs.google.com@evil.test/document/d/verified-file_123/edit',
    'credentials on trusted host' => 'https://user:password@docs.google.com/document/d/verified-file_123/edit',
    'username on trusted host' => 'https://user@drive.google.com/file/d/verified-file_123/view',
    'untrusted port' => 'https://docs.google.com:8443/document/d/verified-file_123/edit',
    'wrong TLS port' => 'https://drive.google.com:80/file/d/verified-file_123/view',
    'HTTP' => 'http://docs.google.com/document/d/verified-file_123/edit',
    'relative origin' => '//docs.google.com/document/d/verified-file_123/edit',
    'foreign editor ID' => 'https://docs.google.com/document/d/foreign/edit',
    'ID prefix' => 'https://docs.google.com/spreadsheets/d/verified-file_123-extra/edit',
    'copy operation' => 'https://docs.google.com/document/d/verified-file_123/copy',
    'export operation' => 'https://docs.google.com/spreadsheets/d/verified-file_123/export',
    'published ID is not a file ID' => 'https://docs.google.com/document/d/e/verified-file_123/pub',
    'extra path segment' => 'https://docs.google.com/presentation/d/verified-file_123/edit/other',
    'path traversal' => 'https://docs.google.com/document/d/verified-file_123/../foreign/edit',
    'encoded path traversal' => 'https://docs.google.com/document/d/verified-file_123/%2e%2e/foreign/edit',
    'encoded ID alias' => 'https://docs.google.com/document/d/%76erified-file_123/edit',
    'double slash' => 'https://docs.google.com//document/d/verified-file_123/edit',
    'unrecognized viewer routing' => 'https://docs.google.com/viewer?url=https://evil.test/file',
    'editor path on wrong host' => 'https://drive.google.com/document/d/verified-file_123/edit',
    'Drive open on editor host' => 'https://docs.google.com/open?id=verified-file_123',
    'conflicting query ID' => 'https://docs.google.com/document/d/verified-file_123/edit?id=foreign',
    'duplicate open ID' => 'https://drive.google.com/open?id=foreign&id=verified-file_123',
    'duplicate encoded open ID' => 'https://drive.google.com/open?%69d=foreign&id=verified-file_123',
    'repeated identical ID' => 'https://drive.google.com/open?id=verified-file_123&id=verified-file_123',
    'array ID' => 'https://drive.google.com/open?id[]=verified-file_123',
    'array mixed with scalar ID' => 'https://drive.google.com/open?id[]=foreign&id=verified-file_123',
    'control character' => "https://docs.google.com/document/d/verified-file_123/edit?\nother",
    'missing URL' => null,
    'malformed URL value' => [['url' => 'https://drive.google.com/file/d/verified-file_123/view']],
]);

it('builds a canonical verified-ID viewer link without copying untrusted URL parameters', function () {
    $link = DriveClient::fileLink('verified-file_123', 'synthetic-key&other=value');
    expect($link)->toBe('https://drive.google.com/file/d/verified-file_123/view?resourcekey=synthetic-key%26other%3Dvalue')
        ->and(DriveClient::validFileLink($link, 'verified-file_123'))->toBeTrue()
        ->and(DriveClient::fileLink('verified-file_123'))->toBe('https://drive.google.com/file/d/verified-file_123/view')
        ->and(fn () => DriveClient::fileLink('../foreign'))->toThrow(InvalidArgumentException::class)
        ->and(DriveClient::validFileLink('https://drive.google.com/file/d//view', ''))->toBeFalse();
});
