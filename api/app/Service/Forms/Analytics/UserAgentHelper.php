<?php

namespace App\Service\Forms\Analytics;

use Illuminate\Http\Request;

class UserAgentHelper
{
    private $browser;
    private $request;
    private $userAgent;
    private $ipLocationService;

    public function __construct(Request $request, ?IpLocationService $ipLocationService = null)
    {
        $this->browser = new BrowserDetection();
        $this->request = $request;
        $this->userAgent = $request->userAgent() ?? '';
        $this->ipLocationService = $ipLocationService ?? new IpLocationService();
    }

    /**
     * Coarse facts about one public form view, for the owner's traffic charts.
     *
     * Nothing derived from the visitor's IP address is stored. The row used to
     * carry sha256(ip . date): no chart read it, and anyone holding the table
     * could reverse it by hashing every IPv4 address for that day. The country
     * is the one IP-derived value left, and finding it means sending the IP to
     * ipinfo, so the caller asks for it only where the owner enabled IP
     * collection.
     */
    public function getMetadata(bool $withCountry): array
    {
        // Get browser metadata
        $result = $this->browser->getAll($this->userAgent);

        // Normalize source: keep brand names literal (Google, Facebook, ...), but
        // translate non-brand human labels into stable sentinels so the read side
        // can localize them without touching stored data.
        $source = $this->getTrafficSource();
        $storedSource = match ($source) {
            'Direct' => '__direct__',
            'Unknown' => '__unknown__',
            default => ucfirst($source),
        };

        $metadata = [
            'source' => $storedSource,
            'device' => $result['device_type'],
            'browser' => $result['browser_name'],
            'os' => $result['os_name'],
        ];

        if ($withCountry) {
            $metadata['country'] = $this->getLocation()['country'] ?? '__unknown__';
        }

        return $metadata;
    }

    // Get Traffic Source from Referer
    public function getTrafficSource(): string
    {
        $referer = $this->request->header('Referer');
        $origin = $this->request->header('Origin');
        if (!$referer) {
            return 'Direct';
        }

        // Guard against null/empty origin to avoid errors in str_starts_with
        if (is_string($origin) && $origin !== '' && str_starts_with($referer, $origin)) {
            return 'Direct';
        }

        $host = parse_url($referer, PHP_URL_HOST);
        if (!$host) {
            return 'Unknown';
        }

        // Match common sources
        $patterns = [
            'google' => '/google\./i',
            'facebook' => '/facebook\.|fb\./i',
            'twitter' => '/twitter\.|t\.co/i',
            'linkedin' => '/linkedin\./i',
            'instagram' => '/instagram\.|ig\./i',
            'youtube' => '/youtube\./i',
            'bing' => '/bing\./i',
            'yahoo' => '/yahoo\./i',
        ];

        foreach ($patterns as $source => $pattern) {
            if (preg_match($pattern, $host)) {
                return ucfirst($source);
            }
        }

        // If no match found, return the domain as the source
        return preg_replace('/^www\./', '', $host);
    }

    // Get Location from IP (cached)
    public function getLocation(): array
    {
        return $this->ipLocationService->getLocationData($this->request->ip());
    }
}
