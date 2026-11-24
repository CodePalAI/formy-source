<?php

namespace App\Providers;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormZapierWebhook;
use App\Models\Morning\MorningConnection;
use App\Models\Payments\PaymentConnection;
use App\Models\OAuthProvider;
use App\Models\Template;
use App\Models\Workspace;
use App\Policies\FormPolicy;
use App\Policies\FormSubmissionPolicy;
use App\Policies\Integration\FormZapierWebhookPolicy;
use App\Policies\Morning\MorningConnectionPolicy;
use App\Policies\Payments\PaymentConnectionPolicy;
use App\Policies\OAuthProviderPolicy;
use App\Policies\PersonalAccessTokenPolicy;
use App\Policies\TemplatePolicy;
use App\Policies\WorkspacePolicy;
use App\Service\Auth\RevocableJwtGuard;
use Illuminate\Foundation\Support\Providers\AuthServiceProvider as ServiceProvider;
use Illuminate\Support\Facades\Auth;
use Laravel\Sanctum\PersonalAccessToken;

class AuthServiceProvider extends ServiceProvider
{
    /**
     * The policy mappings for the application.
     *
     * @var array
     */
    protected $policies = [
        Form::class => FormPolicy::class,
        FormSubmission::class => FormSubmissionPolicy::class,
        Workspace::class => WorkspacePolicy::class,
        FormZapierWebhook::class => FormZapierWebhookPolicy::class,
        Template::class => TemplatePolicy::class,
        OAuthProvider::class => OAuthProviderPolicy::class,
        PersonalAccessToken::class => PersonalAccessTokenPolicy::class,
        MorningConnection::class => MorningConnectionPolicy::class,
        PaymentConnection::class => PaymentConnectionPolicy::class,
    ];

    /**
     * Register any authentication / authorization services.
     *
     * @return void
     */
    public function boot()
    {
        // Replaces jwt-auth's own `jwt` driver, registered when its provider
        // booted, so the `api` guard also refuses a token issued before the
        // user's `tokens_valid_after`.
        Auth::extend('jwt', function ($app, $name, array $config) {
            $guard = new RevocableJwtGuard(
                $app['tymon.jwt'],
                $app['auth']->createUserProvider($config['provider']),
                $app['request']
            );

            $app->refresh('request', $guard, 'setRequest');

            return $guard;
        });
    }
}
