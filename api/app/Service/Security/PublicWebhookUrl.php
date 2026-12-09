<?php

namespace App\Service\Security;

use InvalidArgumentException;

class PublicWebhookUrl
{
    /**
     * Ranges FILTER_FLAG_GLOBAL_RANGE still lets through: IPv4-compatible
     * IPv6 (::a9fe:a9fe is 169.254.169.254), NAT64 (which can reach an IPv4
     * address behind a translator), the newer IPv6 documentation range,
     * multicast, and the retired 6to4 relay anycast. 6to4 itself (2002::/16)
     * is listed too: PHP before the RFC 6890 table (8.3.6, on CI runners)
     * lets it through, so the guard must not depend on the PHP patch level.
     * Last, ranges retired or never allocated that every PHP lets through:
     * the deprecated site-local fec0::/10 and the old 6bone 3ffe::/16 and
     * 5f00::/8. 5f00::/16 is now SRv6 SIDs (RFC 9602), a segment-routing
     * address inside an operator's network, never a webhook receiver.
     */
    private const NON_PUBLIC_CIDRS = [
        '::/96',
        '3fff::/20',
        '64:ff9b::/96',
        '64:ff9b:1::/48',
        '224.0.0.0/4',
        'ff00::/8',
        '192.88.99.0/24',
        '2002::/16',
        'fec0::/10',
        '3ffe::/16',
        '5f00::/8',
    ];

    /** @var (callable(string): array<int, string>)|null */
    private static $resolver = null;

    /**
     * Replaces the DNS lookup, for tests only: anywhere else it would replace
     * it for every later check in the process. Null restores it.
     *
     * @param  (callable(string): array<int, string>)|null  $resolver
     */
    public static function resolveHostsUsing(?callable $resolver): void
    {
        if ($resolver !== null && ! app()->runningUnitTests()) {
            throw new \LogicException('The DNS lookup can only be replaced in tests.');
        }
        self::$resolver = $resolver;
    }

    public static function assertSafe(string $url): void
    {
        self::validatedIp($url, self::allowPrivateUrlsFromConfig());
    }

    public static function assertPublicOnly(string $url): void
    {
        self::validatedIp($url, false);
    }

    /**
     * @return array<string, mixed>
     */
    public static function requestOptions(string $url): array
    {
        return self::buildRequestOptions($url, self::allowPrivateUrlsFromConfig());
    }

    /**
     * @return array<string, mixed>
     */
    public static function requestOptionsPublicOnly(string $url): array
    {
        return self::buildRequestOptions($url, false);
    }

    public static function validate(string $url): ?string
    {
        try {
            self::validatedIp($url, self::allowPrivateUrlsFromConfig());
        } catch (InvalidArgumentException $exception) {
            return $exception->getMessage();
        }

        return null;
    }

    /**
     * @return array<string, mixed>
     */
    private static function buildRequestOptions(string $url, bool $allowPrivateUrls): array
    {
        $options = ['allow_redirects' => false];
        $ip = self::validatedIp($url, $allowPrivateUrls);

        if ($ip === null) {
            return $options;
        }

        $host = trim((string) parse_url($url, PHP_URL_HOST), '[]');
        $port = parse_url($url, PHP_URL_PORT) ?: 443;
        $options['curl'] = [
            CURLOPT_RESOLVE => [
                sprintf('%s:%d:%s', $host, $port, self::formatCurlResolveIp($ip)),
            ],
        ];

        return $options;
    }

    private static function allowPrivateUrlsFromConfig(): bool
    {
        return (bool) config('opnform.webhooks.allow_private_urls', false);
    }

    private static function validatedIp(string $url, bool $allowPrivateUrls): ?string
    {
        if ($allowPrivateUrls) {
            self::assertUrlShape($url);

            return null;
        }

        $shapeError = self::validateUrlShape($url);
        if ($shapeError !== null) {
            throw new InvalidArgumentException($shapeError);
        }

        $host = parse_url($url, PHP_URL_HOST);
        if (! is_string($host) || $host === '') {
            throw new InvalidArgumentException(trans('validation.custom.webhook_url.host_invalid'));
        }

        $ips = self::resolveHost($host);
        if ($ips === []) {
            throw new UnresolvedWebhookHostException(trans('validation.custom.webhook_url.unresolved'));
        }

        foreach ($ips as $ip) {
            if (! self::isPublicIp($ip)) {
                throw new InvalidArgumentException(trans('validation.custom.webhook_url.public_only'));
            }
        }

        return self::selectPinnedIp($ips);
    }

    /**
     * @param  array<int, string>  $ips
     */
    private static function selectPinnedIp(array $ips): string
    {
        foreach ($ips as $ip) {
            if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                return $ip;
            }
        }

        return $ips[0];
    }

    private static function validateUrlShape(string $url): ?string
    {
        if (! filter_var($url, FILTER_VALIDATE_URL)) {
            return trans('validation.custom.webhook_url.invalid');
        }

        if (strtolower((string) parse_url($url, PHP_URL_SCHEME)) !== 'https') {
            return trans('validation.custom.webhook_url.https_only');
        }

        if (parse_url($url, PHP_URL_USER) !== null || parse_url($url, PHP_URL_PASS) !== null) {
            return trans('validation.custom.webhook_url.credentials');
        }

        return null;
    }

    private static function assertUrlShape(string $url): void
    {
        $message = self::validateUrlShape($url);

        if ($message !== null) {
            throw new InvalidArgumentException($message);
        }
    }

    /**
     * @return array<int, string>
     */
    private static function resolveHost(string $host): array
    {
        $host = trim($host, '[]');

        if (filter_var($host, FILTER_VALIDATE_IP)) {
            return [$host];
        }

        if (strtolower(rtrim($host, '.')) === 'localhost') {
            return ['127.0.0.1'];
        }

        if (self::$resolver !== null) {
            return array_values(array_filter((self::$resolver)($host), fn ($ip) => filter_var($ip, FILTER_VALIDATE_IP) !== false));
        }

        $records = @dns_get_record($host, DNS_A + DNS_AAAA);
        if (! is_array($records)) {
            return [];
        }

        $ips = [];
        foreach ($records as $record) {
            foreach (['ip', 'ipv6'] as $key) {
                if (isset($record[$key]) && filter_var($record[$key], FILTER_VALIDATE_IP)) {
                    $ips[] = $record[$key];
                }
            }
        }

        return array_values(array_unique($ips));
    }

    private static function isPublicIp(string $ip): bool
    {
        if (filter_var(
            $ip,
            FILTER_VALIDATE_IP,
            FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE | FILTER_FLAG_GLOBAL_RANGE
        ) === false) {
            return false;
        }

        foreach (self::NON_PUBLIC_CIDRS as $cidr) {
            if (self::inCidr($ip, $cidr)) {
                return false;
            }
        }

        return true;
    }

    private static function inCidr(string $ip, string $cidr): bool
    {
        [$network, $bits] = explode('/', $cidr);
        $address = inet_pton($ip);
        $prefix = inet_pton($network);
        if ($address === false || $prefix === false || strlen($address) !== strlen($prefix)) {
            return false;
        }
        $bits = (int) $bits;
        $bytes = intdiv($bits, 8);
        if (strncmp($address, $prefix, $bytes) !== 0) {
            return false;
        }
        $rest = $bits % 8;
        if ($rest === 0) {
            return true;
        }
        $mask = (0xFF << (8 - $rest)) & 0xFF;

        return (ord($address[$bytes]) & $mask) === (ord($prefix[$bytes]) & $mask);
    }

    private static function formatCurlResolveIp(string $ip): string
    {
        return str_contains($ip, ':') ? '['.$ip.']' : $ip;
    }
}
