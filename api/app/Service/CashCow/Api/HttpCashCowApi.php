<?php

namespace App\Service\CashCow\Api;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use SensitiveParameter;
use Throwable;

/**
 * CashCow's REST API over HTTPS.
 *
 * CashCow authenticates with a `token` query parameter (POSTs carry it in the
 * body), so the full request URL is a credential. Nothing here logs one, and a
 * connection failure — whose framework message would quote the URL — is
 * rethrown as a bare {@see CashCowApiException}. Sentry's HTTP breadcrumbs
 * already drop query strings.
 */
final class HttpCashCowApi implements CashCowApi
{
    public function __construct(
        private readonly string $baseUrl,
        private readonly int $timeoutSeconds,
    ) {}

    public static function fromConfig(): self
    {
        return new self(
            baseUrl: (string) config('cashcow.api_base', 'https://api.cashcow.co.il/Api'),
            timeoutSeconds: max(2, (int) config('cashcow.timeout_seconds', 10)),
        );
    }

    public function accountInfo(#[SensitiveParameter] string $accountToken): CashCowAccount
    {
        $data = $this->get('Accounts/Info', ['token' => $accountToken]);
        $account = CashCowAccount::fromResponse(is_array($data['result'] ?? null) ? $data['result'] : $data);

        if ($account === null) {
            Log::warning('cashcow.api.error', ['endpoint' => 'Accounts/Info', 'kind' => CashCowApiException::BAD_RESPONSE]);

            throw new CashCowApiException(CashCowApiException::BAD_RESPONSE, 'Accounts/Info');
        }

        return $account;
    }

    public function products(#[SensitiveParameter] string $accountToken, int $storeId, int $page = 1, int $pageSize = 50): array
    {
        $data = $this->get('Products/GetProducts', [
            'token' => $accountToken,
            'store_id' => $storeId,
            'page' => max(1, $page),
            'page_size' => max(1, min(50, $pageSize)),
        ]);

        $rows = is_array($data['result'] ?? null) ? $data['result'] : [];

        return array_values(array_filter(array_map(
            fn ($row) => is_array($row) ? CashCowProduct::fromResponse($row) : null,
            $rows,
        )));
    }

    public function orders(
        #[SensitiveParameter] string $accountToken,
        int $storeId,
        array $statuses = [],
        ?int $orderId = null,
        ?int $days = null,
        int $page = 1,
    ): array {
        $query = [
            'token' => $accountToken,
            'store_id' => $storeId,
            'page' => max(1, $page),
            'page_size' => 20,
            'disable_get_product_attributes' => 'false',
        ];

        if ($orderId !== null) {
            $query['OrderID'] = $orderId;
        }

        if ($days !== null) {
            $query['DaysFromNow'] = max(1, min(60, $days));
        }

        // .NET binds a list from repeated keys (`order_status=4&order_status=6`),
        // not PHP's `order_status[0]=4`.
        $statusPart = implode('&', array_map(
            fn (int $status) => 'order_status='.$status,
            array_values(array_unique(array_map('intval', $statuses))),
        ));

        $data = $this->get('Stores/Orders', $query, $statusPart);
        $rows = is_array($data['result'] ?? null) ? $data['result'] : [];

        return [
            'orders' => array_values(array_filter(array_map(
                fn ($row) => is_array($row) ? CashCowApiOrder::fromResponse($row) : null,
                $rows,
            ))),
            'total' => (int) ($data['total_records'] ?? count($rows)),
        ];
    }

    /**
     * @param  array<string,mixed>  $query
     * @return array<string,mixed>
     */
    private function get(string $endpoint, #[SensitiveParameter] array $query, string $extraQuery = ''): array
    {
        $queryString = http_build_query($query, '', '&', PHP_QUERY_RFC3986).($extraQuery !== '' ? '&'.$extraQuery : '');

        try {
            $response = $this->client()
                ->retry(2, 250, fn (Throwable $e) => $e instanceof ConnectionException, throw: false)
                ->get($endpoint.'?'.$queryString);
        } catch (Throwable) {
            Log::warning('cashcow.api.error', ['endpoint' => $endpoint, 'kind' => CashCowApiException::UNAVAILABLE]);

            throw new CashCowApiException(CashCowApiException::UNAVAILABLE, $endpoint);
        }

        return $this->decode($endpoint, $response);
    }

    /** @return array<string,mixed> */
    private function decode(string $endpoint, Response $response): array
    {
        $json = $response->json();
        $data = is_array($json) ? $json : [];

        $refused = $response->status() === 401
            || $response->status() === 403
            || (isset($data['State']) && (int) $data['State'] === -1);

        if ($response->successful() && ! $refused && $data !== []) {
            return $data;
        }

        $kind = match (true) {
            $refused => CashCowApiException::UNAUTHORIZED,
            $response->status() === 404 => CashCowApiException::NOT_FOUND,
            $response->status() === 429, $response->serverError() => CashCowApiException::UNAVAILABLE,
            $response->successful() => CashCowApiException::BAD_RESPONSE,
            default => CashCowApiException::INVALID_REQUEST,
        };

        Log::warning('cashcow.api.error', [
            'endpoint' => $endpoint,
            'kind' => $kind,
            'status' => $response->status(),
        ]);

        throw new CashCowApiException($kind, $endpoint, $response->status());
    }

    private function client(): PendingRequest
    {
        return Http::baseUrl(rtrim($this->baseUrl, '/'))
            ->timeout($this->timeoutSeconds)
            ->connectTimeout(min(5, $this->timeoutSeconds))
            ->acceptJson()
            ->withHeaders(['User-Agent' => 'Formy-CashCow/1.0 (+https://formy.co.il)']);
    }
}
