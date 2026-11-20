<?php

namespace Tests\Postgres;

use App\Models\Forms\FormVersion;
use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementManifest;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementState;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Tests\Helpers\NativeEntitlementHttpTestCase;

final class NativeEntitlementEpochTest extends NativeEntitlementHttpTestCase
{
    public function test_real_epoch_command_requires_both_maintenance_and_explicit_writer_drain_acknowledgement(): void
    {
        $before = (array) DB::table('native_entitlement_policy_state')->where('id', 1)->first();
        $this->assertSame(1, Artisan::call('native-entitlements:advance'));
        $this->assertSame(1, Artisan::call('native-entitlements:advance', ['--acknowledge-writer-drain' => true]));
        $this->assertStringContainsString('writer drain', Artisan::output());
        $this->assertSame(0, Artisan::call('down'));
        try {
            $this->assertSame(1, Artisan::call('native-entitlements:advance'));
            $this->assertSame($before, (array) DB::table('native_entitlement_policy_state')->where('id', 1)->first());
        } finally {
            $this->assertSame(0, Artisan::call('up'));
        }
        try {
            app(NativeEntitlementState::class)->advanceAfterDrain();
            $this->fail('Native epoch service advanced outside maintenance.');
        } catch (EntitlementException $exception) {
            $this->assertSame(EntitlementFailure::IncompatiblePrefix, $exception->failure);
        }
        $this->assertSame($before, (array) DB::table('native_entitlement_policy_state')->where('id', 1)->first());
    }

    public function test_epoch_service_refuses_an_outer_transaction_even_after_acknowledged_maintenance(): void
    {
        $before = (array) DB::table('native_entitlement_policy_state')->where('id', 1)->first();
        $this->assertSame(0, Artisan::call('down'));
        DB::beginTransaction();
        try {
            app(NativeEntitlementState::class)->advanceAfterDrain();
            $this->fail('The operator advance widened an active transaction.');
        } catch (EntitlementException $exception) {
            $this->assertSame(EntitlementFailure::IncompatiblePrefix, $exception->failure);
        } finally {
            DB::rollBack();
            $this->assertSame(0, Artisan::call('up'));
        }
        $this->assertSame($before, (array) DB::table('native_entitlement_policy_state')->where('id', 1)->first());
    }

    public function test_real_advance_adopts_private_configuration_and_stales_old_native_content_without_retrofit(): void
    {
        $fixture = $this->fixture();
        $token = $fixture['tokens']['access_token'];
        $input = $this->arguments($fixture);
        $started = $this->tool($token, 'forms.fields.draft', $input)->assertOk()
            ->assertJsonPath('result.isError', false)->json('result.structuredContent.data');
        $operation = McpOperation::findOrFail($started['receipt']['operation_id']);
        $witness = app(StoredOperation::class)->proposal($operation)->entitlementWitness;
        $record = $operation->getAttributes();
        $form = $fixture['form']->fresh()->getAttributes();
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        $jobs = DB::table('jobs')->count();
        $before = DB::table('native_entitlement_policy_state')->where('id', 1)->first();
        config(['plans.tiers.free.limits.fields_per_form' => 29]);
        $this->assertNotSame($before->config_fingerprint, app(NativeEntitlementManifest::class)->fingerprint());
        $this->assertSame($before->operator_revision + 1, $this->advance());
        $after = DB::table('native_entitlement_policy_state')->where('id', 1)->first();
        $this->assertSame(app(NativeEntitlementManifest::class)->fingerprint(), $after->config_fingerprint);
        $this->assertSame($before->global_flag_revision, $after->global_flag_revision);
        $this->assertSame(EntitlementProfile::WRITER_GENERATION, $after->writer_generation);
        $set = new EntitlementReadSet(
            EntitlementProfile::FormDefinition,
            [$fixture['workspace']->id],
            [$fixture['form']->id => $fixture['workspace']->id],
        );
        try {
            app(NativeEntitlementRoots::class)->run($set, [$fixture['user']->id], fn ($scope) => $scope->assertWitness($witness));
            $this->fail('A prior native witness survived the operator epoch advance.');
        } catch (EntitlementException $exception) {
            $this->assertSame(EntitlementFailure::HistoryChanged, $exception->failure);
        }
        $this->tool($token, 'operations.status', (object) ['operation_id' => $operation->id])->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.state', 'succeeded');
        $this->tool($token, 'operations.result', (object) ['operation_id' => $operation->id])->assertOk()
            ->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'stale_proposal')
            ->assertDontSee('Full name', false)
            ->assertDontSee('config_fingerprint', false);
        $this->tool($token, 'forms.fields.draft', $input)->assertOk()
            ->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'stale_proposal');
        $this->assertSame($record, $operation->fresh()->getAttributes());
        $this->assertEquals($witness->value(), app(StoredOperation::class)->proposal($operation->fresh())->entitlementWitness->value());
        $this->assertSame($form, $fixture['form']->fresh()->getAttributes());
        $this->assertSame($history, FormVersion::where('form_id', $fixture['form']->id)->count());
        $this->assertSame($jobs, DB::table('jobs')->count());
    }

    public function test_real_browser_approval_rejects_a_frozen_pre_epoch_proposal_without_consuming_its_proof(): void
    {
        $fixture = $this->fixture();
        $input = $this->arguments($fixture, changes: ['changes' => [[
            'kind' => 'update', 'field_id' => 'name', 'patch' => ['help' => 'Read https://example.test/terms'],
        ]]]);
        $started = $this->tool($fixture['tokens']['access_token'], 'forms.fields.draft', $input)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.receipt.state', 'awaiting_approval')
            ->json('result.structuredContent.data');
        $operation = McpOperation::findOrFail($started['receipt']['operation_id']);
        $record = $operation->getAttributes();
        $form = $fixture['form']->fresh()->getAttributes();
        parse_str(parse_url($started['approval']['url'], PHP_URL_FRAGMENT), $fragment);
        $bound = $this->browser($fixture['browser'], '/mcp/approvals/'.$started['approval']['approval_id'].'/bind', [
            'handoff' => $fragment['handoff'],
        ])->assertOk();
        $this->advance();
        $this->browser($fixture['browser'], '/mcp/approvals/'.$started['approval']['approval_id'].'/decision', [
            'decision' => 'approve', 'decision_token' => $bound->json('decision_token'), 'password' => 'Abcd@1234',
        ])->assertStatus(409)->assertJsonPath('error', 'stale_proposal');
        $this->assertNull($operation->fresh()->approval->consumed_at);
        $after = $operation->fresh()->getAttributes();
        $this->assertSame('stale', $after['state']);
        $this->assertSame('stale_proposal', $after['failure_code']);
        $this->assertNotNull($after['completed_at']);
        $this->assertNotNull($after['cancel_requested_at']);
        $transition = array_flip(['state', 'failure_code', 'completed_at', 'cancel_requested_at', 'updated_at']);
        $this->assertSame(array_diff_key($record, $transition), array_diff_key($after, $transition));
        $this->assertSame($form, $fixture['form']->fresh()->getAttributes());
        $this->tool($fixture['tokens']['access_token'], 'operations.status', (object) ['operation_id' => $operation->id])
            ->assertOk()->assertJsonPath('result.structuredContent.data.state', 'stale');
    }
}
