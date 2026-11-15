<?php

use App\Logging\RedactMcpLogs;
use App\Models\AdminAuditLog;
use App\Models\User;
use App\Service\Audit\AuditLogger;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Observability\SentryUrlScrubber;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Monolog\Handler\TestHandler;
use Sentry\ClientBuilder;
use Sentry\Event;
use Sentry\Options;
use Sentry\SentrySdk;
use Sentry\State\Hub;
use Sentry\Transport\Result;
use Sentry\Transport\ResultStatus;
use Sentry\Transport\TransportInterface;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    config(['audit.enabled' => true]);
    foreach (AdminAuditLog::categories() as $category) {
        config(["audit.categories.$category" => true, "audit.sample_rates.$category" => 1.0]);
    }
});

it('freezes bounded scalar model metadata and appends once only after the outer commit', function () {
    $user = User::factory()->create(['name' => 'Original actor']);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $user = $user->fresh();
    $form = $form->fresh();
    $actorReference = WeakReference::create($user);
    $formReference = WeakReference::create($form);
    $object = (object) ['value' => 'original'];
    DB::beginTransaction();
    DB::beginTransaction();
    AuditLogger::recordAfterCommit('form.commit_snapshot', [
        'actor' => $user, 'target' => $form,
        'meta' => ['object' => $object],
        'url' => 'https://formy.example.test/forms/example?token=synthetic-query-secret',
    ]);
    $user->name = 'Changed only in memory';
    $object->value = 'changed';
    unset($user, $form, $object);
    gc_collect_cycles();
    expect($actorReference->get())->toBeNull()->and($formReference->get())->toBeNull();
    DB::commit();
    expect(AdminAuditLog::where('action', 'form.commit_snapshot')->count())->toBe(0);
    DB::commit();
    $record = AdminAuditLog::where('action', 'form.commit_snapshot')->sole();
    expect($record->actor_name)->toBe('Original actor')
        ->and($record->meta)->toBe(['object' => ['value' => 'original']])
        ->and($record->url)->not->toContain('synthetic-query-secret');
});

it('discards model audits on outer rollback and on rolled-back nested work', function () {
    DB::beginTransaction();
    AuditLogger::recordAfterCommit('form.outer_commit');
    DB::beginTransaction();
    AuditLogger::recordAfterCommit('form.inner_rollback');
    DB::rollBack();
    DB::commit();
    expect(AdminAuditLog::where('action', 'form.outer_commit')->count())->toBe(1)
        ->and(AdminAuditLog::where('action', 'form.inner_rollback')->count())->toBe(0);
    DB::beginTransaction();
    AuditLogger::recordAfterCommit('form.outer_rollback');
    DB::rollBack();
    expect(AdminAuditLog::where('action', 'form.outer_rollback')->count())->toBe(0);
});

it('preserves sampling at snapshot time and does not make direct record callers deferred', function () {
    config(['audit.sample_rates.form' => 0.0]);
    AuditLogger::recordAfterCommit('form.not_sampled', ['category' => 'form']);
    expect(AdminAuditLog::where('action', 'form.not_sampled')->exists())->toBeFalse();
    config(['audit.sample_rates.form' => 1.0]);
    DB::beginTransaction();
    $record = AuditLogger::record('form.direct_record', ['category' => 'form']);
    expect($record)->toBeInstanceOf(AdminAuditLog::class)
        ->and(AdminAuditLog::whereKey($record->id)->exists())->toBeTrue();
    DB::rollBack();
});

it('retains both identity snapshots without stale actor or impersonator foreign keys', function () {
    $actor = User::factory()->create(['name' => 'Frozen actor']);
    $impersonator = User::factory()->create();
    auth('api')->claims(['impersonating' => true, 'impersonator_id' => $impersonator->id])->login($actor);
    DB::beginTransaction();
    AuditLogger::recordAfterCommit('form.deleted_identities', ['actor' => $actor]);
    // Isolate the optional FK boundary; canonical deletion callbacks are qualified separately.
    DB::table('users')->whereIn('id', [$actor->id, $impersonator->id])->delete();
    DB::commit();
    $record = AdminAuditLog::where('action', 'form.deleted_identities')->sole();
    expect($record->actor_id)->toBeNull()
        ->and($record->impersonator_id)->toBeNull()
        ->and($record->actor_name)->toBe('Frozen actor')
        ->and($record->actor_type)->toBe(AdminAuditLog::ACTOR_USER);
});

it('keeps scoped and deferred audit failures private even after the original scope ended', function (string $origin, string $failure) {
    $scopeActor = in_array($origin, ['actor_scope', 'actor_scope_direct'], true) ? User::factory()->create() : null;
    $originalHub = SentrySdk::getCurrentHub();
    $originalRequest = request();
    $privateBoundary = app(McpPrivateExecution::class);
    $events = new ArrayObject();
    $transport = new class ($events) implements TransportInterface {
        public function __construct(private ArrayObject $events)
        {
        }

        public function send(Event $event): Result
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
        'dsn' => 'https://public@example.test/1',
        'default_integrations' => false,
        'before_send' => [SentryUrlScrubber::class, 'scrubEvent'],
        'before_breadcrumb' => [SentryUrlScrubber::class, 'scrubBreadcrumb'],
    ])))->setTransport($transport)->getClient();
    SentrySdk::setCurrentHub(new Hub($client));
    config([
        'logging.default' => 'audit_private_test',
        'logging.channels.audit_private_test' => [
            'driver' => 'monolog', 'handler' => TestHandler::class, 'tap' => [RedactMcpLogs::class],
        ],
        'logging.channels.exceptions' => [
            'driver' => 'monolog', 'handler' => TestHandler::class, 'tap' => [RedactMcpLogs::class],
        ],
    ]);
    $logger = Log::channel('audit_private_test');
    Log::forgetChannel('exceptions');
    $exceptions = Log::channel('exceptions');
    try {
        DB::statement("CREATE TRIGGER private_audit_failure BEFORE INSERT ON admin_audit_logs
            BEGIN SELECT RAISE(FAIL, 'synthetic-private-deferred-secret'); END");
        app()->instance('request', Request::create($origin === 'request' ? '/mcp/consent/test' : '/ordinary'));
        DB::beginTransaction();
        $capture = static function () use ($origin): void {
            if ($origin === 'actor_scope_direct') {
                AuditLogger::record('form.deferred_private', ['meta' => ['value' => 'synthetic-private-deferred-secret']]);
            } else {
                AuditLogger::recordAfterCommit('form.deferred_private', ['meta' => ['value' => 'synthetic-private-deferred-secret']]);
            }
        };
        if ($origin === 'worker') {
            app(McpPrivateExecution::class)->run($capture);
        } elseif (in_array($origin, ['actor_scope', 'actor_scope_direct'], true)) {
            AuditLogger::withMcpActor($scopeActor, 'live', $capture);
        } else {
            $capture();
        }
        app()->instance('request', Request::create('/ordinary-after-private'));
        expect(McpPrivateExecution::currentEvent())->toBeNull();
        if ($failure === 'resolution') {
            $container = app();
            unset($container[McpPrivateExecution::class]);
            $container->bind(McpPrivateExecution::class, static fn () => throw new RuntimeException('synthetic-private-deferred-secret'));
        }
        DB::commit();
        expect($events)->toHaveCount(0)
            ->and(McpPrivateExecution::currentEvent())->toBeNull();
        $records = $logger->getLogger()->getHandlers()[0]->getRecords();
        if ($failure === 'database') {
            expect($records)->toHaveCount(1)
                ->and($records[0]->message)->toBe('MCP diagnostic.')
                ->and($records[0]->context['mcp']->jsonSerialize()['endpoint'])->toBe('worker');
        } else {
            $records = $exceptions->getLogger()->getHandlers()[0]->getRecords();
            expect($records)->toHaveCount(1)
                ->and($records[0]->message)->toBe('MCP execution failed.');
        }
        foreach ($records as $record) {
            expect(json_encode($record->toArray(), JSON_THROW_ON_ERROR))->not->toContain('synthetic-private-deferred-secret');
        }
    } finally {
        while (DB::transactionLevel() > 0) {
            DB::rollBack();
        }
        SentrySdk::setCurrentHub($originalHub);
        app()->instance(McpPrivateExecution::class, $privateBoundary);
        app()->instance('request', $originalRequest);
        Log::forgetChannel('audit_private_test');
        Log::forgetChannel('exceptions');
    }
})->with([
    ['worker', 'database'], ['request', 'database'], ['worker', 'resolution'], ['request', 'resolution'],
    ['actor_scope', 'database'], ['actor_scope', 'resolution'],
    ['actor_scope_direct', 'database'],
]);
