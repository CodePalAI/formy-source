<?php

namespace App\Service\Audit;

use App\Http\Requests\Audit\TrackAuditEventRequest;
use App\Service\Forms\TemplateSourceAttribution;
use App\Service\Revenue\RevenueMetricsReport;
use Illuminate\Support\Facades\Auth;
use Tymon\JWTAuth\Exceptions\JWTException;

class PublicTemplateEventPolicy
{
    public const CONTRACT = 'public-template-selection-v1';

    public const SURFACES = [
        '/templates' => 'template_library',
        '/templates/[template]' => 'template_detail_visibility_unknown',
        '/compare' => 'comparison',
        '/compare/[comparison]' => 'comparison',
        '/welcome' => 'welcome',
    ];

    public function __construct(private TemplateSourceAttribution $sources)
    {
    }

    public function resolve(TrackAuditEventRequest $request): ?array
    {
        $properties = $request->validated('properties') ?? [];
        $path = $request->validated('path');
        if ($request->validated('event') !== 'template.selected'
            || ($properties['template_contract'] ?? null) !== self::CONTRACT
            || !is_string($path) || !isset(self::SURFACES[$path])
            || $request->validated('url') !== $path
            || ($properties['source_family'] ?? null) !== self::SURFACES[$path]
            || !$this->sources->isPublic($properties['template_slug'] ?? null)) {
            return null;
        }
        $user = $request->user();
        if ($user && !app(RevenueMetricsReport::class)->eligibleUsers()->whereKey($user->getKey())->exists()) {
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

        return [
            'path' => $path,
            'properties' => [
                'template_contract' => self::CONTRACT,
                'source_family' => self::SURFACES[$path],
                'template_slug' => $properties['template_slug'],
                ...(TemplateSourceAttribution::validRef($properties['ref'] ?? null) ? ['ref' => $properties['ref']] : []),
            ],
            'reported_by' => 'client',
        ];
    }
}
