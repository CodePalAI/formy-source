<?php

namespace Tests\Postgres;

use App\Events\Forms\FormSaved;
use App\Models\Forms\Form;
use App\Models\Forms\FormVersion;
use App\Models\Integration\FormIntegration;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Lifecycle\FormTrashTool;
use App\Service\Mcp\Lifecycle\FormUnpublishTool;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Runtime\McpOperationInstallation;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\PlanPolicy;
use Illuminate\Foundation\Application;
use Illuminate\Queue\Events\JobFailed;
use Illuminate\Queue\Events\JobQueueing;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use stdClass;
use Symfony\Component\Process\Process;
use Tests\Helpers\NativeEntitlementHttpTestCase;
use Tests\Helpers\NativeEntitlementInstallation;

final class NativeEntitlementLifecycleInstallationTest extends NativeEntitlementHttpTestCase
{
    private const GRANTS = ['forms.metadata.read', 'forms.delete', 'forms.publish', 'operations.read'];

    public function createApplication(): Application
    {
        return NativeEntitlementInstallation::boot([
            'mcp.formy.operations.modules' => ['form_lifecycle'],
        ], installed: true);
    }

    public function test_first_provider_installs_exact_lifecycle_profiles_with_effect_free_readiness(): void
    {
        $fixture = $this->lifecycleFixture();
        DB::enableQueryLog();
        DB::flushQueryLog();
        try {
            $this->assertTrue(app(FormTrashTool::class)->ready());
            $this->assertTrue(app(FormUnpublishTool::class)->ready());
            $this->assertFalse(app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::SubmissionQuota));
            $this->assertSame([], DB::getQueryLog());
        } finally {
            DB::disableQueryLog();
        }
        $ready = app(McpOperationInstallation::class)->registry->ready();
        $this->assertSame(['forms.create', 'forms.trash', 'forms.visibility'], array_map(fn ($binding) => $binding->operation->id, $ready));
        $this->assertSame(['blank'], $ready[0]->schema->variants);
        $this->assertSame(['single', 'trash'], $ready[1]->schema->variants);
        $this->assertSame(['publish', 'draft'], $ready[2]->schema->variants);
        foreach ($ready as $binding) {
            $this->assertFalse($binding->schema->requiresFields);
        }
        $tools = $this->rpc($fixture['tokens']['access_token'], 'tools/list')->assertOk()->json('result.tools');
        $names = array_column($tools, 'name');
        foreach (['forms.trash', 'forms.visibility', 'operations.status', 'operations.result'] as $id) {
            $this->assertContains($this->toolName($id), $names);
        }
        foreach (['forms.create', 'forms.fields.draft', 'forms.restore', 'forms.purge', 'forms.move', 'submissions.export'] as $id) {
            $this->assertNotContains($this->toolName($id), $names);
        }
        Http::assertNothingSent();
    }

    #[DataProvider('profilesAndEras')]
    public function test_genuine_oauth_human_approval_sdk_and_retained_results(string $operation, string $era): void
    {
        $fixture = $this->lifecycleFixture(formCount: 2);
        $second = $fixture['forms'][1];
        if ($operation === 'forms.trash') {
            $second->delete();
        } else {
            $second->update(['visibility' => 'draft']);
        }
        $input = $this->lifecycleArguments($fixture, $operation);
        $before = $this->formState($fixture);
        $versions = $this->versionIds($fixture);
        $submissions = $this->submissionState($fixture);
        $jobs = DB::table('jobs')->count();
        [$started, $bound] = $this->review($fixture, $operation, $input, $era);
        $this->assertSame($before, $this->formState($fixture));
        $this->assertSame($jobs, DB::table('jobs')->count());
        $this->assertSame('form_lifecycle', $bound['preview']['kind']);
        $this->assertSame($operation, $bound['preview']['operation_type']);
        $this->assertSame(['changes' => 1, 'targets' => 2, 'unchanged' => 1], $bound['preview']['counts']);
        $this->assertSame(array_column($before, 'id'), array_column($bound['preview']['targets'], 'form_id'));
        $this->assertSame(array_column($before, 'definition_revision'), array_column($bound['preview']['targets'], 'expected_revision'));
        $this->assertTrue($bound['verification']['password_required']);
        $this->decide($fixture, $started, $bound, ['password' => 'incorrect-current-password'])
            ->assertForbidden()->assertJsonPath('error', 'reauthentication_required');
        $this->assertSame($before, $this->formState($fixture));
        $this->decide($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
        $record = McpOperation::findOrFail($started['receipt']['operation_id']);
        $this->assertSame(1, $record->execution_authority_version);
        $this->assertNotNull($record->approval->consumed_at);
        $this->assertSame(1, McpExecutionGrant::where('operation_id', $record->id)->count());
        $this->assertSame(0, $record->effects()->count());
        $witness = app(StoredOperation::class)->proposal($record)->entitlementWitness;
        $this->assertSame(EntitlementProfile::FormDefinition, $witness->profile);
        $result = $this->retained($fixture, $record->id, $era);
        $this->assertSame('form_lifecycle_result', $result['kind']);
        $this->assertSame('committed', $result['effect']);
        $this->assertSame(['changes' => 1, 'targets' => 2, 'unchanged' => 1], $result['counts']);
        foreach ($result['items'] as $index => $item) {
            $changed = $index === 0;
            $current = Form::withTrashed()->findOrFail($item['form_id']);
            $this->assertSame($before[$index]['definition_revision'], $item['previous_revision']);
            $this->assertSame($item['previous_revision'] + (int) $changed, $item['revision']);
            $this->assertSame($current->definition_revision, $item['revision']);
            $this->assertSame($current->definitionEtag(), $item['etag']);
            $this->assertSame($before[$index]['published_at'], $current->getRawOriginal('published_at'));
            $this->assertSame($operation === 'forms.trash', $current->trashed());
            if ($operation === 'forms.visibility') {
                $this->assertSame('draft', $current->visibility);
            }
            $this->assertArrayNotHasKey('properties', $item);
            $this->assertArrayNotHasKey('title', $item);
        }
        $this->assertSame($versions, $this->versionIds($fixture));
        $this->assertSame($submissions, $this->submissionState($fixture));
        $committed = $this->formState($fixture);
        $jobs = DB::table('jobs')->count();
        $this->tool($fixture['tokens']['access_token'], $operation, $input, $era)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.receipt.operation_id', $record->id)
            ->assertJsonPath('result.structuredContent.data.result', $result);
        $this->assertSame($result, $this->retained($fixture, $record->id, $era));
        $this->assertSame($committed, $this->formState($fixture));
        $this->assertSame($jobs, DB::table('jobs')->count());

        if ($operation === 'forms.trash') {
            $fixture['form']->fresh()->restore();
        } else {
            $fixture['form']->fresh()->update(['visibility' => 'public']);
            $this->assertSame('recorded', $result['observation']);
        }
        $restored = $this->formState($fixture);
        $jobs = DB::table('jobs')->count();
        $this->assertSame($result, $this->retained($fixture, $record->id, $era));
        $this->tool($fixture['tokens']['access_token'], $operation, $input, $era)->assertOk()
            ->assertJsonPath('result.structuredContent.data.result', $result);
        $this->assertSame($restored, $this->formState($fixture));
        $this->assertSame($jobs, DB::table('jobs')->count());
        $this->assertEquals($witness->value(), app(StoredOperation::class)->proposal($record->fresh())->entitlementWitness->value());

        config(['mcp.formy.operations.admission_enabled' => false]);
        $names = array_column($this->rpc($fixture['tokens']['access_token'], 'tools/list', [], $era)->assertOk()->json('result.tools'), 'name');
        $this->assertNotContains($this->toolName($operation), $names);
        $this->assertContains($this->toolName('operations.result'), $names);
        $this->tool($fixture['tokens']['access_token'], $operation, $input, $era)->assertBadRequest();
        $this->assertSame($result, $this->retained($fixture, $record->id, $era));
    }

    public function test_genuine_oauth_publish_approval_and_retained_result_through_the_installed_tool(): void
    {
        $fixture = $this->lifecycleFixture(['visibility' => 'draft', 'published_at' => null], 2);
        $fixture['forms'][1]->update(['visibility' => 'public', 'published_at' => now()->subWeek()]);
        $input = $this->lifecycleArguments($fixture, 'forms.visibility');
        $input->variant = 'publish';
        $before = $this->formState($fixture);
        $jobs = DB::table('jobs')->count();
        [$started, $bound] = $this->review($fixture, 'forms.visibility', $input);
        $this->assertSame($before, $this->formState($fixture));
        $this->assertSame($jobs, DB::table('jobs')->count());
        $this->assertSame('publish', $bound['preview']['variant']);
        $this->assertSame(['publish', 'no_op'], array_column($bound['preview']['targets'], 'transition'));
        $this->assertSame(['changes' => 1, 'targets' => 2, 'unchanged' => 1], $bound['preview']['counts']);
        $this->assertSame([
            'public_form_and_links_available', 'responses_run_integrations_and_notifications',
            'counts_toward_active_form_limit', 'requires_verified_email',
            'first_publication_follows_native_publishing', 'normal_platform_safety_checks',
        ], $bound['preview']['consequences']);
        $this->decide($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
        $result = $this->retained($fixture, $started['receipt']['operation_id']);
        $this->assertSame('publish', $result['variant']);
        $this->assertSame(['published', 'already_public'], array_column($result['items'], 'outcome'));
        $this->assertSame([$before[0]['definition_revision'] + 1, $before[1]['definition_revision']], array_column($result['items'], 'revision'));
        $published = Form::findOrFail($fixture['form']->id);
        $this->assertSame('public', $published->visibility);
        $this->assertNotNull($published->published_at);
        $this->assertSame($before[1], $this->formState($fixture)[1]);
        $committed = $this->formState($fixture);
        $jobs = DB::table('jobs')->count();
        $this->tool($fixture['tokens']['access_token'], 'forms.visibility', $input)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.receipt.operation_id', $started['receipt']['operation_id'])
            ->assertJsonPath('result.structuredContent.data.result', $result);
        $this->assertSame($committed, $this->formState($fixture));
        $this->assertSame($jobs, DB::table('jobs')->count());
    }

    public function test_publish_asks_for_a_verified_email_through_the_installed_tool_before_any_approval(): void
    {
        $fixture = $this->lifecycleFixture(['visibility' => 'draft', 'published_at' => null]);
        // A connection made before the email was verified; losing verification later ends the connection.
        DB::table('users')->where('id', $fixture['user']->id)->update(['email_verified_at' => null]);
        $input = $this->lifecycleArguments($fixture, 'forms.visibility');
        $input->variant = 'publish';
        $before = $this->formState($fixture);
        $operations = McpOperation::count();
        $this->tool($fixture['tokens']['access_token'], 'forms.visibility', $input)->assertOk()
            ->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'entitlement_required');
        $this->assertSame($operations, McpOperation::count());
        $this->assertSame($before, $this->formState($fixture));
    }

    #[DataProvider('profiles')]
    public function test_true_no_op_requires_approval_and_does_not_repeat_native_callbacks(string $operation): void
    {
        $fixture = $this->lifecycleFixture(['visibility' => 'draft']);
        if ($operation === 'forms.trash') {
            $fixture['form']->delete();
        }
        $before = $this->formState($fixture);
        $jobs = DB::table('jobs')->count();
        $versions = $this->versionIds($fixture);
        $input = $this->lifecycleArguments($fixture, $operation);
        [$started, $bound] = $this->review($fixture, $operation, $input);
        $this->assertSame(['no_change'], $bound['preview']['consequences']);
        $this->assertSame(['changes' => 0, 'targets' => 1, 'unchanged' => 1], $bound['preview']['counts']);
        $this->decide($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
        $result = $this->retained($fixture, $started['receipt']['operation_id']);
        $this->assertSame($operation === 'forms.trash' ? 'already_trashed' : 'already_draft', $result['items'][0]['outcome']);
        $this->tool($fixture['tokens']['access_token'], $operation, $input)->assertOk()
            ->assertJsonPath('result.structuredContent.data.result', $result);
        $this->assertSame($before, $this->formState($fixture));
        $this->assertSame($versions, $this->versionIds($fixture));
        $this->assertSame($jobs, DB::table('jobs')->count());
    }

    #[DataProvider('profiles')]
    public function test_stale_native_revision_cannot_approve_or_silently_become_a_no_op(string $operation): void
    {
        $fixture = $this->lifecycleFixture();
        $input = $this->lifecycleArguments($fixture, $operation);
        [$started, $bound] = $this->review($fixture, $operation, $input);
        $fixture['form']->fresh()->update(['title' => 'An independent native edit']);
        $before = $this->formState($fixture);
        $jobs = DB::table('jobs')->count();
        $this->decide($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
        $record = McpOperation::findOrFail($started['receipt']['operation_id']);
        $this->assertNull($record->committed_at);
        $this->assertNull($record->approval->consumed_at);
        $this->assertSame(0, McpExecutionGrant::where('operation_id', $record->id)->count());
        $input->idempotency_key = (string) Str::uuid();
        $this->tool($fixture['tokens']['access_token'], $operation, $input)->assertOk()
            ->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'stale_proposal');
        $this->assertSame($before, $this->formState($fixture));
        $this->assertSame($jobs, DB::table('jobs')->count());
    }

    public function test_actual_deleting_veto_rolls_back_the_selection_and_does_not_consume_approval(): void
    {
        $fixture = $this->lifecycleFixture(formCount: 2);
        $input = $this->lifecycleArguments($fixture, 'forms.trash');
        [$started, $bound] = $this->review($fixture, 'forms.trash', $input);
        $before = $this->formState($fixture);
        $jobs = DB::table('jobs')->count();
        $dispatcher = Form::getEventDispatcher();
        Form::setEventDispatcher(clone $dispatcher);
        $reject = true;
        $vetoes = 0;
        Form::deleting(function (Form $form) use ($fixture, &$reject, &$vetoes): ?bool {
            if ($reject && $form->id === $fixture['forms'][1]->id) {
                $vetoes++;

                return false;
            }

            return null;
        });
        try {
            $this->decide($fixture, $started, $bound)->assertStatus(500);
            $record = McpOperation::findOrFail($started['receipt']['operation_id']);
            $this->assertSame(1, $vetoes);
            $this->assertSame($before, $this->formState($fixture));
            $this->assertSame($jobs, DB::table('jobs')->count());
            $this->assertNull($record->committed_at);
            $this->assertNull($record->approval->consumed_at);
            $this->assertSame(0, McpExecutionGrant::where('operation_id', $record->id)->count());
            $reject = false;
            $this->decide($fixture, $started, $bound)->assertOk()->assertJsonPath('state', 'succeeded');
            $result = $this->retained($fixture, $record->id);
            $this->assertSame(2, $result['counts']['changes']);
            $this->assertSame($jobs, DB::table('jobs')->count());
            $this->tool($fixture['tokens']['access_token'], 'forms.trash', $input)->assertOk()
                ->assertJsonPath('result.structuredContent.data.result', $result);
            $this->assertSame(1, $vetoes);
        } finally {
            Form::setEventDispatcher($dispatcher);
        }
    }

    public function test_trash_preserves_signed_rows_and_storage_while_native_usage_query_excludes_the_trashed_form(): void
    {
        $fixture = $this->lifecycleFixture();
        DB::table('form_submissions')->where('id', $fixture['rows']['completed'])->update(['is_signed' => true]);
        $fixture['workspace']->forceFill(['storage_used_bytes' => 4096])->save();
        $submissions = $this->submissionState($fixture);
        $beforeUsage = PlanPolicy::signedSubmissionsUsed($fixture['workspace']->fresh());
        $this->assertSame(1, $beforeUsage);
        $this->assertFalse(app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::SubmissionQuota));
        $input = $this->lifecycleArguments($fixture, 'forms.trash');
        [$started, $bound] = $this->review($fixture, 'forms.trash', $input);
        $this->assertSame([], $bound['preview']['quota']);
        $this->decide($fixture, $started, $bound)->assertOk();
        $this->assertSame($beforeUsage - 1, PlanPolicy::signedSubmissionsUsed($fixture['workspace']->fresh()));
        $this->assertSame($submissions, $this->submissionState($fixture));
        $this->assertSame(4096, $fixture['workspace']->fresh()->storage_used_bytes);
        $this->assertSame(0, DB::table('journey_blob_deletions')->count());
        $fixture['form']->fresh()->restore();
        $this->assertSame($beforeUsage, PlanPolicy::signedSubmissionsUsed($fixture['workspace']->fresh()));
        $this->assertSame('trashed', $this->retained($fixture, $started['receipt']['operation_id'])['items'][0]['outcome']);
        $this->assertSame($submissions, $this->submissionState($fixture));
    }

    #[DataProvider('profiles')]
    public function test_exact_twenty_five_target_boundary_is_executed_without_expanding_consent(string $operation): void
    {
        $fixture = $this->lifecycleFixture(formCount: 26);
        $before = $this->formState($fixture);
        $input = $this->lifecycleArguments($fixture, $operation);
        $operations = McpOperation::count();
        $this->tool($fixture['tokens']['access_token'], $operation, $input)->assertOk()
            ->assertJsonPath('result.isError', true);
        $this->assertSame($operations, McpOperation::count());
        $this->assertSame($before, $this->formState($fixture));
        $fixture['forms'] = array_slice($fixture['forms'], 0, 25);
        $input = $this->lifecycleArguments($fixture, $operation);
        [$started, $bound] = $this->review($fixture, $operation, $input);
        $this->assertSame(['changes' => 25, 'targets' => 25, 'unchanged' => 0], $bound['preview']['counts']);
        $this->decide($fixture, $started, $bound)->assertOk();
        $result = $this->retained($fixture, $started['receipt']['operation_id']);
        $this->assertCount(25, $result['items']);
        $this->assertSame(25, $result['counts']['changes']);
        $this->assertSame($before[25], Form::withTrashed()->findOrFail($before[25]['id'])->getAttributes());
    }

    public function test_unpublish_only_save_dependencies_fail_closed_without_disabling_trash(): void
    {
        $this->assertTrue(app(FormTrashTool::class)->ready());
        $this->assertTrue(app(FormUnpublishTool::class)->ready());
        config(['queue.connections.database.retry_after' => 300]);
        $this->assertTrue(app(FormTrashTool::class)->ready());
        $this->assertFalse(app(FormUnpublishTool::class)->ready());
        config(['queue.connections.database.retry_after' => 360, 'formy.moderation.recipient' => null, 'opnform.admin_emails' => []]);
        $this->assertTrue(app(FormTrashTool::class)->ready());
        $this->assertFalse(app(FormUnpublishTool::class)->ready());
        config(['formy.moderation.recipient' => 'ops@example.test']);
        $this->assertTrue(app(FormUnpublishTool::class)->ready());
    }

    #[DataProvider('nativeSaveEvents')]
    public function test_missing_real_save_hook_disables_only_unpublish(string $event): void
    {
        $this->assertTrue(app(FormUnpublishTool::class)->ready());
        Event::forget($event);
        $this->assertTrue(app(FormTrashTool::class)->ready());
        $this->assertFalse(app(FormUnpublishTool::class)->ready());
    }

    public function test_missing_private_execution_disables_both_profiles_without_mutation(): void
    {
        $this->assertTrue(app(FormTrashTool::class)->ready());
        $this->assertTrue(app(FormUnpublishTool::class)->ready());
        $this->app->offsetUnset(McpPrivateExecution::class);
        $this->assertFalse(app(FormTrashTool::class)->ready());
        $this->assertFalse(app(FormUnpublishTool::class)->ready());
    }

    #[DataProvider('profiles')]
    public function test_current_oauth_scope_loss_and_revocation_protect_native_retained_results(string $operation): void
    {
        $fixture = $this->lifecycleFixture();
        [$started, $bound] = $this->review($fixture, $operation, $this->lifecycleArguments($fixture, $operation));
        $this->decide($fixture, $started, $bound)->assertOk();
        $before = $this->formState($fixture);
        $narrowed = $this->formPost('/mcp/oauth/token', [
            'grant_type' => 'refresh_token', 'client_id' => $fixture['client']['client_id'],
            'refresh_token' => $fixture['tokens']['refresh_token'], 'resource' => config('mcp.formy.resource_url'),
            'scope' => 'mcp:use operations.read',
        ])->assertOk()->json('access_token');
        foreach (['operations.status', 'operations.result'] as $id) {
            $this->tool($narrowed, $id, (object) ['operation_id' => $started['receipt']['operation_id']])
                ->assertForbidden()->assertJsonPath('error', 'insufficient_scope');
        }
        $this->browser($fixture['browser'], '/mcp/connections/'.$fixture['tokens']['connection_id'], [], 'DELETE')
            ->assertSuccessful();
        $this->tool($narrowed, 'operations.result', (object) ['operation_id' => $started['receipt']['operation_id']])
            ->assertUnauthorized();
        $this->assertSame($before, $this->formState($fixture));
    }

    public function test_deleted_unpublish_target_allows_fresh_metadata_but_not_retained_content(): void
    {
        $fixture = $this->lifecycleFixture();
        [$started, $bound] = $this->review($fixture, 'forms.visibility', $this->lifecycleArguments($fixture, 'forms.visibility'));
        $this->decide($fixture, $started, $bound)->assertOk();
        $fixture['form']->fresh()->delete();
        $before = $this->formState($fixture);
        $record = (object) ['operation_id' => $started['receipt']['operation_id']];
        $this->tool($fixture['tokens']['access_token'], 'operations.status', $record)->assertOk()
            ->assertJsonPath('result.isError', false)->assertJsonPath('result.structuredContent.data.state', 'succeeded');
        $this->tool($fixture['tokens']['access_token'], 'operations.result', $record)->assertForbidden();
        $this->assertSame($before, $this->formState($fixture));
    }

    #[DataProvider('profiles')]
    public function test_native_epoch_rejects_old_content_without_retrofitting_frozen_results(string $operation): void
    {
        $fixture = $this->lifecycleFixture();
        $input = $this->lifecycleArguments($fixture, $operation);
        [$started, $bound] = $this->review($fixture, $operation, $input);
        $this->decide($fixture, $started, $bound)->assertOk();
        $record = McpOperation::findOrFail($started['receipt']['operation_id']);
        $bytes = $record->getAttributes();
        $before = $this->formState($fixture);
        $this->advance();
        $this->tool($fixture['tokens']['access_token'], 'operations.status', (object) ['operation_id' => $record->id])->assertOk()
            ->assertJsonPath('result.structuredContent.data.state', 'succeeded');
        foreach (['operations.result', $operation] as $id) {
            $arguments = $id === $operation ? $input : (object) ['operation_id' => $record->id];
            $this->tool($fixture['tokens']['access_token'], $id, $arguments)->assertOk()
                ->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'stale_proposal');
        }
        $this->assertSame($bytes, $record->fresh()->getAttributes());
        $this->assertSame($before, $this->formState($fixture));
    }

    #[DataProvider('profiles')]
    public function test_post_boot_configuration_drift_cannot_use_cached_capability_to_admit_mutation(string $operation): void
    {
        $fixture = $this->lifecycleFixture();
        $before = $this->formState($fixture);
        $count = McpOperation::count();
        config(['plans.tiers.free.limits.fields_per_form' => 29]);
        $this->assertTrue(app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::FormDefinition));
        $this->tool($fixture['tokens']['access_token'], $operation, $this->lifecycleArguments($fixture, $operation))
            ->assertOk()->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'operation_unavailable');
        $this->assertSame($count, McpOperation::count());
        $this->assertSame($before, $this->formState($fixture));
    }

    public function test_new_native_dependency_stales_an_approved_trash_selection(): void
    {
        $fixture = $this->lifecycleFixture();
        [$started, $bound] = $this->review($fixture, 'forms.trash', $this->lifecycleArguments($fixture, 'forms.trash'));
        FormIntegration::create([
            'form_id' => $fixture['form']->id, 'integration_id' => 'webhook',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => ['webhook_url' => 'https://example.test/never-dispatched'],
        ]);
        $before = $this->formState($fixture);
        $this->decide($fixture, $started, $bound)->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
        $this->assertSame($before, $this->formState($fixture));
        $this->assertSame(1, $fixture['form']->integrations()->count());
        Http::assertNothingSent();
    }

    #[DataProvider('profiles')]
    public function test_closed_input_never_admits_missing_revisions_or_wider_lifecycle_variants(string $operation): void
    {
        $fixture = $this->lifecycleFixture();
        $before = $this->formState($fixture);
        $count = McpOperation::count();
        $inputs = [];
        $input = $this->lifecycleArguments($fixture, $operation);
        $input->variant = $operation === 'forms.visibility' ? 'closed' : 'force_delete';
        $inputs[] = $input;
        foreach ([null, 0, '1'] as $revision) {
            $input = $this->lifecycleArguments($fixture, $operation);
            $input->targets[0]->expected_revision = $revision;
            $inputs[] = $input;
        }
        $input = $this->lifecycleArguments($fixture, $operation);
        unset($input->targets[0]->expected_revision);
        $inputs[] = $input;
        $input = $this->lifecycleArguments($fixture, $operation);
        $input->approved = true;
        $inputs[] = $input;
        $input = $this->lifecycleArguments($fixture, $operation);
        $input->targets[] = clone $input->targets[0];
        $inputs[] = $input;
        foreach ($inputs as $input) {
            $this->tool($fixture['tokens']['access_token'], $operation, $input)->assertOk()
                ->assertJsonPath('result.isError', true)
                ->assertJsonMissingPath('result.structuredContent.data.receipt');
        }
        $this->assertSame($count, McpOperation::count());
        $this->assertSame($before, $this->formState($fixture));
    }

    #[DataProvider('profiles')]
    public function test_original_historical_and_current_field_guards_remain_required_for_retained_content(string $operation): void
    {
        $fixture = $this->lifecycleFixture([
            'properties' => [['id' => 'original', 'type' => 'text', 'name' => 'Original']],
        ]);
        [$started, $bound] = $this->review($fixture, $operation, $this->lifecycleArguments($fixture, $operation));
        $this->decide($fixture, $started, $bound)->assertOk();
        $record = McpOperation::findOrFail($started['receipt']['operation_id']);
        $original = $this->retained($fixture, $record->id);
        $proposal = app(StoredOperation::class)->proposal($record);
        $this->assertSame(['original'], $proposal->fields[0]->field_ids);
        $form = $fixture['form']->fresh();
        if ($form->trashed()) {
            $form->restore();
        }
        foreach (['original', 'current', null] as $locked) {
            $form->update([
                'properties' => [['id' => 'current', 'type' => 'text', 'name' => 'Current', 'ai_locked' => $locked === 'current']],
                'removed_properties' => [['id' => 'original', 'type' => 'text', 'name' => 'Original', 'ai_locked' => $locked === 'original']],
            ]);
            $before = $this->formState($fixture);
            $jobs = DB::table('jobs')->count();
            if ($locked === null) {
                $this->assertSame($original, $this->retained($fixture, $record->id));
            } else {
                $this->tool($fixture['tokens']['access_token'], 'operations.result', (object) ['operation_id' => $record->id])
                    ->assertOk()->assertJsonPath('result.isError', true)
                    ->assertJsonMissingPath('result.structuredContent.data.result');
            }
            $this->assertSame($before, $this->formState($fixture));
            $this->assertSame($jobs, DB::table('jobs')->count());
            $this->assertEquals($proposal->value(), app(StoredOperation::class)->proposal($record->fresh())->value());
        }
    }

    public function test_missing_explicit_operation_read_grant_never_advertises_or_admits_lifecycle_writes(): void
    {
        $fixture = $this->fixture(
            ['visibility' => 'public'],
            ['forms.metadata.read', 'forms.delete', 'forms.publish'],
        );
        $names = array_column($this->rpc($fixture['tokens']['access_token'], 'tools/list')->assertOk()->json('result.tools'), 'name');
        $before = $this->formState($fixture);
        $count = McpOperation::count();
        foreach (['forms.trash', 'forms.visibility'] as $operation) {
            $this->assertNotContains($this->toolName($operation), $names);
            $this->tool($fixture['tokens']['access_token'], $operation, $this->lifecycleArguments($fixture, $operation))
                ->assertBadRequest();
        }
        $this->assertSame($count, McpOperation::count());
        $this->assertSame($before, $this->formState($fixture));
    }

    public function test_current_native_second_factor_is_required_by_the_real_approval_endpoint(): void
    {
        $fixture = $this->fixture(['visibility' => 'public'], self::GRANTS, mfa: true);
        [$started, $bound] = $this->review($fixture, 'forms.visibility', $this->lifecycleArguments($fixture, 'forms.visibility'));
        $before = $this->formState($fixture);
        $this->assertTrue($bound['verification']['two_factor_required']);
        $this->decide($fixture, $started, $bound)->assertForbidden()->assertJsonPath('error', 'reauthentication_required');
        $this->assertSame($before, $this->formState($fixture));
        $this->decide($fixture, $started, $bound, [
            'two_factor_code' => $fixture['user']->makeTwoFactorCode(),
        ])->assertOk()->assertJsonPath('state', 'succeeded');
        $this->assertSame('unpublished', $this->retained($fixture, $started['receipt']['operation_id'])['items'][0]['outcome']);
    }

    #[DataProvider('unavailableBoots')]
    public function test_actual_fresh_boot_preserves_native_module_and_public_defaults(string $case, array $ready, bool $resource): void
    {
        $process = new Process([
            PHP_BINARY, '-d', 'memory_limit=-1', 'tests/Postgres/native-lifecycle-callback-worker.php', 'probe', $case,
        ], base_path(), timeout: 60);
        $process->mustRun();
        $observed = json_decode(trim($process->getOutput()), true, 32, JSON_THROW_ON_ERROR);
        $this->assertSame($ready, $observed['ready']);
        $this->assertSame($resource, $observed['resource']);
        $this->assertFalse($observed['artifacts']);
        $this->assertFalse($observed['profiles'][EntitlementProfile::SubmissionQuota->value]);
        if ($case === 'native-off') {
            $this->assertSame([false], array_values(array_unique($observed['profiles'])));
        }
        if ($case === 'module-off') {
            $this->assertSame([], $observed['modules']);
            $this->assertFalse($observed['admission']);
        }
        if (in_array('forms.create', $ready, true)) {
            $this->assertNotEmpty($observed['readiness_queries']);
            foreach ($observed['readiness_queries'] as $query) {
                $this->assertMatchesRegularExpression('/^select\\b.*\\bpg_(class|attribute|index)\\b/is', $query['query']);
                $this->assertStringNotContainsString('from "mcp_form_creation_claims"', $query['query']);
                $this->assertStringNotContainsString('from "forms"', $query['query']);
            }
        } else {
            $this->assertSame([], $observed['readiness_queries']);
        }
    }

    private function lifecycleFixture(array $attributes = [], int $formCount = 1): array
    {
        return $this->fixture(array_replace([
            'visibility' => 'public', 'published_at' => now()->subWeek(),
        ], $attributes), self::GRANTS, $formCount);
    }

    private function lifecycleArguments(array $fixture, string $operation): stdClass
    {
        return (object) [
            'operation' => $operation, 'workspace_id' => $fixture['workspace']->id,
            'variant' => $operation === 'forms.visibility' ? 'draft' : (count($fixture['forms']) === 1 ? 'single' : 'trash'),
            'targets' => array_reverse(array_map(static fn (Form $form): stdClass => (object) [
                'form_id' => $form->id,
                'expected_revision' => Form::withTrashed()->findOrFail($form->id)->definition_revision,
            ], $fixture['forms'])),
            'idempotency_key' => (string) Str::uuid(),
        ];
    }

    private function review(array $fixture, string $operation, stdClass $input, string $era = '2026-07-28'): array
    {
        $started = $this->tool($fixture['tokens']['access_token'], $operation, $input, $era)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.receipt.state', 'awaiting_approval')
            ->assertJsonPath('result.structuredContent.data.result', null)
            ->json('result.structuredContent.data');
        parse_str(parse_url($started['approval']['url'], PHP_URL_FRAGMENT), $fragment);
        $bound = $this->browser($fixture['browser'], '/mcp/approvals/'.$started['approval']['approval_id'].'/bind', [
            'handoff' => $fragment['handoff'],
        ])->assertOk()->assertJsonPath('effect', 'not_executed')->json();

        return [$started, $bound];
    }

    private function decide(array $fixture, array $started, array $bound, array $verification = []): TestResponse
    {
        return $this->browser($fixture['browser'], '/mcp/approvals/'.$started['approval']['approval_id'].'/decision', [
            'decision' => 'approve', 'decision_token' => $bound['decision_token'],
            ...array_replace(['password' => 'Abcd@1234'], $verification),
        ]);
    }

    private function retained(array $fixture, string $operationId, string $era = '2026-07-28'): array
    {
        return $this->tool($fixture['tokens']['access_token'], 'operations.result', (object) [
            'operation_id' => $operationId,
        ], $era)->assertOk()->assertJsonPath('result.isError', false)->json('result.structuredContent.data.result');
    }

    private function formState(array $fixture): array
    {
        return Form::withTrashed()->whereKey(array_map(fn (Form $form) => $form->id, $fixture['forms']))
            ->orderBy('id')->get()->map(fn (Form $form) => $form->getAttributes())->all();
    }

    private function versionIds(array $fixture): array
    {
        return FormVersion::whereIn('form_id', array_column($this->formState($fixture), 'id'))->orderBy('id')->pluck('id')->all();
    }

    private function submissionState(array $fixture): array
    {
        return DB::table('form_submissions')->whereIn('form_id', array_map(fn (Form $form) => $form->id, $fixture['forms']))
            ->orderBy('id')->get()->map(fn ($row) => (array) $row)->all();
    }

    public static function profilesAndEras(): array
    {
        $cases = [];
        foreach (['forms.trash', 'forms.visibility'] as $operation) {
            foreach (['2026-07-28', '2025-11-25', '2025-06-18'] as $era) {
                $cases[$operation.' '.$era] = [$operation, $era];
            }
        }

        return $cases;
    }

    public static function profiles(): array
    {
        return [['forms.trash'], ['forms.visibility']];
    }

    public static function nativeSaveEvents(): array
    {
        return [[FormSaved::class], [JobQueueing::class], [JobFailed::class]];
    }

    public static function unavailableBoots(): array
    {
        return [
            ['qualified', ['forms.create', 'forms.trash', 'forms.visibility'], true],
            ['native-off', [], true],
            ['module-off', [], true],
            ['public-off', ['forms.create', 'forms.trash', 'forms.visibility'], false],
        ];
    }
}
