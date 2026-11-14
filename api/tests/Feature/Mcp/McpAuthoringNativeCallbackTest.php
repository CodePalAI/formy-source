<?php

use App\Exceptions\Handler;
use App\Jobs\Admin\SendAdminAlert;
use App\Jobs\Forms\CheckFormSafety;
use App\Logging\RedactMcpLogs;
use App\Models\AdminAlert;
use App\Models\AdminAlertDelivery;
use App\Models\AdminAuditLog;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailSuppression;
use App\Models\Forms\Form;
use App\Models\Forms\FormVersion;
use App\Models\Mcp\McpOperation;
use App\Service\Admin\AdminAlertMailManager;
use App\Service\Admin\AdminAlertNotification;
use App\Service\Admin\AdminAlertService;
use App\Service\Admin\NativeAlertConfigurationException;
use App\Service\AI\Prompts\Form\CheckSpamFormPrompt;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormSpamContentAnalyzer;
use App\Service\Forms\FormSpamService;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthorityPhases;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpPrivateExecutionFailure;
use App\Service\Mcp\Observability\McpPrivateQueueDispatch;
use App\Service\Observability\SentryUrlScrubber;
use App\Service\OpenAi\GptCompleter;
use Carbon\Carbon;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response;
use Illuminate\Contracts\Debug\ExceptionHandler;
use Illuminate\Http\Request;
use Illuminate\Mail\Transport\ArrayTransport;
use Illuminate\Queue\Events\JobFailed;
use Illuminate\Queue\Events\JobQueueing;
use Illuminate\Queue\Events\WorkerStopping;
use Illuminate\Queue\Queue as FrameworkQueue;
use Illuminate\Queue\WorkerOptions;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Context;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Monolog\Handler\TestHandler;
use Sentry\ClientBuilder;
use Sentry\Event as SentryEvent;
use Sentry\Laravel\Features\QueueIntegration;
use Sentry\Options;
use Sentry\SentrySdk;
use Sentry\State\Hub;
use Sentry\State\Scope;
use Sentry\Tracing\PropagationContext;
use Sentry\Transport\Result;
use Sentry\Transport\ResultStatus;
use Sentry\Transport\TransportInterface;
use Symfony\Component\Mailer\Envelope;
use Symfony\Component\Mailer\Exception\TransportException;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mailer\Transport\Smtp\EsmtpTransport;
use Symfony\Component\Mime\RawMessage;
use Tests\Helpers\McpAuthoring;
use Tests\Helpers\McpOrdinaryQueueTestJob;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    DB::statement('PRAGMA foreign_keys = ON');
    $this->realQueue = Queue::getFacadeRoot();
    $this->realMail = Mail::getFacadeRoot();
    McpAuthoring::configure();
    config([
        'queue.default' => 'database', 'queue.connections.database.connection' => 'sqlite',
        'queue.failed.database' => 'sqlite', 'spam.enabled' => true, 'spam.random_check_percentage' => 100,
        'services.openai.api_key' => 'synthetic-noncredential',
    ]);
    $this->originalHub = SentrySdk::getCurrentHub();
    $this->originalTraceSetting = ini_get('zend.exception_ignore_args');
    $this->eventsSent = new ArrayObject();
    $transport = new class ($this->eventsSent) implements TransportInterface {
        public function __construct(private ArrayObject $events)
        {
        }

        public function send(SentryEvent $event): Result
        {
            $this->events[] = $event;

            return new Result(ResultStatus::success());
        }

        public function close(?int $timeout = null): Result
        {
            return new Result(ResultStatus::success());
        }
    };
    $client = (new ClientBuilder(new Options([
        'dsn' => 'https://public@example.test/1', 'default_integrations' => false,
        'traces_sample_rate' => 1.0, 'send_default_pii' => true,
        'before_send' => [SentryUrlScrubber::class, 'scrubEvent'],
        'before_send_transaction' => [SentryUrlScrubber::class, 'scrubTransaction'],
        'before_breadcrumb' => [SentryUrlScrubber::class, 'scrubBreadcrumb'],
    ])))->setTransport($transport)->getClient();
    SentrySdk::setCurrentHub(new Hub($client));
    (new QueueIntegration(app()))->onBoot(app('events'));
    foreach (['mcp_queue_privacy', 'exceptions', 'slack_alerts', 'single'] as $channel) {
        config(["logging.channels.{$channel}" => [
            'driver' => 'monolog', 'handler' => TestHandler::class, 'tap' => [RedactMcpLogs::class],
        ]]);
        Log::forgetChannel($channel);
    }
    config(['logging.default' => 'single']);
    app()->instance('request', Request::create('/ordinary'));
    expect(app(ExceptionHandler::class))->toBeInstanceOf(Handler::class);
});

afterEach(function () {
    SentrySdk::setCurrentHub($this->originalHub);
    ini_set('zend.exception_ignore_args', $this->originalTraceSetting);
    Context::flush();
    Log::withoutContext();
    Log::flushSharedContext();
    FrameworkQueue::createPayloadUsing(null);
});

function mcpSafetyResponse(string $verdict = '{"is_spam":false,"needs_admin_review":false,"reason":"Synthetic test"}'): Response
{
    return new Response(200, ['Content-Type' => 'application/json'], json_encode([
        'id' => 'synthetic-completion', 'object' => 'chat.completion', 'created' => 1, 'model' => 'gpt-5.4-nano',
        'choices' => [[
            'index' => 0, 'message' => ['role' => 'assistant', 'content' => $verdict],
            'finish_reason' => 'stop',
        ]],
        'usage' => ['prompt_tokens' => 12, 'completion_tokens' => 8, 'total_tokens' => 20],
    ], JSON_THROW_ON_ERROR));
}

function mcpSafetyTransport(array &$history, array $responses): GptCompleter
{
    $handler = HandlerStack::create(new MockHandler($responses));
    $handler->push(Middleware::history($history));

    return new class ($handler) extends GptCompleter {
        public function __construct(private HandlerStack $handler)
        {
            parent::__construct('gpt-5.4-nano', 'synthetic-noncredential');
        }

        protected function createHttpHandler(): HandlerStack
        {
            return $this->handler;
        }
    };
}

function mcpSafetyService(GptCompleter $completer, array &$observed): void
{
    app()->bind(FormSpamService::class, function () use ($completer, &$observed) {
        $observed['resolved_privately'] = McpPrivateExecution::currentEvent() !== null;

        return new class (app(AdminAlertService::class), app(FormSpamContentAnalyzer::class), $completer) extends FormSpamService {
            public function __construct($alerts, $analyzer, private GptCompleter $completer)
            {
                parent::__construct($alerts, $analyzer);
            }

            protected function analyze(Form $form): array
            {
                return (new CheckSpamFormPrompt($form))->setGptCompleter($this->completer)->execute();
            }
        };
    });
}

it('privately processes real committed native saves using current form data and the actual provider wire', function (string $environment) {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    app()->instance('env', $environment);
    Context::add('native_context', 'native-private-sentinel');
    Context::addHidden('native_hidden', 'native-private-sentinel');
    SentrySdk::getCurrentHub()->configureScope(fn (Scope $scope) => $scope->setPropagationContext(PropagationContext::fromHeaders(
        str_repeat('a', 32).'-'.str_repeat('b', 16).'-1',
        'sentry-transaction=native-private-sentinel',
    )));
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Phone number first revision']],
    ]]);
    $started = app(McpAuthorityPhases::class)->run(
        $fixture['context'],
        'forms.fields.draft',
        get_object_vars($arguments),
        McpAuthorityPhase::Admission,
        function () use ($fixture, $arguments) {
            $started = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
            expect(DB::table('jobs')->count())->toBe(0);

            return $started;
        },
    );
    $job = DB::table('jobs')->first();
    $payload = json_decode($job->payload, true, 32, JSON_THROW_ON_ERROR);
    expect(DB::table('jobs')->count())->toBe(1)
        ->and($payload['displayName'])->toBe(CheckFormSafety::class)
        ->and($payload['maxTries'])->toBe(1)->and($payload['timeout'])->toBe(300)
        ->and($payload['failOnTimeout'])->toBeTrue()
        ->and($payload['data']['command'])->toBe(serialize(new CheckFormSafety($fixture['form']->id)))
        ->and($job->payload)->not->toContain($fixture['tokens']['access_token'], 'Phone number first revision', 'native-private-sentinel')
        ->and($started->receipt->state)->toBe('succeeded')
        ->and(Context::all())->toBe(['native_context' => 'native-private-sentinel']);

    $form = $fixture['form']->fresh();
    $definitions = app(FormDefinitionOperations::class);
    $data = $definitions->editableData($form);
    $data['properties'][0]['name'] = 'Phone number later revision';
    $definitions->replace($fixture['user'], $form, $form->definition_revision, $data);
    expect(DB::table('jobs')->count())->toBe(2);
    app(McpRevocationService::class)->connection($fixture['context']->identifiers()['connection_id']);
    $history = $seen = [];
    mcpSafetyService(mcpSafetyTransport($history, [mcpSafetyResponse()]), $seen);
    app('queue.worker')->runNextJob('database', 'default', new WorkerOptions(sleep: 0, maxTries: 1, force: true));
    expect($seen['resolved_privately'])->toBeTrue()->and($history)->toHaveCount(1)
        ->and(DB::table('jobs')->count())->toBe(1)->and(DB::table('failed_jobs')->count())->toBe(0)
        ->and(McpPrivateExecution::currentEvent())->toBeNull();
    $body = json_decode((string) $history[0]['request']->getBody(), true, 32, JSON_THROW_ON_ERROR);
    expect($body['model'])->toBe('gpt-5.4-nano')
        ->and($body['messages'][0]['content'])->toContain('Authoring example', 'Total forms created:', 'Phone number later revision')
        ->not->toContain('Phone number first revision')
        ->and($history[0]['options']['timeout'])->toBe(90)
        ->and($history[0]['options']['connect_timeout'])->toBe(10);
    expect($body['max_completion_tokens'] ?? $body['max_tokens'])->toBe(500);
    foreach (Log::channel('single')->getLogger()->getHandlers()[0]->getRecords() as $record) {
        expect(json_encode($record->toArray(), JSON_THROW_ON_ERROR))->not->toContain('Phone number', 'native-private-sentinel');
    }
    expect($this->eventsSent)->toHaveCount(0);
})->with(['local', 'production']);

it('does not enqueue native safety work for rolled back or no-op definitions', function (bool $rollback) {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    app()->instance('env', 'production');
    $before = $fixture['form']->fresh()->getAttributes();
    $history = FormVersion::count();
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => $rollback ? 'Rolled back' : 'Name']],
    ]]);
    try {
        app(McpAuthorityPhases::class)->run(
            $fixture['context'],
            'forms.fields.draft',
            get_object_vars($arguments),
            McpAuthorityPhase::Admission,
            function () use ($fixture, $arguments, $rollback) {
                McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
                expect(DB::table('jobs')->count())->toBe(0);
                if ($rollback) {
                    throw new RuntimeException('Synthetic native rollback.');
                }
            },
        );
    } catch (RuntimeException $exception) {
        expect($rollback)->toBeTrue()->and($exception->getMessage())->toBe('Synthetic native rollback.');
    }
    expect(DB::table('jobs')->count())->toBe(0)
        ->and($fixture['form']->fresh()->getAttributes())->toBe($before)
        ->and(FormVersion::count())->toBe($history)
        ->and(McpOperation::count())->toBe($rollback ? 0 : 1);
})->with([false, true]);

it('reports enqueue failure after commit without rolling back or repeating a saved authoring operation', function () {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    app()->instance('env', 'production');
    Event::listen(JobQueueing::class, function (JobQueueing $event): void {
        if ($event->job instanceof CheckFormSafety) {
            throw new RuntimeException('native-private-sentinel');
        }
    });
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Committed despite queue failure']],
    ]]);
    $history = FormVersion::count();
    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow(McpPrivateExecutionFailure::class);
    expect($fixture['form']->fresh()->properties[0]['name'])->toBe('Committed despite queue failure')
        ->and(FormVersion::count())->toBe($history + 1)
        ->and(McpOperation::sole()->state)->toBe('succeeded')
        ->and(DB::table('jobs')->count())->toBe(0);
    $replayed = McpAuthoring::start($fixture, 'forms.fields.draft', $arguments);
    expect(McpAuthoring::result($fixture, $replayed)->data->revision)->toBe($arguments->expected_revision + 1)
        ->and(FormVersion::count())->toBe($history + 1);
});

it('rejects unsafe selected queue visibility before changing a native definition', function ($retryAfter, string $driver) {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    config(['queue.connections.database.retry_after' => $retryAfter, 'queue.connections.database.driver' => $driver]);
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Must roll back']],
    ]]);
    expect(fn () => McpAuthoring::start($fixture, 'forms.fields.draft', $arguments))->toThrow(McpPrivateExecutionFailure::class);
    expect($fixture['form']->fresh()->properties[0]['name'])->toBe('Name')
        ->and(McpOperation::count())->toBe(0)->and(DB::table('jobs')->count())->toBe(0);
})->with([[300, 'database'], [299, 'database'], ['360', 'database'], [INF, 'database'], [360, 'sqs']]);

it('guards native sync dependency resolution and the real failed-job storage before provider attempts', function (string $driver) {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    config(['queue.default' => $driver]);
    app()->instance('env', 'production');
    ini_set('zend.exception_ignore_args', '0');
    $resolved = false;
    app()->bind(FormSpamService::class, function () use (&$resolved): never {
        $resolved = McpPrivateExecution::currentEvent() !== null;
        throw new RuntimeException('native-private-sentinel');
    });
    if ($driver === 'sync') {
        expect(fn () => app(McpPrivateQueueDispatch::class)->dispatchFormSafety($fixture['form']->id))
            ->toThrow(McpPrivateExecutionFailure::class);
    } else {
        app(McpPrivateQueueDispatch::class)->dispatchFormSafety($fixture['form']->id);
        Artisan::call('queue:work', ['connection' => 'database', '--once' => true, '--sleep' => 0, '--tries' => 1, '--quiet' => true]);
        $failed = DB::table('failed_jobs')->first();
        expect($failed)->not->toBeNull()->and($failed->exception)->toContain('MCP execution failed.')
            ->not->toContain('native-private-sentinel', 'Application Object')
            ->and($failed->payload)->not->toContain('native-private-sentinel');
        Bus::dispatch(new McpOrdinaryQueueTestJob(observe: true));
        app('queue.worker')->runNextJob('database', 'ordinary-test', new WorkerOptions(sleep: 0, maxTries: 1, force: true));
        $record = Log::channel('mcp_queue_privacy')->getLogger()->getHandlers()[0]->getRecords()[0];
        expect($record->message)->toBe('Ordinary queue body.');
    }
    expect($resolved)->toBeTrue()->and(McpPrivateExecution::currentEvent())->toBeNull()
        ->and(Artisan::output())->not->toContain('native-private-sentinel');
})->with(['sync', 'database']);

it('validates a native payload before injected middleware can execute or unsafe failure storage can run', function () {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    app()->instance('env', 'production');
    Artisan::call('queue:work', ['connection' => 'database', '--once' => true, '--sleep' => 0, '--quiet' => true]);
    app(McpPrivateQueueDispatch::class)->dispatchFormSafety($fixture['form']->id);
    $row = DB::table('jobs')->first();
    $payload = json_decode($row->payload, true, 32, JSON_THROW_ON_ERROR);
    $job = new CheckFormSafety($fixture['form']->id);
    $job->middleware = ['native-private-sentinel'];
    $payload['data']['command'] = serialize($job);
    DB::table('jobs')->where('id', $row->id)->update(['payload' => json_encode($payload, JSON_THROW_ON_ERROR)]);
    $executed = false;
    app()->bind('native-private-sentinel', function () use (&$executed): never {
        $executed = true;
        throw new RuntimeException('native-private-sentinel');
    });
    $laterFailure = false;
    Event::listen(JobFailed::class, function () use (&$laterFailure): void {
        $laterFailure = true;
    });
    app('queue.worker')->runNextJob('database', 'default', new WorkerOptions(sleep: 0, maxTries: 1, force: true));
    expect($executed)->toBeFalse()->and($laterFailure)->toBeFalse()
        ->and(DB::table('failed_jobs')->count())->toBe(0)->and(DB::table('jobs')->count())->toBe(0);
});

it('uses the real worker alarm failure path while a synthetic provider request is in flight', function (string $kind) {
    expect(extension_loaded('pcntl'))->toBeTrue()->and(extension_loaded('posix'))->toBeTrue();
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    app()->instance('env', 'production');
    ini_set('zend.exception_ignore_args', '0');
    $history = $seen = [];
    $attempted = false;
    $interrupt = function () use (&$attempted, &$seen): never {
        $attempted = true;
        $seen['resolved_privately'] = McpPrivateExecution::currentEvent() !== null;
        posix_kill(posix_getpid(), SIGALRM);
        throw new RuntimeException('The native worker alarm did not stop execution.');
    };
    if ($kind === 'spam') {
        mcpSafetyService(mcpSafetyTransport($history, [$interrupt]), $seen);
        app(McpPrivateQueueDispatch::class)->dispatchFormSafety($fixture['form']->id);
    } else {
        config(['mail.default' => 'array', 'formy.moderation.recipient' => 'ops@example.test']);
        $manager = new AdminAlertMailManager(app());
        $manager->extend('array', fn () => new class ($interrupt) extends ArrayTransport {
            public function __construct(private Closure $interrupt)
            {
                parent::__construct();
            }

            public function send(RawMessage $message, ?Envelope $envelope = null): ?SentMessage
            {
                parent::send($message, $envelope);
                ($this->interrupt)();
            }
        });
        app()->instance(AdminAlertMailManager::class, $manager);
        mcpSafetyAlert($fixture);
    }
    [$reader, $writer] = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP);
    $pid = pcntl_fork();
    expect($pid)->toBeGreaterThanOrEqual(0);
    if ($pid === 0) {
        fclose($reader);
        Event::listen(WorkerStopping::class, function (WorkerStopping $event) use ($writer, &$attempted, &$seen): void {
            $failed = DB::table('failed_jobs')->first();
            $delivery = AdminAlertDelivery::first();
            if ($delivery !== null) {
                Carbon::setTestNow(now()->addMinutes(3));
                app(AdminAlertNotification::class)->maintain(100);
                app(AdminAlertNotification::class)->send($delivery->id);
            }
            fwrite($writer, json_encode([
                'attempted' => $attempted, 'private' => $seen['resolved_privately'] ?? false,
                'failed' => $failed, 'jobs' => DB::table('jobs')->count(), 'status' => $event->status,
                'delivery_state' => $delivery?->fresh()->state,
            ], JSON_THROW_ON_ERROR)."\n");
            fclose($writer);
        });
        Artisan::call('queue:work', [
            'connection' => 'database', '--stop-when-empty' => true, '--sleep' => 0,
            '--max-jobs' => 1, '--max-time' => 5, '--tries' => 1, '--quiet' => true,
        ]);
        exit(90);
    }
    fclose($writer);
    stream_set_timeout($reader, 15);
    $line = fgets($reader);
    fclose($reader);
    if ($line === false) {
        posix_kill($pid, SIGTERM);
    }
    pcntl_waitpid($pid, $status);
    expect($line)->not->toBeFalse();
    $result = json_decode($line, true, 32, JSON_THROW_ON_ERROR);
    expect(pcntl_wifsignaled($status))->toBeTrue()->and(pcntl_wtermsig($status))->toBe(SIGKILL)
        ->and($result['status'])->toBe(1)
        ->and($result['attempted'])->toBeTrue()->and($result['private'])->toBeTrue()
        ->and($result['jobs'])->toBe(0)
        ->and($result['failed']['exception'])->toContain('MCP execution failed.')
        ->not->toContain('Phone', 'native-private-sentinel', 'GptCompleter Object', 'HandlerStack Object')
        ->and(json_decode($result['failed']['payload'], true, 32, JSON_THROW_ON_ERROR)['timeout'])->toBe($kind === 'spam' ? 300 : 60)
        ->and($result['delivery_state'])->toBe($kind === 'spam' ? null : 'uncertain');
})->with(['spam', 'operator-mail']);

function mcpSafetyNativeQueue(): void
{
    Queue::swap(test()->realQueue);
    app()->instance('request', Request::create('/ordinary'));
}

function mcpSafetyAlert(array $fixture): AdminAlert
{
    return app(AdminAlertService::class)->raise(
        AdminAlert::TYPE_SPAM_FORM,
        'native-private-sentinel',
        $fixture['user'],
        'native-private-sentinel',
        AdminAlert::SEVERITY_CRITICAL,
        $fixture['form'],
    );
}

it('privately keeps native abuse alerts and current-operator email policy without another unprotected mail job', function () {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    Mail::swap($this->realMail);
    config(['mail.default' => 'array', 'formy.moderation.recipient' => 'old-operator@example.test']);
    app()->instance('env', 'production');
    $manager = new AdminAlertMailManager(app());
    app()->instance(AdminAlertMailManager::class, $manager);
    $history = $seen = [];
    mcpSafetyService(mcpSafetyTransport($history, [
        mcpSafetyResponse('{"is_spam":true,"needs_admin_review":true,"reason":"native-private-sentinel"}'),
    ]), $seen);
    Context::addHidden('private', 'native-private-sentinel');
    app(McpPrivateQueueDispatch::class)->dispatchFormSafety($fixture['form']->id);
    app('queue.worker')->runNextJob('database', 'default', new WorkerOptions(sleep: 0, maxTries: 1, force: true));
    $alert = AdminAlert::sole();
    $delivery = AdminAlertDelivery::sole();
    $queued = DB::table('jobs')->sole();
    expect($alert->severity)->toBe(AdminAlert::SEVERITY_CRITICAL)
        ->and($fixture['user']->fresh()->is_blocked)->toBeFalse()
        ->and($queued->payload)->not->toContain('native-private-sentinel', 'old-operator@example.test')
        ->and(json_decode($queued->payload, true, 32, JSON_THROW_ON_ERROR)['data']['command'])
        ->toBe(serialize(new SendAdminAlert($delivery->id)))
        ->and($delivery->state)->toBe('pending');
    config(['formy.moderation.recipient' => 'current-operator@example.test']);
    app('queue.worker')->runNextJob('database', 'default', new WorkerOptions(sleep: 0, maxTries: 1, force: true));
    $messages = $manager->mailer()->getSymfonyTransport()->messages();
    expect($messages)->toHaveCount(1)
        ->and($messages[0]->getOriginalMessage()->getTo()[0]->getAddress())->toBe('current-operator@example.test')
        ->and($messages[0]->getOriginalMessage()->getHtmlBody())->toContain('native-private-sentinel')
        ->and($delivery->fresh()->state)->toBe('accepted')
        ->and($delivery->fresh()->attempted_at)->not->toBeNull()
        ->and(DB::table('jobs')->count())->toBe(0)
        ->and(EmailMessage::sole()->category)->toBe(EmailMessage::CATEGORY_OPERATIONAL);
    app(McpPrivateQueueDispatch::class)->dispatchAdminAlert($delivery->id);
    app('queue.worker')->runNextJob('database', 'default', new WorkerOptions(sleep: 0, maxTries: 1, force: true));
    expect($manager->mailer()->getSymfonyTransport()->messages())->toHaveCount(1);
    Mail::raw('Ordinary unchanged mail.', fn ($message) => $message->to('ordinary@example.test')->subject('Ordinary'));
    expect(Mail::mailer()->getSymfonyTransport()->messages())->toHaveCount(1)
        ->and(McpPrivateExecution::currentEvent())->toBeNull();
});

it('atomically rolls back native alert and notification intent together and deduplicates real escalation intents', function () {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    config(['mail.default' => 'array', 'formy.moderation.recipient' => 'ops@example.test']);
    DB::beginTransaction();
    mcpSafetyAlert($fixture);
    expect(AdminAlertDelivery::count())->toBe(1)->and(DB::table('jobs')->count())->toBe(0);
    DB::rollBack();
    expect(AdminAlertDelivery::count())->toBe(0)->and(AdminAlert::count())->toBe(0)
        ->and(DB::table('jobs')->count())->toBe(0);
    foreach ([AdminAlert::SEVERITY_WARNING, AdminAlert::SEVERITY_WARNING, AdminAlert::SEVERITY_CRITICAL, AdminAlert::SEVERITY_CRITICAL] as $severity) {
        app(AdminAlertService::class)->raise(
            AdminAlert::TYPE_SPAM_FORM,
            'Synthetic alert',
            $fixture['user'],
            'Synthetic reason',
            $severity,
            $fixture['form'],
        );
    }
    expect(AdminAlert::count())->toBe(1)->and(AdminAlertDelivery::count())->toBe(2)
        ->and(DB::table('jobs')->count())->toBe(2);
});

it('keeps ambiguous native mail acceptance from becoming a stock queue retry', function () {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    config(['mail.default' => 'array', 'formy.moderation.recipient' => 'ops@example.test']);
    $manager = new AdminAlertMailManager(app());
    $sink = new class () extends ArrayTransport {
        public function send(RawMessage $message, ?Envelope $envelope = null): ?SentMessage
        {
            parent::send($message, $envelope);
            throw new TransportException('native-private-sentinel');
        }
    };
    $manager->extend('array', fn () => $sink);
    app()->instance(AdminAlertMailManager::class, $manager);
    mcpSafetyAlert($fixture);
    Artisan::call('queue:work', ['connection' => 'database', '--once' => true, '--sleep' => 0, '--tries' => 1, '--quiet' => true]);
    $failed = DB::table('failed_jobs')->sole();
    expect(AdminAlertDelivery::sole()->state)->toBe('uncertain')
        ->and(AdminAlertDelivery::sole()->failure_code)->toBe('transport_unknown')
        ->and($failed->exception)->toContain('MCP execution failed.')->not->toContain('native-private-sentinel')
        ->and($failed->payload)->not->toContain('ops@example.test', 'native-private-sentinel')
        ->and($sink->messages())->toHaveCount(1);
    Artisan::call('queue:retry', ['id' => [$failed->uuid]]);
    Artisan::call('queue:work', ['connection' => 'database', '--once' => true, '--sleep' => 0, '--tries' => 1, '--quiet' => true]);
    expect($sink->messages())->toHaveCount(1)
        ->and(AdminAlertDelivery::sole()->state)->toBe('uncertain');
});

it('distinguishes a pre-attempt native configuration failure from a canonical mail refusal', function (string $failure) {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    config(['mail.default' => 'array', 'formy.moderation.recipient' => $failure === 'configuration' ? '' : 'ops@example.test', 'opnform.admin_emails' => []]);
    $manager = new AdminAlertMailManager(app());
    app()->instance(AdminAlertMailManager::class, $manager);
    if ($failure === 'suppressed') {
        EmailSuppression::create([
            'email' => 'ops@example.test', 'scope' => 'all', 'reason' => 'hard_bounce', 'source' => 'manual',
        ]);
    }
    mcpSafetyAlert($fixture);
    Artisan::call('queue:work', ['connection' => 'database', '--once' => true, '--sleep' => 0, '--tries' => 1, '--quiet' => true]);
    $delivery = AdminAlertDelivery::sole();
    expect($delivery->state)->toBe($failure === 'configuration' ? 'pending' : 'failed')
        ->and($delivery->failure_code)->toBe($failure === 'configuration' ? 'before_attempt' : 'send_refused')
        ->and($manager->mailer()->getSymfonyTransport()->messages())->toHaveCount(0);
    if ($failure === 'configuration') {
        expect($delivery->attempted_at)->toBeNull();
        config(['formy.moderation.recipient' => 'repaired-operator@example.test']);
        $this->travel(61)->seconds();
        Artisan::call('formy:admin-alert-deliveries-maintain');
        Artisan::call('queue:work', ['connection' => 'database', '--once' => true, '--sleep' => 0, '--tries' => 1, '--quiet' => true]);
        expect($delivery->fresh()->state)->toBe('accepted');
    } else {
        expect($delivery->attempted_at)->not->toBeNull()->and(EmailMessage::sole()->status)->toBe('suppressed');
    }
})->with(['configuration', 'suppressed']);

it('retains native anti-replay tombstones through target erasure and bounded abandoned-attempt recovery', function () {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    config(['mail.default' => 'array', 'formy.moderation.recipient' => 'ops@example.test']);
    $alert = mcpSafetyAlert($fixture);
    $delivery = AdminAlertDelivery::sole();
    $delivery->forceFill(['state' => 'sending', 'attempted_at' => now()->subMinutes(3)])->save();
    Artisan::call('formy:admin-alert-deliveries-maintain');
    expect($delivery->fresh()->state)->toBe('uncertain')
        ->and($delivery->fresh()->failure_code)->toBe('abandoned_attempt');
    $alert->delete();
    expect($delivery->fresh()->alert_id)->toBeNull();
    $this->travel(31)->days();
    Artisan::call('formy:admin-alert-deliveries-maintain');
    expect($delivery->fresh()->erased_at)->not->toBeNull()
        ->and($delivery->fresh()->state)->toBe('uncertain');
    app(McpPrivateQueueDispatch::class)->dispatchAdminAlert($delivery->id);
    expect(DB::table('jobs')->count())->toBe(2);
    foreach ([1, 0] as $remaining) {
        expect(Artisan::call('queue:work', ['connection' => 'database', '--once' => true, '--sleep' => 0, '--tries' => 1, '--quiet' => true]))
            ->toBe(0)
            ->and(DB::table('jobs')->count())->toBe($remaining)
            ->and(DB::table('failed_jobs')->count())->toBe(0);
    }
    expect(AdminAlertDelivery::count())->toBe(1)->and(DB::table('jobs')->count())->toBe(0);
    expect(fn () => $delivery->fresh()->delete())->toThrow(LogicException::class);
});

it('attributes a real MCP native form edit to its actual actor with model auditing enabled', function () {
    $fixture = McpAuthoring::fixture();
    config(['audit.enabled' => true]);
    foreach (AdminAuditLog::categories() as $category) {
        config(["audit.categories.$category" => true, "audit.sample_rates.$category" => 1.0]);
    }
    $arguments = McpAuthoring::arguments($fixture, ['changes' => [
        ['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Audited change']],
    ]]);
    McpAuthoring::http($fixture, 'forms.fields.draft', $arguments)->assertOk();
    $audit = AdminAuditLog::where('action', 'form.updated')->where('target_id', $fixture['form']->id)->latest('id')->first();
    expect($audit)->not->toBeNull()->and($audit->actor_id)->toBe($fixture['user']->id)
        ->and($audit->actor_type)->toBe(AdminAuditLog::ACTOR_USER);
});

it('rejects unsupported native delivery configuration before any transport attempt', function (array $configuration) {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    config(['mail.default' => 'array', 'formy.moderation.recipient' => 'ops@example.test', ...$configuration]);
    expect(fn () => app(AdminAlertNotification::class)->assertConfigured())
        ->toThrow(NativeAlertConfigurationException::class);
    mcpSafetyAlert($fixture);
    Artisan::call('queue:work', ['connection' => 'database', '--once' => true, '--sleep' => 0, '--tries' => 1]);
    $delivery = AdminAlertDelivery::sole();
    expect($delivery->state)->toBe('pending')->and($delivery->attempted_at)->toBeNull()
        ->and($delivery->failure_code)->toBe('before_attempt')
        ->and(DB::table('failed_jobs')->sole()->exception)->toContain('MCP execution failed.');
})->with([
    'sendmail' => [['mail.default' => 'sendmail']],
    'failover' => [['mail.default' => 'failover']],
    'missing driver' => [['mail.default' => 'not-configured']],
    'invalid HTTP options' => [['mail.default' => 'ses', 'mail.mailers.ses.http' => 'native-private-sentinel']],
    'invalid client options' => [['mail.default' => 'postmark', 'mail.mailers.postmark' => ['transport' => 'postmark', 'client' => true]]],
    'malformed recipients' => [['formy.moderation.recipient' => 'native-private-sentinel']],
    'non-string recipients' => [['formy.moderation.recipient' => ['ops@example.test']]],
    'no recipients' => [['formy.moderation.recipient' => null, 'opnform.admin_emails' => []]],
    'recipient budget' => [['formy.moderation.recipient' => implode(',', array_fill(0, 51, 'ops@example.test'))]],
]);

it('bounds the real native SMTP stream without changing global mail transport configuration', function () {
    config([
        'mail.default' => 'smtp', 'mail.mailers.smtp.url' => null,
        'mail.mailers.smtp.host' => '127.0.0.1', 'mail.mailers.smtp.port' => 2525,
        'mail.mailers.smtp.timeout' => null,
    ]);
    $manager = new AdminAlertMailManager(app());
    $manager->assertConfigured();
    $transport = $manager->mailer()->getSymfonyTransport();
    expect($transport)->toBeInstanceOf(EsmtpTransport::class)
        ->and($transport->getStream()->getTimeout())->toBe(30.0)
        ->and(config('mail.mailers.smtp.timeout'))->toBeNull();
});

it('enforces the exact native rendered-body byte ceiling before claiming a transport attempt', function (int $extraByte) {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    config(['mail.default' => 'array', 'formy.moderation.recipient' => 'ops@example.test']);
    $manager = new AdminAlertMailManager(app());
    app()->instance(AdminAlertMailManager::class, $manager);
    $alert = mcpSafetyAlert($fixture);
    $alert->forceFill(['reason' => 'x'])->save();
    $render = static fn () => (new \App\Mail\AdminAlertMail($alert))->to('ops@example.test')->renderForNativeDelivery($manager->mailer());
    $overhead = strlen($render()) - 1;
    $alert->forceFill(['reason' => str_repeat('x', 262144 - $overhead + $extraByte)])->save();
    expect(strlen($render()))->toBe(262144 + $extraByte);
    Artisan::call('queue:work', ['connection' => 'database', '--once' => true, '--sleep' => 0, '--tries' => 1]);
    $delivery = AdminAlertDelivery::sole();
    expect($manager->mailer()->getSymfonyTransport()->messages())->toHaveCount($extraByte === 0 ? 1 : 0);
    if ($extraByte === 0) {
        expect($delivery->state)->toBe('accepted')->and($delivery->attempted_at)->not->toBeNull();
    } else {
        expect($delivery->state)->toBe('pending')->and($delivery->attempted_at)->toBeNull()
            ->and($delivery->failure_code)->toBe('before_attempt');
    }
})->with([0, 1]);

it('recovers a committed operator notification after enqueue failure without recreating its intent', function () {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    config(['mail.default' => 'array', 'formy.moderation.recipient' => 'ops@example.test']);
    $manager = new AdminAlertMailManager(app());
    app()->instance(AdminAlertMailManager::class, $manager);
    $reject = true;
    Event::listen(JobQueueing::class, function (JobQueueing $event) use (&$reject): void {
        if ($reject && $event->job instanceof SendAdminAlert) {
            throw new RuntimeException('native-private-sentinel');
        }
    });
    $alert = mcpSafetyAlert($fixture);
    $delivery = AdminAlertDelivery::sole();
    expect($alert)->toBeInstanceOf(AdminAlert::class)
        ->and($delivery->state)->toBe('pending')->and($delivery->dispatches)->toBe(1)
        ->and(DB::table('jobs')->count())->toBe(0);
    $reject = false;
    $this->travel(61)->seconds();
    app(AdminAlertNotification::class)->maintain(100);
    expect(DB::table('jobs')->count())->toBe(1)->and(AdminAlertDelivery::count())->toBe(1);
    app('queue.worker')->runNextJob('database', 'default', new WorkerOptions(sleep: 0, maxTries: 1, force: true));
    expect($delivery->fresh()->state)->toBe('accepted')
        ->and($manager->mailer()->getSymfonyTransport()->messages())->toHaveCount(1);
});

it('never recreates missing delivery references and refuses deleted or expired targets before sending', function (string $condition) {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    config(['mail.default' => 'array', 'formy.moderation.recipient' => 'ops@example.test']);
    $manager = new AdminAlertMailManager(app());
    app()->instance(AdminAlertMailManager::class, $manager);
    if ($condition === 'missing') {
        app(McpPrivateQueueDispatch::class)->dispatchAdminAlert((string) Str::uuid());
    } else {
        $alert = mcpSafetyAlert($fixture);
        if ($condition === 'deleted') {
            $alert->delete();
        } else {
            $this->travel(8)->days();
        }
    }
    Artisan::call('queue:work', ['connection' => 'database', '--once' => true, '--sleep' => 0, '--tries' => 1]);
    expect($manager->mailer()->getSymfonyTransport()->messages())->toHaveCount(0);
    if ($condition === 'missing') {
        expect(AdminAlertDelivery::count())->toBe(0)->and(DB::table('failed_jobs')->count())->toBe(1);
    } else {
        $delivery = AdminAlertDelivery::sole();
        expect($delivery->state)->toBe('failed')->and($delivery->attempted_at)->toBeNull()
            ->and($delivery->failure_code)->toBe('target_unavailable');
    }
})->with(['missing', 'deleted', 'expired']);

it('caps automatic notification recovery and preserves immutable intent binding and deadlines', function () {
    $fixture = McpAuthoring::fixture();
    mcpSafetyNativeQueue();
    config(['mail.default' => 'not-configured', 'formy.moderation.recipient' => 'ops@example.test']);
    $alert = mcpSafetyAlert($fixture);
    $delivery = AdminAlertDelivery::sole();
    $expires = $delivery->expires_at;
    for ($attempt = 1; $attempt <= 3; $attempt++) {
        Artisan::call('queue:work', ['connection' => 'database', '--once' => true, '--sleep' => 0, '--tries' => 1]);
        $this->travel(61)->seconds();
        app(AdminAlertNotification::class)->maintain(100);
    }
    expect($delivery->fresh()->dispatches)->toBe(3)->and($delivery->fresh()->attempted_at)->toBeNull()
        ->and($delivery->fresh()->expires_at->equalTo($expires))->toBeTrue()
        ->and(DB::table('jobs')->count())->toBe(0)->and(DB::table('failed_jobs')->count())->toBe(3);
    $other = $alert->replicate();
    $other->save();
    foreach (['alert_id' => $other->id, 'expires_at' => now()->addDays(20), 'intent_hash' => str_repeat('0', 64)] as $key => $value) {
        expect(fn () => $delivery->fresh()->forceFill([$key => $value])->save())->toThrow(LogicException::class);
    }
    expect(fn () => $delivery->fresh()->delete())->toThrow(LogicException::class);
});
