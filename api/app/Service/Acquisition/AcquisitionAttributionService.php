<?php

namespace App\Service\Acquisition;

use App\Service\Audit\RequestContext;

/**
 * Normalizes a first-touch acquisition payload (captured client-side on the
 * visitor's first page view) into the flat, indexable columns the backoffice
 * queries plus a raw JSON blob for per-user drill-down.
 *
 * The client sends a clean payload:
 *   {
 *     landing_page, referrer,
 *     utm_source, utm_medium, utm_campaign, utm_term, utm_content,
 *     gclid, fbclid, language, screen, captured_at
 *   }
 *
 * For users who signed up before the first-touch capture shipped we can still
 * recover partial attribution from the legacy `utm_data` blob (a nuxt-utm
 * DataObject array that the register flow spread into a numeric-keyed object),
 * so the same normalizer accepts that as a fallback.
 */
class AcquisitionAttributionService
{
    /**
     * 3 added the `ai_assistant` channel. Rows stored by earlier versions keep
     * their label; reports read them through {@see AcquisitionChannel}.
     */
    public const NORMALIZER_VERSION = 3;

    /**
     * Search engines that, absent a paid medium, indicate organic traffic.
     */
    private const SEARCH_ENGINES = [
        'google', 'bing', 'duckduckgo', 'yahoo', 'ecosia', 'yandex', 'baidu', 'brave',
    ];

    /**
     * Exact Google country roots, from google.com/supported_domains (2026-09-05).
     * Keep historical country domains as Google consolidates them into .com.
     */
    private const GOOGLE_DOMAINS = [
        'google.com', 'google.ad', 'google.ae', 'google.com.af', 'google.com.ag',
        'google.al', 'google.am', 'google.co.ao', 'google.com.ar', 'google.as',
        'google.at', 'google.com.au', 'google.az', 'google.ba', 'google.com.bd',
        'google.be', 'google.bf', 'google.bg', 'google.com.bh', 'google.bi',
        'google.bj', 'google.com.bn', 'google.com.bo', 'google.com.br', 'google.bs',
        'google.bt', 'google.co.bw', 'google.by', 'google.com.bz', 'google.ca',
        'google.cd', 'google.cf', 'google.cg', 'google.ch', 'google.ci',
        'google.co.ck', 'google.cl', 'google.cm', 'google.cn', 'google.com.co',
        'google.co.cr', 'google.com.cu', 'google.cv', 'google.com.cy', 'google.cz',
        'google.de', 'google.dj', 'google.dk', 'google.dm', 'google.com.do',
        'google.dz', 'google.com.ec', 'google.ee', 'google.com.eg', 'google.es',
        'google.com.et', 'google.fi', 'google.com.fj', 'google.fm', 'google.fr',
        'google.ga', 'google.ge', 'google.gg', 'google.com.gh', 'google.com.gi',
        'google.gl', 'google.gm', 'google.gr', 'google.com.gt', 'google.gy',
        'google.com.hk', 'google.hn', 'google.hr', 'google.ht', 'google.hu',
        'google.co.id', 'google.ie', 'google.co.il', 'google.im', 'google.co.in',
        'google.iq', 'google.is', 'google.it', 'google.je', 'google.com.jm',
        'google.jo', 'google.co.jp', 'google.co.ke', 'google.com.kh', 'google.ki',
        'google.kg', 'google.co.kr', 'google.com.kw', 'google.kz', 'google.la',
        'google.com.lb', 'google.li', 'google.lk', 'google.co.ls', 'google.lt',
        'google.lu', 'google.lv', 'google.com.ly', 'google.co.ma', 'google.md',
        'google.me', 'google.mg', 'google.mk', 'google.ml', 'google.com.mm',
        'google.mn', 'google.com.mt', 'google.mu', 'google.mv', 'google.mw',
        'google.com.mx', 'google.com.my', 'google.co.mz', 'google.com.na',
        'google.com.ng', 'google.com.ni', 'google.ne', 'google.nl', 'google.no',
        'google.com.np', 'google.nr', 'google.nu', 'google.co.nz', 'google.com.om',
        'google.com.pa', 'google.com.pe', 'google.com.pg', 'google.com.ph',
        'google.com.pk', 'google.pl', 'google.pn', 'google.com.pr', 'google.ps',
        'google.pt', 'google.com.py', 'google.com.qa', 'google.ro', 'google.ru',
        'google.rw', 'google.com.sa', 'google.com.sb', 'google.sc', 'google.se',
        'google.com.sg', 'google.sh', 'google.si', 'google.sk', 'google.com.sl',
        'google.sn', 'google.so', 'google.sm', 'google.sr', 'google.st',
        'google.com.sv', 'google.td', 'google.tg', 'google.co.th', 'google.com.tj',
        'google.tl', 'google.tm', 'google.tn', 'google.to', 'google.com.tr',
        'google.tt', 'google.com.tw', 'google.co.tz', 'google.com.ua',
        'google.co.ug', 'google.co.uk', 'google.com.uy', 'google.co.uz',
        'google.com.vc', 'google.co.ve', 'google.co.vi', 'google.com.vn',
        'google.vu', 'google.ws', 'google.rs', 'google.co.za', 'google.co.zm',
        'google.co.zw', 'google.cat',
    ];

    private const SEARCH_HOSTS = [
        'bing.com', 'cn.bing.com', 'm.bing.com',
        'duckduckgo.com', 'html.duckduckgo.com', 'lite.duckduckgo.com',
        'search.yahoo.com', 'search.yahoo.co.jp', 'ecosia.org',
        'yandex.com', 'yandex.ru', 'yandex.by', 'yandex.kz', 'yandex.com.tr',
        'baidu.com', 'm.baidu.com', 'search.brave.com',
    ];

    /**
     * Social hosts use domain-label boundaries, not company-name substrings.
     */
    private const SOCIAL_DOMAINS = [
        'facebook.com', 'fb.com', 'fb.me', 'instagram.com', 'twitter.com', 't.co', 'x.com',
        'linkedin.com', 'lnkd.in', 'reddit.com', 'youtube.com', 'youtu.be', 'tiktok.com',
        'pinterest.com', 'whatsapp.com', 'telegram.org', 't.me',
    ];

    private const SOCIAL_SOURCES = [
        'facebook', 'instagram', 'twitter', 'x', 'linkedin', 'reddit',
        'youtube', 'tiktok', 'pinterest', 'whatsapp', 'telegram',
    ];

    private const CAMPAIGN_FIELDS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
    private const CLICK_FIELDS = ['gclid', 'fbclid', 'fbp', 'fbc'];
    private const ACQUISITION_FIELDS = [
        'landing_page', 'referrer', ...self::CAMPAIGN_FIELDS, 'gclid', 'fbclid',
    ];
    private const OPTIONAL_FIELDS = [
        ...self::ACQUISITION_FIELDS, 'fbp', 'fbc', 'language', 'screen',
    ];

    /**
     * Paid-traffic mediums.
     */
    private const PAID_MEDIUMS = [
        'cpc', 'ppc', 'paid', 'paidsearch', 'paid-search',
        'paid_social', 'paid-social', 'paidsocial',
        'cpm', 'display', 'retargeting',
    ];

    /**
     * Build the persistable acquisition columns from a first-touch payload,
     * falling back to a legacy utm_data blob when the payload is absent.
     *
     * @return array<string, mixed> Keys map 1:1 to `users` columns.
     */
    public function normalize(?array $payload, ?array $legacyUtmData = null): array
    {
        $raw = $this->cleanPayload($payload ?? []);
        $captureMetadata = array_intersect_key($raw, array_flip([
            'captured_at', 'capture_version', 'capture_status', 'omitted_fields',
        ]));
        $payloadSource = 'first_touch';
        if (!$this->hasAcquisition($raw)) {
            $raw = $this->cleanPayload($this->legacyPayload($legacyUtmData) ?? []);
            $payloadSource = $this->hasAcquisition($raw) ? 'legacy_utm' : 'none';
        }

        if ($payloadSource === 'none') {
            return [
                'acquisition_data' => [
                    ...$captureMetadata,
                    'normalizer_version' => self::NORMALIZER_VERSION,
                    'payload_source' => 'none',
                    'coverage_status' => ($payload || $legacyUtmData) ? 'invalid' : 'missing',
                    'classification_basis' => 'unattributed',
                ],
            ];
        }

        $source = $raw['utm_source'] ?? null;
        $medium = $raw['utm_medium'] ?? null;
        $campaign = $raw['utm_campaign'] ?? null;
        $referrer = $raw['referrer'] ?? null;
        $referrerDomain = $this->extractDomain($referrer);
        $landingPage = $raw['landing_page'] ?? null;
        [$channel, $basis] = $this->classifyChannel($source, $medium, $referrerDomain, $raw);
        $raw = [
            ...$raw,
            'referrer_domain' => $referrerDomain,
            'normalizer_version' => self::NORMALIZER_VERSION,
            'payload_source' => $payloadSource,
            'coverage_status' => $landingPage === null || !empty($raw['omitted_fields'])
                || ($raw['capture_status'] ?? null) === 'recovered_invalid'
                ? 'partial' : 'captured',
            'classification_basis' => $basis,
        ];

        return [
            'first_utm_source' => $source,
            'first_utm_medium' => $medium,
            'first_utm_campaign' => $campaign,
            'first_landing_page' => $landingPage,
            'first_referrer' => $referrer,
            'first_referrer_domain' => $referrerDomain,
            'acquisition_channel' => $channel,
            'acquisition_data' => $raw,
        ];
    }

    private function hasAcquisition(array $payload): bool
    {
        foreach (self::ACQUISITION_FIELDS as $key) {
            if (isset($payload[$key])) {
                return true;
            }
        }
        return false;
    }

    private function cleanPayload(array $payload): array
    {
        $raw = [
            'landing_page' => $this->cleanUrl($payload['landing_page'] ?? null, true),
            'referrer' => $this->cleanUrl($payload['referrer'] ?? null),
            'language' => $this->cleanShort($payload['language'] ?? null, 35),
            'captured_at' => $this->cleanShort($payload['captured_at'] ?? null, 64),
        ];
        foreach (self::CAMPAIGN_FIELDS as $key) {
            $raw[$key] = $this->cleanShort($payload[$key] ?? null);
        }
        foreach (self::CLICK_FIELDS as $key) {
            $value = $this->cleanShort($payload[$key] ?? null, 256);
            $raw[$key] = $value !== null && mb_strlen($value) <= 255 ? $value : null;
        }
        if (($payload['marketing_consent'] ?? null) !== true) {
            $raw['fbp'] = $raw['fbc'] = null;
        }
        $screen = $payload['screen'] ?? null;
        if (is_array($screen)) {
            $width = filter_var($screen['width'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 100000]]);
            $height = filter_var($screen['height'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 100000]]);
            if ($width !== false && $height !== false) {
                $raw['screen'] = ['width' => $width, 'height' => $height];
            }
        }
        if (is_int($payload['capture_version'] ?? null) && $payload['capture_version'] > 0) {
            $raw['capture_version'] = $payload['capture_version'];
        }
        if (in_array($payload['capture_status'] ?? null, ['fresh', 'recovered_invalid'], true)) {
            $raw['capture_status'] = $payload['capture_status'];
        }
        $omitted = array_values(array_filter(
            is_array($payload['omitted_fields'] ?? null) ? $payload['omitted_fields'] : [],
            fn ($key) => is_string($key) && in_array($key, self::OPTIONAL_FIELDS, true),
        ));
        foreach (self::OPTIONAL_FIELDS as $key) {
            if (isset($payload[$key]) && (!is_string($payload[$key]) || trim($payload[$key]) !== '')
                && !isset($raw[$key])) {
                $omitted[] = $key;
            }
        }
        foreach (self::CAMPAIGN_FIELDS as $key) {
            if (mb_strlen($this->cleanShort($payload[$key] ?? null, 256) ?? '') > 255) {
                $omitted[] = $key;
            }
        }
        if ($omitted !== []) {
            $raw['omitted_fields'] = array_values(array_unique($omitted));
        }
        return array_filter($raw, fn ($value) => $value !== null && $value !== '');
    }

    /**
     * Prefer the clean first-touch payload; otherwise flatten the earliest
     * entry of a legacy nuxt-utm blob into the same key shape.
     */
    private function legacyPayload(?array $legacyUtmData): ?array
    {
        if (!is_array($legacyUtmData) || $legacyUtmData === []) {
            return null;
        }

        // The register flow stored `{...array}` so entries are numeric-keyed;
        // fall back to the array itself if it is already a single object.
        $entry = null;
        foreach ($legacyUtmData as $candidate) {
            if (is_array($candidate) && (isset($candidate['utmParams']) || isset($candidate['additionalInfo']))) {
                $entry = $candidate;
                break;
            }
        }
        $entry ??= $legacyUtmData;

        $utmParams = is_array($entry['utmParams'] ?? null) ? $entry['utmParams'] : [];
        $additional = is_array($entry['additionalInfo'] ?? null) ? $entry['additionalInfo'] : [];
        $gclidParams = is_array($entry['gclidParams'] ?? null) ? $entry['gclidParams'] : [];
        $customParams = is_array($entry['customParams'] ?? null) ? $entry['customParams'] : [];

        return [
            'utm_source' => $utmParams['utm_source'] ?? null,
            'utm_medium' => $utmParams['utm_medium'] ?? null,
            'utm_campaign' => $utmParams['utm_campaign'] ?? null,
            'utm_term' => $utmParams['utm_term'] ?? null,
            'utm_content' => $utmParams['utm_content'] ?? null,
            'referrer' => $additional['referrer'] ?? null,
            'landing_page' => $additional['landingPageUrl'] ?? null,
            'language' => $additional['language'] ?? null,
            'screen' => $additional['screen'] ?? null,
            'gclid' => $gclidParams['gclid'] ?? null,
            'fbclid' => $customParams['fbclid'] ?? null,
            'captured_at' => $entry['timestamp'] ?? null,
        ];
    }

    /**
     * Resolve the marketing channel from source / medium / referrer host.
     */
    private function classifyChannel(?string $source, ?string $medium, ?string $referrerDomain, array $raw): array
    {
        $medium = $medium !== null ? strtolower($medium) : null;
        $source = $source !== null ? strtolower($source) : null;

        if ($medium !== null && in_array($medium, self::PAID_MEDIUMS, true)) {
            return ['paid', 'explicit_medium'];
        }
        if (AiAssistantSources::isMedium($medium)) {
            return [AcquisitionChannel::AI_ASSISTANT, 'explicit_medium'];
        }

        $mediumChannels = [
            'email' => 'email', 'newsletter' => 'email', 'organic' => 'organic',
            'social' => 'social', 'social-network' => 'social', 'social_media' => 'social',
            'social-media' => 'social', 'sm' => 'social', 'referral' => 'referral',
        ];
        if ($medium !== null) {
            return [$mediumChannels[$medium] ?? 'referral', 'explicit_medium'];
        }
        if ($source !== null) {
            // Before the social and search aliases: ChatGPT tags its links
            // `utm_source=chatgpt.com` with no medium.
            if (AiAssistantSources::isSource($source)) {
                return [AcquisitionChannel::AI_ASSISTANT, 'ai_source_alias'];
            }
            if (in_array($source, ['email', 'newsletter'], true)) {
                return ['email', 'source_alias'];
            }
            if (in_array($source, self::SOCIAL_SOURCES, true) || $this->domainMatches($source, self::SOCIAL_DOMAINS)) {
                return ['social', 'source_alias'];
            }
            if (in_array($source, self::SEARCH_ENGINES, true) || $this->isSearchHost($source)) {
                return ['organic', 'source_alias'];
            }
            return ['referral', 'unclassified_campaign'];
        }

        $scheme = parse_url($raw['referrer'] ?? '', PHP_URL_SCHEME);
        if ($scheme === 'android-app') {
            if (AiAssistantSources::isReferrer($referrerDomain)) {
                return [AcquisitionChannel::AI_ASSISTANT, 'ai_app_referrer'];
            }
            // The Google app includes Search AND Discover. Preserve the family
            // proxy without claiming this is a verified web-search click.
            return $referrerDomain === 'com.google.android.googlequicksearchbox'
                ? ['organic', 'google_app_proxy']
                : ['referral', 'app_referrer'];
        }
        if (AiAssistantSources::isReferrer($referrerDomain)) {
            return [AcquisitionChannel::AI_ASSISTANT, 'ai_host'];
        }
        if ($this->isSearchHost($referrerDomain)) {
            return ['organic', 'web_search_host'];
        }
        if ($this->domainMatches($referrerDomain, self::SOCIAL_DOMAINS)) {
            return ['social', 'social_host'];
        }
        if ($referrerDomain !== null) {
            return ['referral', 'external_referrer'];
        }
        foreach (self::CAMPAIGN_FIELDS as $key) {
            if (isset($raw[$key])) {
                return ['referral', 'unclassified_campaign'];
            }
        }
        $lostSource = array_intersect(
            $raw['omitted_fields'] ?? [],
            array_diff(self::ACQUISITION_FIELDS, ['landing_page']),
        ) !== [];
        if ($lostSource || isset($raw['gclid']) || isset($raw['fbclid']) || !isset($raw['landing_page'])) {
            return [null, 'insufficient_capture'];
        }
        return ['direct', 'observed_without_source'];
    }

    private function isSearchHost(?string $host): bool
    {
        if ($host === null) {
            return false;
        }
        $host = preg_replace('/^www\./', '', strtolower($host));
        return in_array($host, self::GOOGLE_DOMAINS, true)
            || in_array($host, self::SEARCH_HOSTS, true)
            || str_ends_with($host, '.search.yahoo.com');
    }

    private function domainMatches(?string $domain, array $needles): bool
    {
        if ($domain === null) {
            return false;
        }
        foreach ($needles as $needle) {
            if ($domain === $needle || str_ends_with($domain, '.' . $needle)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Reduce a URL to its host (lowercased, `www.` stripped).
     */
    private function extractDomain(?string $url): ?string
    {
        if ($url === null || $url === '') {
            return null;
        }

        $host = parse_url($url, PHP_URL_HOST);
        if (!is_string($host) || $host === '') {
            return null;
        }

        $host = strtolower(trim($host));
        $host = preg_replace('/^www\./', '', $host);

        return $host !== '' ? mb_substr($host, 0, 255) : null;
    }

    private function cleanShort(mixed $value, int $max = 255): ?string
    {
        if (!is_string($value) && !is_numeric($value)) {
            return null;
        }

        $value = trim(preg_replace('/[\p{Cc}\p{Cs}]/u', '', (string) $value) ?? '');

        return $value !== '' ? mb_substr($value, 0, $max) : null;
    }

    private function cleanUrl(mixed $value, bool $pathOnly = false): ?string
    {
        if (!is_string($value)) {
            return null;
        }

        $value = trim($value);
        if ($value === '' || preg_match('/[\x00-\x1f\x7f]/', $value)) {
            return null;
        }
        if (!$pathOnly && str_starts_with($value, '/') && !str_starts_with($value, '//')) {
            return null;
        }
        if (!$pathOnly && !preg_match('~^[a-z][a-z0-9+.-]*:~i', $value)) {
            $value = 'https://' . ltrim($value, '/');
        }
        $parts = parse_url($value);
        if ($parts === false) {
            return null;
        }
        $scheme = strtolower($parts['scheme'] ?? '');
        $host = strtolower(rtrim($parts['host'] ?? '', '.'));
        $relativePath = $pathOnly && str_starts_with($value, '/') && !str_starts_with($value, '//');
        if (!$relativePath && (!in_array($scheme, $pathOnly ? ['http', 'https'] : ['http', 'https', 'android-app'], true)
            || !$host || !filter_var($host, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME))) {
            return null;
        }
        $path = rawurldecode($parts['path'] ?? '/');
        if (preg_match('/[\x00-\x1f\x7f]/', $path)) {
            return null;
        }
        // Reuse the application's credential-path rules. Acquisition needs no
        // query, userinfo or fragment, including from legacy browser payloads.
        $path = RequestContext::redactUrl($path);
        if ($pathOnly) {
            return $path !== null && mb_strlen($path) <= 2048 ? $path : null;
        }
        $origin = $scheme . '://' . $host . (isset($parts['port']) ? ':' . $parts['port'] : '');
        $url = $origin . $path;
        return mb_strlen($url) <= 2048 ? $url : $origin . '/';
    }
}
