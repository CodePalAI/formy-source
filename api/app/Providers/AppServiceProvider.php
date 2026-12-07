<?php

namespace App\Providers;

use App\Models\Billing\Subscription;
use App\Models\Billing\Customer;
use App\Models\Billing\SubscriptionItem;
use App\Service\Auth\AuthActorProvider;
use App\Service\Auth\CurrentActor;
use App\Service\Auth\CurrentActorProvider;
use App\Service\Auth\LocalActorProvider;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementChanges;
use App\Services\Pdf\BrowsershotPdfDriver;
use App\Services\Pdf\NullPdfDriver;
use App\Services\Pdf\PdfDriver;
use App\Services\Pdf\PdfPayloadSigner;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Database\Events\TransactionCommitted;
use Illuminate\Database\Events\TransactionRolledBack;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\ServiceProvider;
use Laravel\Paddle\Cashier;
use InvalidArgumentException;
use RuntimeException;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Bootstrap any application services.
     *
     * @return void
     */
    public function boot()
    {
        $this->registerPublicSignedUrlMacros();
        $this->app->instance(NativeEntitlementCapabilities::class, NativeEntitlementCapabilities::verifyAtBoot());
        Event::listen([TransactionCommitted::class, TransactionRolledBack::class], function ($event): void {
            $this->app->make(NativeEntitlementRoots::class)->transactionEnded($event->connection);
            $this->app->make(NativeEntitlementChanges::class)->transactionEnded(
                $event->connection,
                $event instanceof TransactionRolledBack,
            );
        });
        $this->writeKeptAiUsage();

        if (config('filesystems.default') === 'local') {
            Storage::disk('local')->buildTemporaryUrlsUsing(function ($path, $expiration, $options) {
                return URL::temporaryPublicSignedRoute(
                    'local.temp',
                    $expiration,
                    array_merge($options, ['path' => $path])
                );
            });
        }

        JsonResource::withoutWrapping();
        // Paddle is the Merchant of Record — it remits VAT/sales tax globally
        // on our behalf, so the Cashier-Stripe `calculateTaxes()` call is gone.
        Cashier::useSubscriptionModel(Subscription::class);
        Cashier::useCustomerModel(Customer::class);
        Cashier::useSubscriptionItemModel(SubscriptionItem::class);

        if ($this->app->environment('testing')) {
            $this->ensureSafeTestingDatabase();
            Schema::defaultStringLength(191);
        }

        Validator::includeUnvalidatedArrayKeys();

        $this->trimOversizedSentryTransactions();
        $this->trimOversizedSentryEvents();

        Event::listen(function (\SocialiteProviders\Manager\SocialiteWasCalled $event) {
            $event->extendSocialite('stripe', \SocialiteProviders\Stripe\Provider::class);
            // socialiteproviders/apple, with Formy's own client secret signer.
            $event->extendSocialite('apple', \App\Integrations\OAuth\Apple\AppleProvider::class);
        });

        // Formy PDF feature (Phase 2): dispatch the server-side renderer
        // job whenever a submission lands. Wired here (instead of the
        // upstream EventServiceProvider, which is not allowlisted) so we
        // don't expand the parity surface. The listener itself is in the
        // Formy namespace and is short-circuited by `pdf.enabled` plus
        // per-form `pdf_settings`.
        Event::listen(
            \App\Events\Forms\FormSubmitted::class,
            \App\Listeners\Formy\GenerateSubmissionPdfListener::class
        );

        // Route model bindings for performance optimization
        Route::bind('workspace', function ($value) {
            return \App\Models\Workspace::with([
                'users' => fn ($q) => $q->withPivot('role')
            ])->findOrFail((int) $value);
        });

        Route::bind('form', function ($value) {
            // Support both numeric ID and slug resolution (compact, common part outside ternary)
            $query = \App\Models\Forms\Form::query();
            // Signed file downloads only need the form id for storage path — skip eager loads.
            $route = request()->route();
            if (! $route?->named('open.forms.submissions.file')) {
                $query->with(['workspace.users' => fn ($q) => $q->withPivot('role')]);
            }
            return is_numeric($value)
                ? $query->findOrFail((int) $value)
                : $query->where('slug', $value)->firstOrFail();
        });

        Route::bind('user', function ($value) {
            return \App\Models\User::findOrFail((int) $value);
        });
    }

    /**
     * The usage rows AiUsageMeter keeps from calls made inside fibers are
     * written as each race ends (in ConcurrentRequests), or at the latest
     * once the job, request or command that made them ends, and go with the
     * transaction they were recorded in. A job its timeout stops writes them
     * from the worker's timeout handler, before the process is killed.
     */
    private function writeKeptAiUsage(): void
    {
        Event::listen([TransactionCommitted::class, TransactionRolledBack::class], function ($event): void {
            \App\Service\AI\Usage\AiUsageMeter::instance()?->transactionEnded($event->connection, $event instanceof TransactionRolledBack);
        });
        Event::listen([
            \Illuminate\Queue\Events\JobProcessed::class,
            \Illuminate\Queue\Events\JobExceptionOccurred::class,
            \Illuminate\Queue\Events\JobFailed::class,
            \Illuminate\Queue\Events\JobTimedOut::class,
        ], function ($event): void {
            $meter = \App\Service\AI\Usage\AiUsageMeter::instance();
            $timedOut = $event instanceof \Illuminate\Queue\Events\JobTimedOut
                || ($event instanceof \Illuminate\Queue\Events\JobFailed && $event->exception instanceof \Illuminate\Queue\TimeoutExceededException);

            $timedOut ? $meter?->flushBeforeExit() : $meter?->flush();
        });
        $this->app->terminating(fn () => \App\Service\AI\Usage\AiUsageMeter::instance()?->flush());
    }

    /**
     * Register any application services.
     *
     * @return void
     */
    public function register()
    {
        $this->app->singleton(NativeEntitlementRoots::class);
        $this->app->singleton(NativeEntitlementChanges::class);
        // Document Studio's power switch: one memo of its mode and activity per process.
        $this->app->singleton(\App\Service\Studio\Power\StudioPowerSettings::class);
        $this->app->singleton(\App\Service\Studio\Power\StudioPower::class);
        // Proposal review: the provider in the job; the eval swaps in a recording.
        $this->app->bind(\App\Service\Review\Model\ReviewModel::class, \App\Service\Review\Model\OpenAiReviewModel::class);
        $this->app->instance(NativeEntitlementCapabilities::class, NativeEntitlementCapabilities::unavailable());
        // NOTE: bound (not singleton) so that runtime changes to
        // `formy.actor_provider` (e.g. tests flipping between `auth` and
        // `local`) re-resolve the correct provider. A singleton would freeze
        // the provider class on first resolution, leaking state across
        // requests/tests and producing spurious 403/500 responses when the
        // cached provider mismatches the current config.
        $this->app->bind(CurrentActorProvider::class, function ($app) {
            return match (config('formy.actor_provider', 'auth')) {
                'local' => $app->make(LocalActorProvider::class),
                'auth' => $app->make(AuthActorProvider::class),
                default => throw new InvalidArgumentException('Unsupported FORMY_ACTOR_PROVIDER value.'),
            };
        });

        $this->app->scoped(CurrentActor::class, fn () => new CurrentActor());

        // Which completion the AI calls of the running job belong to. Scoped so
        // the queue worker starts every job without the last one's attribution.
        $this->app->scoped(\App\Service\AI\Usage\AiUsageMeter::class);

        // Which enterprise contract governs a workspace. Scoped because it
        // memoises per request and per job; the shared cache sits behind it.
        $this->app->scoped(\App\Service\Enterprise\EnterpriseContracts::class);

        // Which tables and columns exist, remembered per request and per job;
        // a migration run in this process forgets it.
        $this->app->scoped(\App\Service\Database\SchemaPresence::class);
        Event::listen(\Illuminate\Database\Events\MigrationsEnded::class, function (): void {
            $this->app->forgetInstance(\App\Service\Database\SchemaPresence::class);
        });

        // Formy PDF feature: driver dispatch.
        // `pdf.driver` selects the implementation; defaulted to `null` so
        // an unconfigured environment never accidentally calls Chromium.
        // Production sets `FORMY_PDF_DRIVER=browsershot` once the
        // headless Chromium dependency is provisioned.
        $this->app->bind(PdfDriver::class, function ($app) {
            return match (config('pdf.driver', 'null')) {
                'browsershot' => $app->make(BrowsershotPdfDriver::class),
                'null' => $app->make(NullPdfDriver::class),
                default => $app->make(NullPdfDriver::class),
            };
        });

        // The signer is stateless; bind a singleton so config-derived
        // secrets are read once per process.
        $this->app->singleton(PdfPayloadSigner::class, fn () => PdfPayloadSigner::fromConfig());

        // CashCow's REST API: the real one, or the seeded fake outside production.
        $this->app->bind(
            \App\Service\CashCow\Api\CashCowApi::class,
            fn () => \App\Service\CashCow\Api\CashCowApiFactory::make()
        );

        // Signer identity-verification token signer (stateless, config-derived).
        $this->app->singleton(
            \App\Services\Signature\SignerIdentityTokenSigner::class,
            fn () => \App\Services\Signature\SignerIdentityTokenSigner::fromConfig()
        );

        // No external seal adapter is implemented. Disabled sealing is inert;
        // an unsupported enabled driver must surface a configuration error.
        $this->app->bind(\App\Services\Signature\Seal\SealProvider::class, function ($app) {
            if (! config('signature.seal.enabled', false)) {
                return $app->make(\App\Services\Signature\Seal\NullSealProvider::class);
            }

            return match (config('signature.seal.driver', 'null')) {
                // Laravel's env() also interprets an unquoted "null" as PHP null.
                null, 'null' => $app->make(\App\Services\Signature\Seal\NullSealProvider::class),
                default => throw new InvalidArgumentException('Unsupported FORMY_SIGNATURE_SEAL_DRIVER value. Only the null seal driver is implemented.'),
            };
        });

        // OAuth Services
        $this->app->singleton(\App\Service\OAuth\OAuthContextService::class);
        $this->app->singleton(\App\Service\OAuth\OAuthInviteService::class);
        $this->app->singleton(\App\Service\OAuth\OAuthUserDataService::class);
        $this->app->singleton(\App\Service\OAuth\OAuthFlowOrchestrator::class);
    }

    /**
     * Signed URLs for links we hand out publicly — submission files, PDFs and
     * temporary local-disk downloads.
     *
     * The signature is computed over the *relative* URL (path + query) instead
     * of the absolute one. Absolute signatures bind the host, and the host we
     * sign with is not always the host the request arrives on: behind a reverse
     * proxy, inside Docker, or on a self-hosted box whose `APP_URL` disagrees
     * with the public origin, every download 401s even though the link is
     * genuine. Authorization here comes from the route parameters (which form,
     * which submission, which file) and the signature proves those were not
     * tampered with — the host adds nothing.
     *
     * Two deliberate departures from upstream:
     *
     *  - The URL is rendered with `URL::to()` rather than by prefixing
     *    `app.url`. Inside an HTTP request that keeps the origin the caller is
     *    already on, so a white-labelled custom domain hands out links on its
     *    own domain instead of bouncing people to another host mid-download.
     *    Outside a request — a queued job minting a link for an email —
     *    `URL::to()` falls back to `app.url`, which is what these call sites
     *    already did.
     *  - Validation accepts a relative *or* an absolute signature. Some of these
     *    links never expire and are already sitting in customers' webhook
     *    payloads and spreadsheets; relative-only validation would break them
     *    all at once. Accepting both costs nothing — an attacker still has to
     *    forge one of the two — and the effective strength is the weaker of the
     *    pair, which is the relative signature we just chose on purpose.
     *
     * @see \App\Http\Middleware\ValidatePublicSignature
     */
    private function registerPublicSignedUrlMacros(): void
    {
        URL::macro('publicSignedRoute', function ($name, $parameters = [], $expiration = null) {
            /** @var \Illuminate\Routing\UrlGenerator $this */
            return $this->to($this->signedRoute($name, $parameters, $expiration, false));
        });

        URL::macro('temporaryPublicSignedRoute', function ($name, $expiration, $parameters = []) {
            /** @var \Illuminate\Routing\UrlGenerator $this */
            return $this->publicSignedRoute($name, $parameters, $expiration);
        });
    }

    /**
     * Stop Sentry throwing away our largest transactions.
     *
     * Registered here rather than as `before_send_transaction` in
     * `config/sentry.php` because a closure in config makes `config:cache`
     * throw, and `docker/php-fpm-entrypoint` runs `artisan optimize` on every
     * boot — so that version breaks the deploy rather than the transaction.
     *
     * A no-op when Sentry is disabled: with no DSN the SDK builds no client.
     *
     * @see \App\Service\Observability\TransactionSpanTrimmer
     */
    private function trimOversizedSentryTransactions(): void
    {
        $client = \Sentry\SentrySdk::getCurrentHub()->getClient();

        if ($client === null) {
            return;
        }

        $options = $client->getOptions();
        $previous = $options->getBeforeSendTransactionCallback();

        // sentry-laravel installs its own callback (it is what applies the
        // `ignore_transactions` config). Wrapping rather than replacing keeps
        // that working, and honours its decision to drop a transaction.
        $options->setBeforeSendTransactionCallback(
            function (\Sentry\Event $transaction, ?\Sentry\EventHint $hint = null) use ($previous) {
                if ($previous !== null) {
                    $transaction = $previous($transaction, $hint);

                    if ($transaction === null) {
                        return null;
                    }
                }

                return app(\App\Service\Observability\TransactionSpanTrimmer::class)->trim($transaction);
            }
        );
    }

    /**
     * Stop Sentry throwing away our largest errors.
     *
     * The transaction counterpart above fixes `too_large:transaction`; this
     * fixes `too_large:event`, which is the more damaging of the two because
     * the events big enough to be rejected are database failures carrying the
     * offending SQL, and losing those loses the bug report entirely.
     *
     * Registered here for the same reason: a closure in `config/sentry.php`
     * makes `config:cache` throw, and the entrypoint runs `artisan optimize`.
     *
     * @see \App\Service\Observability\EventSizeTrimmer
     */
    private function trimOversizedSentryEvents(): void
    {
        $client = \Sentry\SentrySdk::getCurrentHub()->getClient();

        if ($client === null) {
            return;
        }

        $options = $client->getOptions();
        $previous = $options->getBeforeSendCallback();

        $options->setBeforeSendCallback(
            function (\Sentry\Event $event, ?\Sentry\EventHint $hint = null) use ($previous) {
                if ($previous !== null) {
                    $event = $previous($event, $hint);

                    if ($event === null) {
                        return null;
                    }
                }

                try {
                    return app(\App\Service\Observability\EventSizeTrimmer::class)->trim($event);
                } catch (\Throwable $e) {
                    // Sending an untrimmed event risks rejection; letting this
                    // throw guarantees losing it, and would do so for every
                    // event rather than only the oversized ones.
                    return $event;
                }
            }
        );
    }

    private function ensureSafeTestingDatabase(): void
    {
        $connectionName = config('database.default');
        $connections = config('database.connections', []);
        $connection = $connections[$connectionName] ?? null;

        if (!is_array($connection)) {
            throw new RuntimeException('Missing database configuration for the active test connection.');
        }

        $driver = strtolower((string) ($connection['driver'] ?? ''));
        $url = strtolower((string) ($connection['url'] ?? ''));
        $database = strtolower((string) ($connection['database'] ?? ''));

        if (getenv('FORMY_EMAIL_TEST_DATABASE') === 'pgsql') {
            if ($driver === 'pgsql'
                && $database === 'formy_email_test'
                && $url === ''
                && in_array($connection['host'] ?? null, ['127.0.0.1', 'localhost', '::1'], true)
                && !isset($connection['read'])
                && !isset($connection['write'])) {
                return;
            }

            throw new RuntimeException('PostgreSQL tests require the disposable loopback formy_email_test database without URL or replica overrides.');
        }

        if ($driver !== 'sqlite') {
            throw new RuntimeException('Only sqlite is allowed while testing.');
        }

        $isInMemoryDatabase = $database === ':memory:';
        $isTestingDatabase = str_contains($database, 'test');
        $isSafeUrl = $url === '';

        if ($isSafeUrl && ($isInMemoryDatabase || $isTestingDatabase)) {
            return;
        }

        throw new RuntimeException('Unsafe testing sqlite configuration detected.');
    }
}
