<?php

namespace Tests\Helpers;

use App\Events\Models\FormSubmissionSaved;
use App\Events\Models\FormSubmissionUpdating;
use App\Jobs\Signing\PublishSigningReminder;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Forms\SigningReminderPublication;
use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use App\Service\Forms\Submissions\SigningFlowOperations;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Services\Signing\SigningReminderAuthority;
use GuzzleHttp\Promise\Create;
use GuzzleHttp\Psr7\Response as ProviderResponse;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Filesystem\FilesystemManager;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Bootstrap\LoadConfiguration;
use Illuminate\Foundation\Bootstrap\RegisterProviders;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Monolog\Handler\StreamHandler;
use Monolog\LogRecord;
use Psr\Http\Message\RequestInterface;
use RuntimeException;
use Symfony\Component\HttpFoundation\Response;

final class NativeSigningReminder
{
    public static array $mailCalls = [];
    public static bool $mailFailure = false;

    public static function boot(array $overrides = []): Application
    {
        $app = McpPostgresHarness::application();
        $storage = dirname(getenv('APP_CONFIG_CACHE')).'/native-signing-remind-storage';
        if (is_link($storage) || is_link($storage.'/framework/views')
            || (!is_dir($storage.'/framework/views') && !mkdir($storage.'/framework/views', 0700, true))) {
            throw new RuntimeException('Cannot create owned signing reminder storage.');
        }
        $app->useStoragePath($storage);
        $app->afterBootstrapping(LoadConfiguration::class, static function () use ($overrides): void {
            self::configure($overrides);
        });
        $app->afterBootstrapping(RegisterProviders::class, static function (): void {
            Http::preventStrayRequests();
        });
        $app->make(Kernel::class)->bootstrap();
        McpPostgresHarness::assertConnection();
        if (!Schema::hasTable('native_reminder_cache')) {
            Schema::create('native_reminder_cache', static function (Blueprint $table): void {
                $table->string('key')->primary();
                $table->mediumText('value');
                $table->integer('expiration');
            });
        }

        return $app;
    }

    public static function configure(array $overrides = []): void
    {
        self::$mailCalls = [];
        self::$mailFailure = false;
        config([
            'formy.pricing_enabled' => true,
            'opnform.extra_pro_users_emails' => [],
            'app.self_hosted' => false,
            'app.maintenance.driver' => 'cache',
            'app.maintenance.store' => 'array',
            'plans.tiers.free.limits.signed_submissions_limit' => 1,
            'plans.tiers.free.limits.messaging_credits_per_month' => 20,
            'plans.tiers.free.features.phone_delivery' => true,
            'queue.default' => 'database',
            'queue.connections.database.connection' => 'pgsql',
            'queue.connections.database.queue' => 'native-signing-remind',
            'cache.default' => 'database',
            'cache.stores.database.connection' => 'pgsql',
            'cache.stores.database.table' => 'native_reminder_cache',
            'view.compiled' => storage_path('framework/views'),
            'mail.default' => 'native-reminder',
            'mail.mailers.native-reminder' => [
                'transport' => 'ses', 'key' => 'NATIVE_REMINDER_FIXTURE_KEY',
                'secret' => 'NATIVE_REMINDER_FIXTURE_NONCREDENTIAL',
                'region' => 'us-east-1',
                'http_handler' => static function (RequestInterface $request): \GuzzleHttp\Promise\PromiseInterface {
                    SubmissionFileStripes::assertEntry();
                    if ($request->getMethod() !== 'POST'
                        || $request->getUri()->getHost() !== 'email.us-east-1.amazonaws.com') {
                        throw new RuntimeException('Unexpected controlled SES transport endpoint.');
                    }
                    self::$mailCalls[] = ['transaction' => DB::transactionLevel(), 'scope' => app(NativeEntitlementRoots::class)->current() !== null];
                    if (self::$mailFailure) {
                        throw new RuntimeException('NATIVE_REMINDER_PROVIDER_SECRET_CANARY');
                    }

                    return Create::promiseFor(new ProviderResponse(
                        200,
                        ['Content-Type' => 'text/xml'],
                        '<SendRawEmailResponse xmlns="http://ses.amazonaws.com/doc/2010-12-01/">'
                        .'<SendRawEmailResult><MessageId>native-reminder-fixture-'.count(self::$mailCalls).'</MessageId></SendRawEmailResult>'
                        .'<ResponseMetadata><RequestId>native-reminder-controlled-edge</RequestId></ResponseMetadata>'
                        .'</SendRawEmailResponse>',
                    ));
                },
            ],
            'messaging.driver' => 'twilio',
            'messaging.channels.sms.driver' => 'twilio',
            'messaging.channels.sms.enabled' => true,
            'messaging.channels.whatsapp.driver' => 'twilio',
            'messaging.channels.whatsapp.enabled' => true,
            'messaging.twilio.account_sid' => 'AC'.str_repeat('1', 32),
            'messaging.twilio.auth_token' => 'NATIVE_REMINDER_PHONE_CREDENTIAL_CANARY',
            'messaging.twilio.sms_from' => '+15551230000',
            'messaging.twilio.whatsapp_from' => '+15551230000',
            'spam.enabled' => false,
            'email.automations.enabled' => false,
            'audit.enabled' => true,
            'audit.categories.submission' => true,
            'sentry.breadcrumbs.sql_bindings' => false,
            'sentry.tracing.sql_bindings' => false,
            ...$overrides,
        ]);
    }

    public static function fixture(array $row = [], array $participant = []): array
    {
        // Keep genuine fixture fan-out separate from the reminder worker's queue.
        $connection = config('queue.default');
        config([
            'queue.connections.native-reminder-fixtures' => [
                ...config('queue.connections.database'),
                'queue' => 'native-reminder-fixtures',
            ],
            'queue.default' => 'native-reminder-fixtures',
        ]);
        try {
            $fixture = NativeSigningCancellation::fixture($row);
        } finally {
            config(['queue.default' => $connection]);
        }
        $fixture['participant']->forceFill(array_replace([
            'locale' => 'en',
            'delivery_channel' => FormSigningStep::CHANNEL_EMAIL,
            'reminder_count' => 3,
        ], $participant))->save();
        $fixture['participant']->refresh();

        return $fixture;
    }

    public static function remind(array $fixture): array
    {
        return app(SigningFlowOperations::class)->remind(
            $fixture['actor'],
            $fixture['form'],
            $fixture['row']->id,
            $fixture['form']->definition_revision,
            $fixture['row']->submission_revision,
        );
    }

    public static function http(array $fixture, ?array $body = null): Response
    {
        auth()->forgetGuards();
        $token = auth('api')->login($fixture['actor']);
        auth()->forgetGuards();
        $request = Request::create(
            route('open.forms.signing-flow.remind', [$fixture['form']->id, $fixture['row']->id], false),
            'POST',
            server: ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json', 'HTTP_AUTHORIZATION' => 'Bearer '.$token],
            content: json_encode($body ?? [
                'expected_form_revision' => $fixture['form']->definition_revision,
                'expected_submission_revision' => $fixture['row']->submission_revision,
            ], JSON_THROW_ON_ERROR),
        );
        $kernel = app(HttpKernel::class);
        $response = $kernel->handle($request);
        $kernel->terminate($request, $response);

        return $response;
    }

    public static function closedHttp(Response $response): array
    {
        $body = json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR);
        $keys = array_keys($body);
        sort($keys);

        return [
            'status' => $response->getStatusCode(),
            'keys' => $keys,
            'code' => match ($body['code'] ?? null) {
                'signing_reminder_conflict' => 'signing_reminder_conflict',
                'form_revision_conflict' => 'form_revision_conflict',
                'submission_revision_conflict' => 'submission_revision_conflict',
                default => null,
            },
            'reminded' => $body['reminded'] ?? null,
            'etag' => $response->headers->has('ETag'),
            'no_store' => $response->headers->hasCacheControlDirective('no-store'),
        ];
    }

    public static function publications(array $fixture)
    {
        return SigningReminderPublication::where('submission_id', $fixture['row']->id)->orderBy('id')->get();
    }

    public static function participant(array $fixture, array $attributes = []): FormSubmissionParticipant
    {
        return $fixture['row']->participants()->create(array_replace([
            'revision' => $fixture['row']->revision, 'routing_order' => $fixture['row']->current_routing_order,
            'action' => FormSigningStep::ACTION_SIGN, 'status' => FormSubmissionParticipant::STATUS_NOTIFIED,
            'email' => 'participant-'.Str::uuid().'@example.test', 'locale' => 'en',
            'access_token_hash' => hash('sha256', random_bytes(32)), 'token_expires_at' => now()->addDay(),
        ], $attributes))->refresh();
    }

    public static function snapshot(array $fixture): array
    {
        return [
            'form' => $fixture['form']->fresh()->getRawOriginal(),
            'row' => $fixture['row']->fresh()->getRawOriginal(),
            'participants' => DB::table('form_submission_participants')->where('form_submission_id', $fixture['row']->id)->orderBy('id')->get()->toJson(),
            'files' => DB::table('form_submission_files')->where('form_submission_id', $fixture['row']->id)->orderBy('id')->get()->toJson(),
            'publications' => DB::table('signing_reminder_publications')->where('submission_id', $fixture['row']->id)->orderBy('id')->get()->toJson(),
            'usage' => DB::table('plan_usage_counters')->where('scope_type', 'workspace')->where('scope_id', $fixture['workspace']->id)->orderBy('id')->get()->toJson(),
        ];
    }

    public static function payload(array $fixture): array
    {
        return [
            'actor_id' => $fixture['actor']->id, 'form_id' => $fixture['form']->id,
            'row_id' => $fixture['row']->id, 'participant_id' => $fixture['participant']->id ?? null,
            'form_revision' => $fixture['form']->definition_revision,
            'row_revision' => $fixture['row']->submission_revision,
            'test_now' => now()->toIso8601String(),
        ];
    }

    public static function claim(SigningReminderPublication $publication, ?string $token = null): SigningReminderPublication
    {
        return app(NativeEntitlementRoots::class)->run(
            SigningReminderAuthority::readSet($publication),
            [$publication->actor_id],
            static function ($scope) use ($publication, $token): SigningReminderPublication {
                SigningReminderAuthority::locked($publication, $scope);
                $current = SigningReminderPublication::whereKey($publication->id)->lockForUpdate()->firstOrFail();
                $current->forceFill([
                    'state' => SigningReminderPublication::CLAIMED, 'claim_token' => $token ?? (string) Str::uuid(),
                    'claimed_at' => now(), 'claim_expires_at' => now()->addMinutes(5),
                ])->save();

                return $current;
            },
        );
    }
}

final class NativeSigningReminderProbe
{
    public array $models = [];
    public array $logs = [];
    public array $effects = [];
    public array $usageReads = [];
    public array $mailObjects = [];
    public bool $enabled = true;
    private ?SigningReminderPublication $queuedPublication = null;

    public function __construct(private readonly array $fixture)
    {
        Event::listen(\Illuminate\Queue\Events\JobProcessing::class, function ($event): void {
            if (!$this->enabled) {
                return;
            }
            $job = unserialize($event->job->payload()['data']['command'], ['allowed_classes' => [PublishSigningReminder::class]]);
            if (!$job instanceof PublishSigningReminder) {
                throw new RuntimeException('The owned reminder worker received an unrelated job.');
            }
            $this->queuedPublication = SigningReminderPublication::where('uuid', $job->publicationUuid)->firstOrFail();
        });
        foreach ([FormSubmissionUpdating::class, FormSubmissionSaved::class] as $event) {
            Event::listen($event, function ($event): void {
                if ($this->enabled && $event->submission->id === ($this->queuedPublication?->submission_id ?? $this->fixture['row']->id)) {
                    $this->models[] = ['event' => $event::class, ...$this->boundary()];
                }
            });
        }
        Event::listen('eloquent.saved: '.FormSubmissionParticipant::class, function (FormSubmissionParticipant $participant): void {
            if ($this->enabled && $participant->form_submission_id === ($this->queuedPublication?->submission_id ?? $this->fixture['row']->id)) {
                $this->models[] = ['event' => 'participant.saved', ...$this->boundary()];
            }
        });
        foreach ([
            \Illuminate\Queue\Events\JobQueueing::class,
            \Illuminate\Queue\Events\JobProcessing::class,
            \Illuminate\Mail\Events\MessageSending::class,
            \Illuminate\Mail\Events\MessageSent::class,
            \Illuminate\Http\Client\Events\RequestSending::class,
            \App\Events\Forms\FormSubmitted::class,
        ] as $event) {
            Event::listen($event, function ($event): void {
                if (!$this->enabled) {
                    return;
                }
                $this->effects[] = ['event' => $event::class, ...$this->boundary()];
                if ($event instanceof \Illuminate\Mail\Events\MessageSending || $event instanceof \Illuminate\Mail\Events\MessageSent) {
                    $this->mailObjects[$event::class][] = $event->message;
                }
            });
        }
        DB::listen(function ($query): void {
            if ($this->enabled && str_contains($query->sql, 'count(*) as aggregate') && str_contains($query->sql, 'form_submissions')) {
                $this->usageReads[] = $this->boundary();
            }
        });
        Storage::swap(new class (app(), $this) extends FilesystemManager {
            public function __construct($app, private readonly NativeSigningReminderProbe $probe)
            {
                parent::__construct($app);
            }

            public function disk($name = null)
            {
                if ($this->probe->enabled) {
                    $this->probe->effects[] = ['event' => 'filesystem.disk', ...$this->probe->boundary()];
                    throw new RuntimeException('Native reminder attempted storage access.');
                }

                return parent::disk($name);
            }
        });
        Log::getLogger()->pushHandler(new class ($this) extends StreamHandler {
            public function __construct(private readonly NativeSigningReminderProbe $probe)
            {
                parent::__construct(storage_path('signing-reminder-observed.log'));
            }

            protected function write(LogRecord $record): void
            {
                if ($this->probe->enabled) {
                    $this->probe->logs[] = ['message' => $record->message, 'context' => $record->context, ...$this->probe->boundary()];
                    parent::write($record);
                }
            }
        });
    }

    public function boundary(): array
    {
        $scope = app(NativeEntitlementRoots::class)->current();
        if ($scope !== null) {
            $workspaceId = $this->queuedPublication?->workspace_id ?? $this->fixture['workspace']->id;
            $formId = $this->queuedPublication?->form_id ?? $this->fixture['form']->id;
            $scope->assertReadSet(new EntitlementReadSet(
                EntitlementProfile::SubmissionQuota,
                [$workspaceId],
                [$formId => $workspaceId],
            ));
        }
        $released = DB::transactionLevel() === 0 && $scope === null;
        if ($released) {
            SubmissionFileStripes::assertEntry();
        }

        return ['transaction' => DB::transactionLevel(), 'quota' => $scope !== null, 'released' => $released];
    }
}
