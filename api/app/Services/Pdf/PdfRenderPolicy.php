<?php

declare(strict_types=1);

namespace App\Services\Pdf;

/**
 * What a server-rendered PDF document may load, for every document the
 * driver renders: images from Formy's own storage. Nothing else, and never a
 * local file or an internal address (the runner enforces that per request;
 * the CSP below states the same in the page). The document's fonts are
 * embedded in it as data: URLs (client/lib/forms/pdf/pdfFonts.js), so no
 * font or stylesheet host is on the list.
 */
final class PdfRenderPolicy
{
    /** @return list<string> */
    public static function allowedHosts(): array
    {
        $hosts = [];
        $disk = (array) config('filesystems.disks.s3', []);
        foreach ([$disk['url'] ?? null, $disk['endpoint'] ?? null, config('app.url'), config('app.asset_url')] as $url) {
            $hosts[] = self::hostOf($url);
        }
        foreach ((array) ($disk['temporary_url_rewrites'] ?? []) as $from => $to) {
            $hosts[] = self::hostOf($from);
            $hosts[] = self::hostOf($to);
        }
        $region = (string) ($disk['region'] ?? '');
        $bucket = (string) ($disk['bucket'] ?? '');
        if ($region !== '') {
            $hosts[] = "s3.{$region}.amazonaws.com";
            if ($bucket !== '') {
                $hosts[] = "{$bucket}.s3.{$region}.amazonaws.com";
            }
        }
        if ($bucket !== '') {
            $hosts[] = "{$bucket}.s3.amazonaws.com";
        }

        return array_values(array_unique(array_filter(array_map(
            fn (?string $host) => $host === null ? null : strtolower($host),
            $hosts,
        ), fn (?string $host) => $host !== null && $host !== '' && ! self::isUnsafeHost($host))));
    }

    /**
     * The document with a content security policy as the first element of
     * <head>. Scripts already in the document run (each pinned by hash);
     * inline handlers, javascript: URLs and other scripts do not. Styles are
     * the document's own and fonts are data: URLs; no stylesheet or font is
     * loaded from anywhere. Frames, objects, forms, <base> and connections are
     * refused.
     *
     * @param  list<string>  $allowedHosts
     */
    public static function withContentSecurityPolicy(string $html, array $allowedHosts): string
    {
        $hashes = [];
        if (preg_match_all('/<script\b[^>]*>(.*?)<\/script>/is', $html, $matches)) {
            foreach ($matches[1] as $script) {
                $hashes[] = "'sha256-".base64_encode(hash('sha256', $script, true))."'";
            }
        }
        $origins = implode(' ', array_map(fn (string $host) => "https://{$host}", $allowedHosts));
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
