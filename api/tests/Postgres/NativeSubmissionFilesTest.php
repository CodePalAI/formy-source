<?php

namespace Tests\Postgres;

use App\Models\Forms\FormSubmissionFile;
use App\Models\Forms\FormSubmissionFileDeletion;
use App\Models\Forms\SubmissionFileObject;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\DeleteFormSubmission;
use App\Service\Forms\Submissions\Files\SubmissionFileFailure;
use App\Service\Forms\Submissions\Files\SubmissionFileSource;
use App\Service\Forms\Submissions\Files\SubmissionFileStaging;
use App\Service\Forms\Submissions\Files\SubmissionFileState;
use App\Service\Storage\WorkspaceStorageService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Helpers\NativeEntitlementPostgresTestCase;
use Tests\Helpers\SubmissionFiles;

final class NativeSubmissionFilesTest extends NativeEntitlementPostgresTestCase
{
    private string $fileRoot;

    protected function setUp(): void
    {
        parent::setUp();
        SubmissionFiles::configure();
        $this->fileRoot = config('submission-files.root');
        File::makeDirectory($this->fileRoot.'-inputs', 0700, true);
        DB::table('form_submission_file_deletions')->whereNotNull('inventory_id')->delete();
        DB::table('form_submission_files')->where('disk', 'native-submission-files-v1')->delete();
        DB::table('submission_file_objects')->delete();
        DB::table('submission_file_budgets')->delete();
        DB::table('submission_file_capacity')->where('id', 1)->update([
            'backend_binding' => null, 'pending_objects' => 0, 'pending_bytes' => 0,
        ]);
    }

    protected function tearDown(): void
    {
        try {
            parent::tearDown();
        } finally {
            if (isset($this->fileRoot)) {
                foreach ([$this->fileRoot, $this->fileRoot.'-inputs'] as $path) {
                    if (is_dir($path) && str_starts_with($path, dirname(__DIR__, 2).'/storage/framework/testing/native-files-')) {
                        File::deleteDirectory($path);
                    }
                }
            }
        }
    }

    protected function workerScript(): string
    {
        return 'tests/Postgres/native-submission-files-worker.php';
    }

    protected function additionalWorkerConfiguration(): array
    {
        return [
            ...parent::additionalWorkerConfiguration(),
            'submission-files' => config('submission-files'), 'app.self_hosted' => config('app.self_hosted'),
            'filesystems' => config('filesystems'),
        ];
    }

    private function differentStripe(string $occupied): string
    {
        $slot = static fn (string $id): int => hexdec(substr(hash('sha256', $id), 0, 4)) % 64;
        for ($attempt = 0; $attempt < 100; $attempt++) {
            $id = (string) \Illuminate\Support\Str::uuid();
            if ($slot($id) !== $slot($occupied)) {
                return $id;
            }
        }
        throw new \RuntimeException('Cannot allocate the independent fixture stripe.');
    }

    public function test_real_native_adoption_preserves_original_cas_and_suffix_before_response_lock_order(): void
    {
        [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
        $worker = $this->startWorkers([['adopt', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id,
        ]]])[0];
        $result = $this->results([$worker])[0];
        $this->assertTrue($result['ok'], json_encode($result));
        $id = $result['result']['id'];
        $this->assertSame(SubmissionFileState::Adopted, SubmissionFileObject::findOrFail($id)->state);
        $this->assertSame($row->submission_revision + 1, $row->fresh()->submission_revision);
        $this->assertSame(5, WorkspaceStorageService::usedBytes($workspace->fresh()));
        $this->assertSame(0, WorkspaceStorageService::pendingBytes($workspace->id));
        $this->assertSame([
            'form_submissions',
            'submission_file_capacity', 'submission_file_budgets', 'submission_file_objects', 'form_submissions',
            'submission_file_capacity', 'submission_file_budgets', 'submission_file_objects', 'form_submissions',
            'form_submissions',
            'submission_file_capacity', 'submission_file_budgets', 'submission_file_objects', 'form_submissions',
            'form_submissions',
        ], $result['trace']);
    }

    public static function moveWriters(): array
    {
        return ['shared definition operation' => ['shared'], 'quiet model save' => ['quiet']];
    }

    #[DataProvider('moveWriters')]
    public function test_managed_reservation_first_blocks_and_refuses_a_concurrent_native_move(string $mode): void
    {
        [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
        $destination = Workspace::create(['name' => 'Guarded move destination']);
        $destination->users()->attach($actor, ['role' => User::ROLE_ADMIN]);
        $beforeForm = $form->getAttributes();
        $beforeRow = $row->getAttributes();
        $writer = $this->startWorkers([['prepare', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id, 'barrier' => 'reservation',
        ]]])[0];
        $this->assertHolding($writer);
        $this->assertSame(0, SubmissionFileObject::where('form_id', $form->id)->count());
        $mover = $this->startWorkers([['move', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'destination_id' => $destination->id,
            'original_workspace_id' => $workspace->id, 'original_form_revision' => $form->definition_revision,
            'writer' => $mode,
        ]]])[0];
        $this->assertBlocked([$mover]);
        $this->releaseWorker($writer);
        [$writeResult, $moveResult] = $this->results([$writer, $mover]);
        $this->assertFalse($moveResult['ok'], json_encode($moveResult));
        $this->assertSame('ValidationException', $moveResult['error'], json_encode($moveResult));
        $this->assertArrayHasKey('workspace_id', $moveResult['validation_errors']);
        $this->assertTrue($writeResult['ok'], json_encode($writeResult));
        $object = SubmissionFileObject::where('form_id', $form->id)->sole();
        $this->assertSame($workspace->id, $object->workspace_id);
        $this->assertSame(SubmissionFileState::Ready, $object->state);
        $this->assertSame('pending', $object->charge);
        $this->assertSame(1024, WorkspaceStorageService::pendingBytes($workspace->id));
        $this->assertSame(0, WorkspaceStorageService::pendingBytes($destination->id));
        $this->assertSame(0, WorkspaceStorageService::managedCommittedBytes($workspace->id));
        $this->assertSame(0, WorkspaceStorageService::managedCommittedBytes($destination->id));
        $this->assertSame($beforeForm, $form->fresh()->getAttributes());
        $this->assertSame($form->definitionEtag(), $form->fresh()->definitionEtag());
        $this->assertSame($beforeRow, $row->fresh()->getAttributes());
        $this->assertSame(0, FormSubmissionFile::where('form_submission_id', $row->id)->count());
    }

    #[DataProvider('moveWriters')]
    public function test_managed_move_first_rejects_waiting_original_target_without_reservation_or_adoption(string $mode): void
    {
        [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
        $destination = Workspace::create(['name' => 'Original target move destination']);
        $destination->users()->attach($actor, ['role' => User::ROLE_ADMIN]);
        $beforeRow = $row->getAttributes();
        $mover = $this->startWorkers([['move', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'destination_id' => $destination->id,
            'original_workspace_id' => $workspace->id, 'original_form_revision' => $form->definition_revision,
            'writer' => $mode, 'barrier' => 'move_form_locked',
        ]]])[0];
        $this->assertHolding($mover);
        $writer = $this->startWorkers([['adopt', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id,
            'original_workspace_id' => $workspace->id, 'original_form_revision' => $form->definition_revision,
            'original_submission_revision' => $row->submission_revision,
        ]]])[0];
        $this->assertBlocked([$writer]);
        $this->assertSame(0, SubmissionFileObject::where('form_id', $form->id)->count());
        $this->releaseWorker($mover);
        [$moveResult, $writeResult] = $this->results([$mover, $writer]);
        $this->assertTrue($moveResult['ok'], json_encode($moveResult));
        $this->assertSame($destination->id, $moveResult['result']['workspace_id']);
        $this->assertSame($form->definition_revision + 1, $moveResult['result']['definition_revision']);
        $this->assertSame($form->fresh()->definitionEtag(), $moveResult['result']['etag']);
        $this->assertFalse($writeResult['ok'], json_encode($writeResult));
        $this->assertSame('EntitlementException', $writeResult['error'], json_encode($writeResult));
        $this->assertArrayNotHasKey('result', $writeResult);
        $this->assertSame(0, SubmissionFileObject::where('form_id', $form->id)->count());
        $this->assertSame(0, FormSubmissionFile::where('form_submission_id', $row->id)->count());
        $this->assertSame(0, FormSubmissionFileDeletion::whereNotNull('inventory_id')->count());
        $this->assertSame(0, WorkspaceStorageService::pendingBytes($workspace->id));
        $this->assertSame(0, WorkspaceStorageService::pendingBytes($destination->id));
        $this->assertSame(0, WorkspaceStorageService::managedCommittedBytes($workspace->id));
        $this->assertSame(0, WorkspaceStorageService::managedCommittedBytes($destination->id));
        $this->assertSame($beforeRow, $row->fresh()->getAttributes());
        $this->assertDirectoryDoesNotExist($this->fileRoot);
    }

    public static function retainedInventory(): array
    {
        return ['collected file' => [false], 'erased generation history' => [true]];
    }

    #[DataProvider('retainedInventory')]
    public function test_managed_inventory_still_refuses_moves_after_admission_is_disabled(bool $erase): void
    {
        [$actor, $workspace, $form, $row, $prepared] = SubmissionFiles::collected();
        if ($erase) {
            app(DeleteFormSubmission::class)->deleteReviewed(
                $actor,
                $form,
                $form->definition_revision,
                [$row->id => $row->submission_revision],
            );
            $deletion = FormSubmissionFileDeletion::where('inventory_id', $prepared->id)->sole();
            $eraser = $this->startWorkers([['erase', ['deletion_id' => $deletion->id]]])[0];
            $result = $this->results([$eraser])[0];
            $this->assertTrue($result['ok'], json_encode($result));
        }
        $object = SubmissionFileObject::findOrFail($prepared->id);
        $this->assertSame($erase ? SubmissionFileState::Erased : SubmissionFileState::Adopted, $object->state);
        $destination = Workspace::create(['name' => 'Disabled admission move destination']);
        $destination->users()->attach($actor, ['role' => User::ROLE_ADMIN]);
        $beforeForm = $form->fresh()->getAttributes();
        $beforeRows = $form->submissions()->orderBy('id')->get()->map->getAttributes()->all();
        $beforeObject = $object->getAttributes();
        $beforeBudget = (array) DB::table('submission_file_budgets')->where('workspace_id', $workspace->id)->first();
        $beforeCapacity = (array) DB::table('submission_file_capacity')->where('id', 1)->first();
        config(['submission-files.enabled' => false, 'submission-files.limits' => [], 'submission-files.root' => null]);
        $mover = $this->startWorkers([['move', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'destination_id' => $destination->id,
            'original_workspace_id' => $workspace->id, 'original_form_revision' => $form->definition_revision,
            'writer' => 'shared',
        ]]])[0];
        $result = $this->results([$mover])[0];
        $this->assertFalse($result['ok'], json_encode($result));
        $this->assertSame('ValidationException', $result['error'], json_encode($result));
        $this->assertArrayHasKey('workspace_id', $result['validation_errors']);
        $this->assertSame($beforeForm, $form->fresh()->getAttributes());
        $this->assertSame($beforeRows, $form->submissions()->orderBy('id')->get()->map->getAttributes()->all());
        $this->assertSame($beforeObject, $object->fresh()->getAttributes());
        $this->assertSame($beforeBudget, (array) DB::table('submission_file_budgets')->where('workspace_id', $workspace->id)->first());
        $this->assertSame($beforeCapacity, (array) DB::table('submission_file_capacity')->where('id', 1)->first());
        $this->assertSame($erase ? 0 : 5, WorkspaceStorageService::managedCommittedBytes($workspace->id));
        $this->assertSame(0, WorkspaceStorageService::managedCommittedBytes($destination->id));
        $this->assertSame(0, WorkspaceStorageService::pendingBytes($workspace->id));
        $this->assertSame(0, WorkspaceStorageService::pendingBytes($destination->id));
    }

    public function test_expiry_never_credits_or_erases_a_live_late_writer_and_crash_releases_the_fence(): void
    {
        [$actor, $workspace, $form] = SubmissionFiles::fixture();
        $writer = $this->startWorkers([['prepare', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'barrier' => 'partial_write',
        ]]])[0];
        $this->assertHolding($writer);
        $object = SubmissionFileObject::where('form_id', $form->id)->sole();
        $this->assertSame(SubmissionFileState::Writing, $object->state);
        $this->assertSame('he', file_get_contents($this->fileRoot.'/'.$object->path));
        $deletion = FormSubmissionFileDeletion::where('inventory_id', $object->id)->sole();
        $eraser = $this->startWorkers([['erase', [
            'deletion_id' => $deletion->id, 'at' => now()->addSeconds(61)->toIso8601String(),
        ]]])[0];
        $result = $this->results([$eraser])[0];
        $this->assertSame(SubmissionFileFailure::Busy->value, $result['error']);
        $this->assertSame(1024, WorkspaceStorageService::pendingBytes($workspace->id));
        $this->workers[$writer]['process']->signal(SIGKILL);
        $this->workers[$writer]['process']->wait();
        $recovery = $this->startWorkers([['erase', [
            'deletion_id' => $deletion->id, 'at' => now()->addSeconds(61)->toIso8601String(),
        ]]])[0];
        $this->assertTrue($this->results([$recovery])[0]['ok']);
        $this->assertSame(SubmissionFileState::Erased, $object->fresh()->state);
        $this->assertFileDoesNotExist($this->fileRoot.'/'.$object->path);
        $this->assertSame(0, WorkspaceStorageService::pendingBytes($workspace->id));
    }

    public function test_crash_before_any_write_recovers_without_treating_negative_exists_as_proof(): void
    {
        [$actor, $workspace, $form] = SubmissionFiles::fixture();
        $writer = $this->startWorkers([['prepare', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'barrier' => 'before_write',
        ]]])[0];
        $this->assertHolding($writer);
        $object = SubmissionFileObject::where('form_id', $form->id)->sole();
        $this->assertFileDoesNotExist($this->fileRoot.'/'.$object->path);
        $this->workers[$writer]['process']->signal(SIGKILL);
        $this->workers[$writer]['process']->wait();
        $eraser = $this->startWorkers([['erase', [
            'deletion_id' => FormSubmissionFileDeletion::where('inventory_id', $object->id)->sole()->id,
            'at' => now()->addSeconds(61)->toIso8601String(),
        ]]])[0];
        $this->assertTrue($this->results([$eraser])[0]['ok']);
        $this->assertSame(SubmissionFileState::Erased, $object->fresh()->state);
        $this->assertSame(0, WorkspaceStorageService::pendingBytes($workspace->id));
    }

    public function test_expiry_wins_against_a_prepared_handle_before_adoption_without_rebasing_it(): void
    {
        [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
        $adopter = $this->startWorkers([['adopt', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id, 'barrier' => 'prepared',
        ]]])[0];
        $this->assertHolding($adopter);
        $object = SubmissionFileObject::where('form_id', $form->id)->sole();
        $eraser = $this->startWorkers([['erase', [
            'deletion_id' => FormSubmissionFileDeletion::where('inventory_id', $object->id)->sole()->id,
            'at' => now()->addSeconds(61)->toIso8601String(),
        ]]])[0];
        $this->assertTrue($this->results([$eraser])[0]['ok']);
        $this->releaseWorker($adopter);
        $this->assertSame(SubmissionFileFailure::InvalidPrepared->value, $this->results([$adopter])[0]['error']);
        $this->assertSame($row->submission_revision, $row->fresh()->submission_revision);
        $this->assertSame(0, WorkspaceStorageService::pendingBytes($workspace->id));
    }

    public function test_adoption_wins_and_its_committed_reference_is_not_erased_by_an_old_expiry_intent(): void
    {
        [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
        $adopter = $this->startWorkers([['adopt', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id, 'barrier' => 'adoption',
        ]]])[0];
        $this->assertHolding($adopter);
        $object = SubmissionFileObject::where('form_id', $form->id)->sole();
        $deletionId = FormSubmissionFileDeletion::where('inventory_id', $object->id)->sole()->id;
        $busy = $this->startWorkers([['erase', [
            'deletion_id' => $deletionId, 'at' => now()->addSeconds(61)->toIso8601String(),
        ]]])[0];
        $this->assertSame(SubmissionFileFailure::Busy->value, $this->results([$busy])[0]['error']);
        $this->releaseWorker($adopter);
        $this->assertTrue($this->results([$adopter])[0]['ok']);
        $oldIntent = $this->startWorkers([['erase', ['deletion_id' => $deletionId]]])[0];
        $this->assertTrue($this->results([$oldIntent])[0]['ok']);
        $this->assertSame(SubmissionFileState::Adopted, $object->fresh()->state);
        $this->assertFileExists($this->fileRoot.'/'.$object->path);
        $this->assertSame(5, WorkspaceStorageService::usedBytes($workspace->fresh()));
    }

    public function test_adoption_process_death_rolls_back_reference_and_charge_then_expiry_can_erase(): void
    {
        [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
        $adopter = $this->startWorkers([['adopt', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id, 'barrier' => 'adoption',
        ]]])[0];
        $this->assertHolding($adopter);
        $object = SubmissionFileObject::where('form_id', $form->id)->sole();
        $this->workers[$adopter]['process']->signal(SIGKILL);
        $this->workers[$adopter]['process']->wait();
        $this->assertSame(SubmissionFileState::Ready, $object->fresh()->state);
        $this->assertSame($row->submission_revision, $row->fresh()->submission_revision);
        $this->assertSame(1024, WorkspaceStorageService::pendingBytes($workspace->id));
        $this->assertSame(0, FormSubmissionFile::where('form_submission_id', $row->id)->count());
        $eraser = $this->startWorkers([['erase', [
            'deletion_id' => FormSubmissionFileDeletion::where('inventory_id', $object->id)->sole()->id,
            'at' => now()->addSeconds(61)->toIso8601String(),
        ]]])[0];
        $this->assertTrue($this->results([$eraser])[0]['ok']);
        $this->assertSame(0, WorkspaceStorageService::pendingBytes($workspace->id));
    }

    public function test_real_membership_change_during_io_is_rechecked_and_orphan_candidate_is_erased(): void
    {
        [$actor, $workspace, $form] = SubmissionFiles::fixture();
        $writer = $this->startWorkers([['prepare', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'barrier' => 'after_write',
        ]]])[0];
        $this->assertHolding($writer);
        $change = $this->startWorkers([['role', ['actor_id' => $actor->id, 'workspace_id' => $workspace->id]]])[0];
        $this->assertTrue($this->results([$change])[0]['ok']);
        $this->releaseWorker($writer);
        $this->assertSame('AuthorizationException', $this->results([$writer])[0]['error']);
        $this->assertSame(SubmissionFileState::Erased, SubmissionFileObject::where('form_id', $form->id)->sole()->state);
        $this->assertSame(0, WorkspaceStorageService::pendingBytes($workspace->id));
    }

    public function test_global_pending_bytes_are_serialized_across_distinct_workspaces(): void
    {
        [$actor, , $form] = SubmissionFiles::fixture();
        [$other, , $otherForm] = SubmissionFiles::fixture();
        config(['submission-files.limits.global_pending_bytes' => 1024]);
        $writers = $this->startWorkers([
            ['prepare', ['actor_id' => $actor->id, 'form_id' => $form->id]],
            ['prepare', ['actor_id' => $other->id, 'form_id' => $otherForm->id]],
        ]);
        $results = $this->results($writers);
        $this->assertCount(1, array_filter($results, fn ($result) => $result['ok']));
        foreach ($results as $index => $result) {
            if (($result['error'] ?? null) === SubmissionFileFailure::Busy->value) {
                $loser = $this->startWorkers([['prepare', [
                    'actor_id' => $index === 0 ? $actor->id : $other->id,
                    'form_id' => $index === 0 ? $form->id : $otherForm->id,
                ]]])[0];
                $results[$index] = $this->results([$loser])[0];
            }
        }
        $this->assertSame([SubmissionFileFailure::Capacity->value], array_values(array_column(array_filter(
            $results,
            fn ($result) => !$result['ok'],
        ), 'error')));
        $this->assertSame(1024, DB::table('submission_file_capacity')->value('pending_bytes'));
        $this->assertSame(1, DB::table('submission_file_capacity')->value('pending_objects'));
    }

    public function test_waiting_admission_reads_pending_again_after_cleanup_holds_and_releases_the_budget_suffix(): void
    {
        [$actor, $workspace, $form] = SubmissionFiles::fixture();
        config(['submission-files.limits.workspace_pending_objects' => 1]);
        $prepared = app(SubmissionFileStaging::class)->prepare(
            SubmissionFiles::target($actor, $form)->field('upload'),
            SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('proof.txt', 'hello')),
        );
        $deletionId = FormSubmissionFileDeletion::where('inventory_id', $prepared->id)->sole()->id;
        $cleanup = $this->startWorkers([['erase', [
            'deletion_id' => $deletionId, 'at' => now()->addSeconds(61)->toIso8601String(), 'barrier' => 'cleanup_credit',
        ]]])[0];
        $this->assertHolding($cleanup);
        $writer = $this->startWorkers([['prepare', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'candidate_id' => $this->differentStripe($prepared->id),
        ]]])[0];
        $this->assertBlocked([$writer]);
        $this->assertSame(1024, WorkspaceStorageService::pendingBytes($workspace->id));
        $this->releaseWorker($cleanup);
        $this->assertTrue($this->results([$cleanup])[0]['ok']);
        $result = $this->results([$writer])[0];
        $this->assertTrue($result['ok'], json_encode($result));
        $this->assertNotSame($prepared->id, $result['result']['id']);
        $this->assertSame(1024, WorkspaceStorageService::pendingBytes($workspace->id));
    }

    public function test_waiting_admission_reads_managed_committed_bytes_again_under_the_budget_suffix(): void
    {
        [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
        $staging = app(SubmissionFileStaging::class);
        $target = SubmissionFiles::target($actor, $form, $row);
        $prepared = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(
            UploadedFile::fake()->createWithContent('proof.txt', 'hello'),
        ));
        $saved = SubmissionFiles::adopt($staging, $target, [$prepared]);
        app(\App\Service\Forms\DeleteFormSubmission::class)->deleteReviewed(
            $actor,
            $form,
            $form->definition_revision,
            [$row->id => $saved->submission_revision],
        );
        config(['plans.tiers.pro.limits.workspace_storage_bytes' => 1024]);
        SubmissionFiles::adoptConfiguration();
        $cleanup = $this->startWorkers([['erase', [
            'deletion_id' => FormSubmissionFileDeletion::where('inventory_id', $prepared->id)->sole()->id,
            'barrier' => 'cleanup_credit',
        ]]])[0];
        $this->assertHolding($cleanup);
        $writer = $this->startWorkers([['prepare', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'candidate_id' => $this->differentStripe($prepared->id),
        ]]])[0];
        $this->assertBlocked([$writer]);
        $this->assertSame(5, WorkspaceStorageService::usedBytes($workspace->fresh()));
        $this->releaseWorker($cleanup);
        $this->assertTrue($this->results([$cleanup])[0]['ok']);
        $result = $this->results([$writer])[0];
        $this->assertTrue($result['ok'], json_encode($result));
        $this->assertSame(0, WorkspaceStorageService::managedCommittedBytes($workspace->id));
        $this->assertSame(1024, WorkspaceStorageService::pendingBytes($workspace->id));
    }

    public function test_genuine_subscription_downgrade_and_legacy_quota_change_during_io_are_not_preparation_authority(): void
    {
        foreach (['downgrade', 'legacy_usage'] as $change) {
            [$actor, $workspace, $form] = SubmissionFiles::fixture();
            config(['plans.tiers.pro.limits.workspace_storage_bytes' => 1024]);
            SubmissionFiles::adoptConfiguration();
            $writer = $this->startWorkers([['prepare', [
                'actor_id' => $actor->id, 'form_id' => $form->id, 'barrier' => 'after_write',
            ]]])[0];
            $this->assertHolding($writer);
            $changer = $this->startWorkers([[$change, ['actor_id' => $actor->id, 'workspace_id' => $workspace->id]]])[0];
            $this->assertTrue($this->results([$changer])[0]['ok']);
            $this->releaseWorker($writer);
            $failure = $this->results([$writer])[0];
            $this->assertFalse($failure['ok'], json_encode($failure));
            $this->assertSame(
                $change === 'downgrade' ? SubmissionFileFailure::InvalidIntent->value : 'PlanLimitException',
                $failure['error'],
            );
            $this->assertSame(SubmissionFileState::Erased, SubmissionFileObject::where('form_id', $form->id)->sole()->state);
            $this->assertSame(0, WorkspaceStorageService::pendingBytes($workspace->id));
        }
    }

    public function test_expiry_at_the_end_of_a_response_callback_rolls_back_adoption_not_just_the_handle(): void
    {
        [$actor, $workspace, $form, $row] = SubmissionFiles::fixture();
        $worker = $this->startWorkers([['adopt', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id, 'expire_in_body' => true,
        ]]])[0];
        $result = $this->results([$worker])[0];
        $this->assertSame(SubmissionFileFailure::Expired->value, $result['error']);
        $this->assertSame($row->submission_revision, $row->fresh()->submission_revision);
        $this->assertSame(SubmissionFileState::Ready, SubmissionFileObject::where('form_id', $form->id)->sole()->state);
        $this->assertSame(1024, WorkspaceStorageService::pendingBytes($workspace->id));
    }

    public function test_process_death_after_physical_erase_keeps_accounting_until_positive_retry_proof(): void
    {
        [$actor, $workspace, $form] = SubmissionFiles::fixture();
        $prepared = app(SubmissionFileStaging::class)->prepare(
            SubmissionFiles::target($actor, $form)->field('upload'),
            SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('proof.txt', 'hello')),
        );
        $object = SubmissionFileObject::findOrFail($prepared->id);
        $deletionId = FormSubmissionFileDeletion::where('inventory_id', $object->id)->sole()->id;
        $eraser = $this->startWorkers([['erase', [
            'deletion_id' => $deletionId, 'at' => now()->addSeconds(61)->toIso8601String(), 'barrier' => 'after_erase',
        ]]])[0];
        $this->assertHolding($eraser);
        $this->assertFileDoesNotExist($this->fileRoot.'/'.$object->path);
        $this->assertSame(1024, WorkspaceStorageService::pendingBytes($workspace->id));
        $this->assertSame(SubmissionFileState::CleanupPending, $object->fresh()->state);
        $this->workers[$eraser]['process']->signal(SIGKILL);
        $this->workers[$eraser]['process']->wait();
        $retry = $this->startWorkers([['erase', ['deletion_id' => $deletionId]]])[0];
        $this->assertTrue($this->results([$retry])[0]['ok']);
        $this->assertSame(SubmissionFileState::Erased, $object->fresh()->state);
        $this->assertSame(0, WorkspaceStorageService::pendingBytes($workspace->id));
        $this->assertFalse(FormSubmissionFileDeletion::whereKey($deletionId)->exists());
    }

    public function test_owner_read_uses_two_complete_workspace_read_prefixes_with_a_nondependent_viewer(): void
    {
        [$owner, $workspace, $form, $row, $prepared] = SubmissionFiles::collected();
        $otherOwner = User::factory()->create();
        $viewer = User::factory()->create();
        $workspace->users()->attach($otherOwner, ['role' => User::ROLE_ADMIN]);
        $workspace->users()->attach($viewer, ['role' => User::ROLE_READONLY]);
        config(['submission-files.enabled' => false, 'submission-files.limits' => []]);
        $worker = $this->startWorkers([['read', [
            'actor_id' => $viewer->id, 'form_id' => $form->id, 'row_id' => $row->id, 'reference' => $prepared->reference(),
        ]]])[0];
        $result = $this->results([$worker])[0];
        $this->assertTrue($result['ok'], json_encode($result));
        $this->assertSame('hello', $result['result']['body']);
        $this->assertSame(2, $result['result']['phases']);
        $prefix = [
            ['user', $owner->id], ['user', $otherOwner->id], ['user', $viewer->id],
            ['state'], ['workspace', $workspace->id], ['form', $form->id],
        ];
        $this->assertSame([...$prefix, ...$prefix], $result['result']['roots']);
        $this->assertSame(5, $result['result']['metadata']['size']);
        $this->assertSame($prepared->reference(), $result['result']['metadata']['reference']);
        $this->assertArrayNotHasKey('path', $result['result']['metadata']);
        $this->assertSame(5, WorkspaceStorageService::managedCommittedBytesFor([$workspace->id])[$workspace->id]);
    }

    public function test_actual_actor_revocation_in_the_io_gap_denies_both_reader_methods(): void
    {
        foreach (['read', 'describe'] as $action) {
            [$actor, , $form, $row, $prepared] = SubmissionFiles::collected();
            $reader = $this->startWorkers([[$action, [
                'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id,
                'reference' => $prepared->reference(), 'barrier' => 'read_open',
            ]]])[0];
            $this->assertHolding($reader);
            $revoker = $this->startWorkers([['block_actor', ['actor_id' => $actor->id]]])[0];
            $this->assertTrue($this->results([$revoker])[0]['ok']);
            $this->releaseWorker($reader);
            $result = $this->results([$reader])[0];
            $this->assertFalse($result['ok']);
            $this->assertSame('HttpException', $result['error']);
            $this->assertArrayNotHasKey('result', $result);
        }
    }

    public function test_actual_downgrade_and_quota_increase_in_the_io_gap_do_not_revoke_collected_data(): void
    {
        [$actor, $workspace, $form, $row, $prepared] = SubmissionFiles::collected();
        $reader = $this->startWorkers([['read', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id,
            'reference' => $prepared->reference(), 'barrier' => 'read_open',
        ]]])[0];
        $this->assertHolding($reader);
        $changer = $this->startWorkers([['downgrade', ['actor_id' => $actor->id]]])[0];
        $this->assertTrue($this->results([$changer])[0]['ok']);
        WorkspaceStorageService::add($workspace->id, 100000000);
        $this->releaseWorker($reader);
        $result = $this->results([$reader])[0];
        $this->assertTrue($result['ok'], json_encode($result));
        $this->assertSame('hello', $result['result']['body']);
        $this->assertSame(2, $result['result']['phases']);
        $this->assertSame(100000005, WorkspaceStorageService::usedBytes($workspace->fresh()));
    }

    public function test_native_reviewed_erasure_during_read_is_denied_before_disclosure_and_fenced_before_physical_cleanup(): void
    {
        [$actor, $workspace, $form, $row, $prepared] = SubmissionFiles::collected();
        $reader = $this->startWorkers([['read', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id,
            'reference' => $prepared->reference(), 'barrier' => 'read_open',
        ]]])[0];
        $this->assertHolding($reader);
        app(DeleteFormSubmission::class)->deleteReviewed($actor, $form, $form->definition_revision, [$row->id => $row->submission_revision]);
        $deletion = FormSubmissionFileDeletion::where('inventory_id', $prepared->id)->sole();
        $eraser = $this->startWorkers([['erase', ['deletion_id' => $deletion->id]]])[0];
        $busy = $this->results([$eraser])[0];
        $this->assertSame(SubmissionFileFailure::Busy->value, $busy['error']);
        $this->assertSame(5, WorkspaceStorageService::managedCommittedBytes($workspace->id));
        $this->releaseWorker($reader);
        $result = $this->results([$reader])[0];
        $this->assertFalse($result['ok']);
        $this->assertSame('ModelNotFoundException', $result['error']);
        $this->assertArrayNotHasKey('result', $result);
        $eraser = $this->startWorkers([['erase', ['deletion_id' => $deletion->id]]])[0];
        $this->assertTrue($this->results([$eraser])[0]['ok']);
        $this->assertSame(0, WorkspaceStorageService::managedCommittedBytes($workspace->id));
        $this->assertSame(SubmissionFileState::Erased, SubmissionFileObject::findOrFail($prepared->id)->state);
    }

    public function test_final_read_projection_is_the_real_authorization_point_and_blocks_concurrent_actor_change(): void
    {
        [$actor, , $form, $row, $prepared] = SubmissionFiles::collected();
        $reader = $this->startWorkers([['read', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id,
            'reference' => $prepared->reference(), 'barrier' => 'reader_phase_2',
        ]]])[0];
        $this->assertHolding($reader);
        $revoker = $this->startWorkers([['block_actor', ['actor_id' => $actor->id]]])[0];
        $this->assertBlocked([$revoker]);
        $this->releaseWorker($reader);
        $result = $this->results([$reader])[0];
        $this->assertTrue($result['ok'], json_encode($result));
        $this->assertSame('hello', $result['result']['body']);
        $this->assertTrue($this->results([$revoker])[0]['ok']);
        $later = $this->startWorkers([['read', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id, 'reference' => $prepared->reference(),
        ]]])[0];
        $this->assertSame('HttpException', $this->results([$later])[0]['error']);
    }

    public function test_reader_process_death_releases_the_exact_stripe_without_altering_inventory_or_charges(): void
    {
        [$actor, $workspace, $form, $row, $prepared] = SubmissionFiles::collected();
        $reader = $this->startWorkers([['read', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id,
            'reference' => $prepared->reference(), 'barrier' => 'read_open',
        ]]])[0];
        $this->assertHolding($reader);
        $contender = $this->startWorkers([['read', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id, 'reference' => $prepared->reference(),
        ]]])[0];
        $this->assertSame(SubmissionFileFailure::Busy->value, $this->results([$contender])[0]['error']);
        $this->workers[$reader]['process']->signal(SIGKILL);
        $this->workers[$reader]['process']->wait();
        $later = $this->startWorkers([['read', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id, 'reference' => $prepared->reference(),
        ]]])[0];
        $result = $this->results([$later])[0];
        $this->assertTrue($result['ok'], json_encode($result));
        $this->assertSame('hello', $result['result']['body']);
        $this->assertSame(5, WorkspaceStorageService::managedCommittedBytes($workspace->id));
        $this->assertSame(SubmissionFileState::Adopted, SubmissionFileObject::findOrFail($prepared->id)->state);
    }

    public function test_unsupported_direct_database_relocation_in_the_io_gap_is_not_followed_to_a_new_tenant(): void
    {
        [$actor, , $form, $row, $prepared] = SubmissionFiles::collected();
        $destination = Workspace::create(['name' => 'Reader relocation destination']);
        $destination->users()->attach($actor, ['role' => User::ROLE_ADMIN]);
        $reader = $this->startWorkers([['read', [
            'actor_id' => $actor->id, 'form_id' => $form->id, 'row_id' => $row->id,
            'reference' => $prepared->reference(), 'barrier' => 'read_open',
        ]]])[0];
        $this->assertHolding($reader);
        // Adversarial database corruption, not a supported native move or maintenance path.
        DB::table('forms')->where('id', $form->id)->update(['workspace_id' => $destination->id]);
        $this->releaseWorker($reader);
        $result = $this->results([$reader])[0];
        $this->assertFalse($result['ok']);
        $this->assertArrayNotHasKey('result', $result);
        $this->assertSame(0, WorkspaceStorageService::managedCommittedBytes($destination->id));
    }

    public function test_committed_projection_uses_postgres_aggregates_and_real_adoption_without_pending_or_orphan_charges(): void
    {
        $legacyTotal = (int) Workspace::sum('storage_used_bytes');
        $legacyMaximum = (int) Workspace::max('storage_used_bytes');
        $consuming = Workspace::where('storage_used_bytes', '>', 0)->count();
        [$actor, $workspace, $form, $row] = SubmissionFiles::collected();
        app(SubmissionFileStaging::class)->prepare(
            SubmissionFiles::target($actor, $form, $row)->field('upload'),
            SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('pending.txt', 'pending')),
        );
        WorkspaceStorageService::add($workspace->id, $legacyMaximum + 100);
        DB::table('submission_file_budgets')->insert([
            'workspace_id' => ((int) Workspace::max('id')) + 1000,
            'committed_bytes' => 999999999, 'pending_bytes' => 999999,
        ]);
        $queries = 0;
        DB::listen(static function ($query) use (&$queries): void {
            if (str_contains($query->sql, 'submission_file_budgets')) {
                $queries++;
            }
        });
        $this->assertSame([$workspace->id => 5], WorkspaceStorageService::managedCommittedBytesFor([$workspace->id]));
        $this->assertSame([
            'total_bytes' => $legacyTotal + $legacyMaximum + 105,
            'max_bytes' => $legacyMaximum + 105,
            'consuming_workspaces' => $consuming + 1,
            'top' => [[
                'key' => (string) $workspace->id, 'label' => $workspace->name,
                'count' => $legacyMaximum + 105,
            ]],
        ], WorkspaceStorageService::committedUsageSummary(1));
        $this->assertSame(3, $queries);
        $this->assertSame(1024, WorkspaceStorageService::pendingBytes($workspace->id));
    }
}
