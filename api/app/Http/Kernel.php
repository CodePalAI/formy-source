<?php

namespace App\Http;

use App\Http\Middleware\AcceptsJsonMiddleware;
use App\Http\Middleware\AuthenticateJWT;
use App\Http\Middleware\AuthenticateWithJwtOrSanctum;
use App\Http\Middleware\CustomDomainRestriction;
use App\Http\Middleware\DevCorsMiddleware;
use App\Http\Middleware\ImpersonationMiddleware;
use App\Http\Middleware\IsAdmin;
use App\Http\Middleware\IsModerator;
use App\Http\Middleware\IsNotSubscribed;
use App\Http\Middleware\IsSubscribed;
use App\Http\Middleware\NoIndexApiJsonResponses;
use App\Http\Middleware\ResolveActor;
use App\Http\Middleware\RequireProPlan;
use App\Http\Middleware\TrackUserActivity;
use Illuminate\Foundation\Http\Kernel as HttpKernel;
use App\Http\Middleware\CheckUserIsBlocked;

class Kernel extends HttpKernel
{
    /**
     * The application's global HTTP middleware stack.
     *
     * These middleware are run during every request to your application.
     *
     * @var array
     */
    protected $middleware = [
        // Runs defer() callbacks once the response is sent, as Laravel's default
        // stack does; without it they never run on a web request, so
        // Cache::flexible() served a stale template catalog without refreshing it.
        \Illuminate\Foundation\Http\Middleware\InvokeDeferredCallbacks::class,
        //         \App\Http\Middleware\TrustHosts::class,
        \App\Http\Middleware\TrustProxies::class,
        \App\Http\Middleware\Mcp\McpEarlyHttpBoundary::class,
        // Outermost CORS layer: answers the Fireberry components' preflights
        // and has the last word on their headers (exact origins, credentials
        // for the shared session only). Everything else passes through.
        \App\Http\Middleware\Fireberry\FireberryCors::class,
        DevCorsMiddleware::class,
        \Illuminate\Http\Middleware\HandleCors::class,
        \App\Http\Middleware\PreventRequestsDuringMaintenance::class,
        \Illuminate\Foundation\Http\Middleware\ValidatePostSize::class,
        \App\Http\Middleware\JourneyPayloadLimit::class,
        \App\Http\Middleware\TrimStrings::class,
        \App\Http\Middleware\ConvertEmptyStringsToNull::class,
        \App\Http\Middleware\SetLocale::class,
        AuthenticateJWT::class,
        CustomDomainRestriction::class,
        AcceptsJsonMiddleware::class,
    ];

    /**
     * The priority-sorted list of middleware.
     *
     * Forces non-global middleware to always be in the given order.
     *
     * @var string[]
     */
    protected $middlewarePriority = [
        \Illuminate\Foundation\Http\Middleware\HandlePrecognitiveRequests::class,
        \Illuminate\Cookie\Middleware\EncryptCookies::class,
        \Illuminate\Cookie\Middleware\AddQueuedCookiesToResponse::class,
        \Illuminate\Session\Middleware\StartSession::class,
        \Illuminate\View\Middleware\ShareErrorsFromSession::class,
        AuthenticateJWT::class,
        AuthenticateWithJwtOrSanctum::class,
        ResolveActor::class,
        \Illuminate\Contracts\Auth\Middleware\AuthenticatesRequests::class,
        \Illuminate\Routing\Middleware\ThrottleRequests::class,
        \Illuminate\Routing\Middleware\ThrottleRequestsWithRedis::class,
        \Illuminate\Contracts\Session\Middleware\AuthenticatesSessions::class,
        \Illuminate\Routing\Middleware\SubstituteBindings::class,
        \Illuminate\Auth\Middleware\Authorize::class,
    ];


    /**
     * The application's route middleware groups.
     *
     * @var array
     */
    protected $middlewareGroups = [
        'web' => [
            \App\Http\Middleware\EncryptCookies::class,
            \Illuminate\Cookie\Middleware\AddQueuedCookiesToResponse::class,
            \Illuminate\Session\Middleware\StartSession::class,
            // \Illuminate\Session\Middleware\AuthenticateSession::class,
            \Illuminate\View\Middleware\ShareErrorsFromSession::class,
            \App\Http\Middleware\VerifyCsrfToken::class,
            \Illuminate\Routing\Middleware\SubstituteBindings::class,
        ],

        'spa' => [
            \Illuminate\Routing\Middleware\SubstituteBindings::class,
        ],

        'api' => [
            'throttle:formy.api',
            \App\Http\Middleware\EncryptCookies::class,
            \Illuminate\Session\Middleware\StartSession::class,
            \Illuminate\Routing\Middleware\SubstituteBindings::class,
            NoIndexApiJsonResponses::class,

            ImpersonationMiddleware::class,
            CheckUserIsBlocked::class,
            TrackUserActivity::class,
        ],

        'api-external' => [
            \Illuminate\Routing\Middleware\ThrottleRequests::class . ':api',
            \Illuminate\Routing\Middleware\SubstituteBindings::class,
            NoIndexApiJsonResponses::class,
            CheckUserIsBlocked::class,
        ],
    ];

    /**
     * The application's route middleware.
     *
     * These middleware may be assigned to groups or used individually.
     *
     * @var array
     */
    protected $routeMiddleware = [
        'auth' => \App\Http\Middleware\Authenticate::class,
        'auth.basic' => \Illuminate\Auth\Middleware\AuthenticateWithBasicAuth::class,
        'admin' => IsAdmin::class,
        'moderator' => IsModerator::class,
        'subscribed' => IsSubscribed::class,
        'not-subscribed' => IsNotSubscribed::class,
        'require-pro' => RequireProPlan::class,
        'cache.headers' => \Illuminate\Http\Middleware\SetCacheHeaders::class,
        'can' => \Illuminate\Auth\Middleware\Authorize::class,
        'guest' => \App\Http\Middleware\RedirectIfAuthenticated::class,
        'password.confirm' => \Illuminate\Auth\Middleware\RequirePassword::class,
        'signed' => \Illuminate\Routing\Middleware\ValidateSignature::class,
        // Email-footer links only: forgives a query re-encoded in transit.
        'signed.canonical' => \App\Http\Middleware\ValidateCanonicalSignature::class,
        // Formy — host-independent signature check for publicly handed-out
        // download links. See the middleware for why the host is dropped.
        'signed.public' => \App\Http\Middleware\ValidatePublicSignature::class,
        'throttle' => \Illuminate\Routing\Middleware\ThrottleRequests::class,
        'verified' => \Illuminate\Auth\Middleware\EnsureEmailIsVerified::class,

        'pro-form' => \App\Http\Middleware\Form\ProForm::class,
        'protected-form' => \App\Http\Middleware\Form\ProtectedForm::class,
        'evidence.no-impersonation' => \App\Http\Middleware\Evidence\RejectImpersonation::class,
        'evidence.operator' => \App\Http\Middleware\Evidence\EnsureEvidenceOperator::class,

        'abilities' => \Laravel\Sanctum\Http\Middleware\CheckAbilities::class,
        'ability' => \Laravel\Sanctum\Http\Middleware\CheckForAnyAbility::class,
        'auth.multi' => \App\Http\Middleware\AuthenticateWithJwtOrSanctum::class,
        'resolve.actor' => ResolveActor::class,
        // Billing and entitlement writes, refused while a re-seal holds the freeze.
        'entitlements.unfrozen' => \App\Http\Middleware\RefuseWhileEntitlementWritesFrozen::class,
        'studio.access' => \App\Http\Middleware\EnsureDocumentStudioAccess::class,
        'employees.access' => \App\Http\Middleware\EnsureEmployeeOnboardingAccess::class,
        'review.access' => \App\Http\Middleware\EnsureProposalReviewAccess::class,
    ];
}
