<?php

namespace App\Service\FormImport\Importers;

use App\Service\FormImport\FormImportException;
use App\Service\FormImport\FormImporterInterface;
use App\Service\Security\PublicWebhookUrl;
use Illuminate\Support\Facades\Http;
use InvalidArgumentException;

abstract class AbstractImporter implements FormImporterInterface
{
    private const MAX_REDIRECTS = 3;

    public function validate(array $importData): bool
    {
        $url = $importData['url'] ?? null;

        if (!$url || !filter_var($url, FILTER_VALIDATE_URL)) {
            return false;
        }

        return $this->isDomainAllowed($url);
    }

    protected function isDomainAllowed(string $url): bool
    {
        $host = parse_url($url, PHP_URL_HOST);

        if (!$host) {
            return false;
        }

        foreach ($this->allowedDomains() as $domain) {
            if (str_starts_with($domain, '*.')) {
                $suffix = substr($domain, 1); // e.g. ".typeform.com"
                if (str_ends_with($host, $suffix) || $host === substr($domain, 2)) {
                    return true;
                }
            } elseif ($host === $domain) {
                return true;
            }
        }

        return false;
    }

    /**
     * Follows redirects one hop at a time, so every address it is sent to is
     * held to the same rules as the first: a host of the supported form site,
     * over HTTPS, resolving only to public addresses, and pinned to the
     * address that was checked.
     */
    protected function fetchHtml(string $url): string
    {
        // The supported sites serve HTTPS only, and the pinned request needs it.
        $current = preg_replace('#^http://#i', 'https://', trim($url));
        for ($hop = 0; ; $hop++) {
            if (!$this->isDomainAllowed($current)) {
                throw new FormImportException('The form page redirected outside the supported form site.');
            }

            try {
                $options = PublicWebhookUrl::requestOptionsPublicOnly($current);
            } catch (InvalidArgumentException) {
                throw new FormImportException('Failed to fetch form page.');
            }

            $response = Http::timeout(15)
                ->withOptions(['verify' => true] + $options)
                ->withHeaders([
                    'User-Agent' => 'Mozilla/5.0 (compatible; FormyImporter/1.0)',
                    'Accept' => 'text/html,application/xhtml+xml',
                ])
                ->get($current);

            if (!$response->redirect()) {
                break;
            }
            if ($hop >= self::MAX_REDIRECTS) {
                throw new FormImportException('Failed to fetch form page: too many redirects.');
            }
            $current = $this->redirectTarget($current, (string) $response->header('Location'));
        }

        if (!$response->successful()) {
            throw new FormImportException(
                'Failed to fetch form page. HTTP status: ' . $response->status()
            );
        }

        $body = $response->body();

        if (strlen($body) > 5 * 1024 * 1024) {
            throw new FormImportException('Response too large (> 5 MB).');
        }

        return $body;
    }

    private function redirectTarget(string $from, string $location): string
    {
        $location = trim($location);
        if (preg_match('#^https?://#i', $location) === 1) {
            return preg_replace('#^http://#i', 'https://', $location);
        }
        if (str_starts_with($location, '//')) {
            return 'https:' . $location;
        }
        if (str_starts_with($location, '/')) {
            return 'https://' . parse_url($from, PHP_URL_HOST) . $location;
        }

        throw new FormImportException('Failed to fetch form page.');
    }

    protected function extractNextData(string $html): array
    {
        $pattern = '/<script\s+id="__NEXT_DATA__"\s+type="application\/json"[^>]*>(.*?)<\/script>/si';

        if (!preg_match($pattern, $html, $matches)) {
            throw new FormImportException(
                'Could not find form data in the page. Make sure the form URL is public and accessible.'
            );
        }

        $data = json_decode($matches[1], true);

        if (json_last_error() !== JSON_ERROR_NONE) {
            throw new FormImportException('Failed to parse form data from page.');
        }

        return $data;
    }

    protected function sanitizeText(?string $text, int $maxLength = 255): string
    {
        if ($text === null) {
            return '';
        }

        return mb_substr(strip_tags(trim($text)), 0, $maxLength);
    }

    protected function generateFieldId(): string
    {
        return (string) \Illuminate\Support\Str::uuid();
    }
}
