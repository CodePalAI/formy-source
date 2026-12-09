<?php

namespace App\Service\Forms;

use App\Models\Template;
use App\Models\User;
use App\Service\OAuth\AuthIntention;
use App\Service\OAuth\OAuthContextService;
use App\Service\Revenue\RevenueMetricsReport;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Tymon\JWTAuth\Exceptions\JWTException;

class TemplateSourceAttribution
{
    public const CONTRACT = 'template-origin-v1';
    public const REGISTRATION_CONTRACT = 'template-registration-v1';

    public const REFS = [
        'compare_google_forms', 'compare_google-forms', 'compare_jotform', 'compare_typeform',
        'compare_tally', 'compare_hub', 'home_templates_cta', 'home_contact_cta', 'welcome',
        'compare_tofsy', 'compare_easy2sign', 'compare_2sign', 'compare_iforms',
        'features_send_for_signature', 'features_send_for_signature_final',
        'features_quote_acceptance', 'features_quote_acceptance_final',
        'compare_microsoft-forms',
        'tools_signature_maker',
        'tools_price_quote_generator',
        'forms_create_intent',
        'templates_form101_season',
        'ai_confirmation',
        // Template detail pages when the visitor arrived without an internal ref.
        'templates_detail',
        // The dashboard's template suggestions, for a search that found none of the workspace's forms.
        'dashboard_search',
    ];

    /**
     * The homepage starters and template shelf give every template its own ref
     * (`home_start_<slug>`, `home_templates_<slug>`), so they are matched by
     * shape. Mirrors HOME_TEMPLATE_REF_PATTERN in client/lib/auth/template-intent.js.
     * Capped at 96 characters, the length `users.signup_ref` stores.
     */
    public const HOME_REF_MAX_LENGTH = 96;

    public const HOME_REF_PATTERN = '/^home_(?:start|templates)_[a-z0-9]+(?:_[a-z0-9]+)*$/D';

    public static function validRef(mixed $ref): bool
    {
        if (!is_string($ref)) {
            return false;
        }

        return in_array($ref, self::REFS, true)
            || (strlen($ref) <= self::HOME_REF_MAX_LENGTH && preg_match(self::HOME_REF_PATTERN, $ref) === 1);
    }

    public static function validSlug(mixed $slug): bool
    {
        return is_string($slug) && strlen($slug) <= 160
            && preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $slug) === 1;
    }

    public function isPublic(mixed $slug, bool $allowCatalog = true): bool
    {
        if (!self::validSlug($slug)) {
            return false;
        }
        $files = app(TemplateContentFiles::class);
        // An owned template is its file, whatever its row says, and is current:
        // it is never a deleted template's leftover.
        if (($owned = $files->ownedRecord($slug)) !== null) {
            return $owned['publicly_listed'] === true;
        }
        $template = Template::query()->where('slug', $slug)->first(['id', 'publicly_listed']);
        if ($template !== null) {
            return $template->publicly_listed;
        }
        if (!$allowCatalog) {
            return false;
        }
        $record = $files->localRecord($slug);

        return $record !== null && ($record['publicly_listed'] ?? true) === true;
    }

    public function resolve(?array $source, User $actor): ?array
    {
        if (($source['contract'] ?? null) !== self::CONTRACT
            || $actor->admin || $actor->moderator || $actor->template_editor || $actor->is_blocked) {
            return null;
        }
        if (request()->bearerToken()) {
            try {
                $claims = Auth::guard('api')->payload();
                if ($claims->get('impersonating') || $claims->get('admin_impersonating')) {
                    return null;
                }
            } catch (JWTException) {
                return null;
            }
        }
        $meta = ['contract' => self::CONTRACT];
        if (!array_key_exists('slug', $source)) {
            return [...$meta, 'status' => 'not_selected'];
        }
        if (!$this->isPublic($source['slug'])) {
            return [...$meta, 'status' => 'unavailable'];
        }

        return [
            ...$meta, 'status' => 'public_template', 'slug' => $source['slug'],
            ...(self::validRef($source['ref'] ?? null) ? ['ref' => $source['ref']] : []),
        ];
    }

    public function registrationIntent(Request $request, User $actor): ?array
    {
        if (!app(RevenueMetricsReport::class)->eligibleUsers()->whereKey($actor->getKey())->exists()) {
            return null;
        }
        $intention = null;
        $invited = false;
        if ($request->is('register') && $request->isMethod('POST')) {
            $intention = $request->input('template_intention');
            $invited = $request->filled('invite_token');
        } elseif ($request->routeIs('oauth.callback', 'oauth.widget.callback')) {
            $contexts = app(OAuthContextService::class);
            $context = $request->routeIs('oauth.widget.callback') ? $contexts->getWidgetContext() : $contexts->getContext();
            if (($context['intent'] ?? null) === 'auth') {
                $intention = $context['intention'] ?? null;
                $invited = !empty($context['invite_token']) || $request->filled('invite_token');
            }
        }
        $parsed = AuthIntention::parse($intention);
        $query = $parsed['query'] ?? [];
        $source = $this->resolve([
            'contract' => self::CONTRACT,
            ...(isset($query['template']) ? ['slug' => $query['template']] : []),
            ...(isset($query['ref']) ? ['ref' => $query['ref']] : []),
        ], $actor);
        if ($source === null) {
            return null;
        }
        $destination = match (true) {
            $invited => 'invited',
            $parsed === null => 'unknown',
            $parsed['path'] === '/setup' => 'embedded',
            isset($query['plan']) => 'checkout',
            isset($query['template']) => 'template',
            default => 'welcome',
        };

        return [
            ...($parsed === null ? ['status' => 'unknown'] : $source),
            'contract' => self::REGISTRATION_CONTRACT,
            'destination' => $destination,
        ];
    }
}
