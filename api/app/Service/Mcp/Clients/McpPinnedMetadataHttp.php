<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;
use CurlHandle;
use GuzzleHttp\Psr7\Message;
use InvalidArgumentException;
use Psr\Http\Message\ResponseInterface;

final readonly class McpPinnedMetadataHttp
{
    public function __construct(private McpClientMetadataLimits $limits, private ?string $caBundle = null)
    {
        if ($caBundle !== null && (! is_file($caBundle) || ! is_readable($caBundle))) {
            throw new InvalidArgumentException('Invalid MCP metadata trust store.');
        }
    }

    public function get(McpClientMetadataUrl $url, string $address, McpMetadataDeadline $deadline): McpFetchedClientMetadata
    {
        if (! filter_var($address, FILTER_VALIDATE_IP)) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        if (! defined('CURLOPT_PROTOCOLS_STR') || ! defined('CURLOPT_REDIR_PROTOCOLS_STR')) {
            throw new McpOAuthException('server_error', 503);
        }
        $curl = curl_init($url->value);
        $headers = $body = '';
        $response = null;
        $failure = null;
        $headerBytes = 0;
        $milliseconds = $deadline->remainingMilliseconds();
        try {
            $options = [
                CURLOPT_PROTOCOLS_STR => 'https',
                CURLOPT_REDIR_PROTOCOLS_STR => 'https',
                CURLOPT_FOLLOWLOCATION => false,
                CURLOPT_MAXREDIRS => 0,
                CURLOPT_PROXY => '',
                CURLOPT_NOPROXY => '*',
                CURLOPT_NETRC => CURL_NETRC_IGNORED,
                CURLOPT_FRESH_CONNECT => true,
                CURLOPT_FORBID_REUSE => true,
                CURLOPT_DNS_CACHE_TIMEOUT => 0,
                CURLOPT_RESOLVE => [$url->host.':'.$url->port.':'.(str_contains($address, ':') ? '['.$address.']' : $address)],
                CURLOPT_SSL_VERIFYPEER => true,
                CURLOPT_SSL_VERIFYHOST => 2,
                CURLOPT_SSLVERSION => CURL_SSLVERSION_TLSv1_2,
                CURLOPT_SSL_SESSIONID_CACHE => false,
                CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_1_1,
                CURLOPT_HTTP_CONTENT_DECODING => false,
                CURLOPT_HTTPHEADER => ['Accept: application/json', 'Accept-Encoding: identity'],
                CURLOPT_USERAGENT => 'Formy-MCP-Client-Metadata/1',
                CURLOPT_TIMEOUT_MS => $milliseconds,
                CURLOPT_CONNECTTIMEOUT_MS => min($milliseconds, $this->limits->connectMilliseconds),
                CURLOPT_NOSIGNAL => true,
                CURLOPT_NOPROGRESS => false,
                CURLOPT_XFERINFOFUNCTION => function () use ($deadline, &$failure): int {
                    try {
                        $deadline->remainingMilliseconds();
                    } catch (McpOAuthException $exception) {
                        $failure = $exception;

                        return 1;
                    }

                    return 0;
                },
                CURLOPT_HEADERFUNCTION => function (CurlHandle $handle, string $line) use (&$headers, &$headerBytes, &$response, &$failure, $address): int {
                    $headerBytes += strlen($line);
                    if ($response !== null || $headerBytes > $this->limits->headerBytes) {
                        $failure = new McpOAuthException('invalid_client_metadata');

                        return 0;
                    }
                    $headers .= $line;
                    if ($line === "\r\n") {
                        try {
                            $response = Message::parseResponse($headers);
                            $this->assertHeaders($response);
                        } catch (InvalidArgumentException|McpOAuthException) {
                            $failure = new McpOAuthException('invalid_client_metadata');

                            return 0;
                        }
                        $peer = curl_getinfo($handle, CURLINFO_PRIMARY_IP);
                        if (! is_string($peer) || ! filter_var($peer, FILTER_VALIDATE_IP)
                            || inet_pton($peer) !== inet_pton($address)) {
                            $failure = new McpOAuthException('invalid_client_metadata');

                            return 0;
                        }
                    }

                    return strlen($line);
                },
                CURLOPT_WRITEFUNCTION => function (CurlHandle $handle, string $bytes) use (&$body, &$response, &$failure): int {
                    if ($response === null || strlen($body) + strlen($bytes) > $this->limits->documentBytes) {
                        $failure = new McpOAuthException('invalid_client_metadata');

                        return 0;
                    }
                    $body .= $bytes;

                    return strlen($bytes);
                },
            ];
            if ($this->caBundle !== null) {
                $options[CURLOPT_CAINFO] = $this->caBundle;
            }
            if (! curl_setopt_array($curl, $options)) {
                throw new McpOAuthException('server_error', 503);
            }
            $success = curl_exec($curl);
            if ($failure !== null) {
                throw $failure;
            }
            if ($success === false || $response === null) {
                throw new McpOAuthException('server_error', 503);
            }
            $deadline->remainingMilliseconds();
            if ($response->hasHeader('Content-Length') && strlen($body) !== (int) $response->getHeaderLine('Content-Length')) {
                throw new McpOAuthException('invalid_client_metadata');
            }

            return new McpFetchedClientMetadata($body, $response->getHeaders(), time());
        } finally {
            curl_close($curl);
        }
    }

    private function assertHeaders(ResponseInterface $response): void
    {
        if ($response->getStatusCode() !== 200 || count($response->getHeader('Content-Type')) !== 1
            || preg_match('~\Aapplication/json(?:\s*;\s*charset\s*=\s*(?:"utf-8"|utf-8))?\z~iD', $response->getHeaderLine('Content-Type')) !== 1
            || ($response->hasHeader('Content-Encoding') && strtolower($response->getHeaderLine('Content-Encoding')) !== 'identity')
            || count($response->getHeader('Content-Length')) > 1
            || ($response->hasHeader('Transfer-Encoding') && strtolower($response->getHeaderLine('Transfer-Encoding')) !== 'chunked')
            || ($response->hasHeader('Transfer-Encoding') && $response->hasHeader('Content-Length'))) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        if ($response->hasHeader('Content-Length')) {
            $length = $response->getHeaderLine('Content-Length');
            if (preg_match('/\A[0-9]{1,8}\z/D', $length) !== 1 || (int) $length > $this->limits->documentBytes) {
                throw new McpOAuthException('invalid_client_metadata');
            }
        }
    }
}
