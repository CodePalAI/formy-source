<?php

namespace App\Service\Morning\Partner;

use App\Models\Morning\MorningConnection;
use App\Service\Morning\MorningApiException;
use App\Service\Morning\MorningEnvironment;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * The single place Formy talks to Morning's Partners API.
 *
 * Three documented calls, all on the resource host of the environment and
 * all authenticated with Formy's partner Authorization Code, sent verbatim as
 * `Authorization: Basic <code>` (the code is already Base64 of `id:secret`):
 *
 * - `POST /partners/users/connection {email, url}` — Morning emails the user
 *   an approval link, valid for three days.
 * - `GET /partners/users` — the users currently connected to Formy.
 * - `DELETE /partners/users/connection?email=` — revokes every partner key of
 *   that user, for every business connected to Formy, and Morning emails them.
 *
 * Nothing here logs. The code is a credential, and the email and callback URL
 * identify a customer and carry a single-use token; callers record telemetry
 * from the classified result instead.
 */
class MorningPartnerClient
{
    public function code(string $environment): ?string
    {
        $code = config('morning.partner.auth_codes.' . $environment);

        if (!is_string($code)) {
            return null;
        }

        $code = trim($code);

        return $code === '' ? null : $code;
    }

    public function isConfigured(string $environment): bool
    {
        return in_array($environment, [MorningConnection::ENVIRONMENT_SANDBOX, MorningConnection::ENVIRONMENT_PRODUCTION], true)
            && $this->code($environment) !== null;
    }

    public function requestConnection(string $environment, string $email, string $callbackUrl): MorningPartnerRequestResponse
    {
        $request = $this->request($environment);

        if ($request === null) {
            return new MorningPartnerRequestResponse(MorningPartnerRequestOutcome::PARTNER_MISCONFIGURED);
        }

        try {
            $response = $request->post(
                MorningEnvironment::named($environment)->url('partners/users/connection'),
                ['email' => $email, 'url' => $callbackUrl],
            );
        } catch (ConnectionException) {
            return new MorningPartnerRequestResponse(MorningPartnerRequestOutcome::MORNING_UNAVAILABLE);
        }

        if ($response->successful()) {
            return new MorningPartnerRequestResponse(MorningPartnerRequestOutcome::SENT, $response->status());
        }

        $code = $this->providerCode($response);
        $outcome = MorningPartnerRequestOutcome::fromProviderCode($code) ?? match (true) {
            $response->status() === 401 => MorningPartnerRequestOutcome::PARTNER_MISCONFIGURED,
            $response->status() === 403 => MorningPartnerRequestOutcome::PARTNER_UNAVAILABLE,
            $response->status() === 429 => MorningPartnerRequestOutcome::RATE_LIMITED,
            $response->serverError() => MorningPartnerRequestOutcome::MORNING_UNAVAILABLE,
            default => MorningPartnerRequestOutcome::REJECTED,
        };

        return new MorningPartnerRequestResponse(
            $outcome,
            $response->status(),
            $code,
            $outcome === MorningPartnerRequestOutcome::REJECTED ? $this->providerMessage($response) : null,
        );
    }

    /**
     * @return list<array{id: string, email: string}>
     *
     * @throws MorningApiException when the list cannot be read
     */
    public function connectedUsers(string $environment): array
    {
        $request = $this->request($environment);

        if ($request === null) {
            throw MorningApiException::failedSafe('partner_misconfigured', 'Morning partner code is not configured.');
        }

        try {
            $response = $request->get(MorningEnvironment::named($environment)->url('partners/users'));
        } catch (ConnectionException $e) {
            throw MorningApiException::retryable('transport_failure', 'Morning is unreachable.', previous: $e);
        }

        if (!$response->successful()) {
            throw $response->serverError() || $response->status() === 429
                ? MorningApiException::retryable('partner_list_unavailable', 'Morning did not list partner users.', status: $response->status())
                : MorningApiException::failedSafe('partner_list_rejected', 'Morning refused to list partner users.', status: $response->status());
        }

        $users = [];
        foreach ((array) $response->json() as $user) {
            if (!is_array($user)) {
                continue;
            }
            $id = $user['id'] ?? null;
            $email = $user['email'] ?? null;
            if ((is_string($id) || is_int($id)) && is_string($email)) {
                $users[] = ['id' => (string) $id, 'email' => mb_strtolower(trim($email))];
            }
        }

        return $users;
    }

    /**
     * Ask Morning to remove every partner key of this user.
     *
     * @return string MorningConnection::PROVIDER_DISCONNECT_DONE or _ALREADY
     *
     * @throws MorningApiException retryable for transport/5xx/429, failed-safe otherwise
     */
    public function disconnect(string $environment, string $email): string
    {
        $request = $this->request($environment);

        if ($request === null) {
            throw MorningApiException::failedSafe('partner_misconfigured', 'Morning partner code is not configured.');
        }

        try {
            $response = $request->delete(
                MorningEnvironment::named($environment)->url('partners/users/connection') . '?' . http_build_query(['email' => $email]),
            );
        } catch (ConnectionException $e) {
            throw MorningApiException::retryable('transport_failure', 'Morning is unreachable.', previous: $e);
        }

        if ($response->successful()) {
            return MorningConnection::PROVIDER_DISCONNECT_DONE;
        }

        // "Not connected" (or no such user) means there is nothing left to
        // remove, which is the outcome we wanted.
        if ($response->status() === 404 || $this->providerCode($response) === 2003) {
            return MorningConnection::PROVIDER_DISCONNECT_ALREADY;
        }

        if ($response->serverError() || $response->status() === 429) {
            throw MorningApiException::retryable('partner_disconnect_unavailable', 'Morning did not answer the disconnect.', status: $response->status());
        }

        throw MorningApiException::failedSafe(
            'partner_disconnect_rejected',
            'Morning refused the disconnect.',
            status: $response->status(),
            context: ['provider_code' => $this->providerCode($response)],
        );
    }

    private function request(string $environment): ?PendingRequest
    {
        $code = $this->code($environment);

        if ($code === null) {
            return null;
        }

        return Http::withHeaders(['Authorization' => 'Basic ' . $code])
            ->asJson()
            ->acceptJson()
            ->connectTimeout((int) config('morning.timeouts.connect', 10))
            ->timeout((int) config('morning.timeouts.request', 30));
    }

    private function providerCode(Response $response): ?int
    {
        $code = $response->json('errorCode');

        return is_numeric($code) ? (int) $code : null;
    }

    private function providerMessage(Response $response): ?string
    {
        $message = $response->json('errorMessage');

        if (!is_string($message) || trim($message) === '') {
            return null;
        }

        return mb_substr(trim(strip_tags($message)), 0, 300);
    }
}
