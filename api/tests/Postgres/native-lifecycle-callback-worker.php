<?php

use App\Models\Forms\Form;
use App\Service\Admin\AdminAlertMailManager;
use App\Service\Admin\AdminAlertService;
use App\Service\AI\Prompts\Form\CheckSpamFormPrompt;
use App\Service\Forms\FormSpamContentAnalyzer;
use App\Service\Forms\FormSpamService;
use App\Service\Mcp\Observability\McpAuditActorScope;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Runtime\McpOperationInstallation;
use App\Service\OpenAi\GptCompleter;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Client\Request;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Mail\Transport\ArrayTransport;
use Illuminate\Queue\Events\JobExceptionOccurred;
use Illuminate\Queue\Events\JobFailed;
use Illuminate\Queue\Events\JobProcessed;
use Illuminate\Queue\Events\JobProcessing;
use Illuminate\Queue\Events\JobQueued;
use Illuminate\Queue\Events\JobReleasedAfterException;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Route;
use Symfony\Component\Mailer\Envelope;
use Symfony\Component\Mailer\Exception\TransportException;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mime\RawMessage;
use Tests\Helpers\NativeEntitlementInstallation;

require dirname(__DIR__, 2).'/vendor/autoload.php';

$app = null;
try {
    if (($argv[1] ?? null) === 'probe') {
        $overrides = [
            'mcp.formy.operations.modules' => ['form_lifecycle'],
            ...match ($argv[2] ?? '') {
                'qualified' => [],
                'native-off' => ['native-entitlements.authority_generation' => 0],
                'module-off' => [
                    'mcp.formy.operations.modules' => [],
                    'mcp.formy.operations.admission_enabled' => false,
                ],
                'public-off' => ['mcp.formy.enabled' => false],
                default => throw new RuntimeException('Unknown bounded lifecycle installation probe.'),
            },
        ];
        $app = NativeEntitlementInstallation::boot(overrides: $overrides, installed: true);
        $capability = app(NativeEntitlementCapabilities::class);
        DB::enableQueryLog();
        DB::flushQueryLog();
        $profiles = [];
        foreach (EntitlementProfile::cases() as $profile) {
            $profiles[$profile->value] = $capability->supports($profile);
        }
        $ready = $app->bound(McpOperationInstallation::class)
            ? array_map(static fn ($binding) => $binding->operation->id, app(McpOperationInstallation::class)->registry->ready())
            : [];
        $queries = DB::getQueryLog();
        DB::disableQueryLog();
        echo json_encode([
            'profiles' => $profiles, 'ready' => $ready, 'readiness_queries' => $queries,
            'resource' => Route::has('mcp.resource'),
            'admission' => config('mcp.formy.operations.admission_enabled'),
            'modules' => config('mcp.formy.operations.modules'),
            'artifacts' => config('mcp.formy.artifacts.enabled'),
        ], JSON_THROW_ON_ERROR)."\n";

        return;
    }
    $input = json_decode(trim(fgets(STDIN)), true, 64, JSON_THROW_ON_ERROR);
    if (! preg_match('/\Anative-lifecycle-callback-[a-f0-9]{20}\z/', $input['queue'])
        || ! is_int($input['limit']) || $input['limit'] < 1 || $input['limit'] > 100
        || ! in_array($input['verdict'], ['allow', 'review'], true)) {
        throw new RuntimeException('Invalid bounded lifecycle worker input.');
    }
    $app = NativeEntitlementInstallation::boot(overrides: $input['overrides'], installed: true);
    if (! app()->environment('local') || ! config('spam.enabled')
        || config('queue.connections.database.retry_after') !== 360
        || config('queue.connections.database.queue') !== $input['queue']) {
        throw new RuntimeException('The lifecycle worker must use its real non-test native configuration.');
    }
    config(['logging.default' => 'single']);
    $state = static fn (): array => [
        'transaction_level' => DB::transactionLevel(),
        'scope_closed' => app(NativeEntitlementRoots::class)->current() === null,
        'actor_scope_closed' => McpAuditActorScope::current() === null,
        'authenticated' => request()->bearerToken() !== null || auth('api')->user() !== null,
        'private' => McpPrivateExecution::currentEvent() !== null,
    ];
    $events = $queued = $analysis = $mailEvents = [];
    foreach ([JobProcessing::class, JobProcessed::class, JobFailed::class, JobExceptionOccurred::class, JobReleasedAfterException::class] as $class) {
        Event::listen($class, static function ($event) use (&$events, $state): void {
            $events[] = [
                'event' => class_basename($event), 'id' => (int) $event->job->getJobId(),
                'job' => $event->job->resolveName(), ...$state(),
            ];
        });
    }
    Event::listen(JobQueued::class, static function (JobQueued $event) use (&$queued, $state): void {
        $queued[] = ['id' => (int) $event->id, 'payload' => $event->payload(), ...$state()];
    });
    Event::listen(MessageSending::class, static function () use (&$mailEvents, $state): void {
        $mailEvents[] = $state();
    });

    $unexpectedHttp = $paddle = [];
    Http::swap(new Factory());
    Http::preventStrayRequests();
    Http::fake(static function (Request $request) use ($input, &$unexpectedHttp, &$paddle) {
        foreach ($input['price_ids'] as $price) {
            if ($request->method() === 'GET' && in_array($request->url(), [
                'https://api.paddle.com/prices/'.$price, 'https://sandbox-api.paddle.com/prices/'.$price,
            ], true)) {
                $paddle[] = ['method' => 'GET', 'price_id' => $price];

                return Http::response(['data' => ['billing_cycle' => ['interval' => 'month']]], 200);
            }
        }
        $unexpectedHttp[] = ['method' => $request->method(), 'url' => $request->url()];
        throw new RuntimeException('Unexpected external lifecycle HTTP request.');
    });

    // Simulated external provider transport only; prompt construction, analyzer and alert writers are real.
    $response = new Response(200, ['Content-Type' => 'application/json'], json_encode([
        'id' => 'simulated-lifecycle-completion', 'object' => 'chat.completion', 'created' => 1, 'model' => 'gpt-5.4-nano',
        'choices' => [[
            'index' => 0, 'finish_reason' => 'stop',
            'message' => ['role' => 'assistant', 'content' => json_encode([
                'is_spam' => false, 'needs_admin_review' => $input['verdict'] === 'review',
                'reason' => 'SIMULATED_LIFECYCLE_PROVIDER_FINDING',
            ], JSON_THROW_ON_ERROR)],
        ]],
        'usage' => ['prompt_tokens' => 12, 'completion_tokens' => 8, 'total_tokens' => 20],
    ], JSON_THROW_ON_ERROR));
    $wire = [];
    $handler = HandlerStack::create(new MockHandler(array_fill(0, $input['limit'], $response)));
    $handler->push(Middleware::history($wire));
    $completer = new class ($handler) extends GptCompleter {
        public function __construct(private HandlerStack $handler)
        {
            parent::__construct('gpt-5.4-nano', 'synthetic-noncredential');
        }

        protected function createHttpHandler(): HandlerStack
        {
            return $this->handler;
        }
    };
    $observe = static function (Form $form) use (&$analysis, $state): void {
        $analysis[] = ['form_id' => $form->id, 'visibility' => $form->visibility, ...$state()];
    };
    $app->bind(FormSpamService::class, static function () use ($completer, $observe) {
        return new class (app(AdminAlertService::class), app(FormSpamContentAnalyzer::class), $completer, $observe) extends FormSpamService {
            public function __construct($alerts, $analyzer, private GptCompleter $completer, private Closure $observe)
            {
                parent::__construct($alerts, $analyzer);
            }

            protected function analyze(Form $form): array
            {
                ($this->observe)($form);

                return (new CheckSpamFormPrompt($form))->setGptCompleter($this->completer)->execute();
            }
        };
    });
    $manager = app(AdminAlertMailManager::class);
    $app->instance(AdminAlertMailManager::class, $manager);
    if ($input['fail_mail']) {
        // Simulate ambiguity after the real array mail transport captures the actual native mail.
        $manager->extend('array', static fn () => new class () extends ArrayTransport {
            public function send(RawMessage $message, ?Envelope $envelope = null): ?SentMessage
            {
                parent::send($message, $envelope);
                throw new TransportException('LIFECYCLE_PRIVATE_MAIL_FAILURE');
            }
        });
    }

    $before = $state();
    $exit = Artisan::call('queue:work', [
        'connection' => 'database', '--queue' => $input['queue'], '--stop-when-empty' => true,
        '--max-jobs' => $input['limit'], '--max-time' => 40, '--sleep' => 0, '--force' => true,
        '--memory' => 512, '--json' => true,
    ]);
    $diagnostics = [];
    foreach (['single', 'exceptions', 'slack_alerts'] as $channel) {
        foreach (Log::channel($channel)->getLogger()->getHandlers() as $sink) {
            foreach ($sink->getRecords() as $record) {
                $diagnostics[] = $record->toArray();
            }
        }
    }
    $transport = $manager->mailer()->getSymfonyTransport();
    if (! $transport instanceof ArrayTransport) {
        throw new RuntimeException('Lifecycle qualification requires the explicitly simulated array mail transport.');
    }
    echo json_encode([
        'exit_code' => $exit, 'process_id' => getmypid(), 'backend_id' => DB::scalar('SELECT pg_backend_pid()'),
        'environment' => app()->environment(), 'events_class' => Event::getFacadeRoot()::class,
        'queue_class' => Queue::connection()::class,
        'capability' => app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::FormDefinition),
        'before' => $before, 'after' => $state(), 'events' => $events, 'queued' => $queued,
        'analysis' => $analysis, 'mail_events' => $mailEvents,
        'provider' => array_map(static fn ($call) => [
            'method' => $call['request']->getMethod(), 'uri' => (string) $call['request']->getUri(),
            'body' => (string) $call['request']->getBody(),
            'timeout' => $call['options']['timeout'], 'connect_timeout' => $call['options']['connect_timeout'],
        ], $wire),
        'mail' => $transport->messages()->map(static fn ($message) => [
            'to' => array_map(static fn ($address) => $address->getAddress(), $message->getOriginalMessage()->getTo()),
            'html' => $message->getOriginalMessage()->getHtmlBody(),
        ])->all(),
        'simulated_paddle' => $paddle, 'unexpected_http' => $unexpectedHttp,
        'diagnostics' => $diagnostics, 'console' => Artisan::output(),
    ], JSON_THROW_ON_ERROR)."\n";
} catch (Throwable $exception) {
    fwrite(STDERR, $exception::class.': '.$exception->getMessage()."\n");
    exit(1);
} finally {
    if ($app !== null) {
        DB::disconnect();
        $app->flush();
    }
}
