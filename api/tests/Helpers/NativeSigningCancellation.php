<?php

namespace Tests\Helpers;

use App\Events\Models\FormSubmissionSaved;
use App\Events\Models\FormSubmissionUpdating;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementState;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Contracts\Foundation\MaintenanceMode;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Filesystem\FilesystemManager;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Bootstrap\LoadConfiguration;
use Illuminate\Foundation\Bootstrap\RegisterProviders;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Monolog\Handler\StreamHandler;
use Monolog\LogRecord;
use RuntimeException;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class NativeSigningCancellation
{
    public static function boot(): Application
    {
        $app = McpPostgresHarness::application();
        $storage = dirname(getenv('APP_CONFIG_CACHE')).'/native-signing-cancel-storage';
        if (is_link($storage) || (! is_dir($storage.'/framework') && ! mkdir($storage.'/framework', 0700, true))) {
            throw new RuntimeException('Cannot create owned signing cancellation storage.');
        }
        $app->useStoragePath($storage);
        $app->afterBootstrapping(LoadConfiguration::class, static function (): void {
            config([
                'formy.pricing_enabled' => true,
                'opnform.extra_pro_users_emails' => [],
                'app.self_hosted' => false,
                'app.maintenance.driver' => 'cache',
                'app.maintenance.store' => 'array',
                'plans.tiers.free.limits.signed_submissions_limit' => 1,
                'queue.default' => 'database',
                'queue.connections.database.connection' => 'pgsql',
                'queue.connections.database.queue' => 'native-signing-cancel',
                'mail.default' => 'array',
                'spam.enabled' => false,
                'audit.enabled' => true,
                'audit.categories.submission' => true,
            ]);
        });
        $app->afterBootstrapping(RegisterProviders::class, static function (): void {
            Http::preventStrayRequests();
        });
        $app->make(Kernel::class)->bootstrap();
        McpPostgresHarness::assertConnection();

        return $app;
    }

    public static function advanceFixtureConfiguration(): void
    {
        config(['app.maintenance.driver' => 'cache', 'app.maintenance.store' => 'array']);
        app()->forgetInstance(MaintenanceMode::class);
        $maintenance = app()->maintenanceMode();
        $maintenance->activate(['time' => time()]);
        try {
            app(NativeEntitlementState::class)->advanceAfterDrain();
        } finally {
            $maintenance->deactivate();
        }
    }

    public static function fixture(array $attributes = []): array
    {
        $actor = User::factory()->create();
        $workspace = Workspace::create(['name' => 'Signing cancellation primary']);
        $workspace->users()->attach($actor, ['role' => 'admin']);
        $form = Form::factory()->forWorkspace($workspace)->createdBy($actor)->create([
            'slug' => 'native-cancel-'.Str::uuid(),
            'title' => 'Native signing cancellation',
            'description' => null,
            'visibility' => 'public',
            'signing_flow_enabled' => true,
            'properties' => [['id' => 'upload', 'name' => 'File', 'type' => 'files']],
            'removed_properties' => [['id' => 'removed', 'name' => 'Removed', 'type' => 'files']],
        ]);
        $row = $form->submissions()->make(array_replace([
            'data' => ['upload' => ['current.pdf'], 'removed' => ['historical.pdf'], 'answer' => 'Private answer'],
            'meta' => ['signed_pdf_artifacts' => [['path' => 'historic/stage.pdf', 'disk' => 'local']]],
            'status' => FormSubmission::STATUS_COMPLETED,
            'is_signed' => false,
            'revision' => 2,
            'routing_status' => FormSubmission::ROUTING_IN_PROGRESS,
            'current_routing_order' => 1,
        ], $attributes));
        $row->pdf_path = 'historic/submission.pdf';
        $row->save();
        $row->refresh();
        $participant = $row->participants()->create([
            'revision' => $row->revision,
            'routing_order' => 1,
            'action' => FormSigningStep::ACTION_SIGN,
            'status' => FormSubmissionParticipant::STATUS_NOTIFIED,
            'email' => 'signer@example.test',
            'name' => 'Pending signer',
            'access_token_hash' => hash('sha256', Str::random(40)),
            'token_expires_at' => now()->addDay(),
        ]);

        return compact('actor', 'workspace', 'form', 'row', 'participant');
    }

    public static function observe(array $fixture, array $failedMessages = [], ?Throwable $diagnosticFailure = null): NativeSigningCancellationProbe
    {
        return new NativeSigningCancellationProbe(
            $fixture['form']->id,
            $fixture['workspace']->id,
            $fixture['row']->id,
            $failedMessages,
            $diagnosticFailure,
        );
    }

    public static function cancelHttp(array $fixture, ?array $body = null): Response
    {
        auth()->forgetGuards();
        $token = auth('api')->login($fixture['actor']);
        auth()->forgetGuards();
        $request = Request::create(
            route('open.forms.signing-flow.cancel', [$fixture['form']->id, $fixture['row']->id], false),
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

    public static function closedHttpResult(Response $response): array
    {
        $body = json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR);
        $keys = array_keys($body);
        sort($keys);
        $knownKeys = ['code', 'data', 'errors', 'exception', 'file', 'line', 'message', 'status', 'trace', 'type'];

        return [
            'status' => $response->getStatusCode(),
            'body_keys' => array_values(array_intersect($keys, $knownKeys)),
            'unknown_body_key_count' => count(array_diff($keys, $knownKeys)),
            'body_code' => match ($body['code'] ?? null) {
                null => null,
                'signing_cancellation_conflict' => 'signing_cancellation_conflict',
                'form_revision_conflict' => 'form_revision_conflict',
                'submission_revision_conflict' => 'submission_revision_conflict',
                default => 'unrecognized',
            },
            'body_type' => match ($body['type'] ?? null) {
                null => null,
                'error' => 'error',
                'success' => 'success',
                default => 'unrecognized',
            },
            'message_matches_conflict' => ($body['message'] ?? null) === trans('messages.signing.cancellation_conflict'),
            'etag_present' => $response->headers->has('ETag'),
            'cache_control_no_store' => $response->headers->hasCacheControlDirective('no-store'),
        ];
    }
}

final class NativeSigningCancellationProbe
{
    public array $models = [];
    public array $logs = [];
    public array $usageReads = [];
    public array $effects = [];
    public bool $enabled = true;

    public function __construct(
        private readonly int $formId,
        private readonly int $workspaceId,
        private readonly int $rowId,
        array $failedMessages,
        ?Throwable $diagnosticFailure = null,
    ) {
        foreach ([FormSubmissionUpdating::class, FormSubmissionSaved::class] as $event) {
            Event::listen($event, function ($event): void {
                if ($this->enabled && $event->submission->id === $this->rowId) {
                    $this->models[] = ['event' => $event::class, ...$this->boundary()];
                }
            });
        }
        Event::listen('eloquent.updated: '.FormSubmission::class, function (FormSubmission $row): void {
            if ($this->enabled && $row->id === $this->rowId) {
                $this->models[] = ['event' => 'updated', ...$this->boundary()];
            }
        });
        DB::listen(function ($query): void {
            if ($this->enabled && str_contains($query->sql, 'count(*) as aggregate')
                && str_contains($query->sql, 'form_submissions')) {
                $this->usageReads[] = $this->boundary();
            }
        });
        foreach ([
            \Illuminate\Queue\Events\JobQueueing::class,
            \Illuminate\Queue\Events\JobProcessing::class,
            \Illuminate\Mail\Events\MessageSending::class,
            \Illuminate\Http\Client\Events\RequestSending::class,
            \App\Events\Forms\FormSubmitted::class,
        ] as $event) {
            Event::listen($event, function ($event): void {
                if ($this->enabled) {
                    $this->effects[] = ['event' => $event::class, ...$this->boundary()];
                }
            });
        }
        Storage::swap(new class (app(), $this) extends FilesystemManager {
            public function __construct($app, private readonly NativeSigningCancellationProbe $probe)
            {
                parent::__construct($app);
            }

            public function disk($name = null)
            {
                if ($this->probe->enabled) {
                    $this->probe->effects[] = ['event' => 'filesystem.disk', ...$this->probe->boundary()];
                    throw new RuntimeException('Cancellation attempted storage access.');
                }

                return parent::disk($name);
            }
        });
        Log::getLogger()->pushHandler(new class ($this, $failedMessages, $diagnosticFailure) extends StreamHandler {
            public function __construct(
                private readonly NativeSigningCancellationProbe $probe,
                private readonly array $failedMessages,
                private readonly ?Throwable $diagnosticFailure,
            ) {
                parent::__construct(storage_path('signing-cancel-observed.log'));
            }

            protected function write(LogRecord $record): void
            {
                if (! $this->probe->enabled) {
                    return;
                }
                $this->probe->logs[] = [
                    'message' => $record->message,
                    'context' => $record->context,
                    ...$this->probe->boundary(),
                ];
                if (in_array($record->message, $this->failedMessages, true)) {
                    throw $this->diagnosticFailure ?? new RuntimeException('PRIVATE-LOG-FAILURE: answer/token/path must not escape.');
                }
                parent::write($record);
            }
        });
    }

    public function boundary(): array
    {
        $scope = app(NativeEntitlementRoots::class)->current();
        $quota = false;
        if ($scope !== null) {
            $scope->assertReadSet(new EntitlementReadSet(
                EntitlementProfile::SubmissionQuota,
                [$this->workspaceId],
                [$this->formId => $this->workspaceId],
            ));
            $scope->assertQuotaWorkspaces($this->workspaceId, []);
            $quota = true;
        }
        $released = false;
        if (DB::transactionLevel() === 0 && $scope === null) {
            SubmissionFileStripes::assertEntry();
            $released = true;
        }

        return ['transaction' => DB::transactionLevel(), 'quota' => $quota, 'released' => $released];
    }
}
