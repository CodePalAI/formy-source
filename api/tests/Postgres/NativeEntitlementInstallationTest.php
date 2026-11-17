<?php

namespace Tests\Postgres;

use App\Jobs\Forms\CheckFormSafety;
use App\Models\Folder;
use App\Models\Forms\Form;
use App\Models\Forms\FormVersion;
use App\Models\Mcp\McpOperation;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpOAuthPolicyLifecycle;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Runtime\McpOperationInstallation;
use App\Service\Mcp\Runtime\McpReadRegistry;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\PlanPolicy;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Foundation\Application;
use Illuminate\Queue\Events\JobQueueing;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use stdClass;
use Tests\Helpers\NativeEntitlementHttpTestCase;
use Tests\Helpers\NativeEntitlementInstallation;
use Tests\Helpers\McpDraftLogic;
use Tests\Helpers\McpDraftOptions;
use Tests\Helpers\McpManagedInstallation;
use Tests\Helpers\McpOAuth;

final class NativeEntitlementInstallationTest extends NativeEntitlementHttpTestCase
{
    public function createApplication(): Application
    {
        if (! in_array($this->name(), [
            'test_actual_provider_sdk_logic_assignment_replacement_clear_and_no_op_preserve_native_receipts',
            'test_actual_provider_sdk_select_options_replace_atomically_and_keep_exact_native_and_approval_receipts',
        ], true) && ! str_contains($this->name(), 'folder')) {
            return parent::createApplication();
        }

        $overrides = ['mcp.formy.runtime.max_response_bytes' => 65536];
        if ($this->name() === 'test_folder_source_budget_rejects_before_metadata_fetch_including_lookahead') {
            $overrides['mcp.formy.runtime.max_source_bytes'] = 1024;
        }

        return NativeEntitlementInstallation::boot($overrides, installed: true);
    }

    #[DataProvider('eras')]
    public function test_actual_first_provider_oauth_sdk_writes_all_four_drafts_and_retains_real_results(string $version): void
    {
        $fixture = $this->fixture();
        $form = $fixture['form'];
        $token = $fixture['tokens']['access_token'];
        $this->assertCount(4, app(McpOperationInstallation::class)->registry->ready());
        $names = array_column($this->rpc($token, 'tools/list', [], $version)->assertOk()->json('result.tools'), 'name');
        foreach (['forms.fields.draft', 'forms.settings.draft', 'forms.calculations.draft', 'forms.logic.draft'] as $id) {
            $this->assertContains($this->toolName($id), $names);
        }
        foreach (['forms.trash', 'forms.visibility', 'submissions.export'] as $id) {
            $this->assertNotContains($this->toolName($id), $names);
        }
        $savedScopes = $queuedScopes = [];
        Form::updating(function (Form $model) use ($form, &$savedScopes): void {
            if ($model->id === $form->id) {
                $savedScopes[] = app(NativeEntitlementRoots::class)->current()?->witness()->profile;
            }
        });
        Event::listen(JobQueueing::class, function (JobQueueing $event) use ($form, &$queuedScopes): void {
            if ($event->job instanceof CheckFormSafety && $event->job->formId === $form->id) {
                $queuedScopes[] = [DB::transactionLevel(), app(NativeEntitlementRoots::class)->current()];
            }
        });
        $first = null;
        foreach ([
            'forms.fields.draft' => ['changes' => [['kind' => 'update', 'field_id' => 'name', 'patch' => ['name' => 'Full name']]]],
            'forms.settings.draft' => ['changes' => [['setting' => 'set_experience.submit_button_text', 'value' => 'Send now']]],
            'forms.calculations.draft' => ['changes' => [['field_id' => 'total', 'formula' => '{amount} * 3']]],
            'forms.logic.draft' => ['field_ids' => ['name']],
        ] as $id => $change) {
            $input = $this->arguments($fixture, $id, $change);
            if ($id === 'forms.logic.draft') {
                unset($input->changes);
            }
            $history = FormVersion::where('form_id', $form->id)->count();
            $jobs = DB::table('jobs')->count();
            $started = $this->tool($token, $id, $input, $version)->assertOk()
                ->assertJsonPath('result.isError', false)
                ->assertJsonPath('result.structuredContent.data.receipt.state', 'succeeded')
                ->assertJsonPath('result.structuredContent.data.result.state', 'saved')
                ->json('result.structuredContent.data');
            $operation = McpOperation::findOrFail($started['receipt']['operation_id']);
            $this->assertSame(EntitlementProfile::FormDefinition, app(StoredOperation::class)->proposal($operation)->entitlementWitness->profile);
            $this->assertSame($input->expected_revision + 1, $form->fresh()->definition_revision);
            $this->assertSame($history + 1, FormVersion::where('form_id', $form->id)->count());
            $this->assertSame($jobs + 1, DB::table('jobs')->count());
            $this->assertSame($form->fresh()->definition_revision, $started['result']['data']['revision']);
            $this->assertSame($form->fresh()->definitionEtag(), $started['result']['data']['etag']);
            $retained = $this->tool($token, 'operations.result', (object) ['operation_id' => $operation->id], $version)
                ->assertOk()->assertJsonPath('result.isError', false)
                ->json('result.structuredContent.data.result');
            $this->assertSame($started['result'], $retained);
            $this->tool($token, $id, $input, $version)->assertOk()
                ->assertJsonPath('result.structuredContent.data.receipt.operation_id', $operation->id);
            $this->assertSame($history + 1, FormVersion::where('form_id', $form->id)->count());
            $this->assertSame($jobs + 1, DB::table('jobs')->count());
            $first ??= ['input' => $input, 'operation' => $operation, 'result' => $retained];
        }
        $this->assertSame(array_fill(0, 4, EntitlementProfile::FormDefinition), $savedScopes);
        $this->assertSame(array_fill(0, 4, [0, null]), $queuedScopes);
        $this->assertSame('Full name', $form->fresh()->properties[0]['name']);
        $this->assertArrayNotHasKey('logic', $form->fresh()->properties[0]);
        $this->assertSame('{amount} * 3', $form->fresh()->properties[2]['formula']);
        $this->assertSame('Send now', $form->fresh()->submit_button_text);
        $this->tool($token, 'operations.result', (object) ['operation_id' => $first['operation']->id], $version)
            ->assertOk()->assertJsonPath('result.structuredContent.data.result', $first['result']);
        $beforeNoOp = $form->fresh()->getAttributes();
        $history = FormVersion::where('form_id', $form->id)->count();
        $jobs = DB::table('jobs')->count();
        $this->tool($token, 'forms.fields.draft', $this->arguments($fixture), $version)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.result.state', 'unchanged')
            ->assertJsonPath('result.structuredContent.data.result.data.status', 'no_op');
        $this->assertSame($beforeNoOp, $form->fresh()->getAttributes());
        $this->assertSame($history, FormVersion::where('form_id', $form->id)->count());
        $this->assertSame($jobs, DB::table('jobs')->count());
        $this->assertCount(4, $savedScopes);
        $this->assertCount(4, $queuedScopes);

        config(['mcp.formy.operations.admission_enabled' => false]);
        $paused = array_column($this->rpc($token, 'tools/list', [], $version)->assertOk()->json('result.tools'), 'name');
        $this->assertNotContains($this->toolName('forms.fields.draft'), $paused);
        $this->assertContains($this->toolName('operations.result'), $paused);
        $this->tool($token, 'forms.fields.draft', $first['input'], $version)->assertBadRequest()
            ->assertJsonPath('error.code', -32602);
        $this->tool($token, 'operations.result', (object) ['operation_id' => $first['operation']->id], $version)
            ->assertOk()->assertJsonPath('result.structuredContent.data.result', $first['result']);
        $this->assertSame(0, Artisan::call('queue:work', [
            'connection' => 'database', '--queue' => 'native-capability', '--stop-when-empty' => true,
            '--tries' => 1, '--sleep' => 0, '--timeout' => 10,
        ]));
        $this->assertSame(0, DB::table('jobs')->where('queue', 'native-capability')->count());
    }

    #[DataProvider('eras')]
    public function test_actual_sdk_workspace_read_uses_current_roots_without_submission_quota(string $version): void
    {
        $fixture = $this->fixture();
        $token = $fixture['tokens']['access_token'];
        $profiles = [];
        DB::listen(function (QueryExecuted $event) use (&$profiles): void {
            if (str_contains($event->sql, 'from "form_submissions"') || str_contains($event->sql, 'from "form_versions"')) {
                $profiles[] = app(NativeEntitlementRoots::class)->current()?->witness()->profile;
            }
        });
        $this->assertContains(
            $this->toolName('submissions.analytics'),
            array_column($this->rpc($token, 'tools/list', [], $version)->assertOk()->json('result.tools'), 'name'),
        );
        $this->tool($token, 'submissions.query', $this->query($fixture, 'partial'), $version)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.items.0.submission_id', $fixture['rows']['partial']);
        $this->tool($token, 'submissions.analytics', $this->summary($fixture), $version)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.groups.0.metrics.0.value', '12');
        $this->tool($token, 'forms.history.read', (object) [
            'workspace_id' => $fixture['workspace']->id, 'form_id' => $fixture['form']->id,
            'limit' => 10, 'cursor' => null,
        ], $version)->assertOk()->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.items.0.form_id', $fixture['form']->id)
            ->assertJsonMissingPath('result.structuredContent.data.items.0.snapshot');
        $this->assertNotEmpty($profiles);
        $this->assertSame([EntitlementProfile::WorkspaceRead], array_values(array_unique($profiles, SORT_REGULAR)));
        $this->assertFalse(app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::SubmissionQuota));

        $fixture['subscription']->update(['status' => 'canceled']);
        $this->tool($token, 'submissions.query', $this->query($fixture, 'partial'), $version)->assertOk()
            ->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'entitlement_required');
        $this->tool($token, 'submissions.query', $this->query($fixture, 'completed'), $version)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.items.0.submission_id', $fixture['rows']['completed']);
        $this->tool($token, 'forms.fields.draft', $this->arguments($fixture), $version)->assertOk()
            ->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.receipt.state', 'succeeded');
    }

    public function test_post_boot_native_configuration_drift_cannot_use_the_verified_capability_to_write(): void
    {
        $fixture = $this->fixture();
        $before = $fixture['form']->fresh()->getAttributes();
        $history = FormVersion::where('form_id', $fixture['form']->id)->count();
        $operations = McpOperation::count();
        config(['plans.tiers.free.limits.fields_per_form' => 29]);
        $this->assertTrue(app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::FormDefinition));
        $this->tool($fixture['tokens']['access_token'], 'forms.fields.draft', $this->arguments($fixture))
            ->assertOk()->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'operation_unavailable')
            ->assertDontSee('config_fingerprint', false);
        $this->assertSame($before, $fixture['form']->fresh()->getAttributes());
        $this->assertSame($history, FormVersion::where('form_id', $fixture['form']->id)->count());
        $this->assertSame($operations, McpOperation::count());
    }

    public function test_live_oauth_scope_loss_and_revocation_apply_to_installed_native_outcomes(): void
    {
        $fixture = $this->fixture();
        $token = $fixture['tokens']['access_token'];
        $started = $this->tool($token, 'forms.fields.draft', $this->arguments($fixture))->assertOk()
            ->assertJsonPath('result.isError', false)->json('result.structuredContent.data');
        $operation = $started['receipt']['operation_id'];
        $narrowed = $this->formPost('/mcp/oauth/token', [
            'grant_type' => 'refresh_token', 'client_id' => $fixture['client']['client_id'],
            'refresh_token' => $fixture['tokens']['refresh_token'], 'resource' => config('mcp.formy.resource_url'),
            'scope' => 'mcp:use operations.read',
        ])->assertOk()->json('access_token');
        foreach (['operations.status', 'operations.result'] as $id) {
            $this->tool($narrowed, $id, (object) ['operation_id' => $operation])->assertForbidden()
                ->assertJsonPath('error', 'insufficient_scope');
        }
        $this->browser($fixture['browser'], '/mcp/connections/'.$fixture['tokens']['connection_id'], [], 'DELETE')
            ->assertSuccessful();
        $this->tool($narrowed, 'operations.result', (object) ['operation_id' => $operation])->assertUnauthorized();
        $this->assertSame('Full name', $fixture['form']->fresh()->properties[0]['name']);
    }

    #[DataProvider('eras')]
    public function test_actual_folder_read_lists_only_metadata_under_workspace_roots_in_every_era(string $version): void
    {
        $fixture = $this->folderFixture();
        Form::factory()->forWorkspace($fixture['workspace'])->createdBy($fixture['user'])->create([
            'folder_id' => $fixture['folders'][0]->id, 'title' => 'FOLDER_PRIVATE_CONTAINED_TITLE',
            'properties' => [['id' => 'name', 'type' => 'text', 'name' => 'FOLDER_PRIVATE_FIELD']],
        ]);
        $connection = $this->folderConnection($fixture);
        $token = $connection['tokens']['access_token'];
        $queries = $profiles = [];
        DB::listen(function (QueryExecuted $event) use (&$queries, &$profiles): void {
            $queries[] = $event->sql;
            if (str_contains($event->sql, 'from "folders"')) {
                $profiles[] = app(NativeEntitlementRoots::class)->current()?->witness()->profile;
            }
        });
        $catalog = $this->rpc($token, 'tools/list', [], $version)->assertOk();
        $tools = array_column($catalog->json('result.tools'), null, 'name');
        $this->assertArrayHasKey('formy_list_folders', $tools);
        $this->assertTrue($tools['formy_list_folders']['annotations']['readOnlyHint']);
        $this->assertFalse($tools['formy_list_folders']['inputSchema']['additionalProperties']);
        $arguments = (object) ['workspace_id' => $fixture['workspace']->id, 'limit' => 1, 'cursor' => null];
        $seen = [];
        do {
            $response = $this->tool($token, 'workspaces.folders.read', $arguments, $version)->assertOk()
                ->assertJsonPath('result.isError', false)->assertDontSee('FOLDER_PRIVATE', false);
            $this->assertLessThanOrEqual(65536, strlen($response->getContent()));
            $items = $response->json('result.structuredContent.data.items');
            $this->assertCount(1, $items);
            $this->assertSame(['folder_id', 'workspace_id', 'name', 'color', 'position'], array_keys($items[0]));
            $seen[] = $items[0];
            $arguments->cursor = $response->json('result.structuredContent.data.next_cursor');
            $this->assertLessThanOrEqual(3, count($seen));
        } while ($arguments->cursor !== null);
        $this->assertSame(array_map(fn (Folder $folder) => [
            'folder_id' => $folder->id, 'workspace_id' => $fixture['workspace']->id,
            'name' => $folder->name, 'color' => $folder->color, 'position' => $folder->position,
        ], $fixture['folders']), $seen);
        $this->assertNotEmpty($profiles);
        $this->assertSame([EntitlementProfile::WorkspaceRead], array_values(array_unique($profiles, SORT_REGULAR)));
        foreach ($queries as $query) {
            $this->assertDoesNotMatchRegularExpression('/forms_count|from\\s+"(?:form_submissions|form_versions)"/i', $query);
            if (str_contains($query, 'from "forms"')) {
                $this->assertContains($query, [
                    'select "workspace_id", "id" from "forms" where 0 = 1 order by "id" asc',
                    'select "id" from "forms" where 0 = 1 order by "id" asc for update',
                ]);
            }
            if (str_contains($query, 'from "folders"')) {
                $this->assertDoesNotMatchRegularExpression('/\\b(?:count|sum|avg|min|max)\\s*\\(/i', $query);
            }
            $this->assertDoesNotMatchRegularExpression('/^(?:insert into|update|delete from)\\s+"(?:folders|forms|form_submissions|jobs|mcp_operations)"/i', $query);
        }
    }

    #[DataProvider('folderRolesAndTiers')]
    public function test_actual_folder_read_preserves_native_membership_on_every_plan(string $role, string $tier): void
    {
        $fixture = $this->folderFixture($role, $tier);
        $connection = $this->folderConnection($fixture);
        $this->assertSame($tier, PlanPolicy::tierForWorkspace($fixture['workspace']));
        $this->assertSame($role, $fixture['workspace']->users()->whereKey($fixture['user']->id)->value('user_workspace.role'));
        $this->assertTrue(Gate::forUser($fixture['user'])->allows('ownsWorkspace', $fixture['workspace']));
        $this->tool($connection['tokens']['access_token'], 'workspaces.folders.read', (object) [
            'workspace_id' => $fixture['workspace']->id, 'limit' => 50, 'cursor' => null,
        ])->assertOk()->assertJsonPath('result.isError', false)->assertJsonCount(3, 'result.structuredContent.data.items');
        $this->assertFalse(app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::SubmissionQuota));
    }

    public function test_actual_folder_read_uses_owns_workspace_not_a_substitute_view_gate(): void
    {
        $fixture = $this->folderFixture();
        $connection = $this->folderConnection($fixture);
        $deny = 'view';
        Gate::before(static function (User $actor, string $ability) use (&$deny): ?bool {
            return $ability === $deny ? false : null;
        });
        $input = (object) ['workspace_id' => $fixture['workspace']->id, 'limit' => 1, 'cursor' => null];
        $token = $connection['tokens']['access_token'];
        $this->tool($token, 'workspaces.folders.read', $input)->assertOk()->assertJsonPath('result.isError', false);
        $deny = 'ownsWorkspace';
        $catalog = $this->rpc($token, 'tools/list')->assertOk();
        $this->assertNotContains('formy_list_folders', array_column($catalog->json('result.tools'), 'name'));
        $this->tool($token, 'workspaces.folders.read', $input)->assertOk()->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'forbidden');
    }

    #[DataProvider('folderPolicyFaults')]
    public function test_folder_read_hides_and_denies_an_absent_or_replaced_canonical_policy(bool $replace): void
    {
        $fixture = $this->folderFixture();
        $connection = $this->folderConnection($fixture);
        $token = $connection['tokens']['access_token'];
        $input = (object) ['workspace_id' => $fixture['workspace']->id, 'limit' => 1, 'cursor' => null];
        $this->tool($token, 'workspaces.folders.read', $input)->assertOk()->assertJsonPath('result.isError', false);
        $policies = app(McpOperationPolicies::class);
        $property = new \ReflectionProperty($policies, 'policies');
        $entries = $property->getValue($policies);
        if ($replace) {
            $entries['workspaces.folders.read'] = clone $entries['workspaces.folders.read'];
        } else {
            unset($entries['workspaces.folders.read']);
        }
        $property->setValue($policies, $entries);
        $catalog = $this->rpc($token, 'tools/list')->assertOk();
        $this->assertNotContains('formy_list_folders', array_column($catalog->json('result.tools'), 'name'));
        $this->tool($token, 'workspaces.folders.read', $input)->assertBadRequest()->assertJsonPath('error.code', -32602)
            ->assertJsonMissingPath('result');
    }

    #[DataProvider('folderFormBounds')]
    public function test_folder_read_hides_and_denies_form_and_field_limited_consent(?array $fields): void
    {
        $fixture = $this->folderFixture();
        $form = Form::factory()->forWorkspace($fixture['workspace'])->createdBy($fixture['user'])->create([
            'properties' => [['id' => 'name', 'type' => 'text', 'name' => 'Name']],
        ]);
        $connection = $this->folderConnection($fixture, ['account_grants' => [], 'workspaces' => [[
            'workspace_id' => $fixture['workspace']->id, 'grants' => ['workspaces.read'],
            'forms' => [['form_id' => $form->id, 'field_ids' => $fields]],
        ]]]);
        $queries = [];
        DB::listen(static function (QueryExecuted $event) use (&$queries): void {
            if (str_contains($event->sql, 'from "folders"')) {
                $queries[] = $event->sql;
            }
        });
        $token = $connection['tokens']['access_token'];
        $catalog = $this->rpc($token, 'tools/list')->assertOk();
        $this->assertNotContains('formy_list_folders', array_column($catalog->json('result.tools'), 'name'));
        $this->assertContains('formy_list_workspaces', array_column($catalog->json('result.tools'), 'name'));
        $this->tool($token, 'workspaces.folders.read', (object) [
            'workspace_id' => $fixture['workspace']->id, 'limit' => 1, 'cursor' => null,
        ])->assertOk()->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'not_found')
            ->assertJsonMissingPath('result.structuredContent.data');
        $this->assertSame([], $queries);
    }

    public function test_folder_read_accepts_a_real_empty_workspace_but_conceals_other_or_absent_workspaces(): void
    {
        $fixture = $this->folderFixture();
        foreach ($fixture['folders'] as $folder) {
            $folder->delete();
        }
        $other = Workspace::create(['name' => 'Unconsented workspace']);
        $other->users()->attach($fixture['user'], ['role' => 'admin']);
        $foreign = Workspace::create(['name' => 'Foreign workspace']);
        $connection = $this->folderConnection($fixture);
        $token = $connection['tokens']['access_token'];
        $input = (object) ['workspace_id' => $fixture['workspace']->id, 'limit' => 50, 'cursor' => null];
        $this->tool($token, 'workspaces.folders.read', $input)->assertOk()->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data', ['items' => [], 'next_cursor' => null]);
        foreach ([$other->id, $foreign->id, 9007199254740991] as $id) {
            $input->workspace_id = $id;
            $this->tool($token, 'workspaces.folders.read', $input)->assertOk()->assertJsonPath('result.isError', true)
                ->assertJsonPath('result.structuredContent.code', 'not_found')->assertJsonMissingPath('result.structuredContent.data');
        }
    }

    public function test_folder_read_requires_actual_workspace_scope_even_for_a_current_workspace_owner(): void
    {
        $fixture = $this->folderFixture();
        $connection = $this->folderConnection($fixture, ['account_grants' => ['context.read'], 'workspaces' => []]);
        $token = $connection['tokens']['access_token'];
        $catalog = $this->rpc($token, 'tools/list')->assertOk();
        $this->assertSame(['formy_get_context'], array_column($catalog->json('result.tools'), 'name'));
        $this->tool($token, 'workspaces.folders.read', (object) [
            'workspace_id' => $fixture['workspace']->id, 'limit' => 1, 'cursor' => null,
        ])->assertForbidden()->assertJsonPath('error', 'insufficient_scope')->assertJsonMissingPath('result');
    }

    public function test_folder_read_closes_all_input_paths_before_source_queries(): void
    {
        $fixture = $this->folderFixture();
        $connection = $this->folderConnection($fixture);
        $queries = [];
        DB::listen(static function (QueryExecuted $event) use (&$queries): void {
            if (str_contains($event->sql, 'from "folders"')) {
                $queries[] = $event->sql;
            }
        });
        $input = ['workspace_id' => $fixture['workspace']->id, 'limit' => 1, 'cursor' => null];
        foreach ([
            ['limit' => 0], ['limit' => 51], ['limit' => '1'], ['cursor' => ''], ['workspace_id' => null],
            ['search' => 'PRIVATE'], ['sort' => 'name'], ['filters' => []], ['where' => 'PRIVATE'],
            ['include_counts' => true], ['form_id' => 1],
        ] as $change) {
            $this->tool($connection['tokens']['access_token'], 'workspaces.folders.read', (object) array_replace($input, $change))
                ->assertOk()->assertJsonPath('result.isError', true)
                ->assertJsonPath('result.structuredContent.code', 'invalid_input')->assertDontSee('PRIVATE', false);
        }
        foreach (array_keys($input) as $missing) {
            $incomplete = $input;
            unset($incomplete[$missing]);
            $this->tool($connection['tokens']['access_token'], 'workspaces.folders.read', (object) $incomplete)
                ->assertOk()->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'invalid_input');
        }
        $this->assertSame([], $queries);
    }

    #[DataProvider('folderInvalidStoredValues')]
    public function test_folder_read_rejects_malformed_persisted_metadata_including_the_peek(array $change, int $index): void
    {
        $fixture = $this->folderFixture();
        DB::table('folders')->where('id', $fixture['folders'][$index]->id)->update($change);
        $connection = $this->folderConnection($fixture);
        $this->tool($connection['tokens']['access_token'], 'workspaces.folders.read', (object) [
            'workspace_id' => $fixture['workspace']->id, 'limit' => 1, 'cursor' => null,
        ])->assertStatus(500)->assertJsonPath('error.code', -32603)->assertJsonMissingPath('result')
            ->assertDontSee('NONCANONICAL', false);
    }

    public function test_folder_source_budget_rejects_before_metadata_fetch_including_lookahead(): void
    {
        $fixture = $this->folderFixture();
        foreach ($fixture['folders'] as $folder) {
            $folder->update(['name' => str_repeat("\u{1F4C2}", 80)]);
        }
        $fixture['workspace']->folders()->create(['name' => str_repeat("\u{1F4C2}", 80), 'color' => 'brand', 'position' => 4]);
        $connection = $this->folderConnection($fixture);
        $queries = [];
        DB::listen(static function (QueryExecuted $event) use (&$queries): void {
            if (str_contains($event->sql, 'from "folders"')) {
                $queries[] = $event->sql;
            }
        });
        $this->tool($connection['tokens']['access_token'], 'workspaces.folders.read', (object) [
            'workspace_id' => $fixture['workspace']->id, 'limit' => 3, 'cursor' => null,
        ])->assertOk()->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'limit_exceeded')
            ->assertJsonMissingPath('result.structuredContent.data');
        $this->assertCount(2, $queries);
        $this->assertStringContainsString('limit 4 for update', $queries[0]);
        $this->assertStringContainsString('octet_length', $queries[1]);
    }

    public function test_folder_cursors_bind_workspace_query_credential_and_current_issuer_policy(): void
    {
        $fixture = $this->folderFixture();
        $other = Workspace::create(['name' => 'Second consented workspace']);
        $other->users()->attach($fixture['user'], ['role' => 'admin']);
        $selection = ['account_grants' => ['context.read'], 'workspaces' => array_map(
            static fn (int $id): array => ['workspace_id' => $id, 'grants' => ['workspaces.read'], 'forms' => null],
            [$fixture['workspace']->id, $other->id],
        )];
        $connection = $this->folderConnection($fixture, $selection);
        $token = $connection['tokens']['access_token'];
        $first = ['workspace_id' => $fixture['workspace']->id, 'limit' => 1, 'cursor' => null];
        $cursor = $this->tool($token, 'workspaces.folders.read', (object) $first)->assertOk()
            ->assertJsonPath('result.isError', false)->json('result.structuredContent.data.next_cursor');
        $this->assertIsString($cursor);
        foreach ([['limit' => 2], ['workspace_id' => $other->id]] as $change) {
            $this->tool($token, 'workspaces.folders.read', (object) array_replace($first, ['cursor' => $cursor], $change))
                ->assertOk()->assertJsonPath('result.structuredContent.code', 'invalid_cursor');
        }
        $second = $this->folderConnection($fixture, $selection);
        $this->tool($second['tokens']['access_token'], 'workspaces.folders.read', (object) $first)
            ->assertOk()->assertJsonPath('result.isError', false);
        $this->tool($second['tokens']['access_token'], 'workspaces.folders.read', (object) array_replace($first, ['cursor' => $cursor]))
            ->assertOk()->assertJsonPath('result.structuredContent.code', 'invalid_cursor');
        app(McpOAuthPolicyLifecycle::class)->quiesce();
        $this->tool($token, 'workspaces.folders.read', (object) array_replace($first, ['cursor' => $cursor]))
            ->assertUnauthorized()->assertJsonMissingPath('result');
        app(McpOAuthPolicyLifecycle::class)->activate();
        $this->tool($token, 'workspaces.folders.read', (object) array_replace($first, ['cursor' => $cursor]))
            ->assertOk()->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.items.0.folder_id', $fixture['folders'][1]->id);
    }

    public function test_folder_pages_revalidate_without_pretending_to_be_a_database_snapshot(): void
    {
        $fixture = $this->folderFixture();
        $connection = $this->folderConnection($fixture);
        $token = $connection['tokens']['access_token'];
        $input = (object) ['workspace_id' => $fixture['workspace']->id, 'limit' => 1, 'cursor' => null];
        $first = $this->tool($token, 'workspaces.folders.read', $input)->assertOk()->assertJsonPath('result.isError', false);
        $input->cursor = $first->json('result.structuredContent.data.next_cursor');
        $fixture['folders'][1]->update(['name' => 'Current name']);
        $fixture['folders'][2]->delete();
        $new = $fixture['workspace']->folders()->create(['name' => 'Later folder', 'color' => 'slate', 'position' => 0]);
        $second = $this->tool($token, 'workspaces.folders.read', $input)->assertOk()
            ->assertJsonPath('result.structuredContent.data.items.0.folder_id', $fixture['folders'][1]->id)
            ->assertJsonPath('result.structuredContent.data.items.0.name', 'Current name');
        $input->cursor = $second->json('result.structuredContent.data.next_cursor');
        $this->tool($token, 'workspaces.folders.read', $input)->assertOk()
            ->assertJsonPath('result.structuredContent.data.items.0.folder_id', $new->id)
            ->assertJsonPath('result.structuredContent.data.next_cursor', null);
    }

    #[DataProvider('folderAuthorityChanges')]
    public function test_folder_pages_reject_revoked_narrowed_or_drifted_authority(string $change): void
    {
        $fixture = $this->folderFixture('user');
        $connection = $this->folderConnection($fixture);
        $token = $connection['tokens']['access_token'];
        $input = (object) ['workspace_id' => $fixture['workspace']->id, 'limit' => 1, 'cursor' => null];
        $input->cursor = $this->tool($token, 'workspaces.folders.read', $input)->assertOk()
            ->assertJsonPath('result.isError', false)->json('result.structuredContent.data.next_cursor');
        $status = 401;
        if (in_array($change, ['role', 'unknown-role'], true)) {
            $fixture['workspace']->users()->updateExistingPivot($fixture['user']->id, [
                'role' => $change === 'role' ? 'readonly' : 'unrecognized',
            ]);
        } elseif ($change === 'membership') {
            $fixture['workspace']->users()->detach($fixture['user']->id);
        } elseif ($change === 'revocation') {
            $this->browser($connection['browser'], '/mcp/connections/'.$connection['tokens']['connection_id'], [], 'DELETE')->assertNoContent();
        } elseif ($change === 'consent') {
            $this->browser($connection['browser'], '/mcp/connections/'.$connection['tokens']['connection_id'].'/grants', [
                'consent_version' => 1, 'authority' => ['account_grants' => ['context.read'], 'workspaces' => []],
            ], 'PUT')->assertOk();
        } else {
            $token = $this->formPost('/mcp/oauth/token', [
                'grant_type' => 'refresh_token', 'client_id' => $connection['client']['client_id'],
                'refresh_token' => $connection['tokens']['refresh_token'], 'resource' => config('mcp.formy.resource_url'),
                'scope' => 'mcp:use context.read',
            ])->assertOk()->json('access_token');
            $status = 403;
            $catalog = $this->rpc($token, 'tools/list')->assertOk();
            $this->assertNotContains('formy_list_folders', array_column($catalog->json('result.tools'), 'name'));
        }
        $this->tool($token, 'workspaces.folders.read', $input)->assertStatus($status)->assertJsonMissingPath('result');
    }

    public function test_folder_read_rechecks_membership_before_disclosing_fetched_metadata(): void
    {
        $fixture = $this->folderFixture('user');
        $connection = $this->folderConnection($fixture);
        $changed = false;
        DB::listen(static function (QueryExecuted $event) use ($fixture, &$changed): void {
            if (! $changed && str_starts_with($event->sql, 'select "id", "workspace_id", "name", "color", "position" from "folders"')) {
                $changed = true;
                // Fault injection inside the held frame, not a substitute production membership writer.
                DB::table('user_workspace')->where('workspace_id', $fixture['workspace']->id)
                    ->where('user_id', $fixture['user']->id)->update(['role' => 'readonly']);
            }
        });
        $this->tool($connection['tokens']['access_token'], 'workspaces.folders.read', (object) [
            'workspace_id' => $fixture['workspace']->id, 'limit' => 1, 'cursor' => null,
        ])->assertUnauthorized()->assertJsonMissingPath('result')->assertDontSee('Alpha', false);
        $this->assertTrue($changed);
    }

    #[DataProvider('eras')]
    public function test_folder_and_original_sdk_catalog_and_maximum_page_fit_the_unchanged_byte_ceiling(string $version): void
    {
        $fixture = $this->fixture(grants: [
            'forms.metadata.read', 'forms.drafts.write', 'forms.history.read', 'operations.read',
            'submissions.read', 'submissions.aggregate', 'data.sensitive.read', 'integrations.read', 'workspaces.read',
        ]);
        $connection = $this->folderConnection($fixture, ['account_grants' => ['context.read'], 'workspaces' => [[
            'workspace_id' => $fixture['workspace']->id,
            'grants' => ['forms.metadata.read', 'forms.drafts.write', 'forms.history.read', 'operations.read',
                'submissions.read', 'submissions.aggregate', 'data.sensitive.read', 'integrations.read', 'workspaces.read'],
            'forms' => null,
        ]]]);
        foreach (range(1, 51) as $position) {
            $fixture['workspace']->folders()->create(['name' => str_repeat("\u{1F4C2}", 80), 'color' => 'emerald', 'position' => $position]);
        }
        $token = $connection['tokens']['access_token'];
        $descriptors = [];
        $catalogResponses = [];
        $parameters = ['per_page' => 50];
        $largestPage = 0;
        do {
            $response = $this->rpc($token, 'tools/list', $parameters, $version)->assertOk();
            $catalogResponses[] = $response->getContent();
            $largestPage = max($largestPage, strlen($response->getContent()));
            $this->assertLessThanOrEqual(65536, strlen($response->getContent()));
            foreach ($response->json('result.tools') as $descriptor) {
                $this->assertArrayNotHasKey($descriptor['name'], $descriptors);
                $descriptors[$descriptor['name']] = $descriptor;
            }
            $parameters['cursor'] = $response->json('result.nextCursor');
            $this->assertLessThanOrEqual(15, count($descriptors));
        } while ($parameters['cursor'] !== null);
        foreach (app(McpReadRegistry::class)->all() as $binding) {
            if ($binding->operation->plannedTool === 'formy_get_account') {
                $this->assertArrayNotHasKey($binding->operation->plannedTool, $descriptors);
                continue;
            }
            $this->assertArrayHasKey($binding->operation->plannedTool, $descriptors);
        }
        $this->assertCount(14, $descriptors);
        $this->assertArrayHasKey('formy_apply_form_changes', $descriptors);
        $this->assertArrayHasKey('formy_list_folders', $descriptors);
        $input = (object) ['workspace_id' => $fixture['workspace']->id, 'limit' => 50, 'cursor' => null];
        $page = $this->tool($token, 'workspaces.folders.read', $input, $version)->assertOk()->assertJsonPath('result.isError', false);
        $this->assertLessThanOrEqual(65536, strlen($page->getContent()));
        $this->assertCount(50, $page->json('result.structuredContent.data.items'));
        $input->cursor = $page->json('result.structuredContent.data.next_cursor');
        $this->assertIsString($input->cursor);
        $this->tool($token, 'workspaces.folders.read', $input, $version)->assertOk()
            ->assertJsonCount(1, 'result.structuredContent.data.items')->assertJsonPath('result.structuredContent.data.next_cursor', null);
        $evidence = [
            'protocol' => $version, 'folder_descriptor' => $descriptors['formy_list_folders'],
            'authoring_descriptor_bytes' => strlen(json_encode($descriptors['formy_apply_form_changes'], JsonValue::FLAGS)),
            'largest_catalog_page_bytes' => $largestPage, 'folder_response_bytes' => strlen($page->getContent()),
            'input' => (object) ['workspace_id' => $fixture['workspace']->id, 'limit' => 50, 'cursor' => null],
            'response' => $page->json(), 'response_json' => $page->getContent(), 'catalog_responses' => $catalogResponses,
        ];
        fwrite(STDOUT, "\nMCP_FOLDER_BYTES ".json_encode(array_diff_key($evidence, array_flip([
            'folder_descriptor', 'input', 'response', 'response_json', 'catalog_responses',
        ])), JSON_THROW_ON_ERROR)."\n");
        if (($directory = getenv('MCP_FOLDER_DESCRIPTOR_DIRECTORY')) !== false && $directory !== '') {
            $bytes = json_encode($evidence, JsonValue::FLAGS);
            $this->assertSame(strlen($bytes), file_put_contents($directory.'/mcp-folder-sdk-'.$version.'.json', $bytes, LOCK_EX));
        }
    }

    private function folderFixture(string $role = 'admin', string $tier = 'free'): array
    {
        $owner = User::factory()->create(['password' => Hash::make('Abcd@1234')]);
        $user = $role === 'admin' ? $owner : User::factory()->create(['password' => Hash::make('Abcd@1234')]);
        $workspace = Workspace::create(['name' => 'Folder read qualification']);
        $workspace->users()->attach($owner, ['role' => 'admin']);
        if ($user->id !== $owner->id) {
            $workspace->users()->attach($user, ['role' => $role]);
        }
        if ($tier !== 'free') {
            $subscription = $owner->subscriptions()->create([
                'type' => 'default', 'paddle_id' => 'folders-'.Str::uuid(), 'status' => 'active',
            ]);
            $subscription->items()->create([
                'product_id' => 'manual_'.$tier, 'price_id' => 'folders-'.Str::uuid(),
                'status' => 'active', 'quantity' => 1,
            ]);
        }
        $folders = [];
        foreach (['Alpha', "\u{05EA}\u{05D9}\u{05E7}\u{05D9}\u{05D4}", str_repeat("\u{1F4C2}", 80)] as $index => $name) {
            $folders[] = $workspace->folders()->create(['name' => $name, 'color' => 'brand', 'position' => 3 - $index]);
        }

        return compact('user', 'owner', 'workspace', 'folders');
    }

    private function folderConnection(array $fixture, ?array $selection = null): array
    {
        $selection ??= ['account_grants' => ['context.read'], 'workspaces' => [[
            'workspace_id' => $fixture['workspace']->id, 'grants' => ['workspaces.read'], 'forms' => null,
        ]]];
        $scopes = ['mcp:use', ...$selection['account_grants']];
        foreach ($selection['workspaces'] as $entry) {
            array_push($scopes, ...$entry['grants']);
        }
        McpOAuth::resetAuth();
        $browser = $this->postJson('/login', [
            'email' => $fixture['user']->email, 'password' => 'Abcd@1234',
        ])->assertOk()->json('token');
        McpOAuth::resetAuth();
        $client = $this->postJson('/mcp/oauth/register', [
            'client_name' => 'Folder read qualification', 'redirect_uris' => ['https://client.example.com/callback'],
            'token_endpoint_auth_method' => 'none', 'application_type' => 'web',
            'grant_types' => ['authorization_code', 'refresh_token'], 'response_types' => ['code'],
        ])->assertCreated()->json();
        $verifier = Str::random(64);
        McpOAuth::resetAuth();
        $redirect = $this->get('/mcp/oauth/authorize?'.http_build_query([
            'client_id' => $client['client_id'], 'redirect_uri' => $client['redirect_uris'][0],
            'response_type' => 'code', 'scope' => implode(' ', array_unique($scopes)), 'state' => Str::random(40),
            'resource' => config('mcp.formy.resource_url'), 'code_challenge_method' => 'S256',
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        ]))->assertRedirect()->headers->get('Location');
        parse_str(parse_url($redirect, PHP_URL_QUERY), $query);
        parse_str(parse_url($redirect, PHP_URL_FRAGMENT), $fragment);
        $bound = $this->browser($browser, '/mcp/consent-requests/'.$query['request_id'].'/bind', [
            'handoff' => $fragment['handoff'],
        ])->assertOk();
        $decision = $this->browser($browser, '/mcp/consent-requests/'.$query['request_id'].'/decision', [
            'decision' => 'approve', 'decision_token' => $bound->json('decision_token'), 'authority' => $selection,
        ])->assertOk()->json();
        parse_str(parse_url($decision['redirect_url'], PHP_URL_QUERY), $callback);
        $tokens = $this->formPost('/mcp/oauth/token', [
            'grant_type' => 'authorization_code', 'client_id' => $client['client_id'],
            'redirect_uri' => $client['redirect_uris'][0], 'resource' => config('mcp.formy.resource_url'),
            'code' => $callback['code'], 'code_verifier' => $verifier,
        ])->assertOk()->json();
        $tokens['connection_id'] = $decision['connection_id'];
        McpManagedInstallation::assertToken($client, $tokens, 'native-qualification');

        return compact('client', 'tokens', 'browser', 'selection');
    }

    public static function folderRolesAndTiers(): array
    {
        $cases = [];
        foreach (['admin', 'user', 'readonly'] as $role) {
            foreach (['free', 'lite', 'basic', 'pro', 'enterprise'] as $tier) {
                $cases[$role.'-'.$tier] = [$role, $tier];
            }
        }

        return $cases;
    }

    public static function folderFormBounds(): array
    {
        return ['whole-form' => [null], 'one-field' => [['name']]];
    }

    public static function folderInvalidStoredValues(): array
    {
        return [
            'empty-name' => [['name' => ''], 0],
            'unknown-color' => [['color' => 'NONCANONICAL'], 0],
            'negative-position' => [['position' => -1], 0],
            'invalid-peek' => [['color' => 'NONCANONICAL'], 1],
        ];
    }

    public static function folderAuthorityChanges(): array
    {
        return [['role'], ['unknown-role'], ['membership'], ['revocation'], ['consent'], ['scopes']];
    }

    public static function folderPolicyFaults(): array
    {
        return ['missing' => [false], 'replaced' => [true]];
    }

    #[DataProvider('eras')]
    public function test_actual_provider_sdk_logic_assignment_replacement_clear_and_no_op_preserve_native_receipts(string $version): void
    {
        $fixture = $this->fixture();
        $token = $fixture['tokens']['access_token'];
        $this->assertSame(65536, config('mcp.formy.runtime.max_response_bytes'));
        $parameters = ['per_page' => 1];
        $descriptor = null;
        $largestPage = 0;
        $directory = getenv('MCP_LOGIC_DESCRIPTOR_DIRECTORY');
        for ($page = 0; $page < 30; $page++) {
            $response = $this->rpc($token, 'tools/list', $parameters, $version)->assertOk();
            $largestPage = max($largestPage, strlen($response->getContent()));
            $this->assertLessThanOrEqual(65536, strlen($response->getContent()));
            if ($directory !== false && $directory !== '') {
                $this->assertSame(strlen($response->getContent()), file_put_contents(
                    $directory.'/mcp-authoring-page-'.$version.'-'.$page.'.json',
                    $response->getContent(),
                    LOCK_EX,
                ));
            }
            foreach ($response->json('result.tools') as $tool) {
                if ($tool['name'] === $this->toolName('forms.logic.draft')) {
                    $descriptor = $tool;
                }
            }
            $next = $response->json('result.nextCursor');
            if ($next === null) {
                break;
            }
            $parameters['cursor'] = $next;
        }
        $this->assertNull($next);
        $this->assertIsArray($descriptor);
        $bytes = json_encode($descriptor, JsonValue::FLAGS);
        $this->assertStringContainsString('"logic"', $bytes);
        $this->assertLessThanOrEqual(65536, strlen($bytes));
        fwrite(STDOUT, "\nMCP_LOGIC_DESCRIPTOR ".json_encode([
            'protocol' => $version, 'bytes' => strlen($bytes), 'sha256' => hash('sha256', $bytes),
            'largest_page_bytes' => $largestPage,
        ], JSON_THROW_ON_ERROR)."\n");
        if ($directory !== false && $directory !== '') {
            $this->assertSame(strlen($bytes), file_put_contents($directory.'/mcp-logic-sdk-descriptor-'.$version.'.json', $bytes, LOCK_EX));
        }
        $form = $fixture['form'];
        $history = FormVersion::where('form_id', $form->id)->count();
        $jobs = DB::table('jobs')->count();
        $rule = McpDraftLogic::rule([
            'kind' => 'group', 'operator' => 'and', 'children' => [
                ['kind' => 'number', 'field_id' => 'amount', 'operator' => 'greater_than', 'value' => 0.125],
                ['kind' => 'group', 'operator' => 'or', 'children' => [
                    ['kind' => 'state', 'field_id' => 'amount', 'operator' => 'is_empty'],
                    ['kind' => 'number', 'field_id' => 'total', 'operator' => 'less_than', 'value' => 1000],
                ]],
            ],
        ]);
        $input = $this->arguments($fixture, 'forms.logic.draft', ['field_ids' => ['name'], 'logic' => $rule]);
        unset($input->changes);
        $started = $this->tool($token, 'forms.logic.draft', $input, $version)->assertOk()
            ->assertJsonPath('result.isError', false)->assertJsonPath('result.structuredContent.data.result.state', 'saved')
            ->json('result.structuredContent.data');
        $stored = $form->fresh()->properties[0]['logic'];
        $this->assertSame('and', $stored['conditions']['operatorIdentifier']);
        $this->assertSame(0.125, $stored['conditions']['children'][0]['value']['value']);
        $this->assertSame('or', $stored['conditions']['children'][1]['operatorIdentifier']);
        $this->assertSame(true, $stored['conditions']['children'][1]['children'][0]['value']['value']);
        $this->assertSame(['hide-block'], $stored['actions']);
        $this->assertSame($history + 1, FormVersion::where('form_id', $form->id)->count());
        $this->assertSame($jobs + 1, DB::table('jobs')->count());
        $record = McpOperation::findOrFail($started['receipt']['operation_id']);
        $this->assertSame(EntitlementProfile::FormDefinition, app(StoredOperation::class)->proposal($record)->entitlementWitness->profile);
        $this->tool($token, 'forms.logic.draft', $input, $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.receipt.operation_id', $record->id);
        $noOp = clone $input;
        $noOp->expected_revision = $form->fresh()->definition_revision;
        $noOp->idempotency_key = (string) \Illuminate\Support\Str::uuid();
        $beforeNoOp = $form->fresh()->getAttributes();
        $this->tool($token, 'forms.logic.draft', $noOp, $version)->assertOk()
            ->assertJsonPath('result.isError', false)->assertJsonPath('result.structuredContent.data.result.state', 'unchanged');
        $this->assertSame($beforeNoOp, $form->fresh()->getAttributes());
        $this->assertSame($history + 1, FormVersion::where('form_id', $form->id)->count());
        $this->assertSame($jobs + 1, DB::table('jobs')->count());
        $replacement = $this->arguments($fixture, 'forms.logic.draft', ['field_ids' => ['name'], 'logic' => McpDraftLogic::rule()]);
        unset($replacement->changes);
        $this->tool($token, 'forms.logic.draft', $replacement, $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.result.state', 'saved');
        $clear = $this->arguments($fixture, 'forms.logic.draft', ['field_ids' => ['name']]);
        unset($clear->changes);
        $cleared = $this->tool($token, 'forms.logic.draft', $clear, $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.result.state', 'saved')->json('result.structuredContent.data');
        $this->assertArrayNotHasKey('logic', $form->fresh()->properties[0]);
        $this->assertSame($history + 3, FormVersion::where('form_id', $form->id)->count());
        $this->assertSame($jobs + 3, DB::table('jobs')->count());
        foreach ([$started, $cleared] as $outcome) {
            $this->tool($token, 'operations.result', (object) ['operation_id' => $outcome['receipt']['operation_id']], $version)
                ->assertOk()->assertJsonPath('result.structuredContent.data.result', $outcome['result']);
        }
        $this->tool($token, 'forms.logic.draft', $clear, $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.result', $cleared['result']);
    }

    #[DataProvider('eras')]
    public function test_actual_provider_logic_set_value_and_routing_require_fresh_exact_browser_approval(string $version): void
    {
        $fixture = $this->fixture(['properties' => [
            ['id' => 'name', 'type' => 'text', 'name' => 'Target'],
            ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
            ['id' => 'page', 'type' => 'nf-page-break', 'name' => 'Page'],
            ['id' => 'next_page', 'type' => 'nf-page-break', 'name' => 'Next page'],
        ]]);
        $token = $fixture['tokens']['access_token'];
        foreach ([
            ['name', ['kind' => 'set-value', 'value' => ['kind' => 'text', 'value' => 'Exact reviewed value']]],
            ['page', ['kind' => 'skip-to-page', 'field_id' => 'next_page']],
        ] as [$target, $action]) {
            $input = $this->arguments($fixture, 'forms.logic.draft', [
                'field_ids' => [$target], 'logic' => McpDraftLogic::rule(actions: [$action]),
            ]);
            unset($input->changes);
            $before = $fixture['form']->fresh()->getAttributes();
            $history = FormVersion::where('form_id', $fixture['form']->id)->count();
            $jobs = DB::table('jobs')->count();
            $started = $this->tool($token, 'forms.logic.draft', $input, $version)->assertOk()
                ->assertJsonPath('result.isError', false)->assertJsonPath('result.structuredContent.data.receipt.state', 'awaiting_approval')
                ->json('result.structuredContent.data');
            $this->assertSame($before, $fixture['form']->fresh()->getAttributes());
            $this->assertSame($history, FormVersion::where('form_id', $fixture['form']->id)->count());
            $this->assertSame($jobs, DB::table('jobs')->count());
            parse_str(parse_url($started['approval']['url'], PHP_URL_FRAGMENT), $fragment);
            $path = '/mcp/approvals/'.$started['approval']['approval_id'];
            $bound = $this->browser($fixture['browser'], $path.'/bind', ['handoff' => $fragment['handoff']])
                ->assertOk()->assertJsonPath('preview.kind', 'form_authoring')->json();
            $decision = ['decision' => 'approve', 'decision_token' => $bound['decision_token']];
            $this->browser($fixture['browser'], $path.'/decision', $decision)
                ->assertForbidden()->assertJsonPath('error', 'reauthentication_required');
            $decision['password'] = 'Abcd@1234';
            $this->browser($fixture['browser'], $path.'/decision', $decision)->assertOk()->assertJsonPath('state', 'succeeded');
            $record = McpOperation::findOrFail($started['receipt']['operation_id']);
            $this->assertNotNull($record->approval->consumed_at);
            $this->assertSame($history + 1, FormVersion::where('form_id', $fixture['form']->id)->count());
            $this->assertSame($jobs + 1, DB::table('jobs')->count());
            $fields = array_column($fixture['form']->fresh()->properties, null, 'id');
            $this->assertSame([$action['kind']], $fields[$target]['logic']['actions']);
            if ($action['kind'] === 'set-value') {
                $this->assertSame(['source' => 'literal', 'value' => 'Exact reviewed value'], $fields[$target]['logic']['setValue']);
            } else {
                $this->assertSame('next_page', $fields[$target]['logic']['skipTo']);
            }
            $this->browser($fixture['browser'], $path.'/decision', $decision)->assertStatus(409)->assertJsonPath('error', 'approval_consumed');
            $this->tool($token, 'operations.result', (object) ['operation_id' => $record->id], $version)->assertOk()
                ->assertJsonPath('result.structuredContent.data.result.data.changed_field_ids', [$target]);
        }
    }

    #[DataProvider('eras')]
    public function test_actual_provider_sdk_select_options_replace_atomically_and_keep_exact_native_and_approval_receipts(string $version): void
    {
        $fixture = $this->fixture(['properties' => [
            McpDraftOptions::field(options: McpDraftOptions::options(3)),
            ['id' => 'other', 'type' => 'text', 'name' => 'Untouched'],
        ]]);
        $this->assertSame(65536, config('mcp.formy.runtime.max_response_bytes'));
        $token = $fixture['tokens']['access_token'];
        $form = $fixture['form'];
        $history = FormVersion::where('form_id', $form->id)->count();
        $jobs = DB::table('jobs')->count();
        $rows = DB::table('form_submissions')->where('form_id', $form->id)->orderBy('id')->get()->toJson();
        $options = [['id' => 'option_3', 'name' => 'Renamed third'], ['id' => 'new_option', 'name' => 'New choice']];
        $input = $this->arguments($fixture, changes: ['changes' => [McpDraftOptions::update($options)]]);
        $response = $this->tool($token, 'forms.fields.draft', $input, $version)->assertOk()
            ->assertJsonPath('result.isError', false)->assertJsonPath('result.structuredContent.data.result.state', 'saved');
        $this->assertLessThanOrEqual(65536, strlen($response->getContent()));
        $started = $response->json('result.structuredContent.data');
        $record = McpOperation::findOrFail($started['receipt']['operation_id']);
        $proposal = app(StoredOperation::class)->proposal($record);
        $this->assertSame(EntitlementProfile::FormDefinition, $proposal->entitlementWitness->profile);
        $this->assertCount(1, $proposal->changes->batch->operations);
        $this->assertSame('update', $proposal->changes->batch->operations[0]->action);
        $this->assertSame($options, $form->fresh()->properties[0]['select']['options']);
        $this->assertSame(['id' => 'other', 'type' => 'text', 'name' => 'Untouched'], $form->fresh()->properties[1]);
        $this->assertSame([], $started['result']['data']['generated_ids']);
        $this->tool($token, 'forms.fields.draft', $input, $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.receipt.operation_id', $record->id);
        $conflict = $this->arguments($fixture, changes: ['changes' => [McpDraftOptions::update(array_reverse($options))]]);
        $conflict->expected_revision = $input->expected_revision;
        $conflict->idempotency_key = $input->idempotency_key;
        $this->tool($token, 'forms.fields.draft', $conflict, $version)->assertOk()
            ->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'idempotency_conflict');
        $noOp = $this->arguments($fixture, changes: ['changes' => [McpDraftOptions::update($options)]]);
        $before = $form->fresh()->getAttributes();
        $this->tool($token, 'forms.fields.draft', $noOp, $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.result.state', 'unchanged');
        $this->assertSame($before, $form->fresh()->getAttributes());
        $this->assertSame($history + 1, FormVersion::where('form_id', $form->id)->count());
        $this->assertSame($jobs + 1, DB::table('jobs')->count());
        $invalid = $this->arguments($fixture, changes: ['changes' => [
            McpDraftOptions::update(McpDraftOptions::options(), 'other'),
        ]]);
        $this->tool($token, 'forms.fields.draft', $invalid, $version)->assertOk()
            ->assertJsonPath('result.isError', true)->assertJsonPath('result.structuredContent.code', 'invalid_input');
        $this->assertSame($before, $form->fresh()->getAttributes());

        $addedOptions = [['id' => 'final', 'name' => 'Final choice']];
        $added = $this->arguments($fixture, changes: ['changes' => [
            ['kind' => 'add', 'field' => [
                'id' => 'added', 'type' => 'select', 'name' => 'Added', 'options' => McpDraftOptions::options(),
            ], 'before_field_id' => null],
            McpDraftOptions::update($addedOptions, 'added'),
        ]]);
        $this->tool($token, 'forms.fields.draft', $added, $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.result.state', 'saved')
            ->assertJsonPath('result.structuredContent.data.result.data.generated_ids', []);
        $this->assertSame($addedOptions, $form->fresh()->properties[2]['select']['options']);
        $this->assertSame($history + 2, FormVersion::where('form_id', $form->id)->count());

        $active = [['id' => 'reviewed', 'name' => 'Read https://example.test/reviewed']];
        $pendingInput = $this->arguments($fixture, changes: ['changes' => [McpDraftOptions::update($active)]]);
        $beforeApproval = $form->fresh()->getAttributes();
        $pending = $this->tool($token, 'forms.fields.draft', $pendingInput, $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.receipt.state', 'awaiting_approval')
            ->json('result.structuredContent.data');
        $this->assertSame($beforeApproval, $form->fresh()->getAttributes());
        $this->assertSame($jobs + 2, DB::table('jobs')->count());
        parse_str(parse_url($pending['approval']['url'], PHP_URL_FRAGMENT), $fragment);
        $path = '/mcp/approvals/'.$pending['approval']['approval_id'];
        $bound = $this->browser($fixture['browser'], $path.'/bind', ['handoff' => $fragment['handoff']])
            ->assertOk()->assertJsonPath('preview.changes.0.facts.0.after.values', $active)->json();
        $decision = ['decision' => 'approve', 'decision_token' => $bound['decision_token']];
        $this->browser($fixture['browser'], $path.'/decision', $decision)
            ->assertForbidden()->assertJsonPath('error', 'reauthentication_required');
        $decision['password'] = 'Abcd@1234';
        $this->browser($fixture['browser'], $path.'/decision', $decision)->assertOk()->assertJsonPath('state', 'succeeded');
        $this->browser($fixture['browser'], $path.'/decision', $decision)->assertStatus(409)->assertJsonPath('error', 'approval_consumed');
        $this->assertSame($active, $form->fresh()->properties[0]['select']['options']);
        $this->assertSame($history + 3, FormVersion::where('form_id', $form->id)->count());
        $this->assertSame($jobs + 3, DB::table('jobs')->count());
        $plain = $this->arguments($fixture, changes: ['changes' => [McpDraftOptions::update($options)]]);
        $removal = $this->tool($token, 'forms.fields.draft', $plain, $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.receipt.state', 'awaiting_approval')
            ->json('result.structuredContent.data');
        $this->assertSame($active, $form->fresh()->properties[0]['select']['options']);
        parse_str(parse_url($removal['approval']['url'], PHP_URL_FRAGMENT), $fragment);
        $path = '/mcp/approvals/'.$removal['approval']['approval_id'];
        $bound = $this->browser($fixture['browser'], $path.'/bind', ['handoff' => $fragment['handoff']])
            ->assertOk()->assertJsonPath('preview.changes.0.facts.0.before.values', $active)
            ->assertJsonPath('preview.changes.0.facts.0.after.values', $options)->json();
        $this->browser($fixture['browser'], $path.'/decision', [
            'decision' => 'approve', 'decision_token' => $bound['decision_token'], 'password' => 'Abcd@1234',
        ])->assertOk()->assertJsonPath('state', 'succeeded');
        $this->assertSame($options, $form->fresh()->properties[0]['select']['options']);
        $this->assertSame($history + 4, FormVersion::where('form_id', $form->id)->count());
        $this->assertSame($jobs + 4, DB::table('jobs')->count());
        $this->assertSame($rows, DB::table('form_submissions')->where('form_id', $form->id)->orderBy('id')->get()->toJson());
        $this->tool($token, 'operations.result', (object) ['operation_id' => $record->id], $version)->assertOk()
            ->assertJsonPath('result.structuredContent.data.result', $started['result']);
    }

    public static function eras(): array
    {
        return [['2026-07-28'], ['2025-11-25'], ['2025-06-18']];
    }

    private function query(array $fixture, string $status): stdClass
    {
        return (object) [
            'workspace_id' => $fixture['workspace']->id, 'form_id' => $fixture['form']->id,
            'status' => $status, 'fields' => ['name'], 'filters' => [], 'order' => [], 'limit' => 10, 'cursor' => null,
        ];
    }

    private function summary(array $fixture): stdClass
    {
        return (object) [
            'workspace_id' => $fixture['workspace']->id, 'form_id' => $fixture['form']->id,
            'status' => 'completed', 'filters' => [], 'group_by' => [],
            'metrics' => [(object) ['kind' => 'sum', 'field_id' => 'amount']], 'limit' => 10,
        ];
    }
}
