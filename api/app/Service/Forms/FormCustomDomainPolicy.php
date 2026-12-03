<?php

namespace App\Service\Forms;

use App\Models\Workspace;

/**
 * Whether a form's custom domain is one Formy serves for its workspace, and so
 * whether the owner's own code (custom code, code blocks, Tag Manager) may be
 * delivered with the form. A domain counts only when custom domains are on and
 * the form's workspace has that domain connected; the value saved on the form
 * alone proves nothing. The public page also checks its own host before it runs
 * any of it.
 */
final class FormCustomDomainPolicy
{
    public static function verified(mixed $domain, ?Workspace $workspace): bool
    {
        if (!is_string($domain) || trim($domain) === '' || $workspace === null) {
            return false;
        }
        if (!config('custom-domains.enabled', false)) {
            return false;
        }
        $domains = array_map(
            fn ($value) => strtolower(trim((string) $value)),
            array_filter((array) ($workspace->custom_domains ?? []), 'is_string'),
        );

        return in_array(strtolower(trim($domain)), $domains, true);
    }

    /**
     * A real self-hosted instance that allows custom code everywhere. The
     * hosted service also runs with app.self_hosted, so it is told apart by
     * its public registration (formy.allow_public_registration): there,
     * customers' code never runs on the service's own address, whatever the
     * environment says.
     */
    public static function selfHostedRunsCustomCode(): bool
    {
        return config('app.self_hosted', true)
            && (bool) config('opnform.custom_code.enable_self_hosted', false)
            && ! config('formy.allow_public_registration', false);
    }

    public static function allowsCustomCode(mixed $domain, ?Workspace $workspace): bool
    {
        return self::verified($domain, $workspace) || self::selfHostedRunsCustomCode();
    }
}
