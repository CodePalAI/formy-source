<?php

namespace App\Service\Audit;

use App\Http\Requests\Audit\TrackAuditEventRequest;
use App\Models\Forms\Form;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Gate;
use Tymon\JWTAuth\Exceptions\JWTException;

/**
 * The only exception to the respondent-path deny rule. Never persist input
 * metadata or form identifiers from this authorization-only protocol.
 */
class AuthoringRoutePolicy
{
    public const CONTRACT = 'authoring-v1';

    public const ROUTES = [
        'forms-create' => ['/forms/create', null],
        'forms-create-guest' => ['/forms/create/guest', null],
        'forms-slug-edit' => ['/forms/[form]/edit', 'update'],
        'forms-slug-show' => ['/forms/[form]/show', 'view'],
        'forms-slug-show-submissions' => ['/forms/[form]/show/submissions', 'view'],
        'forms-slug-show-summary' => ['/forms/[form]/show/summary', 'view'],
        'forms-slug-show-stats' => ['/forms/[form]/show/stats', 'view'],
        'forms-slug-show-share' => ['/forms/[form]/show/share', 'view'],
        'forms-slug-show-integrations' => ['/forms/[form]/show/integrations', 'manageIntegrations'],
    ];

    public static function isFormUrl(?string $url): bool
    {
        if (str_contains((string) $url, '\\')) {
            return true;
        }
        $parts = parse_url((string) $url);
        if ($parts === false
            || (isset($parts['host']) && filter_var('https://' . $parts['host'], FILTER_VALIDATE_URL) === false)) {
            return true;
        }

        $path = rawurldecode($parts['path'] ?? '');
        // Browser URL parsing removes dot segments before route matching.
        $segments = [];
        foreach (explode('/', $path) as $segment) {
            if ($segment === '..') {
                array_pop($segments);
            } elseif ($segment !== '' && $segment !== '.') {
                $segments[] = $segment;
            }
        }

        return preg_match('~^/+forms(?:/|$)~i', $path) === 1
            || preg_match('~^/forms(?:/|$)~i', '/' . implode('/', $segments)) === 1;
    }

    public function isFormContext(TrackAuditEventRequest $request): bool
    {
        return self::isFormUrl($request->validated('url'))
            || self::isFormUrl($request->validated('path'))
            || str_starts_with((string) ($request->validated('properties')['route'] ?? ''), 'forms-')
            || isset($request->validated('properties')['audit_contract']);
    }

    /** @return array{path: string, properties: array<string, string>}|null */
    public function resolve(TrackAuditEventRequest $request): ?array
    {
        $properties = $request->validated('properties') ?? [];
        $route = $properties['route'] ?? '';
        $definition = self::ROUTES[$route] ?? null;
        if (!config('audit.tracking.authoring_enabled', true)
            || $request->validated('event') !== 'navigation.page_view'
            || $definition === null
            || ($properties['audit_contract'] ?? null) !== self::CONTRACT
            || !in_array($properties['phase'] ?? null, ['enter', 'exit'], true)) {
            return null;
        }

        [$path, $ability] = $definition;
        if ($request->validated('url') !== $path || $request->validated('path') !== $path) {
            return null;
        }

        foreach ((array) config('audit.tracking.ignore_paths', []) as $prefix) {
            $prefix = (string) $prefix;
            if ($prefix === '/forms/') {
                continue;
            }
            if (str_starts_with($path, $prefix)) {
                return null;
            }
            // A raw-slug exclusion cannot be evaluated from canonical input.
            // Fail closed instead of collecting the slug to recover precision.
            if ($ability !== null && str_starts_with($prefix, '/forms/') && !str_contains($prefix, '[form]')) {
                return null;
            }
        }

        $user = $request->user();
        if ($user && ($user->admin || $user->moderator || $user->template_editor || $user->is_blocked)) {
            return null;
        }
        if ($request->bearerToken()) {
            if (!$user) {
                return null;
            }
            try {
                $claims = Auth::guard('api')->payload();
                if ($claims->get('impersonating') || $claims->get('admin_impersonating')) {
                    return null;
                }
            } catch (JWTException) {
                return null;
            }
        }

        if ($route !== 'forms-create-guest' && !$user) {
            return null;
        }
        if ($ability !== null) {
            $id = $request->validated('target_id');
            if (!is_string($id) || !preg_match('/^[1-9][0-9]{0,15}$/D', $id)) {
                return null;
            }
            $form = Form::query()->select(['id', 'workspace_id'])->find($id);
            // Check ownership before policies whose token branch deliberately
            // aborts with 404. A beacon must not become an existence oracle.
            if (!$form || !$user->ownsForm($form) || !Gate::forUser($user)->allows($ability, $form)) {
                return null;
            }
        }

        return [
            'path' => $path,
            'properties' => [
                'route' => $route,
                'phase' => $properties['phase'],
                'audit_contract' => self::CONTRACT,
            ],
        ];
    }
}
