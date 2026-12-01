<?php

namespace Tests\Postgres;

use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmissionFile;
use App\Models\Forms\FormSubmissionFileDeletion;
use App\Models\User;
use App\Models\UserInvite;
use App\Models\UserWorkspace;
use App\Models\Workspace;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Mcp\Auth\McpExecutionGrantValidator;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpOperationsPostgresTestCase;

final class McpNativeLifecycleConcurrencyTest extends McpOperationsPostgresTestCase
{
    protected bool $durable = true;

    protected bool $nativeEvents = true;

    protected function setUp(): void
    {
        parent::setUp();
        if (! Schema::hasTable('mcp_test_lifecycle_callbacks')) {
            Schema::create('mcp_test_lifecycle_callbacks', function (Blueprint $table): void {
                $table->id();
                $table->unsignedBigInteger('user_id');
                $table->string('kind');
            });
        }
    }

    public function test_concurrent_security_updates_increment_without_losing_or_reusing_a_generation(): void
    {
        $fixture = $this->fixture();
        $operation = $this->approved($fixture);
        $revision = $fixture['user']->fresh()->security_revision;
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($fixture['user']->id);
        $workers = $this->startWorkers([
            ['security_change', ['user_id' => $fixture['user']->id, 'email' => Str::uuid().'@example.test']],
            ['security_change', ['user_id' => $fixture['user']->id, 'email' => Str::uuid().'@example.test']],
        ]);
        $this->assertBlocked($workers);
        DB::commit();
        $values = array_column($this->results($workers), 'result');
        sort($values);
        $this->assertSame([$revision + 1, $revision + 2], $values);
        $this->assertSame($revision + 2, $fixture['user']->fresh()->security_revision);
        $this->assertRevoked($operation);
    }

    public function test_concurrent_native_role_updates_cannot_lose_authority_history(): void
    {
        $fixture = $this->fixture();
        $operation = $this->approved($fixture);
        $membership = UserWorkspace::where('user_id', $fixture['user']->id)->where('workspace_id', $fixture['workspace']->id)->firstOrFail();
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($fixture['user']->id);
        $workers = $this->startWorkers([
            ['native_role', ['user_id' => $fixture['user']->id, 'workspace_id' => $fixture['workspace']->id, 'role' => 'readonly']],
            ['native_role', ['user_id' => $fixture['user']->id, 'workspace_id' => $fixture['workspace']->id, 'role' => 'user']],
        ]);
        $this->assertBlocked($workers);
        DB::commit();
        $revisions = array_column($this->results($workers), 'result');
        sort($revisions);
        $this->assertSame([2, 3], $revisions);
        $this->assertSame(3, $membership->fresh()->authorization_revision);
        $this->assertRevoked($operation);
    }

    public function test_user_delete_waits_before_callbacks_for_the_actual_shared_definition_writer(): void
    {
        $fixture = $this->fixture();
        $holder = $this->startWorkers([['hold_definition', [
            'user_id' => $fixture['user']->id, 'form_id' => $fixture['form']->id,
        ]]])[0];
        $this->assertHolding($holder);
        $deleters = $this->startWorkers([['delete_user', ['user_id' => $fixture['user']->id]]]);
        $this->assertBlocked($deleters);
        $this->assertSame(0, DB::table('mcp_test_lifecycle_callbacks')->where('user_id', $fixture['user']->id)->count());
        $this->releaseWorker($holder);
        $this->assertSame(2, $this->results([$holder])[0]['result']);
        $this->assertTrue($this->results($deleters)[0]['result']);
        $this->assertDeleted($fixture);
    }

    public function test_native_workspace_cascade_and_late_audit_do_not_invert_user_deletion(): void
    {
        $fixture = $this->fixture();
        $holder = $this->startWorkers([['hold_workspace_delete', [
            'user_id' => $fixture['user']->id, 'workspace_id' => $fixture['workspace']->id,
        ]]])[0];
        $this->assertHolding($holder);
        $deleters = $this->startWorkers([['delete_user', ['user_id' => $fixture['user']->id]]]);
        $this->assertBlocked($deleters);
        $this->releaseWorker($holder);
        $this->assertTrue($this->results([$holder])[0]['result']);
        $this->assertTrue($this->results($deleters)[0]['result']);
        $this->assertDeleted($fixture);
        $this->assertSame(1, DB::table('mcp_test_lifecycle_callbacks')->where('user_id', $fixture['user']->id)->count());
        $audit = AdminAuditLog::where('action', 'workspace.deleted')->where('target_id', (string) $fixture['workspace']->id)->sole();
        $this->assertNull($audit->actor_id);
        $this->assertSame($fixture['user']->email, $audit->actor_email);
    }

    public function test_user_delete_winning_the_prefix_fences_the_later_real_definition_writer(): void
    {
        $fixture = $this->fixture();
        DB::beginTransaction();
        $this->assertTrue($fixture['user']->delete());
        $writers = $this->startWorkers([['definition', [
            'user_id' => $fixture['user']->id, 'form_id' => $fixture['form']->id,
        ]]]);
        $this->assertBlocked($writers);
        DB::commit();
        $this->assertSame(['native_error' => 'not_found'], $this->results($writers)[0]);
        $this->assertDeleted($fixture);
    }

    public function test_actual_audit_fk_holder_blocks_user_delete_before_any_target_lock_or_callback(): void
    {
        $fixture = $this->fixture();
        $holder = $this->startWorkers([['hold_audit_reference', ['user_id' => $fixture['user']->id]]])[0];
        $this->assertHolding($holder);
        $deleters = $this->startWorkers([['delete_user', ['user_id' => $fixture['user']->id]]]);
        $this->assertBlocked($deleters);
        $this->assertSame(0, DB::table('mcp_test_lifecycle_callbacks')->where('user_id', $fixture['user']->id)->count());
        $this->releaseWorker($holder);
        $this->assertTrue($this->results([$holder])[0]['result']);
        $this->assertTrue($this->results($deleters)[0]['result']);
        $this->assertDeleted($fixture);
    }

    public function test_native_membership_add_commits_before_delete_rechecks_its_root_set(): void
    {
        $fixture = $this->fixture();
        $admin = User::factory()->create();
        // Adding a member runs through the paid `team_invites` gate, so the
        // billing owner has to be entitled before the race under test is even
        // reachable — otherwise the worker takes the row lock and then fails
        // the plan check, which reads as a lock-ordering bug rather than a
        // free-tier workspace.
        $subscription = $admin->subscriptions()->create(['type' => 'default', 'paddle_id' => Str::random(), 'status' => 'active']);
        $subscription->items()->create(['product_id' => Str::random(), 'price_id' => Str::random(), 'status' => 'active', 'quantity' => 1]);
        $workspace = Workspace::create(['name' => 'Native membership race']);
        $workspace->users()->attach($admin, ['role' => 'admin']);
        McpOAuth::resetAuth();
        $browser = auth('api')->login($admin);
        $holder = $this->startWorkers([['hold_membership', [
            'user_id' => $fixture['user']->id, 'workspace_id' => $workspace->id,
            'email' => $fixture['user']->email, 'browser' => $browser,
        ]]])[0];
        $this->assertHolding($holder);
        $deleters = $this->startWorkers([['delete_user', ['user_id' => $fixture['user']->id]]]);
        $this->assertBlocked($deleters);
        $this->releaseWorker($holder);
        $this->assertSame(200, $this->results([$holder])[0]['result']);
        $this->assertTrue($this->results($deleters)[0]['result']);
        $this->assertDeleted($fixture);
        $this->assertNotNull($workspace->fresh());
        $this->assertSame([$admin->id], $workspace->users()->pluck('users.id')->all());
    }

    public function test_invitation_registration_waits_on_workspace_before_consuming_the_invite(): void
    {
        $fixture = $this->fixture();
        $email = Str::uuid().'@example.test';
        $invite = UserInvite::inviteUser($email, User::ROLE_USER, $fixture['workspace']);
        $holder = $this->startWorkers([['hold_workspace_delete', [
            'user_id' => $fixture['user']->id, 'workspace_id' => $fixture['workspace']->id,
        ]]])[0];
        $this->assertHolding($holder);
        $registrations = $this->startWorkers([['register_invite', [
            'name' => 'Native invite race', 'email' => $email, 'password' => 'Abcd@1234',
            'password_confirmation' => 'Abcd@1234', 'agree_terms' => true, 'invite_token' => $invite->token,
        ]]]);
        $this->assertBlocked($registrations);
        $this->assertSame(UserInvite::PENDING_STATUS, $invite->fresh()->status);
        $this->releaseWorker($holder);
        $this->assertTrue($this->results([$holder])[0]['result']);
        $this->assertSame(400, $this->results($registrations)[0]['result']);
        $this->assertFalse(User::where('email', $email)->exists());
    }

    public function test_cancelled_native_delete_rolls_back_provider_cleanup_and_all_deferred_callbacks(): void
    {
        $fixture = $this->fixture();
        $provider = $fixture['user']->oauthProviders()->create([
            'provider' => 'google', 'provider_user_id' => 'native-'.Str::uuid(),
            'access_token' => 'synthetic-provider-secret', 'refresh_token' => 'synthetic-provider-refresh',
        ]);
        $callbacks = [];
        User::deleted(static function (User $user) use (&$callbacks): void {
            $id = $user->id;
            DB::afterCommit(static function () use ($id, &$callbacks): void {
                $callbacks[] = ['id' => $id, 'level' => DB::transactionLevel()];
            });
        });
        User::deleting(static fn (User $user) => $user->id === $fixture['user']->id ? false : null);
        $this->assertFalse($fixture['user']->delete());
        $this->assertNotNull($fixture['user']->fresh());
        $this->assertNotNull($fixture['workspace']->fresh());
        $this->assertNotNull($fixture['form']->fresh());
        $this->assertNotNull($provider->fresh());
        $this->assertSame([], $callbacks);
        $this->assertSame(0, AdminAuditLog::where('action', 'user.account_deleted')->where('target_id', (string) $fixture['user']->id)->count());
    }

    public function test_user_delete_cascades_and_audits_only_commit_with_the_outer_transaction(): void
    {
        $fixture = $this->fixture();
        $provider = $fixture['user']->oauthProviders()->create([
            'provider' => 'google', 'provider_user_id' => 'native-'.Str::uuid(),
            'access_token' => 'synthetic-provider-secret', 'refresh_token' => 'synthetic-provider-refresh',
        ]);
        $callbacks = [];
        User::deleted(static function (User $user) use (&$callbacks): void {
            $id = $user->id;
            DB::afterCommit(static function () use ($id, &$callbacks): void {
                $callbacks[] = ['id' => $id, 'level' => DB::transactionLevel()];
            });
        });
        DB::beginTransaction();
        $this->assertTrue($fixture['user']->delete());
        $this->assertSame([], $callbacks);
        $this->assertNull($provider->fresh());
        DB::rollBack();
        $this->assertNotNull($provider->fresh());
        $this->assertNotNull($fixture['form']->fresh());
        $this->assertSame([], $callbacks);
        DB::beginTransaction();
        $this->assertTrue(User::findOrFail($fixture['user']->id)->delete());
        $this->assertSame([], $callbacks);
        DB::commit();
        $this->assertSame([['id' => $fixture['user']->id, 'level' => 0]], $callbacks);
        $this->assertDeleted($fixture);
        $this->assertSame(1, AdminAuditLog::where('action', 'user.account_deleted')->where('target_id', (string) $fixture['user']->id)->count());
    }

    public function test_shared_and_former_workspace_creator_forms_run_native_cleanup_and_admin_succession(): void
    {
        $fixture = $this->fixture();
        $peer = User::factory()->create();
        $fixture['workspace']->users()->attach($peer, ['role' => User::ROLE_USER]);
        $former = Workspace::create(['name' => 'Former creator workspace']);
        $former->users()->attach($peer, ['role' => User::ROLE_ADMIN]);
        $other = Form::factory()->forWorkspace($former)->createdBy($fixture['user'])->create([
            'slug' => 'mcp-'.Str::uuid(), 'title' => 'Former creator form',
            'description' => null, 'properties' => [], 'visibility' => 'draft',
        ]);
        $paths = [];
        foreach ([$fixture['form'], $other] as $form) {
            $submission = $form->submissions()->create(['data' => [], 'status' => 'completed']);
            $path = \App\Service\Storage\FileUploadPathService::getFileUploadPath($form->id, 'native-cleanup.txt');
            FormSubmissionFile::create([
                'form_submission_id' => $submission->id, 'workspace_id' => $form->workspace_id,
                'path' => $path, 'path_hash' => hash('sha256', $path), 'disk' => 'local',
            ]);
            $paths[] = $path;
        }
        $fixture['user']->load('workspaces');
        $new = Workspace::create(['name' => 'Membership after cached relation']);
        $new->users()->attach($fixture['user'], ['role' => User::ROLE_ADMIN]);
        $this->assertTrue($fixture['user']->delete());
        $this->assertNull(User::find($fixture['user']->id));
        $this->assertNull(Workspace::find($new->id));
        $this->assertNull(Form::withTrashed()->find($fixture['form']->id));
        $this->assertNull(Form::withTrashed()->find($other->id));
        $this->assertSame(2, FormSubmissionFileDeletion::whereIn('path', $paths)->count());
        $this->assertNotNull($fixture['workspace']->fresh());
        $this->assertNotNull($former->fresh());
        $membership = UserWorkspace::where('user_id', $peer->id)->where('workspace_id', $fixture['workspace']->id)->firstOrFail();
        $this->assertSame(User::ROLE_ADMIN, $membership->role);
        $this->assertSame(2, $membership->authorization_revision);
    }

    private function assertDeleted(array $fixture): void
    {
        $this->assertNull(User::find($fixture['user']->id));
        $this->assertNull(Workspace::find($fixture['workspace']->id));
        $this->assertNull(Form::withTrashed()->find($fixture['form']->id));
        $this->assertFalse(UserWorkspace::where('user_id', $fixture['user']->id)->exists());
    }

    private function assertRevoked(\App\Models\Mcp\McpOperation $operation): void
    {
        try {
            app(McpExecutionGrantValidator::class)->forOperation($operation);
            $this->fail('Changed native authority must not revive the prior execution grant.');
        } catch (OperationException $exception) {
            $this->assertSame(OperationFailure::Revoked, $exception->failure);
        }
    }
}
