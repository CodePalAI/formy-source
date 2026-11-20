<?php

namespace App\Service\Morning;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * The set of currencies Morning will accept on a document.
 *
 * Two caches with different jobs. The short one is the normal read path. The
 * long "last known" one exists so the editor can still render a currency
 * picker during a provider outage — but {@see assertSupported()} deliberately
 * refuses to fall back to it, because activating a document configuration
 * against a stale currency list is exactly the kind of quiet assumption that
 * produces an unusable invoice.
 */
class MorningCurrencyService
{
    private const CACHE_KEY = 'morning:currencies';
    private const LAST_KNOWN_KEY = 'morning:currencies:last-known';

    private const CACHE_TTL = 3600;
    private const LAST_KNOWN_TTL = 2592000; // 30 days

    /** Always valid; ILS documents need no exchange rate at all. */
    public const BASE_CURRENCY = 'ILS';

    /**
     * Currently supported currencies, or null when the provider is
     * unreachable and nothing has been cached.
     *
     * @return list<string>|null
     */
    public function supported(): ?array
    {
        $cached = Cache::get(self::CACHE_KEY);
        if (is_array($cached)) {
            return $cached;
        }

        $fetched = $this->fetch();

        if ($fetched === null) {
            return null;
        }

        Cache::put(self::CACHE_KEY, $fetched, self::CACHE_TTL);
        Cache::put(self::LAST_KNOWN_KEY, $fetched, self::LAST_KNOWN_TTL);

        return $fetched;
    }

    /**
     * Best-effort list for *display only*. May be stale.
     *
     * @return list<string>
     */
    public function supportedForDisplay(): array
    {
        $current = $this->supported();
        if ($current !== null) {
            return $current;
        }

        $lastKnown = Cache::get(self::LAST_KNOWN_KEY);

        return is_array($lastKnown) ? $lastKnown : [self::BASE_CURRENCY];
    }

    public function isSupported(string $currency): bool
    {
        $supported = $this->supported();

        return $supported !== null && in_array(strtoupper($currency), $supported, true);
    }

    /**
     * Gate for activation and issuance.
     *
     * Fails explicitly when the list cannot be established, rather than
     * assuming the currency is fine. An unverifiable currency is a blocked
     * activation, not a silent one.
     *
     * The shekel is the exception, and deliberately so. The feed lives on a
     * different host from the API that issues the document, so treating it as
     * a hard dependency means an outage of an ancillary rate service stops a
     * purely domestic ILS invoice that never needed a rate in the first place
     * — and it stops it as a `failed_safe` row, quietly, one per sale. ILS is
     * the base currency of the business every one of these accounts belongs
     * to; there is no version of "Morning stopped accepting shekels" that this
     * check would be right about.
     *
     * @throws MorningValueException
     */
    public function assertSupported(string $currency, string $field = 'currency'): void
    {
        $normalised = strtoupper($currency);

        if ($normalised === self::BASE_CURRENCY) {
            return;
        }

        $supported = $this->supported();

        if ($supported === null) {
            throw new MorningValueException($field, 'currency_unverifiable');
        }

        if (!in_array($normalised, $supported, true)) {
            throw new MorningValueException($field, 'currency_unsupported');
        }
    }

    /**
     * @return list<string>|null
     */
    private function fetch(): ?array
    {
        try {
            $response = Http::acceptJson()
                ->connectTimeout((int) config('morning.timeouts.connect', 10))
                ->timeout((int) config('morning.timeouts.request', 30))
                ->get((string) config('morning.currency_url'));
        } catch (ConnectionException) {
            return null;
        }

        if (!$response->successful()) {
            return null;
        }

        // The feed answers with a *list* of per-currency records —
        // `[{base, code, symbol, updatedAt, rates: {spot, closing}}, ...]` —
        // one entry per supported currency, not a base-keyed rate map. Read
        // the `code` of each entry.
        //
        // This previously read a top-level `rates` object, which does not
        // exist at this level. The read always returned null, so `supported()`
        // was permanently null, and `assertSupported()` — which refuses to
        // guess — therefore rejected *every* currency as unverifiable. That
        // single wrong key silently blocked every activation and every
        // document this integration could ever have issued.
        $entries = $response->json();

        if (!is_array($entries) || $entries === []) {
            return null;
        }

        $codes = [];

        foreach ($entries as $entry) {
            $code = is_array($entry) ? ($entry['code'] ?? null) : null;

            if (is_string($code) && preg_match('/^[A-Za-z]{3}$/', $code)) {
                $codes[] = strtoupper($code);
            }
        }

        if ($codes === []) {
            return null;
        }

        $currencies = array_values(array_unique(array_merge([self::BASE_CURRENCY], $codes)));

        sort($currencies);

        return $currencies;
    }

    public function flush(): void
    {
        Cache::forget(self::CACHE_KEY);
    }
}
