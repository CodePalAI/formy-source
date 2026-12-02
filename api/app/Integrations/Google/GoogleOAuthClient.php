<?php

namespace App\Integrations\Google;

use App\Models\OAuthProvider;
use Google\Client as Client;
use GuzzleHttp\Client as HttpClient;

class GoogleOAuthClient
{
    /**
     * Google answers a healthy request with `503 backendError` often enough
     * that a single attempt is not a fair test of whether a spreadsheet is
     * reachable. The SDK already knows which failures are worth repeating —
     * `Google\Task\Runner::$retryMap` covers 500, 503, both rate-limit reasons
     * and the transport-level curl errors — but it applies that map only when
     * `retries` is configured, and the default is 0. So the map shipped and
     * never ran, and one blip surfaced to the owner as "this spreadsheet is
     * unreachable" on a spreadsheet that was fine.
     */
    private const API_RETRIES = 3;

    /**
     * Google's own default client sets no timeouts at all, so a stalled
     * connection is bounded only by the OS TCP timeout (~130s). That outlives
     * the load balancer, which turns a slow Google into a 504 the user sees
     * instead of the error we would otherwise handle. Both values sit well
     * inside the gateway timeout, retries included.
     */
    private const CONNECT_TIMEOUT_SECONDS = 5;

    private const REQUEST_TIMEOUT_SECONDS = 15;

    protected Client $client;

    public function __construct(
        protected OAuthProvider $provider
    ) {
        $this->client = new Client(['retry' => ['retries' => self::API_RETRIES]]);
        $this->client->setHttpClient(new HttpClient([
            // Mirrors Google\Client::createDefaultHttpClient(): the SDK reads
            // status codes off the response itself and must not be handed a
            // Guzzle exception instead.
            'base_uri' => $this->client->getConfig('base_path'),
            'http_errors' => false,
            'connect_timeout' => self::CONNECT_TIMEOUT_SECONDS,
            'timeout' => self::REQUEST_TIMEOUT_SECONDS,
        ]));
        $this->client->setClientId(config('services.google.client_id'));
        $this->client->setClientSecret(config('services.google.client_secret'));
        $this->client->setAccessToken([
            'access_token' => $this->provider->access_token,
            'created' => $this->provider->updated_at->getTimestamp(),
            'expires_in' => 3600,
        ]);
    }

    public function getClient(): Client
    {
        if ($this->client->isAccessTokenExpired()) {
            $this->refreshToken();
        }

        return $this->client;
    }

    public function refreshToken(): static
    {
        if (! $this->provider->refresh_token) {
            return $this;
        }

        $this->client->refreshToken($this->provider->refresh_token);

        $token = $this->client->getAccessToken();
        if (! $token || ! isset($token['access_token'])) {
            return $this;
        }

        $updateData = ['access_token' => $token['access_token']];

        if (isset($token['refresh_token'])) {
            $updateData['refresh_token'] = $token['refresh_token'];
        }

        $this->provider->update($updateData);

        return $this;
    }

    /**
     * Returns a usable access token, refreshing first when the Google client considers it expired.
     *
     * @throws \RuntimeException when no access token is available after refresh
     */
    public function getAccessTokenString(): string
    {
        $client = $this->getClient();
        $token = $client->getAccessToken();

        if (! is_array($token) || empty($token['access_token'])) {
            throw new \RuntimeException('Missing Google access token.');
        }

        if ($client->isAccessTokenExpired()) {
            throw new \RuntimeException('Google access token expired and could not be refreshed.');
        }

        return $token['access_token'];
    }
}
