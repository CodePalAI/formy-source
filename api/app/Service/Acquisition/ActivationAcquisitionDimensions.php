<?php

namespace App\Service\Acquisition;

use App\Models\User;

class ActivationAcquisitionDimensions
{
    // Campaign labels and referrer hosts are arbitrary input. Only these public
    // labels leave the aggregate; the long tail remains recorded but withheld.
    // Assistant labels come from AiAssistantSources::publicSources().
    private const SOURCES = [
        'google', 'bing', 'duckduckgo', 'yahoo', 'ecosia', 'yandex', 'baidu', 'brave',
        'facebook', 'meta', 'instagram', 'twitter', 'x', 'linkedin', 'reddit',
        'youtube', 'tiktok', 'pinterest', 'whatsapp', 'telegram', 'email', 'newsletter',
        'google.com', 'google.co.il', 'bing.com', 'duckduckgo.com', 'search.yahoo.com',
        'ecosia.org', 'yandex.com', 'yandex.ru', 'baidu.com', 'search.brave.com',
        'facebook.com', 'instagram.com', 't.co', 'x.com', 'linkedin.com',
        'reddit.com', 'youtube.com', 'tiktok.com', 'pinterest.com', 'whatsapp.com',
        't.me', 'com.google.android.googlequicksearchbox',
        // First-party: the "נוצר עם Formy" credit on public forms.
        'form',
    ];

    public function forUser(User $user): array
    {
        $channel = $this->text(AcquisitionChannel::forUser($user));
        $utmSource = $this->text($user->first_utm_source);
        $referrer = $this->text($user->first_referrer_domain);
        $source = $utmSource ?? $referrer;
        $data = is_array($user->acquisition_data) ? $user->acquisition_data : [];

        return [
            'channel' => in_array($channel, AcquisitionChannel::ALL, true) ? $channel : 'unknown',
            'source' => $source === null ? 'unknown' : ($this->isPublicSource($source) ? $source : 'other_recorded'),
            'source_basis' => $utmSource !== null ? 'first_utm_source' : ($referrer !== null ? 'first_referrer_domain' : 'unknown'),
            'landing_family' => $this->landingFamily($user->first_landing_page),
            'capture_coverage' => in_array($data['coverage_status'] ?? null, ['captured', 'partial', 'missing', 'invalid'], true)
                ? $data['coverage_status'] : 'legacy_or_unknown',
            'payload_source' => in_array($data['payload_source'] ?? null, ['first_touch', 'legacy_utm', 'none'], true)
                ? $data['payload_source'] : 'unknown',
        ];
    }

    /**
     * The marketing CTA ref that led to signup, bounded like SOURCES:
     * an allowlisted canonical ref, `other_recorded`, `none`, or `unknown`
     * for accounts created before capture shipped.
     *
     * Kept out of forUser() so the existing acquisition segments do not
     * fragment; reports roll it up as its own dimension.
     */
    public function signupRef(User $user): string
    {
        return SignupRefAttribution::reported($user->signup_ref);
    }

    private function text(mixed $value): ?string
    {
        return is_string($value) && trim($value) !== '' ? strtolower(trim($value)) : null;
    }

    private function isPublicSource(string $source): bool
    {
        return in_array($source, self::SOURCES, true)
            || in_array($source, AiAssistantSources::publicSources(), true);
    }

    private function landingFamily(mixed $value): string
    {
        if (!is_string($value) || trim($value) === '') {
            return 'unknown';
        }
        $parts = parse_url(trim($value));
        if ($parts === false || (isset($parts['host']) && !in_array(strtolower($parts['host']), ['formy.co.il', 'www.formy.co.il'], true))) {
            return 'other_recorded';
        }
        $path = $parts['path'] ?? '';
        if ($path === '/') {
            return 'home';
        }
        $root = explode('/', trim($path, '/'))[0];

        return match ($root) {
            'features' => 'features',
            'solutions' => 'solutions',
            'compare' => 'comparisons',
            'tools' => 'tools',
            'blog' => 'blog',
            'pricing' => 'pricing',
            'templates' => rtrim($path, '/') === '/templates' ? 'templates_index' : 'template_detail_visibility_unknown',
            'login', 'register', 'setup' => 'authentication',
            'forms', 'my_forms', 'workspaces', 'welcome', 'admin' => 'application_withheld',
            default => 'other_recorded',
        };
    }
}
