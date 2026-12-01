<?php

namespace App\Service\Journey;

use App\Models\User;
use App\Service\Audit\AuthoringRoutePolicy;

class JourneyRoutePolicy
{
    public function resolve(array $event, ?User $user, ?int $admittedFormId = null): array
    {
        $path = $event['path'];
        abort_if(preg_match('~[%?&#\\\\\s]|\.\.|//~u', $path) || !str_starts_with($path, '/'), 422);
        if ($path === '/forms/[form]' || $path === '/signing/[redacted]') {
            $surface = $path === '/forms/[form]' ? 'public' : 'signing';
            $form = app(JourneyFormProof::class)->verify($event['form_context'] ?? null, $surface, $user, admittedFormId: $admittedFormId);

            return ['path' => $path, 'route' => $surface === 'public' ? 'forms-slug' : 'signing-token',
                'form_id' => $form->id, 'form_version' => $form->journey_context_version, 'surface' => $surface];
        }
        foreach (AuthoringRoutePolicy::ROUTES as $route => [$canonical, $ability]) {
            if ($canonical !== $path) {
                continue;
            }
            $form = $ability ? app(JourneyFormProof::class)->verify($event['form_context'] ?? null, 'authoring', $user, $ability, $admittedFormId) : null;
            abort_if($route !== 'forms-create-guest' && !$user, 422);

            return ['path' => $path, 'route' => $route, 'form_id' => $form?->id,
                'form_version' => $form?->journey_context_version, 'surface' => 'authoring'];
        }
        abort_if(!empty($event['form_context']), 422);
        $paths = [
            '/', '/home', '/welcome', '/pricing', '/login', '/register',
            '/about', '/contact', '/privacy-policy', '/terms', '/terms-conditions',
            '/refund-policy', '/accessibility-statement', '/security-policy', '/editorial-policy',
            '/authors/tomer-gal', '/sitemap', '/hebrew-form-builder',
            '/settings', '/settings/profile', '/settings/account', '/settings/password',
            '/settings/security', '/settings/notifications', '/settings/billing',
            '/settings/subscription', '/settings/subscriptions', '/settings/connections',
            '/settings/integrations', '/settings/api-tokens', '/settings/preferences',
            '/settings/workspace', '/settings/workspaces', '/settings/privacy',
            '/subscriptions/success', '/subscriptions/error', '/subscription/success', '/subscription/error',
        ];
        $marketing = preg_match('~^/(blog|templates|tools|features|solutions|compare|integrations)(?:/[a-z0-9][a-z0-9_-]{0,63}){0,2}$~D', $path);
        // The help center, workflow guides, developer docs, changelog and video
        // watch pages: a hub and one level of slugs. Visits only: replayAllowed
        // keeps its own list (client/lib/journey/policy.js GUIDE_PATH).
        $guides = preg_match('~^/(help|guides|developers|changelog|videos)(?:/[a-z0-9][a-z0-9_-]{0,63})?$~D', $path);
        abort_unless(in_array($path, $paths, true) || $marketing || $guides, 422);
        // Route labels are server-derived, never an arbitrary browser text channel.
        $route = $path === '/' ? 'index' : str_replace('/', '-', trim($path, '/'));

        return ['path' => $path, 'route' => substr($route, 0, 100), 'form_id' => null, 'form_version' => null, 'surface' => 'site'];
    }

    public function replayAllowed(string $path, string $surface): bool
    {
        return config('journey.replay_enabled') && $surface === 'site'
            && ($path === '/' || $path === '/pricing' || preg_match('~^/(blog|templates|tools|features|solutions|compare|integrations)(/|$)~', $path));
    }
}
