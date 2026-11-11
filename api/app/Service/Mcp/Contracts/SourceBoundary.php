<?php

namespace App\Service\Mcp\Contracts;

use InvalidArgumentException;

/**
 * Independent safety checks, not wildcard coverage. Every matching source still
 * needs its own exact inventory entry, including newly introduced routes.
 */
final class SourceBoundary
{
    public static function assert(OperationContract $operation): void
    {
        foreach ($operation->sources as $source) {
            if (preg_match('#^(?:client/api/(?:admin|backoffice)\.js|api/app/Http/Controllers/(?:Admin|Moderator|Backoffice)/)#', $source)
                && $operation->classification !== Classification::Excluded) {
                throw new InvalidArgumentException("{$operation->id}: staff source [{$source}] cannot authorize a customer tool.");
            }
        }

        foreach ($operation->routes as $route) {
            if (self::excludedRoute($route) && $operation->classification !== Classification::Excluded) {
                throw new InvalidArgumentException("{$operation->id}: staff/protocol route [{$route}] must remain excluded.");
            }
            if (self::browserRoute($route) && $operation->classification !== Classification::BrowserCompleted) {
                throw new InvalidArgumentException("{$operation->id}: credential/human-proof route [{$route}] requires browser completion; no secret-returning tool.");
            }
            if (str_starts_with($route, 'DELETE ') && $operation->classification === Classification::Direct) {
                throw new InvalidArgumentException("{$operation->id}: a deletion route cannot be promoted to a direct read/draft operation.");
            }
            if (self::destructiveRoute($route) && $operation->semantics->risk !== Risk::Destructive) {
                throw new InvalidArgumentException("{$operation->id}: destructive route [{$route}] requires destructive classification and opt-in.");
            }
            if (self::consequentialRoute($route) && $operation->classification !== Classification::ApprovalGated) {
                throw new InvalidArgumentException("{$operation->id}: consequential route [{$route}] requires fresh Formy approval.");
            }
        }
        if (str_starts_with($operation->id, 'excluded.') && $operation->classification !== Classification::Excluded) {
            throw new InvalidArgumentException("{$operation->id}: excluded IDs cannot be promoted into customer tools.");
        }
    }

    public static function excludedRoute(string $signature): bool
    {
        [, $uri] = explode(' ', $signature, 2);

        return (bool) preg_match(
            '#^(?:(?:admin|moderator|journey|caddy|local/temp|webhooks)/'
            .'|mcp/(?:oauth/|consent-requests/|connections(?:/|$))'
            .'|\.well-known/oauth-(?:authorization-server|protected-resource)(?:/|$)'
            .'|audit/events$|healthcheck$|auth/refresh$|logout$|auth/[^/]+/callback$'
            .'|oauth/(?:widget-callback/[^/]+|[^/]+/callback)$'
            .'|(?:paddle|appsumo)/webhook$|appsumo/oauth/callback$'
            .'|external/(?:validate|zapier/validate|(?:make|zapier)/submissions/recent)$'
            .'|user/(?:presence|signup-source|creation-welcome|tours/[^/]+/complete)$'
            .'|email/(?:preferences|unsubscribe|resubscribe)$'
            .'|stripe/(?:payment/[^/]+|webhook)$'
            .'|sitemap-urls$|content/changelog/entries$|subscription/paddle-config$'
            .'|forms/assets/[^/]+$|open/forms/[^/]+/pdf$'
            .'|open/forms/[^/]+/submissions/(?:file/[^/]+|[^/]+/pdf|export/download/[^/]+)$'
            .'|open/forms/bulk-pdf/[^/]+/download/[^/]+$)#D',
            $uri,
        );
    }

    private static function browserRoute(string $signature): bool
    {
        return (bool) preg_match(
            '#^(?:POST settings/tokens$|PATCH settings/password$'
            .'|POST (?:login|register|password/(?:email|reset))$'
            .'|POST (?:settings/two-factor/[^/]+(?:/regenerate)?|auth/two-factor/verify)$'
            .'|POST oauth/connect/[^/]+$'
            .'|POST auth/(?:oidc/(?:options|link)|[^/]+/redirect)$'
            .'|POST open/forms/[^/]+/integrations/google-sheets/picker-session$'
            .'|(?:GET pro-offers/[^/]+|POST pro-offers/[^/]+/accept)$'
            .'|POST forms/[^/]+/(?:answer|signer-verification/(?:request|confirm)|stripe-connect/payment-intent)$'
            .'|POST signing/[^/]+/(?:submit|verify/(?:request|confirm))$'
            .'|(?:GET|POST) email/verify/[^/]+$'
            .'|POST email/(?:resend|verification-code(?:/confirm)?)$'
            .'|POST user/claim-review$'
            .'|GET subscription/billing-portal$|POST subscription/checkout/.+/bootstrap$)#D',
            $signature,
        );
    }

    private static function destructiveRoute(string $signature): bool
    {
        return (bool) preg_match(
            '#^(?:DELETE (?:user|templates/[^/]+|open/workspaces/[^/]+|open/forms/[^/]+(?:/force)?'
            .'|open/workspaces/[^/]+/(?:contacts|contact-groups|folders)/[^/]+'
            .'|open/workspaces/[^/]+/pdf-templates/[^/]+/[^/]+'
            .'|open/forms/[^/]+/(?:integrations|submissions)/[^/]+'
            .'|(?:external/(?:make|zapier)/webhook|open/forms/webhooks/zapier/[^/]+))'
            .'|POST open/forms/[^/]+/submissions/multi'
            .'|POST open/workspaces/[^/]+/forms/trashed/force-delete'
            .'|POST open/forms/[^/]+/integrations/[^/]+/sheets-columns/(?:remove|recover)'
            .'|DELETE open/forms/[^/]+/batch-fill/list)$#D',
            $signature,
        );
    }

    private static function consequentialRoute(string $signature): bool
    {
        return (bool) preg_match(
            '#^(?:GET open/forms/[^/]+/mobile-editor-email'
            .'|GET open/workspaces/[^/]+/contacts/export'
            .'|POST open/workspaces/[^/]+/bulk-sends/[^/]+/(?:send|schedule|remind)'
            .'|POST open/forms/[^/]+/signing-flow/[^/]+/(?:remind|cancel|resume|participants/[^/]+/reassign)'
            .'|POST external/forms/[^/]+/signing-requests'
            .'|POST subscription/(?:cancel|resume|change-plan|upgrade-to-yearly)'
            .'|POST open/forms/[^/]+/integrations/[^/]+/sheets-columns/(?:cancel|recheck)'
            .'|POST open/forms/[^/]+/integrations/morning/issuances/(?:reprocess|[^/]+/(?:retry|reconcile|link))'
            .'|POST open/workspaces/[^/]+/form-versions/[^/]+/[^/]+/restore'
            .'|POST open/forms/bulk-(?:replace|notice|undo)/[^/]+'
            .'|POST open/forms/[^/]+/batch-fill/runs(?:/[^/]+/(?:retry|resume|cancel))?)$#D',
            $signature,
        );
    }
}
