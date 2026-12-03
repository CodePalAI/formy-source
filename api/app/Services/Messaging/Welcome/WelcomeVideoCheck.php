<?php

namespace App\Services\Messaging\Welcome;

use App\Service\Security\PublicWebhookUrl;
use App\Service\Security\UnresolvedWebhookHostException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use InvalidArgumentException;

/**
 * Whether Meta will be able to fetch a welcome video.
 *
 * Meta downloads the header video itself when the message is sent and fails
 * the whole message if it cannot, so this asks the same questions first: an
 * https URL on a public host, answering 200 without a redirect, an MP4, no
 * larger than WhatsApp's 16 MB. Only successes are cached, briefly, so a CDN
 * blip is not remembered as a broken video.
 */
final class WelcomeVideoCheck
{
    public const MAX_BYTES = 16 * 1024 * 1024;

    private const CACHE_SECONDS = 600;

    /**
     * @return array{ok: bool, reason: ?string, content_type: ?string, bytes: ?int}
     */
    public function check(string $url, bool $fresh = false): array
    {
        $key = self::cacheKey($url);

        if (! $fresh && is_array($cached = Cache::get($key))) {
            return $cached;
        }

        $result = $this->probe($url);

        if ($result['ok']) {
            Cache::put($key, $result, self::CACHE_SECONDS);
        }

        return $result;
    }

    /**
     * The last successful check, without asking the origin again.
     *
     * @return array{ok: bool, reason: ?string, content_type: ?string, bytes: ?int}|null
     */
    public function cached(string $url): ?array
    {
        $cached = Cache::get(self::cacheKey($url));

        return is_array($cached) ? $cached : null;
    }

    private static function cacheKey(string $url): string
    {
        return 'formy:whatsapp_welcome:video:'.sha1($url);
    }

    /** @return array{ok: bool, reason: ?string, content_type: ?string, bytes: ?int} */
    private function probe(string $url): array
    {
        if (strtolower((string) parse_url($url, PHP_URL_SCHEME)) !== 'https' || filter_var($url, FILTER_VALIDATE_URL) === false) {
            return self::result(false, 'not_https');
        }

        try {
            $options = PublicWebhookUrl::requestOptions($url);
        } catch (UnresolvedWebhookHostException) {
            return self::result(false, 'unreachable');
        } catch (InvalidArgumentException) {
            return self::result(false, 'not_public');
        }

        try {
            $response = $this->request($url, $options, 'head');

            // Some origins refuse HEAD. A one-byte ranged GET reports the
            // same type, and the full size in Content-Range.
            if (in_array($response->status(), [403, 405, 501], true)) {
                $response = $this->request($url, $options, 'range');
            }
        } catch (ConnectionException) {
            return self::result(false, 'unreachable');
        }

        if ($response->status() >= 300 && $response->status() < 400) {
            return self::result(false, 'redirect');
        }

        if (! in_array($response->status(), [200, 206], true)) {
            return self::result(false, 'http_'.$response->status());
        }

        $type = strtolower(trim(explode(';', (string) $response->header('Content-Type'))[0]));
        $bytes = $this->size($response);

        if ($type !== 'video/mp4') {
            return self::result(false, 'not_mp4', $type ?: null, $bytes);
        }

        if ($bytes !== null && $bytes > self::MAX_BYTES) {
            return self::result(false, 'too_large', $type, $bytes);
        }

        return self::result(true, null, $type, $bytes);
    }

    private function request(string $url, array $options, string $method): Response
    {
        $client = Http::withOptions($options)->connectTimeout(3)->timeout(8);

        return $method === 'head'
            ? $client->head($url)
            : $client->withHeaders(['Range' => 'bytes=0-0'])->get($url);
    }

    private function size(Response $response): ?int
    {
        if ($response->status() === 206
            && preg_match('#/(\d+)\s*$#', (string) $response->header('Content-Range'), $match) === 1) {
            return (int) $match[1];
        }

        $length = $response->header('Content-Length');

        return is_numeric($length) ? (int) $length : null;
    }

    /** @return array{ok: bool, reason: ?string, content_type: ?string, bytes: ?int} */
    private static function result(bool $ok, ?string $reason, ?string $type = null, ?int $bytes = null): array
    {
        return ['ok' => $ok, 'reason' => $reason, 'content_type' => $type, 'bytes' => $bytes];
    }
}
