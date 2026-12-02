<?php

namespace App\Providers;

use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpAuthCode;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpRefreshToken;
use App\Service\Forms\Submissions\SubmissionReadBudget;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Artifacts\EncryptedArtifactStore;
use App\Service\Mcp\Artifacts\ExportLifecycleRegistration;
use App\Service\Mcp\Artifacts\McpArtifactConfiguration;
use App\Service\Mcp\Auth\McpClientRepository;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpGuard;
use App\Service\Mcp\Auth\McpOAuthServer;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Clients\McpClientBootstrap;
use App\Service\Mcp\Clients\McpClientConfiguration;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Exports\ExportLimits;
use App\Service\Mcp\Observability\McpAuditActorScope;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpQueuePayloadGuard;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Runtime\McpResourceConfiguration;
use App\Service\Mcp\Runtime\McpOperationBootstrap;
use App\Service\Mcp\Runtime\McpOperationConfiguration;
use App\Service\Mcp\Runtime\McpRuntimeLimits;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Transport\McpTransportLimits;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Contracts\Encryption\Encrypter;
use Illuminate\Contracts\Container\Container;
use Illuminate\Contracts\Filesystem\Factory as FilesystemFactory;
use Illuminate\Http\Request;
use Illuminate\Queue\Events\JobFailed;
use Illuminate\Queue\Events\JobQueueing;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;
use Laravel\Passport\Passport;
use Laravel\Passport\PassportServiceProvider;
use Laravel\Passport\PassportUserProvider;
use LogicException;

class McpServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        // Passport is deliberately excluded from auto-discovery: disable its
        // stock OAuth routes before its provider can boot, including late boot.
        Passport::ignoreRoutes();
        $this->app->register(PassportServiceProvider::class);
        Passport::useClientModel(McpOAuthClient::class);
        Passport::useTokenModel(McpAccessToken::class);
        Passport::useAuthCodeModel(McpAuthCode::class);
        Passport::useRefreshTokenModel(McpRefreshToken::class);

        $this->app->bind(McpCredentialContext::class, fn ($app) => McpCredentialContext::fromRequest($app['request']));
        $this->app->singleton(OperationRegistry::class, static fn () => OperationRegistry::application());
        $this->app->singleton(OperationSchemaRegistry::class, static fn () => OperationSchemaRegistry::application());
        $this->app->singleton(OperationAdapters::class);
        $this->app->singleton(EffectExecutors::class);
        $this->app->singleton(McpOperationPolicies::class);
        $this->app->singleton(ApprovalPreviewContracts::class);
        $this->app->singleton(McpArtifactConfiguration::class);
        $this->app->singleton(ExportLimits::class, fn ($app) => $app->make(McpArtifactConfiguration::class)->limits());
        $this->app->singleton(EncryptedArtifactStore::class, fn ($app) => $app->make(McpArtifactConfiguration::class)->store(
            $app->make(FilesystemFactory::class),
            $app->make(Encrypter::class),
            $app->make(ExportLimits::class),
        ));
        $this->app->scoped(McpAuditActorScope::class);
        $this->app->scoped(McpPrivateExecution::class);
        $this->app->singleton(McpResourceConfiguration::class);
        $this->app->singleton(McpOperationConfiguration::class);
        $this->app->singleton(McpClientConfiguration::class);
        $this->app->singleton(McpClientBootstrap::class);
        $this->app->beforeResolving(static function (string $abstract, array $parameters, Container $container): void {
            if (str_starts_with($abstract, 'App\\Service\\Mcp\\Auth\\')) {
                $container->make(McpClientBootstrap::class)->beforeAuthResolution();
            }
        });
        $this->app->singleton(McpTransportPolicy::class, fn ($app) => $app->make(McpResourceConfiguration::class)->policy());
        $this->app->singleton(McpTransportLimits::class, fn ($app) => $app->make(McpResourceConfiguration::class)->transportLimits());
        $this->app->singleton(McpRuntimeLimits::class, fn ($app) => $app->make(McpResourceConfiguration::class)->runtimeLimits());
        $this->app->singleton(SubmissionReadBudget::class, fn ($app) => $app->make(McpResourceConfiguration::class)->submissionBudget());

        Auth::resolved(function ($auth) {
            $auth->extend('mcp-passport', function ($app, $name, array $config) {
                $guard = new McpGuard(
                    $app->make(McpOAuthServer::class)->resource(),
                    new PassportUserProvider(Auth::createUserProvider($config['provider']), $config['provider']),
                    $app->make(McpClientRepository::class),
                    $app->make('encrypter'),
                    $app->make('request')
                );
                $app->refresh('request', $guard, 'setRequest');

                return $guard;
            });
        });
    }

    public function boot(): void
    {
        $this->app->make(McpClientBootstrap::class)->register();
        ExportLifecycleRegistration::install($this->app);
        $modules = $this->app->make(McpOperationConfiguration::class)->modules();
        $installs = self::installsOperations(
            $this->app->runningInConsole(),
            $this->app->bound('request') ? $this->app->make('request') : null,
            $this->app->runningInConsole() ? ($_SERVER['argv'][1] ?? null) : null,
        );
        $operations = $installs ? $this->app->make(McpOperationBootstrap::class)->register() : null;
        Event::listen(JobQueueing::class, McpQueuePayloadGuard::class);
        Event::listen(JobFailed::class, [McpQueuePayloadGuard::class, 'failed']);

        foreach (['authorize', 'token', 'register', 'browser', 'revoke'] as $scope) {
            RateLimiter::for('mcp.'.$scope, fn (Request $request) => Limit::perMinute(
                max(1, min(120, (int) config('mcp.formy.oauth.throttle.'.$scope, 10)))
            )->by('mcp:'.$scope.':'.$request->ip()));
        }
        RateLimiter::for('mcp.resource-ip', fn (Request $request) => Limit::perMinute(
            $this->app->make(McpResourceConfiguration::class)->requestsPerMinute('ip')
        )->by('mcp:resource:ip:'.hash('sha256', (string) $request->ip())));
        RateLimiter::for('mcp.resource', function (Request $request): array {
            $identity = McpCredentialContext::fromRequest($request)->identifiers();
            $configuration = $this->app->make(McpResourceConfiguration::class);

            return [
                Limit::perMinute($configuration->requestsPerMinute('user'))->by('mcp:resource:user:'.$identity['user_id']),
                Limit::perMinute($configuration->requestsPerMinute('connection'))->by('mcp:resource:connection:'.$identity['connection_id']),
            ];
        });
        if (config('mcp.formy.oauth.enabled')) {
            $this->loadRoutesFrom(base_path('routes/mcp.php'));
            if ($installs ? $operations !== null : $modules !== []) {
                $this->loadRoutesFrom(base_path('routes/mcp-approvals.php'));
            }
        }
        if (config('mcp.formy.artifacts.enabled') === true) {
            $exports = $installs
                ? $operations?->registry->registered('submissions.export', 1) !== null
                : in_array('submission_exports', $modules, true);
            if (! $exports) {
                throw new LogicException('Artifact HTTP exposure requires the installed native export module.');
            }
            if ($installs) {
                // Registration requires the composed export module, which only MCP requests install.
                $this->loadRoutesFrom(base_path('routes/mcp-artifacts.php'));
            }
        }
        if (config('mcp.formy.enabled') === true) {
            $this->loadRoutesFrom(base_path('routes/mcp-resource.php'));
        }
    }

    /**
     * Commands the scheduler starts as their own process at least hourly that never reach the MCP
     * operation runtime. Assembly took 1.4 of the 1.9 CPU-seconds each of these processes spent
     * booting on the 1 vCPU scheduler, which kept it about 40% busy around the clock (more than
     * 1,000 such processes an hour). Like web requests outside the MCP surface, they run without
     * the installation.
     * Add a command here only when neither it nor what it calls resolves the installation, its
     * registries or its routes. The MCP maintenance commands (`mcp:*`) keep installing.
     */
    public const CONSOLE_COMMANDS_WITHOUT_OPERATIONS = [
        'schedule:run',
        'ai:probe-provider',
        'app:scheduler-status',
        'billing:purge-discount-proofs',
        'cashcow:poll-orders',
        'drive:recover-deliveries',
        'fireberry:trial-recaps',
        'forms:ai-attachments-cleanup',
        'forms:database-cleanup',
        'forms:exports-cleanup',
        'forms:purge-expired-submissions',
        'forms:retry-pending-submission-file-deletions',
        'formy:abandoned-checkout-alerts',
        'formy:admin-alert-deliveries-maintain',
        'formy:api-costs-check',
        'formy:batch-fill-sweep',
        'formy:consume-ses-email-events',
        'formy:email:check-automations',
        'formy:email:check-deliverability',
        'formy:email:reconcile-recovery',
        'formy:email:run-automations',
        'formy:email:run-broadcasts',
        'formy:enterprise-alerts',
        'formy:guest-ai-maintain',
        'formy:maintain-signing-reminder-publications',
        'formy:process-signing-reminders',
        'formy:release-scheduled-bulk-sends',
        'formy:send-activation-webhooks',
        'formy:send-form-never-shared-nudges',
        'formy:send-form-no-responses-webhooks',
        'formy:whatsapp:send-welcomes',
        'morning:partner-overdue',
        'morning:recover-stranded',
        'native-entitlements:check',
        'native-oauth:prune-logins',
        'payments:reconcile',
        'plans:verify-purchasable',
        'queue:watchdog',
        'review:purge',
        'review:watchdog',
        'scheduler:watchdog',
        'sheets:recover-deliveries',
        'studio:power',
        'studio:watchdog',
        'subscriptions:process-pro-grants',
    ];

    /**
     * Assembling the operation runtime costs hundreds of milliseconds of CPU, so web requests
     * outside the MCP surface skip it. Console processes (queue workers, the scheduler, and the
     * `optimize` run that caches routes) install eagerly, once per process, except the frequent
     * scheduled commands listed above.
     *
     * The resource endpoint itself (`/mcp`) does not assemble at boot either: `BootMcpResource`
     * assembles once `AuthenticateMcp` has accepted the bearer token. Most requests there never
     * get that far (a missing or invalid token answers 401, a malformed request 400 and an
     * unsupported method 405), and each of them paid the assembly before 2026-11-30. The other
     * `/mcp/*` paths (approvals, artifacts, OAuth and connections) still install at boot.
     *
     * A URL that names the front controller (`/index.php/mcp/...`) never installs at boot: its base
     * URL ends in `.php` once decoded (`/index%2Ephp` counts), yet Laravel's path is still
     * `mcp/...`. nginx answers 404 for such URLs
     * (docker/nginx.prod.conf); before it did, they reached the [www] FPM pool rather than [mcp]
     * and paid the assembly unauthenticated (FORMY-MCP-POOL-INDEXPHP-BYPASS).
     */
    public static function installsOperations(bool $console, ?Request $request, ?string $command = null): bool
    {
        if ($console) {
            return ! in_array($command, self::CONSOLE_COMMANDS_WITHOUT_OPERATIONS, true);
        }

        return $request === null
            || ($request->is('mcp/*') && ! str_ends_with(strtolower(rawurldecode($request->getBaseUrl())), '.php'));
    }
}
