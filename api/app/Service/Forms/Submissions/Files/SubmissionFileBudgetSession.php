<?php

namespace App\Service\Forms\Submissions\Files;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmissionFileDeletion;
use App\Models\Forms\SubmissionFileObject;
use App\Service\Forms\SubmissionFileDeletionKind;
use App\Service\Plans\PlanPolicy;
use Illuminate\Database\Connection;
use Illuminate\Support\Facades\DB;
use LogicException;
use PDO;
use stdClass;

/** An I/O-free suffix lease, issued only by SubmissionFileAccounting. */
final class SubmissionFileBudgetSession
{
    private bool $open = true;
    private readonly int $level;
    private readonly PDO $pdo;

    public function __construct(
        private readonly Connection $connection,
        private readonly stdClass $global,
        private readonly array $budgets,
        private array $objects,
        private readonly SubmissionFileStripes $stripes,
    ) {
        $this->level = $connection->transactionLevel();
        $this->pdo = $connection->getPdo();
        $this->validateCounters();
    }

    public function reserve(
        SubmissionFileConfiguration $configuration,
        SubmissionFileIntent $intent,
        SubmissionFileSourceKind $source,
        Form $form,
        string $id,
        string $generation,
        int $bytes,
    ): SubmissionFileObject {
        $this->assertOpen();
        $this->stripes->assertHeld($id);
        $budget = $this->budgets[$form->workspace_id];
        if ($bytes < 0 || $bytes > $configuration->limit('object_bytes')
            || $this->global->pending_objects >= $configuration->limit('global_pending_objects')
            || $this->global->pending_bytes + $bytes > $configuration->limit('global_pending_bytes')
            || $budget->pending_objects >= $configuration->limit('workspace_pending_objects')) {
            throw new SubmissionFileException(SubmissionFileFailure::Capacity);
        }
        if (FormSubmissionFileDeletion::whereNotNull('inventory_id')
            ->where('inventory_cleanup_due_at', '<=', now())->exists()
            || SubmissionFileObject::whereIn('state', [
                SubmissionFileState::Reserved, SubmissionFileState::Writing, SubmissionFileState::Ready,
                SubmissionFileState::CleanupPending,
            ])->whereNotExists(function ($query): void {
                $query->selectRaw('1')->from('form_submission_file_deletions')
                    ->where('kind', SubmissionFileDeletionKind::Inventory)
                    ->whereColumn('inventory_id', 'submission_file_objects.id')
                    ->whereColumn('inventory_generation', 'submission_file_objects.generation')
                    ->whereColumn('disk', 'submission_file_objects.disk')
                    ->whereColumn('path', 'submission_file_objects.path')
                    ->whereColumn('workspace_id', 'submission_file_objects.workspace_id')
                    ->whereNotNull('inventory_cleanup_due_at');
            })->exists()) {
            throw new SubmissionFileException(SubmissionFileFailure::Backlog);
        }
        $this->quota($form, $budget->pending_bytes + $bytes);
        $object = new SubmissionFileObject();
        $object->forceFill([
            'id' => $id, 'generation' => $generation, 'backend_binding' => $this->global->backend_binding,
            'workspace_id' => $form->workspace_id, 'form_id' => $form->id, 'field_id' => $intent->fieldId,
            'principal_kind' => $intent->target->kind, 'actor_id' => $intent->target->actorId,
            'form_revision' => $intent->target->formRevision, 'submission_id' => $intent->target->submissionId,
            'submission_revision' => $intent->target->submissionRevision, 'intent_binding' => $intent->binding(),
            'source_kind' => $source, 'disk' => SubmissionFileConfiguration::DISK,
            'path' => SubmissionFileLocalStore::key($id, $generation),
            'reference' => 'native-file:'.$id.':'.$generation,
            'reserved_bytes' => $bytes, 'state' => SubmissionFileState::Reserved, 'charge' => 'pending',
            'expires_at' => now()->addSeconds($configuration->limit('adoption_seconds')),
            'cleanup_seconds' => $configuration->limit('cleanup_seconds'),
        ])->save();
        $this->objects[$id] = $object;
        $this->counters($object->workspace_id, 1, $bytes, 0);
        $this->erasureIntent($object, $object->expires_at);
        $object->forceFill(['state' => SubmissionFileState::Writing])->save();

        return $object;
    }

    public function object(string $id, string $generation): SubmissionFileObject
    {
        $this->assertOpen();
        $this->stripes->assertHeld($id);
        $object = $this->objects[$id] ?? throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        if ($object->generation !== $generation || $object->disk !== SubmissionFileConfiguration::DISK
            || $object->path !== SubmissionFileLocalStore::key($id, $generation)
            || $object->reference !== 'native-file:'.$id.':'.$generation) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
        $charges = match ($object->state) {
            SubmissionFileState::Reserved, SubmissionFileState::Writing, SubmissionFileState::Ready => ['pending'],
            SubmissionFileState::Adopted => ['committed'],
            SubmissionFileState::CleanupPending => ['pending', 'committed'],
            SubmissionFileState::Erased => ['released'],
        };
        if (!in_array($object->charge, $charges, true) || $object->reserved_bytes < 0 || $object->reserved_bytes > 67108864
            || ($object->bytes !== null && ($object->bytes < 0 || $object->bytes > $object->reserved_bytes))
            || $object->cleanup_seconds < 1 || $object->cleanup_seconds > 604800
            || (in_array($object->state, [SubmissionFileState::Ready, SubmissionFileState::Adopted], true)
                && ($object->bytes === null || !is_string($object->digest) || !preg_match('/\A[a-f0-9]{64}\z/', $object->digest)))
            || ($object->charge === 'committed' && ($object->bytes === null || $object->adopted_submission_id < 1))) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }

        return $object;
    }

    public function ready(SubmissionFileObject $object, array $inspection): void
    {
        $this->assertObject($object);
        if ($object->state !== SubmissionFileState::Writing || $object->expires_at->lte(now())
            || !is_int($inspection['bytes']) || $inspection['bytes'] < 0 || $inspection['bytes'] > $object->reserved_bytes
            || !preg_match('/\A[a-f0-9]{64}\z/', $inspection['digest'])) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }
        $object->forceFill([
            'state' => SubmissionFileState::Ready, 'bytes' => $inspection['bytes'],
            'digest' => $inspection['digest'], 'name' => $inspection['name'], 'mime_type' => $inspection['mime_type'],
        ])->save();
    }

    public function assertQuota(Form $form): void
    {
        $this->assertOpen();
        $this->quota($form, $this->budgets[$form->workspace_id]->pending_bytes);
    }

    public function adopt(SubmissionFileObject $object, Form $form, int $rowId): void
    {
        $this->assertObject($object);
        if ($object->state !== SubmissionFileState::Ready || $object->charge !== 'pending'
            || $object->expires_at->lte(now()) || $object->bytes === null || $object->digest === null) {
            throw new SubmissionFileException(SubmissionFileFailure::Expired);
        }
        $budget = $this->budgets[$form->workspace_id];
        $this->quota($form, $budget->pending_bytes - $object->reserved_bytes + $object->bytes);
        $deletion = FormSubmissionFileDeletion::where('inventory_id', $object->id)
            ->where('inventory_generation', $object->generation)->firstOrFail();
        $this->assertDeletion($object, $deletion);
        $this->counters($object->workspace_id, -1, -$object->reserved_bytes, $object->bytes);
        $object->forceFill([
            'state' => SubmissionFileState::Adopted, 'charge' => 'committed', 'adopted_submission_id' => $rowId,
        ])->save();
        if ($deletion->delete() !== true) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }
    }

    public function markErasing(SubmissionFileObject $object): void
    {
        $this->assertObject($object);
        if ($object->state === SubmissionFileState::Erased) {
            return;
        }
        $object->forceFill(['state' => SubmissionFileState::CleanupPending])->save();
        $this->erasureIntent($object, now());
    }

    public function releaseErased(SubmissionFileObject $object, FormSubmissionFileDeletion $deletion): void
    {
        $this->assertObject($object);
        $this->assertDeletion($object, $deletion);
        if ($object->state !== SubmissionFileState::CleanupPending) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }
        match ($object->charge) {
            'pending' => $this->counters($object->workspace_id, -1, -$object->reserved_bytes, 0),
            'committed' => $this->counters($object->workspace_id, 0, 0, -$object->bytes),
            default => throw new SubmissionFileException(SubmissionFileFailure::InvalidState),
        };
        $object->forceFill([
            'state' => SubmissionFileState::Erased, 'charge' => 'released', 'erased_at' => now(),
        ])->save();
        if ($deletion->delete() !== true) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }
    }

    public function assertDeletion(SubmissionFileObject $object, FormSubmissionFileDeletion $deletion): void
    {
        if ($deletion->kind !== SubmissionFileDeletionKind::Inventory
            || $deletion->inventory_id !== $object->id || $deletion->inventory_generation !== $object->generation
            || $deletion->path !== $object->path || $deletion->disk !== $object->disk
            || $deletion->workspace_id !== $object->workspace_id || $deletion->inventory_cleanup_due_at === null) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
    }

    public function close(): void
    {
        $this->open = false;
    }

    public function __serialize(): array
    {
        throw new LogicException('Native storage accounting leases cannot be serialized.');
    }

    private function erasureIntent(SubmissionFileObject $object, \DateTimeInterface $when): void
    {
        $deletion = FormSubmissionFileDeletion::firstOrNew([
            'inventory_id' => $object->id, 'inventory_generation' => $object->generation,
        ]);
        if ($deletion->exists) {
            $this->assertDeletion($object, $deletion);
        } else {
            $deletion->inventory_cleanup_due_at = now()->addSeconds($object->cleanup_seconds);
        }
        if (!$deletion->forceFill([
            'kind' => SubmissionFileDeletionKind::Inventory, 'path' => $object->path,
            'disk' => $object->disk, 'workspace_id' => $object->workspace_id, 'next_attempt_at' => $when,
        ])->save()) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }
    }

    private function quota(Form $form, int $pendingAfter): void
    {
        if ($pendingAfter < 0) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }
        $actual = DB::table('submission_file_budgets')->where('workspace_id', $form->workspace_id)->first();
        if ($actual === null || $actual->pending_bytes !== $this->budgets[$form->workspace_id]->pending_bytes
            || $actual->committed_bytes !== $this->budgets[$form->workspace_id]->committed_bytes) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }
        // Roots already own this workspace. Re-read, but acquire no late parent lock.
        $legacy = DB::table('workspaces')->where('id', $form->workspace_id)->value('storage_used_bytes');
        if (!is_int($legacy) || $legacy < 0) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }
        $form->workspace->setAttribute('storage_used_bytes', $legacy);
        // The maintained reader queries managed committed bytes in this same suffix.
        PlanPolicy::assertCanStoreFile($form->workspace, $pendingAfter);
    }

    private function counters(int $workspaceId, int $objects, int $pending, int $committed): void
    {
        $budget = $this->budgets[$workspaceId];
        $this->global->pending_objects += $objects;
        $this->global->pending_bytes += $pending;
        $budget->pending_objects += $objects;
        $budget->pending_bytes += $pending;
        $budget->committed_bytes += $committed;
        $this->validateCounters();
        DB::table('submission_file_capacity')->where('id', 1)->update([
            'pending_objects' => $this->global->pending_objects, 'pending_bytes' => $this->global->pending_bytes,
        ]);
        DB::table('submission_file_budgets')->where('workspace_id', $workspaceId)->update([
            'pending_objects' => $budget->pending_objects, 'pending_bytes' => $budget->pending_bytes,
            'committed_bytes' => $budget->committed_bytes,
        ]);
    }

    private function validateCounters(): void
    {
        foreach ([$this->global, ...array_values($this->budgets)] as $record) {
            foreach (['pending_objects', 'pending_bytes', 'committed_bytes'] as $key) {
                if (!property_exists($record, $key)) {
                    continue;
                }
                if (!is_int($record->$key) || $record->$key < 0 || $record->$key > 9007199254740991) {
                    throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
                }
            }
        }
    }

    private function assertOpen(): void
    {
        if (!$this->open || $this->level < 1 || $this->connection !== DB::connection()
            || $this->connection->getPdo() !== $this->pdo || $this->connection->transactionLevel() !== $this->level) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidState);
        }
    }

    private function assertObject(SubmissionFileObject $object): void
    {
        if ($this->object($object->id, $object->generation) !== $object) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        }
    }
}
