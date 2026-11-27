<?php

declare(strict_types=1);

namespace App\Services\Evidence\Plane;

use App\Services\Evidence\Core\Base64Url;
use App\Services\Evidence\Plane\Http\PlaneCredentials;
use Aws\Signature\SignatureV4;
use GuzzleHttp\ClientInterface;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Exception\RequestException;
use GuzzleHttp\Exception\TransferException;
use GuzzleHttp\Psr7\Request;
use Illuminate\Support\Facades\Log;
use JsonException;

final class HttpEvidencePlane implements EvidencePlane
{
    private const CONTROL_METHODS = ['pause', 'resume', 'controlLog', 'placeHold', 'releaseHold', 'holds', 'requestDeletion'];

    private ?ClientInterface $resolvedClient = null;

    public function __construct(private readonly ?ClientInterface $client = null, private readonly ?PlaneCredentials $credentials = null)
    {
    }

    public function lease(): PlaneLease
    {
        return PlaneLease::fromArray($this->send('lease', 'POST', '/leases', [], null, (int) config('evidence.lease.request_timeout_seconds', 3)));
    }

    public function status(): array
    {
        return $this->send('status', 'GET', '/status', [], null, (int) config('evidence.processing.plane_timeout_seconds', 20));
    }

    public function intake(string $requestId, string $workspaceId, array $objects): array
    {
        return $this->send('intake', 'POST', '/intake', ['request_id' => $requestId, 'workspace_id' => $workspaceId, 'objects' => $objects]);
    }

    public function upload(array $upload, string $bytes): void
    {
        $url = (string) $upload['url'];
        if (parse_url($url, PHP_URL_SCHEME) !== 'https') {
            throw new PlaneException('invalid_response', 'Evidence plane upload URL is invalid.', 502, false);
        }

        try {
            $response = $this->http()->request((string) ($upload['method'] ?? 'PUT'), $url, [
                'headers' => (array) ($upload['headers'] ?? []),
                'body' => $bytes,
                'timeout' => 120,
                'http_errors' => false,
                'allow_redirects' => false,
            ]);
        } catch (ConnectException) {
            throw PlaneException::unavailable('Evidence plane upload failed.');
        } catch (TransferException $e) {
            throw str_contains(strtolower($e->getMessage()), 'timed out') ? PlaneException::timeout() : PlaneException::unavailable('Evidence plane upload failed.');
        }
        if ($response->getStatusCode() < 200 || $response->getStatusCode() >= 300) {
            throw PlaneException::unavailable('Evidence plane upload failed.');
        }
    }

    public function submitManifest(string $requestId, int $epoch, string $manifestBytes): array
    {
        return $this->send('submitManifest', 'POST', '/manifests', ['request_id' => $requestId, 'epoch' => $epoch, 'manifest' => Base64Url::encode($manifestBytes)], ['manifest_digest', 'attestation', 'receipts']);
    }

    public function publishCompletion(string $requestId, string $completionId, int $epoch, string $payloadBytes): array
    {
        return $this->send('publishCompletion', 'POST', '/completions', ['request_id' => $requestId, 'completion_id' => $completionId, 'epoch' => $epoch, 'payload' => Base64Url::encode($payloadBytes)], ['decision_id', 'epoch', 'decided_at', 'completion', 'completion_digest', 'inventory_date']);
    }

    public function lookupCompletion(string $completionId): array
    {
        return $this->send('lookupCompletion', 'GET', "/completions/{$completionId}");
    }

    public function submitDelivery(string $completionId, int $epoch, string $deliveryBytes): array
    {
        return $this->send('submitDelivery', 'POST', '/deliveries', ['completion_id' => $completionId, 'epoch' => $epoch, 'delivery' => Base64Url::encode($deliveryBytes)], ['attestation', 'receipts']);
    }

    public function objectUrl(string $requestId, string $digestHex): array
    {
        return $this->send('objectUrl', 'GET', "/objects/{$requestId}/{$digestHex}", [], ['url', 'expires_at']);
    }

    public function root(string $date): array
    {
        return $this->send('root', 'GET', "/inventory/roots/{$date}", [], ['root']);
    }

    public function proof(string $completionId): array
    {
        return $this->send('proof', 'GET', "/inventory/proofs/{$completionId}", [], ['proof', 'root']);
    }

    public function trustBundle(): array
    {
        return $this->send('trustBundle', 'GET', '/trust-bundle');
    }

    public function signLegacyRoot(string $snapshotId, int $epoch, string $rootBytes): array
    {
        return $this->send('signLegacyRoot', 'POST', '/inventory/legacy-roots', ['snapshot_id' => $snapshotId, 'epoch' => $epoch, 'root' => Base64Url::encode($rootBytes)], ['root', 'digest']);
    }

    public function pause(array $actor, string $reasonCode, ?string $note): array
    {
        return $this->send('pause', 'POST', '/control/pause', ['actor' => $actor, 'reason_code' => $reasonCode, 'note' => $note], ['state', 'epoch', 'changed_at']);
    }

    public function resume(array $actor, string $changeRef, string $remediation, array $readiness): array
    {
        return $this->send('resume', 'POST', '/control/resume', ['actor' => $actor, 'change_ref' => $changeRef, 'remediation' => $remediation, 'readiness' => $readiness], ['state', 'epoch']);
    }

    public function controlLog(?string $since = null): array
    {
        return $this->send('controlLog', 'GET', '/control/log' . ($since === null ? '' : '?since=' . rawurlencode($since)));
    }

    public function placeHold(string $holdId, array $scope, string $reasonCode, array $actor): array
    {
        return $this->send('placeHold', 'POST', '/holds', ['hold_id' => $holdId, 'scope' => $scope, 'reason_code' => $reasonCode, 'actor' => $actor]);
    }

    public function releaseHold(string $holdId, array $actor, string $changeRef): array
    {
        return $this->send('releaseHold', 'POST', "/holds/{$holdId}/release", ['actor' => $actor, 'change_ref' => $changeRef]);
    }

    public function holds(): array
    {
        return $this->send('holds', 'GET', '/holds');
    }

    public function requestDeletion(string $requestId, array $actor, string $reasonCode): array
    {
        return $this->send('requestDeletion', 'POST', "/requests/{$requestId}/deletion", ['actor' => $actor, 'reason_code' => $reasonCode], ['access_revoked_at', 'delete_after']);
    }

    private function send(string $methodName, string $method, string $path, array $body = [], ?array $required = null, ?int $timeout = null): array
    {
        $timeout ??= (int) config('evidence.processing.plane_timeout_seconds', 20);
        $role = in_array($methodName, self::CONTROL_METHODS, true) ? 'control' : 'capture';
        $credentialProvider = $this->credentials ?? app(PlaneCredentials::class);

        for ($attempt = 0; $attempt < 2; $attempt++) {
            $started = microtime(true);
            $url = rtrim((string) config('evidence.plane_url'), '/') . $path;
            try {
                $json = $method === 'GET' ? '' : json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            } catch (JsonException $e) {
                throw new PlaneException('invalid_response', 'Evidence plane request body could not be encoded.', 500, false, $e);
            }
            $request = new Request($method, $url, ['Content-Type' => 'application/json'], $json);
            $signed = (new SignatureV4('execute-api', (string) config('evidence.plane_region', 'il-central-1')))->signRequest($request, $credentialProvider->forRole($role));

            try {
                $response = $this->http()->send($signed, ['timeout' => $timeout, 'connect_timeout' => $methodName === 'lease' ? 1 : 3, 'http_errors' => false, 'allow_redirects' => false]);
                $status = $response->getStatusCode();
                $raw = (string) $response->getBody();
                $headers = $response->getHeaders();
            } catch (ConnectException $e) {
                throw str_contains(strtolower($e->getMessage()), 'timed out') ? PlaneException::timeout() : PlaneException::unavailable('Evidence plane is unavailable.');
            } catch (RequestException $e) {
                if ($e->getResponse() === null) {
                    throw str_contains(strtolower($e->getMessage()), 'timed out') ? PlaneException::timeout() : PlaneException::unavailable('Evidence plane is unavailable.');
                }
                $status = $e->getResponse()->getStatusCode();
                $raw = (string) $e->getResponse()->getBody();
                $headers = $e->getResponse()->getHeaders();
            } catch (TransferException $e) {
                throw str_contains(strtolower($e->getMessage()), 'timed out') ? PlaneException::timeout() : PlaneException::unavailable('Evidence plane is unavailable.');
            } finally {
                Log::debug('evidence plane request', ['method' => $methodName, 'path' => $path, 'duration_ms' => (int) ((microtime(true) - $started) * 1000)]);
            }

            if ($status === 403 && $attempt === 0 && $this->isExpiredCredential403($headers, $raw)) {
                $credentialProvider->forget($role);
                continue;
            }

            return $this->handleResponse($status, $raw, $required);
        }

        throw new PlaneException(PlaneException::ERROR_FORBIDDEN, 'Evidence plane request is forbidden.', 403, false);
    }

    private function handleResponse(int $status, string $raw, ?array $required): array
    {
        try {
            $decoded = $raw === '' ? [] : json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            if ($status >= 500) {
                throw PlaneException::unavailable('Evidence plane returned an unavailable response.');
            }
            if ($status >= 200 && $status < 300) {
                throw new PlaneException('invalid_response', 'Evidence plane returned malformed JSON.', 502, false);
            }

            throw $status >= 300 && $status < 400
                ? new PlaneException('invalid_response', 'Evidence plane returned a redirect response.', 502, false)
                : new PlaneException(PlaneException::ERROR_INVALID_REQUEST, 'Evidence plane request failed.', $status, false);
        }

        if ($status < 200 || $status >= 300) {
            if ($status >= 500) {
                throw PlaneException::unavailable('Evidence plane returned an unavailable response.');
            }
            if ($status >= 300 && $status < 400) {
                throw new PlaneException('invalid_response', 'Evidence plane returned a redirect response.', 502, false);
            }
            if ($status === 403) {
                throw new PlaneException(PlaneException::ERROR_FORBIDDEN, 'Evidence plane request is forbidden.', 403, false);
            }
            if (! is_array($decoded)) {
                throw new PlaneException(PlaneException::ERROR_INVALID_REQUEST, 'Evidence plane request failed.', $status, false);
            }

            throw PlaneException::fromResponse($status, $decoded);
        }

        if (! is_array($decoded)) {
            throw new PlaneException('invalid_response', 'Evidence plane returned malformed JSON.', 502, false);
        }
        if ($required !== null) {
            foreach ($required as $field) {
                if (! array_key_exists($field, $decoded)) {
                    throw new PlaneException('invalid_response', 'Evidence plane response is missing a field.', 502, false);
                }
            }
        }

        return $decoded;
    }

    private function isExpiredCredential403(array $headers, string $raw): bool
    {
        $haystack = implode(' ', $headers['x-amzn-ErrorType'] ?? $headers['X-Amzn-Errortype'] ?? []);
        try {
            $decoded = $raw === '' ? [] : json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
            if (is_array($decoded)) {
                $haystack .= ' ' . (string) ($decoded['message'] ?? $decoded['Message'] ?? ($decoded['error']['message'] ?? ''));
            }
        } catch (JsonException) {
            $haystack .= ' ' . $raw;
        }

        return str_contains($haystack, 'ExpiredTokenException')
            || str_contains($haystack, 'InvalidSignatureException')
            || str_contains($haystack, 'UnrecognizedClientException');
    }

    private function http(): ClientInterface
    {
        return $this->resolvedClient ??= $this->client ?? new \GuzzleHttp\Client(['http_errors' => false, 'allow_redirects' => false]);
    }
}
