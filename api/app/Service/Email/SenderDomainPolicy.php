<?php

namespace App\Service\Email;

use Illuminate\Support\Facades\Log;

/**
 * Which addresses Formy's own templates and broadcasts may send From.
 *
 * Only addresses on a domain Formy is authorised to send as: the configured
 * list (email.allowed_sender_domains), or by default the domain of the
 * platform sender (mail.from.address). Matching is by exact domain; a
 * subdomain is allowed only when it is listed itself.
 */
class SenderDomainPolicy
{
    /** @return list<string> */
    public function domains(): array
    {
        $configured = config('email.allowed_sender_domains');
        $list = is_array($configured) ? $configured : explode(',', (string) $configured);
        $domains = array_values(array_filter(array_map(fn ($domain) => strtolower(trim((string) $domain)), $list)));
        if ($domains === []) {
            $platform = $this->domainOf((string) config('mail.from.address'));
            $domains = $platform === null ? [] : [$platform];
        }

        return $domains;
    }

    public function allows(?string $address): bool
    {
        $domain = $this->domainOf((string) $address);

        return $domain !== null && in_array($domain, $this->domains(), true);
    }

    /**
     * The From to use for a template or broadcast: the requested one when
     * allowed, otherwise the platform sender (logged, never silent).
     *
     * @param  array{address?: string|null, name?: string|null}|null  $requested
     * @param  array{address?: string|null, name?: string|null}|null  $fallback
     * @return array{address?: string|null, name?: string|null}|null
     */
    public function resolve(?array $requested, ?array $fallback, array $context = []): ?array
    {
        if ($requested === null || empty($requested['address']) || $this->allows($requested['address'])) {
            return $requested;
        }
        Log::warning('Email sender outside the allowed domains replaced by the platform sender.', $context + [
            'requested_domain' => $this->domainOf((string) $requested['address']),
        ]);

        return $fallback;
    }

    private function domainOf(string $address): ?string
    {
        $at = strrpos($address, '@');
        if ($at === false) {
            return null;
        }
        $domain = strtolower(trim(substr($address, $at + 1), " \t\n\r\0\x0B>"));

        return $domain === '' ? null : $domain;
    }
}
