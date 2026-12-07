<?php

namespace Tests\Postgres;

use App\Events\Forms\FormSaved;
use App\Jobs\Admin\SendAdminAlert;
use App\Jobs\Forms\CheckFormSafety;
use App\Models\AdminAlert;
use App\Models\AdminAlertDelivery;
use App\Models\AdminAuditLog;
use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailMessage;
use App\Models\Forms\Form;
use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpQueuePayloadGuard;
use App\Service\Moderation\SpamReviewAlerts;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Events\Dispatcher;
use Illuminate\Foundation\Application;
use Illuminate\Queue\DatabaseQueue;
use Illuminate\Queue\Events\JobQueueing;
use Illuminate\Queue\QueueManager;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Context;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Monolog\Handler\TestHandler;
use stdClass;
use Symfony\Component\Process\Process;
use Tests\Helpers\NativeEntitlementHttpTestCase;
use Tests\Helpers\NativeEntitlementInstallation;

final class NativeEntitlementLifecycleCallbackTest extends NativeEntitlementHttpTestCase
{
    private const REASON = 'SIMULATED_LIFECYCLE_PROVIDER_FINDING';
    private const CONTEXT = 'LIFECYCLE_PRIVATE_CONTEXT_CANARY';

    private string $queue;
    private array $overrides;
    private array $workers = [];
    private array $secrets = [];
    private array $saves = [];
    private array $dispatches = [];
    private array $audits = [];
    private int $auditAfter = 0;

    public function createApplication(): Application
    {
        $this->queue = 'native-lifecycle-callback-'.bin2hex(random_bytes(10));
        $this->overrides = [
            'mcp.formy.operations.modules' => ['form_lifecycle'],
            'queue.connections.database.queue' => $this->queue,
            'spam.enabled' => true,
            'spam.random_check_percentage' => 100,
            'services.openai.api_key' => 'synthetic-noncredential',
            'email.automations.enabled' => true,
            'audit.enabled' => true,
            'audit.categories.form' => true,
            'audit.sample_rates.form' => 1.0,
        ];
        // Capture diagnostic transports without replacing the configured native privacy taps.
        foreach (['single', 'exceptions', 'slack_alerts'] as $channel) {
            $this->overrides['logging.channels.'.$channel.'.driver'] = 'monolog';
            $this->overrides['logging.channels.'.$channel.'.handler'] = TestHandler::class;
        }

        return NativeEntitlementInstallation::boot(overrides: $this->overrides, installed: true);
    }

    protected function setUp(): void
    {
        parent::setUp();
        $this->assertSame(Dispatcher::class, Event::getFacadeRoot()::class);
        $this->assertSame(QueueManager::class, Queue::getFacadeRoot()::class);
        $this->assertSame(DatabaseQueue::class, Queue::connection()::class);
        $this->assertSame(360, config('queue.connections.database.retry_after'));
        $this->assertContains(McpQueuePayloadGuard::class, Event::getRawListeners()[JobQueueing::class]);
        $this->assertTrue(NativeEntitlementCapabilities::verifyAtBoot()->supports(EntitlementProfile::FormDefinition));
    }

    protected function tearDown(): void
    {
        try {
            foreach ($this->workers as $worker) {
                if ($worker->isRunning()) {
                    $worker->stop(0.2);
                }
            }
            Context::flush();
        } finally {
            parent::tearDown();
        }
    }

    public function test_unpublish_commits_private_callbacks_once_and_real_workers_notify_after_oauth_revocation(): void
    {
        $fixture = $this->preparedFixture(2);
        $before = $this->formRows($fixture);
        $automation = EmailAutomation::factory()->create([
            'name' => 'Lifecycle publication negative control',
            'trigger_event' => 'form.published', 'status' => EmailAutomation::STATUS_ACTIVE,
        ]);
        $publications = $this->publicationCount($fixture);
        $this->observe($fixture);
        Context::add('lifecycle', self::CONTEXT);
        Context::addHidden('lifecycle_hidden', self::CONTEXT);
        $input = $this->lifecycleInput($fixture, 'draft');
        $approval = $this->propose($fixture, 'forms.visibility', $input);
        $this->assertSame($before, $this->formRows($fixture));
        $this->assertSame([], $this->queued());
        $this->assertSame([], $this->lifecycleAudits($fixture));
        $this->assertSame(['changes' => 2, 'targets' => 2, 'unchanged' => 0], $approval['bound']['preview']['counts']);

        $this->decide($fixture, $approval)->assertOk()->assertJsonPath('state', 'succeeded');
        $ids = array_column($fixture['forms'], 'id');
        $this->assertSame($ids, array_column($this->saves, 'form_id'));
        $this->assertSame($ids, array_column($this->dispatches, 'form_id'));
        $this->assertRootedCommitObservations();
        $this->assertSafetyPayloads($ids);
        $this->assertAudits($fixture, 'form.visibility_changed', $ids);
        foreach ($this->formRows($fixture) as $id => $row) {
            $this->assertSame('draft', $row['visibility']);
            $this->assertSame($before[$id]['definition_revision'] + 1, $row['definition_revision']);
            $this->assertSame($before[$id]['published_at'], $row['published_at']);
            $ignored = array_flip(['visibility', 'definition_revision', 'updated_at']);
            $this->assertSame(array_diff_key($before[$id], $ignored), array_diff_key($row, $ignored));
        }
        $this->assertSame($publications, $this->publicationCount($fixture));
        $this->assertSame(0, EmailAutomationRun::where('email_automation_id', $automation->id)->count());
        $committed = $this->formRows($fixture);
        $queued = $this->queued();
        $audit = $this->lifecycleAudits($fixture);
        $this->tool($fixture['tokens']['access_token'], 'forms.visibility', $input)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.receipt.operation_id', $approval['started']['receipt']['operation_id']);
        $noop = $this->propose($fixture, 'forms.visibility', $this->lifecycleInput($fixture, 'draft'));
        $this->assertSame(['changes' => 0, 'targets' => 2, 'unchanged' => 2], $noop['bound']['preview']['counts']);
        $this->decide($fixture, $noop)->assertOk()->assertJsonPath('state', 'succeeded');
        $this->assertSame($queued, $this->queued());
        $this->assertSame($audit, $this->lifecycleAudits($fixture));
        $this->assertSame($committed, $this->formRows($fixture));
        $this->assertCount(2, $this->dispatches);
        $this->assertCount(2, $this->saves);

        $connection = $fixture['tokens']['connection_id'];
        $this->browser($fixture['browser'], '/mcp/connections/'.$connection, [], 'DELETE')->assertNoContent();
        $this->assertNotNull(McpConnection::findOrFail($connection)->revoked_at);
        $this->rpc($fixture['tokens']['access_token'], 'tools/list')->assertUnauthorized();
        $safety = $this->worker($fixture, verdict: 'review', limit: 2);
        $this->assertSame([CheckFormSafety::class, CheckFormSafety::class], $this->processed($safety));
        $this->assertProviderCalls($fixture, $safety, 2);
        $this->assertSame([], $safety['mail']);
        $alerts = AdminAlert::whereIn('target_id', $ids)->orderBy('target_id')->get();
        $this->assertCount(2, $alerts);
        foreach ($alerts as $alert) {
            $this->assertSame(AdminAlert::TYPE_SPAM_FORM, $alert->type);
            $this->assertSame(AdminAlert::SEVERITY_WARNING, $alert->severity);
            $this->assertSame($fixture['user']->id, $alert->user_id);
            $this->assertSame(self::REASON, $alert->reason);
            $this->assertSame('Form', $alert->target_type);
        }
        $deliveries = AdminAlertDelivery::whereIn('alert_id', $alerts->modelKeys())->orderBy('id')->get();
        $this->assertCount(2, $deliveries);
        $this->assertAlertPayloads($deliveries->modelKeys());
        foreach ($deliveries as $delivery) {
            $this->assertSame('pending', $delivery->state);
            $this->assertSame(1, $delivery->dispatches);
            $this->assertNull($delivery->attempted_at);
        }

        $mail = $this->worker($fixture, limit: 2);
        $this->assertSame([SendAdminAlert::class, SendAdminAlert::class], $this->processed($mail));
        $this->assertSame([], $mail['provider']);
        $this->assertCount(2, $mail['mail']);
        foreach ($mail['mail'] as $message) {
            $this->assertSame(['ops@example.test'], $message['to']);
            $this->assertStringContainsString(self::REASON, $message['html']);
            $this->assertStringContainsString($fixture['form']->title, $message['html']);
            $this->assertNoSecrets(json_encode($message, JSON_THROW_ON_ERROR), contentAllowed: true);
        }
        foreach ($deliveries as $delivery) {
            $this->assertSame('accepted', $delivery->fresh()->state);
            $this->assertNotNull($delivery->fresh()->attempted_at);
            $this->assertNotNull($delivery->fresh()->completed_at);
        }
        $this->assertSame(2, EmailMessage::where('category', EmailMessage::CATEGORY_OPERATIONAL)
            ->where('to_email', 'ops@example.test')->where('subject', 'like', '%'.$fixture['form']->title)->count());
        $this->assertFalse($fixture['user']->fresh()->is_blocked);
        $this->assertSame([], $this->queued());
        $this->assertSame(0, DB::table('failed_jobs')->where('queue', $this->queue)->count());
        $this->assertSame($committed, $this->formRows($fixture));
        $this->assertSame($audit, $this->lifecycleAudits($fixture));
        $this->assertSame($publications, $this->publicationCount($fixture));
        $this->assertSame(0, EmailAutomationRun::where('email_automation_id', $automation->id)->count());
    }

    public function test_first_publish_commits_private_callbacks_and_announces_each_publication_once(): void
    {
        $fixture = $this->preparedFixture(2, ['visibility' => 'draft', 'published_at' => null]);
        $before = $this->formRows($fixture);
        $automation = EmailAutomation::factory()->create([
            'name' => 'Lifecycle publication control',
            'trigger_event' => 'form.published', 'status' => EmailAutomation::STATUS_ACTIVE,
        ]);
        $this->assertSame(0, $this->publicationCount($fixture));
        $this->observe($fixture);
        Context::add('lifecycle', self::CONTEXT);
        Context::addHidden('lifecycle_hidden', self::CONTEXT);
        $input = $this->lifecycleInput($fixture, 'publish');
        $approval = $this->propose($fixture, 'forms.visibility', $input);
        $this->assertSame($before, $this->formRows($fixture));
        $this->assertSame([], $this->queued());
        $this->assertSame([], $this->lifecycleAudits($fixture));
        $this->assertSame(0, $this->publicationCount($fixture));
        $this->assertSame('publish', $approval['bound']['preview']['variant']);
        $this->assertSame(['changes' => 2, 'targets' => 2, 'unchanged' => 0], $approval['bound']['preview']['counts']);

        $this->decide($fixture, $approval)->assertOk()->assertJsonPath('state', 'succeeded');
        $ids = array_column($fixture['forms'], 'id');
        $this->assertSame($ids, array_column($this->saves, 'form_id'));
        $this->assertSame($ids, array_column($this->dispatches, 'form_id'));
        $this->assertRootedCommitObservations();
        $this->assertSafetyPayloads($ids);
        $this->assertAudits($fixture, 'form.visibility_changed', $ids, ['from' => 'draft', 'to' => 'public']);
        foreach ($this->formRows($fixture) as $id => $row) {
            $this->assertSame('public', $row['visibility']);
            $this->assertNotNull($row['published_at']);
            $this->assertNotNull($row['publication_observed_at']);
            $this->assertSame($before[$id]['definition_revision'] + 1, $row['definition_revision']);
            $ignored = array_flip(['visibility', 'published_at', 'publication_observed_at', 'definition_revision', 'updated_at']);
            $this->assertSame(array_diff_key($before[$id], $ignored), array_diff_key($row, $ignored));
        }
        $this->assertSame(2, DB::table('form_email_events')->whereIn('form_id', $ids)
            ->where('event_key', 'form.published')->whereNotNull('processed_at')->count());
        $this->assertSame($ids, EmailAutomationRun::where('email_automation_id', $automation->id)
            ->orderBy('subject_id')->pluck('subject_id')->map(static fn ($id) => (int) $id)->all());
        $committed = $this->formRows($fixture);
        $queued = $this->queued();
        $audit = $this->lifecycleAudits($fixture);
        $this->tool($fixture['tokens']['access_token'], 'forms.visibility', $input)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.receipt.operation_id', $approval['started']['receipt']['operation_id']);
        $noop = $this->propose($fixture, 'forms.visibility', $this->lifecycleInput($fixture, 'publish'));
        $this->assertSame(['changes' => 0, 'targets' => 2, 'unchanged' => 2], $noop['bound']['preview']['counts']);
        $this->decide($fixture, $noop)->assertOk()->assertJsonPath('state', 'succeeded');
        $this->assertSame($queued, $this->queued());
        $this->assertSame($audit, $this->lifecycleAudits($fixture));
        $this->assertSame($committed, $this->formRows($fixture));
        $this->assertCount(2, $this->dispatches);
        $this->assertCount(2, $this->saves);
        $this->assertSame(2, $this->publicationCount($fixture));
        $this->assertSame(2, EmailAutomationRun::where('email_automation_id', $automation->id)->count());

        $safety = $this->worker($fixture, limit: 2);
        $this->assertSame([CheckFormSafety::class, CheckFormSafety::class], $this->processed($safety));
        $this->assertProviderCalls($fixture, $safety, 2, 'public');
        $this->assertSame([], $safety['mail']);
        $this->assertSame(0, AdminAlert::whereIn('target_id', $ids)->count());
        $this->assertSame([], $this->queued());
        $this->assertSame(0, DB::table('failed_jobs')->where('queue', $this->queue)->count());
        $this->assertSame($committed, $this->formRows($fixture));
    }

    public function test_a_real_second_form_save_veto_rolls_back_the_batch_without_safety_or_audit_callbacks(): void
    {
        $fixture = $this->preparedFixture(2);
        $before = $this->formRows($fixture);
        $this->observe($fixture);
        $approval = $this->propose($fixture, 'forms.visibility', $this->lifecycleInput($fixture, 'draft'));
        $second = $fixture['forms'][1]->id;
        $vetoes = 0;
        Event::listen('eloquent.updating: '.Form::class, static function (Form $form) use ($second, &$vetoes): ?bool {
            if ($form->id === $second && $form->isDirty('visibility') && $form->visibility === 'draft') {
                $vetoes++;

                return false;
            }

            return null;
        });
        $response = $this->decide($fixture, $approval)->assertStatus(500);
        $this->assertNoSecrets($response->getContent());
        $this->assertSame(1, $vetoes);
        $this->assertSame([$fixture['form']->id], array_column($this->saves, 'form_id'));
        $this->assertGreaterThan(0, $this->saves[0]['transaction_level']);
        $this->assertSame(EntitlementProfile::FormDefinition->value, $this->saves[0]['profile']);
        $this->assertSame(0, $this->saves[0]['queued']);
        $this->assertSame(0, $this->saves[0]['audits']);
        $this->assertSame($before, $this->formRows($fixture));
        $this->assertSame([], $this->queued());
        $this->assertSame([], $this->dispatches);
        $this->assertSame([], $this->audits);
        $this->assertSame([], $this->lifecycleAudits($fixture));
        $operation = McpOperation::findOrFail($approval['started']['receipt']['operation_id']);
        $this->assertNull($operation->committed_at);
        $this->assertNull($operation->approval->consumed_at);
        $empty = $this->worker($fixture);
        $this->assertSame([], $empty['events']);
        $this->assertSame([], $empty['provider']);
        $this->assertSame([], $empty['mail']);
        $this->assertSame($before, $this->formRows($fixture));
    }

    public function test_real_trash_audits_after_commit_without_safety_work_or_force_delete_erasure(): void
    {
        $fixture = $this->preparedFixture();
        $before = $this->formRows($fixture);
        $submissions = DB::table('form_submissions')->where('form_id', $fixture['form']->id)->orderBy('id')->get()->toJson();
        $versions = $fixture['form']->versions()->orderBy('id')->pluck('id')->all();
        $erasures = DB::table('journey_blob_deletions')->count();
        $this->observe($fixture);
        $deleted = [];
        Event::listen('eloquent.deleted: '.Form::class, function (Form $form) use ($fixture, &$deleted): void {
            if ($form->id === $fixture['form']->id) {
                $deleted[] = [
                    'transaction_level' => DB::transactionLevel(),
                    'transaction_id' => DB::scalar('SELECT txid_current()::text'),
                    'profile' => app(NativeEntitlementRoots::class)->current()?->witness()->profile->value,
                    'audit_count' => count($this->lifecycleAudits($fixture)),
                ];
            }
        });
        $input = $this->lifecycleInput($fixture, 'single');
        $approval = $this->propose($fixture, 'forms.trash', $input);
        $this->assertSame($before, $this->formRows($fixture));
        $this->assertSame([], $this->queued());
        $this->assertSame([], $this->lifecycleAudits($fixture));
        $this->decide($fixture, $approval)->assertOk()->assertJsonPath('state', 'succeeded');
        $this->assertCount(1, $deleted);
        $this->assertGreaterThan(0, $deleted[0]['transaction_level']);
        $this->assertSame(EntitlementProfile::FormDefinition->value, $deleted[0]['profile']);
        $this->assertSame(0, $deleted[0]['audit_count']);
        $this->assertAudits($fixture, 'form.deleted', [$fixture['form']->id]);
        $this->assertNotSame($deleted[0]['transaction_id'], $this->audits[0]['transaction_id']);
        $this->assertTrue($this->audits[0]['scope_closed']);
        $form = Form::withTrashed()->findOrFail($fixture['form']->id);
        $this->assertTrue($form->trashed());
        $this->assertSame($before[$form->id]['definition_revision'] + 1, $form->definition_revision);
        $this->assertSame($before[$form->id]['published_at'], $form->getRawOriginal('published_at'));
        $this->assertSame($versions, $form->versions()->orderBy('id')->pluck('id')->all());
        $this->assertSame($submissions, DB::table('form_submissions')->where('form_id', $form->id)->orderBy('id')->get()->toJson());
        $this->assertSame($erasures, DB::table('journey_blob_deletions')->count());
        $this->assertSame([], $this->saves);
        $this->assertSame([], $this->dispatches);
        $this->assertSame([], $this->queued());
        $audit = $this->lifecycleAudits($fixture);
        $this->tool($fixture['tokens']['access_token'], 'forms.trash', $input)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.receipt.operation_id', $approval['started']['receipt']['operation_id']);
        $this->assertSame($audit, $this->lifecycleAudits($fixture));
        $this->assertCount(1, $deleted);
        $empty = $this->worker($fixture);
        $this->assertSame([], $empty['events']);
        $this->assertSame([], $empty['provider']);
        $this->assertSame([], $empty['mail']);
    }

    public function test_a_simulated_mail_transport_failure_keeps_the_real_native_attempt_uncertain_on_queue_retry(): void
    {
        $fixture = $this->preparedFixture();
        $approval = $this->propose($fixture, 'forms.visibility', $this->lifecycleInput($fixture, 'draft'));
        $this->decide($fixture, $approval)->assertOk()->assertJsonPath('state', 'succeeded');
        $this->assertSafetyPayloads([$fixture['form']->id]);
        $safety = $this->worker($fixture, verdict: 'review');
        $this->assertProviderCalls($fixture, $safety, 1);
        $alert = AdminAlert::where('target_type', 'Form')->where('target_id', $fixture['form']->id)->sole();
        $delivery = AdminAlertDelivery::where('alert_id', $alert->id)->sole();
        $this->assertAlertPayloads([$delivery->id]);
        $failure = $this->worker($fixture, failMail: true);
        $this->assertSame([], $this->processed($failure));
        $this->assertSame([SendAdminAlert::class], $this->eventJobs($failure, 'JobFailed'));
        $this->assertSame([], $this->eventJobs($failure, 'JobReleasedAfterException'));
        $this->assertCount(1, $failure['mail']);
        $delivery->refresh();
        $this->assertSame('uncertain', $delivery->state);
        $this->assertSame('transport_unknown', $delivery->failure_code);
        $this->assertNotNull($delivery->attempted_at);
        $attempted = $delivery->getRawOriginal('attempted_at');
        $failed = DB::table('failed_jobs')->where('queue', $this->queue)->sole();
        $this->assertStringContainsString('MCP execution failed.', $failed->exception);
        $this->assertNoSecrets($failed->exception.$failed->payload);
        $this->assertSame([], $this->queued());

        $this->assertSame(0, Artisan::call('queue:retry', ['id' => [$failed->uuid]]));
        $this->assertNoSecrets(Artisan::output());
        $this->assertAlertPayloads([$delivery->id]);
        $retry = $this->worker($fixture);
        $this->assertSame([SendAdminAlert::class], $this->processed($retry));
        $this->assertSame([], $retry['mail']);
        $this->assertSame([], $retry['provider']);
        $this->assertSame('uncertain', $delivery->fresh()->state);
        $this->assertSame($attempted, $delivery->fresh()->getRawOriginal('attempted_at'));
        $this->assertSame([], $this->queued());
        $this->assertSame(0, DB::table('failed_jobs')->where('queue', $this->queue)->count());
        $this->assertSame(1, AdminAlert::where('target_type', 'Form')->where('target_id', $fixture['form']->id)->count());
        $this->assertSame(1, AdminAlertDelivery::where('alert_id', $alert->id)->count());
    }

    private function preparedFixture(int $formCount = 1, array $attributes = []): array
    {
        $fixture = $this->fixture(array_replace([
            'title' => 'LIFECYCLE_PRIVATE_TITLE_'.Str::uuid(),
            'visibility' => 'public', 'published_at' => now()->subDay(),
            'properties' => [
                ['id' => 'name', 'name' => 'LIFECYCLE_VISIBLE_FIELD', 'type' => 'text'],
                ['id' => 'hidden', 'name' => 'LIFECYCLE_HIDDEN_FIELD', 'type' => 'text', 'hidden' => true],
            ],
        ], $attributes), ['forms.metadata.read', 'forms.publish', 'forms.delete', 'operations.read'], $formCount);
        $this->secrets = [
            $fixture['browser'], $fixture['tokens']['access_token'], $fixture['tokens']['refresh_token'],
            'Abcd@1234', self::CONTEXT, 'LIFECYCLE_PRIVATE_MAIL_FAILURE',
        ];
        $this->assertFalse($fixture['user']->fresh()->admin);
        $this->assertFalse($fixture['user']->fresh()->moderator);
        $seed = $this->queued();
        $this->assertNotEmpty($seed);
        $seedSafety = count(array_filter($seed, static fn ($row) => $row['payload']['displayName'] === CheckFormSafety::class));
        $this->assertGreaterThanOrEqual($formCount, $seedSafety);
        // Every seed job is consumed by a real worker before the lifecycle mutation is claimed.
        $drained = $this->worker($fixture, limit: 100, seed: true);
        $initialAndSpawned = [...array_column($seed, 'id'), ...array_column($drained['queued'], 'id')];
        $processedIds = array_column(array_filter($drained['events'], static fn ($event) => $event['event'] === 'JobProcessed'), 'id');
        sort($initialAndSpawned);
        sort($processedIds);
        $this->assertSame($initialAndSpawned, $processedIds);
        $this->assertCount(count(array_unique($processedIds)), $processedIds);
        $this->assertCount($seedSafety, $drained['provider']);
        $this->assertSame([], $this->queued());
        $this->assertSame(0, DB::table('failed_jobs')->where('queue', $this->queue)->count());
        $this->assertSame(0, AdminAlert::whereIn('target_id', array_column($fixture['forms'], 'id'))->count());
        $this->auditAfter = (int) DB::table('admin_audit_logs')->max('id');
        foreach ($fixture['forms'] as $form) {
            $form->refresh();
        }

        return $fixture;
    }

    private function lifecycleInput(array $fixture, string $variant): stdClass
    {
        return (object) [
            'operation' => in_array($variant, ['draft', 'publish'], true) ? 'forms.visibility' : 'forms.trash',
            'variant' => $variant, 'workspace_id' => $fixture['workspace']->id,
            'targets' => array_map(static fn (Form $form): stdClass => (object) [
                'form_id' => $form->id,
                'expected_revision' => Form::withTrashed()->findOrFail($form->id)->definition_revision,
            ], $fixture['forms']),
            'idempotency_key' => (string) Str::uuid(),
        ];
    }

    private function propose(array $fixture, string $operation, stdClass $input): array
    {
        $response = $this->tool($fixture['tokens']['access_token'], $operation, $input)->assertOk();
        $this->assertFalse($response->json('result.isError'), $response->getContent());
        $started = $response
            ->assertJsonPath('result.structuredContent.data.receipt.state', 'awaiting_approval')
            ->json('result.structuredContent.data');
        parse_str(parse_url($started['approval']['url'], PHP_URL_FRAGMENT), $fragment);
        $bound = $this->browser($fixture['browser'], '/mcp/approvals/'.$started['approval']['approval_id'].'/bind', [
            'handoff' => $fragment['handoff'],
        ])->assertOk()->json();
        $this->secrets = [...$this->secrets, $fragment['handoff'], $bound['decision_token'],
            $started['approval']['approval_id'], $started['receipt']['operation_id'], $input->idempotency_key];

        return compact('started', 'bound');
    }

    private function decide(array $fixture, array $approval): TestResponse
    {
        return $this->browser($fixture['browser'], '/mcp/approvals/'.$approval['started']['approval']['approval_id'].'/decision', [
            'decision' => 'approve', 'decision_token' => $approval['bound']['decision_token'], 'password' => 'Abcd@1234',
        ]);
    }

    private function observe(array $fixture): void
    {
        $ids = array_column($fixture['forms'], 'id');
        Event::listen(FormSaved::class, function (FormSaved $event) use ($fixture, $ids): void {
            if (! in_array($event->form->id, $ids, true)) {
                return;
            }
            $this->saves[] = [
                'form_id' => $event->form->id, 'transaction_level' => DB::transactionLevel(),
                'transaction_id' => DB::scalar('SELECT txid_current()::text'),
                'profile' => app(NativeEntitlementRoots::class)->current()?->witness()->profile->value,
                'queued' => count($this->queued()), 'audits' => count($this->lifecycleAudits($fixture)),
            ];
        });
        Event::listen(JobQueueing::class, function (JobQueueing $event) use ($ids): void {
            if ($event->job instanceof CheckFormSafety && in_array($event->job->formId, $ids, true)) {
                $this->dispatches[] = [
                    'form_id' => $event->job->formId, 'transaction_level' => DB::transactionLevel(),
                    'scope_closed' => app(NativeEntitlementRoots::class)->current() === null,
                    'private' => McpPrivateExecution::currentEvent() !== null,
                ];
                $this->assertNoSecrets($event->payload);
            }
        });
        Event::listen('eloquent.created: '.AdminAuditLog::class, function (AdminAuditLog $audit) use ($ids): void {
            if (in_array((int) $audit->target_id, $ids, true)
                && in_array($audit->action, ['form.visibility_changed', 'form.deleted'], true)) {
                $this->audits[] = [
                    'action' => $audit->action, 'form_id' => (int) $audit->target_id,
                    'transaction_id' => DB::scalar('SELECT txid_current()::text'),
                    'transaction_level' => DB::transactionLevel(),
                    'scope_closed' => app(NativeEntitlementRoots::class)->current() === null,
                ];
            }
        });
    }

    private function assertRootedCommitObservations(): void
    {
        $transactions = array_unique(array_column($this->saves, 'transaction_id'));
        $this->assertCount(1, $transactions);
        foreach ($this->saves as $save) {
            $this->assertGreaterThan(0, $save['transaction_level']);
            $this->assertSame(EntitlementProfile::FormDefinition->value, $save['profile']);
            $this->assertSame(0, $save['queued']);
            $this->assertSame(0, $save['audits']);
        }
        foreach ($this->dispatches as $dispatch) {
            $this->assertSame(0, $dispatch['transaction_level']);
            $this->assertTrue($dispatch['scope_closed']);
            $this->assertTrue($dispatch['private']);
        }
        foreach ($this->audits as $audit) {
            // The after-commit audit opens its own small reference-locking transaction.
            $this->assertSame(1, $audit['transaction_level']);
            $this->assertTrue($audit['scope_closed']);
            $this->assertNotContains($audit['transaction_id'], $transactions);
        }
    }

    private function assertAudits(array $fixture, string $action, array $ids, array $visibility = ['from' => 'public', 'to' => 'draft']): void
    {
        $audits = $this->lifecycleAudits($fixture);
        $this->assertCount(count($ids), $audits);
        $this->assertSame($ids, array_map(static fn ($row) => (int) $row['target_id'], $audits));
        foreach ($audits as $audit) {
            $this->assertSame($action, $audit['action']);
            $this->assertSame(Form::class, $audit['target_type']);
            $this->assertSame($fixture['user']->id, $audit['actor_id']);
            $this->assertSame(AdminAuditLog::ACTOR_USER, $audit['actor_type']);
            $this->assertSame($fixture['workspace']->id, $audit['workspace_id']);
            $meta = json_decode($audit['meta'], true, 32, JSON_THROW_ON_ERROR);
            $this->assertSame(['kind' => 'live', 'actor_id' => $fixture['user']->id], $meta['mcp_execution']);
            if ($action === 'form.visibility_changed') {
                $this->assertSame($visibility, $meta['changes']['visibility']);
            }
        }
    }

    private function assertSafetyPayloads(array $ids): void
    {
        $jobs = $this->queued();
        $this->assertCount(count($ids), $jobs);
        foreach ($jobs as $index => $job) {
            $this->assertSame(CheckFormSafety::class, $job['payload']['displayName']);
            $this->assertSame(serialize(new CheckFormSafety($ids[$index])), $job['payload']['data']['command']);
            $this->assertSame(300, $job['payload']['timeout']);
            $this->assertSame(1, $job['payload']['maxTries']);
            $this->assertTrue($job['payload']['failOnTimeout']);
            $this->assertNoSecrets(json_encode($job['payload'], JSON_THROW_ON_ERROR));
        }
    }

    private function assertAlertPayloads(array $deliveryIds): void
    {
        $jobs = $this->queued();
        $this->assertCount(count($deliveryIds), $jobs);
        $commands = array_map(static fn ($id) => serialize(new SendAdminAlert($id)), $deliveryIds);
        foreach ($jobs as $job) {
            $this->assertSame(SendAdminAlert::class, $job['payload']['displayName']);
            $this->assertContains($job['payload']['data']['command'], $commands);
            $this->assertSame(60, $job['payload']['timeout']);
            $this->assertSame(1, $job['payload']['maxTries']);
            $this->assertNoSecrets(json_encode($job['payload'], JSON_THROW_ON_ERROR));
        }
    }

    private function assertProviderCalls(array $fixture, array $receipt, int $count, string $visibility = 'draft'): void
    {
        $this->assertCount($count, $receipt['provider']);
        $this->assertCount($count, $receipt['analysis']);
        foreach ($receipt['provider'] as $wire) {
            $this->assertSame('POST', $wire['method']);
            $this->assertStringEndsWith('/chat/completions', $wire['uri']);
            $body = json_decode($wire['body'], true, 64, JSON_THROW_ON_ERROR);
            $this->assertSame('gpt-5.4-nano', $body['model']);
            $this->assertSame(500, $body['max_completion_tokens'] ?? $body['max_tokens']);
            $this->assertSame(90, $wire['timeout']);
            $this->assertSame(10, $wire['connect_timeout']);
            $prompt = $body['messages'][0]['content'];
            $this->assertStringContainsString($fixture['form']->title, $prompt);
            $this->assertStringContainsString('LIFECYCLE_VISIBLE_FIELD', $prompt);
            $this->assertStringNotContainsString('LIFECYCLE_HIDDEN_FIELD', $prompt);
            $this->assertStringContainsString('Total forms created: '.count($fixture['forms']), $prompt);
            $this->assertNoSecrets($wire['body'], contentAllowed: true);
        }
        foreach ($receipt['analysis'] as $analysis) {
            $this->assertSame($visibility, $analysis['visibility']);
            $this->assertTrue($analysis['private']);
            $this->assertTrue($analysis['scope_closed']);
            $this->assertTrue($analysis['actor_scope_closed']);
            $this->assertFalse($analysis['authenticated']);
            $this->assertSame(0, $analysis['transaction_level']);
        }
    }

    private function formRows(array $fixture): array
    {
        return DB::table('forms')->whereIn('id', array_column($fixture['forms'], 'id'))->orderBy('id')->get()
            ->mapWithKeys(static fn ($row) => [$row->id => (array) $row])->all();
    }

    private function lifecycleAudits(array $fixture): array
    {
        return DB::table('admin_audit_logs')->where('id', '>', $this->auditAfter)->where('target_type', Form::class)
            ->whereIn('target_id', array_column($fixture['forms'], 'id'))
            ->whereIn('action', ['form.updated', 'form.visibility_changed', 'form.deleted', 'form.force_deleted'])
            ->orderBy('id')->get()->map(static fn ($row) => (array) $row)->all();
    }

    private function publicationCount(array $fixture): int
    {
        return DB::table('form_email_events')->whereIn('form_id', array_column($fixture['forms'], 'id'))
            ->where('event_key', 'form.published')->count();
    }

    private function queued(): array
    {
        return DB::table('jobs')->where('queue', $this->queue)->orderBy('id')->get()
            ->map(static fn ($row) => ['id' => $row->id, 'payload' => json_decode($row->payload, true, 64, JSON_THROW_ON_ERROR)])->all();
    }

    private function assertNoSecrets(string $value, bool $contentAllowed = false): void
    {
        foreach ($this->secrets as $secret) {
            $this->assertStringNotContainsString($secret, $value);
        }
        if (! $contentAllowed) {
            foreach (['LIFECYCLE_PRIVATE_TITLE_', 'LIFECYCLE_VISIBLE_FIELD', 'LIFECYCLE_HIDDEN_FIELD', self::REASON, 'ops@example.test'] as $private) {
                $this->assertStringNotContainsString($private, $value);
            }
        }
    }

    private function worker(array $fixture, string $verdict = 'allow', int $limit = 1, bool $failMail = false, bool $seed = false): array
    {
        if ($verdict === 'review') {
            // A "needs review" verdict only becomes an alert while an admin has switched it on.
            app(SpamReviewAlerts::class)->update(true);
        }
        $process = new Process([
            PHP_BINARY, '-d', 'memory_limit=-1', 'tests/Postgres/native-lifecycle-callback-worker.php',
        ], base_path(), timeout: 60);
        $this->workers[] = $process;
        $process->setInput(json_encode([
            'overrides' => $this->overrides, 'queue' => $this->queue, 'limit' => $limit,
            'verdict' => $verdict, 'fail_mail' => $failMail,
            'price_ids' => $fixture['subscription']->items()->pluck('price_id')->all(),
        ], JSON_THROW_ON_ERROR)."\n");
        $process->run();
        $this->assertSame(0, $process->getExitCode(), $process->getOutput()."\n".$process->getErrorOutput());
        $receipt = json_decode(trim($process->getOutput()), true, 128, JSON_THROW_ON_ERROR);
        $this->assertSame(0, $receipt['exit_code']);
        $this->assertNotSame(getmypid(), $receipt['process_id']);
        $this->assertNotSame(DB::scalar('SELECT pg_backend_pid()'), $receipt['backend_id']);
        $this->assertSame('local', $receipt['environment']);
        $this->assertSame(Dispatcher::class, $receipt['events_class']);
        $this->assertSame(DatabaseQueue::class, $receipt['queue_class']);
        $this->assertTrue($receipt['capability']);
        $this->assertSame([], $receipt['unexpected_http']);
        foreach ([$receipt['before'], $receipt['after'], ...$receipt['events']] as $state) {
            $this->assertSame(0, $state['transaction_level']);
            $this->assertTrue($state['scope_closed']);
            $this->assertTrue($state['actor_scope_closed']);
            $this->assertFalse($state['authenticated']);
        }
        foreach ($receipt['mail_events'] as $state) {
            $this->assertTrue($state['private']);
            $this->assertTrue($state['scope_closed']);
            $this->assertTrue($state['actor_scope_closed']);
            $this->assertFalse($state['authenticated']);
            $this->assertSame(0, $state['transaction_level']);
        }
        if (! $seed) {
            $this->assertNoSecrets(json_encode([
                'events' => $receipt['events'], 'queued' => $receipt['queued'],
                'diagnostics' => $receipt['diagnostics'], 'console' => $receipt['console'],
            ], JSON_THROW_ON_ERROR));
        }

        return $receipt;
    }

    private function processed(array $receipt): array
    {
        return $this->eventJobs($receipt, 'JobProcessed');
    }

    private function eventJobs(array $receipt, string $event): array
    {
        return array_values(array_map(static fn ($row) => $row['job'], array_filter(
            $receipt['events'],
            static fn ($row) => $row['event'] === $event,
        )));
    }
}
