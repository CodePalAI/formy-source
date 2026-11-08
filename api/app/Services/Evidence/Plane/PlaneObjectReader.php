<?php

declare(strict_types=1);

namespace App\Services\Evidence\Plane;

use App\Services\Evidence\Core\Digest;
use GuzzleHttp\ClientInterface;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Exception\TransferException;

final class PlaneObjectReader
{
    public function __construct(private readonly EvidencePlane $plane, private readonly ?ClientInterface $http = null)
    {
    }

    public function read(string $requestId, string $digest): string
    {
        $hex = Digest::hexOf($digest);
        $object = $this->plane->objectUrl($requestId, $hex);
        $url = (string) ($object['url'] ?? '');

        if (str_starts_with($url, 'fake-plane://archive/') && $this->plane instanceof FakeEvidencePlane) {
            $bytes = $this->plane->fakeReadArchive($requestId, $hex);
        } else {
            if (parse_url($url, PHP_URL_SCHEME) !== 'https') {
                throw new PlaneException('invalid_response', 'Evidence object URL is invalid.', 502, false);
            }

            try {
                $client = $this->http ?? new \GuzzleHttp\Client(['http_errors' => false, 'allow_redirects' => false]);
                $response = $client->request('GET', $url, ['timeout' => 120, 'connect_timeout' => 3, 'allow_redirects' => false]);
                if ($response->getStatusCode() < 200 || $response->getStatusCode() >= 300) {
                    throw PlaneException::unavailable('Evidence object download failed.');
                }
                $bytes = (string) $response->getBody();
            } catch (ConnectException $e) {
                throw PlaneException::unavailable('Evidence object download failed.');
            } catch (TransferException $e) {
                throw str_contains(strtolower($e->getMessage()), 'timed out') ? PlaneException::timeout() : PlaneException::unavailable('Evidence object download failed.');
            }
        }

        if (Digest::of($bytes) !== $digest) {
            throw new PlaneException('digest_mismatch', 'Evidence object digest mismatch.', 409, false);
        }

        return $bytes;
    }
}
