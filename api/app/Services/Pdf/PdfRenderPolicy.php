<?php

declare(strict_types=1);

namespace App\Services\Pdf;

/**
 * What a server-rendered PDF document may load, for every document the
 * driver renders: images from Formy's own storage (its hosts, and its
 * bucket's path on S3's shared path-style hosts). Nothing else, and never a
 * local file or an internal address (the runner enforces that per request;
 * the CSP below states the same in the page). The document's fonts are
 * embedded in it as data: URLs (client/lib/forms/pdf/pdfFonts.js), so no
 * font or stylesheet host is on the list.
 */
final class PdfRenderPolicy
{
    /**
     * Hosts the document may load images from, whole: a host here serves
     * nothing but Formy's own files (the app, a configured storage URL or
     * endpoint, the bucket's virtual-hosted names).
     *
     * @return list<string>
     */
    public static function allowedHosts(): array
    {
        $hosts = [];
        $disk = (array) config('filesystems.disks.s3', []);
        foreach ([$disk['url'] ?? null, $disk['endpoint'] ?? null, config('app.url'), config('app.asset_url')] as $url) {
            // A URL with a path names a place on a shared host, which
            // allowedPathPrefixes() allows; never the whole host.
            if (! self::hasPath($url)) {
                $hosts[] = self::hostOf($url);
            }
        }
        foreach ((array) ($disk['temporary_url_rewrites'] ?? []) as $from => $to) {
            foreach ([$from, $to] as $url) {
                if (! self::hasPath($url)) {
                    $hosts[] = self::hostOf($url);
                }
            }
        }
        $region = (string) ($disk['region'] ?? '');
        $bucket = self::bucket($disk);
        if ($bucket !== null) {
            if ($region !== '') {
                $hosts[] = "{$bucket}.s3.{$region}.amazonaws.com";
            }
            $hosts[] = "{$bucket}.s3.amazonaws.com";
        }

        return array_values(array_unique(array_filter(array_map(
            fn (?string $host) => $host === null ? null : strtolower($host),
            $hosts,
        ), fn (?string $host) => $host !== null && $host !== '' && ! self::isUnsafeHost($host))));
    }

    /**
     * Places on shared hosts the document may load images from, as
     * "host/path/": a request is allowed when its host and path start with
     * one of them.
     *
     * S3's path-style hosts serve every bucket in the world under one name
     * (https://s3.amazonaws.com/<bucket>/<key>), and that is the form the
     * presigned URLs of a path-style disk take (AWS_USE_PATH_STYLE_ENDPOINT,
     * on by default; in us-east-1 on the global name). So those hosts are
     * allowed only under Formy's bucket, never whole.
     *
     * @return list<string>
     */
    public static function allowedPathPrefixes(): array
    {
        $prefixes = [];
        $disk = (array) config('filesystems.disks.s3', []);
        $region = (string) ($disk['region'] ?? '');
        $bucket = self::bucket($disk);
        if ($bucket !== null) {
            $prefixes[] = "s3.amazonaws.com/{$bucket}/";
            if ($region !== '' && preg_match('/^[a-z0-9-]+$/', $region) === 1) {
                $prefixes[] = "s3.{$region}.amazonaws.com/{$bucket}/";
            }
        }
        foreach ([$disk['url'] ?? null, $disk['endpoint'] ?? null, config('app.url'), config('app.asset_url')] as $url) {
            $prefixes[] = self::pathPrefixOf($url);
        }
        foreach ((array) ($disk['temporary_url_rewrites'] ?? []) as $from => $to) {
            $prefixes[] = self::pathPrefixOf($from);
            $prefixes[] = self::pathPrefixOf($to);
        }

        return array_values(array_unique(array_filter($prefixes, fn (?string $prefix) => $prefix !== null)));
    }

    /**
     * Whether the document may load $url as it is: an https URL on an allowed
     * host, or under an allowed place on a shared host. What the runner
     * allows, before redirects.
     */
    public static function allowsUrl(string $url): bool
    {
        $parts = parse_url($url);
        if (! is_array($parts) || strtolower((string) ($parts['scheme'] ?? '')) !== 'https'
            || isset($parts['user']) || isset($parts['pass']) || isset($parts['port'])) {
            return false;
        }
        $host = strtolower((string) ($parts['host'] ?? ''));
        if ($host === '' || self::isUnsafeHost($host)) {
            return false;
        }
        if (in_array($host, self::allowedHosts(), true)) {
            return true;
        }
        $place = $host.'/'.ltrim((string) ($parts['path'] ?? ''), '/');
        foreach (self::allowedPathPrefixes() as $prefix) {
            if (str_starts_with($place, $prefix)) {
                return true;
            }
        }

        return false;
    }

    /** The bucket's name, when it is one S3 accepts (and so safe in a CSP). */
    private static function bucket(array $disk): ?string
    {
        $bucket = strtolower((string) ($disk['bucket'] ?? ''));

        return preg_match('/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/', $bucket) === 1 ? $bucket : null;
    }

    private static function hasPath(mixed $url): bool
    {
        if (! is_string($url) || $url === '') {
            return false;
        }
        $path = parse_url(str_contains($url, '://') ? $url : "https://{$url}", PHP_URL_PATH);

        return is_string($path) && trim($path, '/') !== '';
    }

    /**
     * "host/path/" for a URL with a path, null for one without (or one that
     * is not a safe, plain https place).
     */
    private static function pathPrefixOf(mixed $url): ?string
    {
        if (! is_string($url) || $url === '') {
            return null;
        }
        $parts = parse_url(str_contains($url, '://') ? $url : "https://{$url}");
        $host = is_array($parts) ? strtolower((string) ($parts['host'] ?? '')) : '';
        $path = is_array($parts) ? trim((string) ($parts['path'] ?? ''), '/') : '';
        if ($host === '' || $path === '' || self::isUnsafeHost($host)
            || preg_match('#^[A-Za-z0-9._~-]+(/[A-Za-z0-9._~-]+)*$#', $path) !== 1
            || preg_match('#(^|/)\.\.?(/|$)#', $path) === 1) {
            return null;
        }

        return "{$host}/{$path}/";
    }

    /**
     * The document with a content security policy as the first element of
     * <head>. Scripts already in the document run (each pinned by hash);
     * inline handlers, javascript: URLs and other scripts do not. Styles are
     * the document's own and fonts are data: URLs; no stylesheet or font is
     * loaded from anywhere. Frames, objects, forms, <base> and connections are
     * refused.
     *
     * Path prefixes are CSP sources with a path: Chromium matches the path
     * of a direct request, and after a redirect only the host (CSP ignores
     * the path of a redirect's target); the runner checks the full prefix on
     * every request, redirects included.
     *
     * @param  list<string>  $allowedHosts
     * @param  list<string>  $allowedPathPrefixes  "host/path/" entries.
     */
    public static function withContentSecurityPolicy(string $html, array $allowedHosts, array $allowedPathPrefixes = []): string
    {
        $hashes = [];
        if (preg_match_all('/<script\b[^>]*>(.*?)<\/script>/is', $html, $matches)) {
            foreach ($matches[1] as $script) {
                $hashes[] = "'sha256-".base64_encode(hash('sha256', $script, true))."'";
            }
        }
        $origins = implode(' ', [
            ...array_map(fn (string $host) => "https://{$host}", $allowedHosts),
            ...array_map(fn (string $prefix) => "https://{$prefix}", $allowedPathPrefixes),
        ]);
        $policy = implode('; ', [
            "default-src 'none'",
            'script-src '.($hashes === [] ? "'none'" : implode(' ', array_unique($hashes))),
            "style-src 'unsafe-inline'",
            'font-src data:',
            "img-src data: blob: {$origins}",
            "connect-src 'none'",
            "media-src 'none'",
            "frame-src 'none'",
            "child-src 'none'",
            "worker-src 'none'",
            "object-src 'none'",
            "manifest-src 'none'",
            "base-uri 'none'",
            "form-action 'none'",
        ]);
        $meta = '<meta http-equiv="Content-Security-Policy" content="'.htmlspecialchars($policy, ENT_QUOTES).'">';

        $withMeta = preg_replace('/<head\b[^>]*>/i', '$0'.$meta, $html, 1, $count);
        if ($count === 1 && is_string($withMeta)) {
            return $withMeta;
        }

        return $meta.$html;
    }

    private static function hostOf(mixed $url): ?string
    {
        if (! is_string($url) || $url === '') {
            return null;
        }
        $host = parse_url(str_contains($url, '://') ? $url : "https://{$url}", PHP_URL_HOST);

        return is_string($host) ? $host : null;
    }

    private static function isUnsafeHost(string $host): bool
    {
        $host = trim($host, '[]');

        return $host === 'localhost'
            || str_ends_with($host, '.localhost')
            || str_ends_with($host, '.local')
            || str_ends_with($host, '.internal')
            || filter_var($host, FILTER_VALIDATE_IP) !== false;
    }
}
