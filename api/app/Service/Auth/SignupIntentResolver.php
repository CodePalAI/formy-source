<?php

namespace App\Service\Auth;

use App\Models\User;
use App\Service\Acquisition\AcquisitionChannel;
use App\Service\Forms\TemplateSourceAttribution;
use App\Service\OAuth\AuthIntention;
use App\Service\OAuth\OAuthContextService;
use Illuminate\Http\Request;

/**
 * What a new account came to Formy to do, decided once, as it is created.
 *
 * Reads the same request context as
 * TemplateSourceAttribution::registrationIntent() (the register payload, or the
 * OAuth flow's stored context) plus the first-touch acquisition columns the
 * caller has already set on the model. The WhatsApp welcome uses the answer to
 * pick the tutorial and the one sentence that goes with it.
 *
 * First match wins, most specific first:
 *   invited  - joined through a workspace invite
 *   template - arrived holding a public template
 *   signing  - first landed on a signing page
 *   plan     - arrived on the way to a checkout
 *   ai       - sent by an AI assistant
 *   general  - everything else
 */
final class SignupIntentResolver
{
    public const INVITED = 'invited';

    public const TEMPLATE = 'template';

    public const SIGNING = 'signing';

    public const PLAN = 'plan';

    public const AI = 'ai';

    public const GENERAL = 'general';

    public const INTENTS = [
        self::INVITED,
        self::TEMPLATE,
        self::SIGNING,
        self::PLAN,
        self::AI,
        self::GENERAL,
    ];

    /** First landing pages that mean "I came here to get something signed". */
    public const SIGNING_LANDING_PATHS = [
        '/features/digital-signature',
        '/features/send-for-signature',
        '/features/approval-workflow',
        '/signing',
    ];

    public function __construct(private readonly TemplateSourceAttribution $templates)
    {
    }

    /** @return array{intent: string, template_slug: ?string} */
    public function resolve(User $user, ?Request $request = null): array
    {
        [$intention, $invited] = $this->requestContext($request ?? request());
        $query = AuthIntention::parse($intention)['query'] ?? [];
        $slug = $query['template'] ?? null;

        return match (true) {
            $invited => ['intent' => self::INVITED, 'template_slug' => null],
            $slug !== null && $this->templates->isPublic($slug) => ['intent' => self::TEMPLATE, 'template_slug' => $slug],
            self::landedOnSigning($user->first_landing_page) => ['intent' => self::SIGNING, 'template_slug' => null],
            isset($query['plan']) => ['intent' => self::PLAN, 'template_slug' => null],
            $user->acquisition_channel === AcquisitionChannel::AI_ASSISTANT => ['intent' => self::AI, 'template_slug' => null],
            default => ['intent' => self::GENERAL, 'template_slug' => null],
        };
    }

    /** Stamp a model that is about to be inserted. Never overrides a value a caller set. */
    public function stamp(User $user, ?Request $request = null): void
    {
        if ($user->signup_intent !== null) {
            return;
        }

        $resolved = $this->resolve($user, $request);
        $user->signup_intent = $resolved['intent'];
        $user->signup_template_slug = $resolved['template_slug'];
    }

    public static function landedOnSigning(mixed $path): bool
    {
        if (! is_string($path) || $path === '') {
            return false;
        }

        $path = rtrim(strtolower($path), '/');

        foreach (self::SIGNING_LANDING_PATHS as $prefix) {
            if ($path === $prefix || str_starts_with($path, $prefix.'/')) {
                return true;
            }
        }

        return false;
    }

    /** @return array{0: mixed, 1: bool} the auth intention string and whether an invite came with it */
    private function requestContext(Request $request): array
    {
        if ($request->is('register') && $request->isMethod('POST')) {
            return [$request->input('template_intention'), $request->filled('invite_token')];
        }

        if ($request->routeIs('oauth.callback', 'oauth.widget.callback')) {
            $contexts = app(OAuthContextService::class);
            $context = $request->routeIs('oauth.widget.callback') ? $contexts->getWidgetContext() : $contexts->getContext();

            if (($context['intent'] ?? null) === 'auth') {
                return [$context['intention'] ?? null, ! empty($context['invite_token']) || $request->filled('invite_token')];
            }
        }

        return [null, false];
    }
}
