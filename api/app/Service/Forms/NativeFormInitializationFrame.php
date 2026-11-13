<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use Illuminate\Database\Connection;
use Illuminate\Support\Facades\DB;
use LogicException;
use PDO;

/** Only the initializer's private active-frame identity makes this proof usable. */
final class NativeFormInitializationFrame
{
    public readonly Connection $connection;
    public readonly PDO $pdo;
    public readonly int $level;
    public readonly int $actorId;
    public readonly int $workspaceId;
    public readonly string $binding;
    private bool $open = true;
    private string $stage = 'pending';
    private ?Form $inserted = null;
    private ?NativeFormCreationContext $context = null;
    private ?NativeEntitlementScope $resultScope = null;

    public function __construct(
        private readonly NativeFormInitialization $owner,
        public readonly NativeEntitlementScope $parent,
        User $actor,
        Workspace $workspace,
        private readonly array $definition,
    ) {
        $this->connection = $workspace->getConnection();
        $this->pdo = $this->connection->getPdo();
        $this->level = $this->connection->transactionLevel();
        $this->actorId = $actor->id;
        $this->workspaceId = $workspace->id;
        $this->binding = $parent->lifecycleBinding()
            ?? throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
    }

    public function __serialize(): array
    {
        throw new LogicException('Native form initialization proofs cannot be serialized.');
    }

    public function assertOpen(): void
    {
        $this->assertTransaction();
        if (app(NativeEntitlementRoots::class)->current() !== ($this->resultScope ?? $this->parent)) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
    }

    public function assertTransaction(): void
    {
        if (! $this->open || ! $this->owner->owns($this) || $this->level < 1
            || ! app()->bound(NativeFormInitialization::class) || app(NativeFormInitialization::class) !== $this->owner
            || DB::connection() !== $this->connection || $this->connection->getPdo() !== $this->pdo
            || ! $this->pdo->inTransaction()
            || $this->connection->transactionLevel() < $this->level) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
    }

    public function begin(User $actor, Workspace $workspace, array $definition): void
    {
        $this->assertOpen();
        if ($this->stage !== 'pending' || $actor->id !== $this->actorId || $workspace->id !== $this->workspaceId
            || $actor->getConnection() !== $this->connection || $workspace->getConnection() !== $this->connection
            || ! self::sameDefinition($this->definition, $definition)) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $this->stage = 'saving';
    }

    public function capture(Form $form): NativeFormCreationContext
    {
        $this->assertOpen();
        if ($this->stage !== 'saving' || $this->inserted !== null
            || $this->connection->transactionLevel() <= $this->level
            || $form->getConnection() !== $this->connection || ! $form->exists || ! $form->wasRecentlyCreated
            || ! EntitlementReadSet::identifier($form->getKey()) || $form->creator_id !== $this->actorId
            || $form->workspace_id !== $this->workspaceId || $form->definition_revision !== 1
            || $form->visibility !== 'draft' || $form->properties !== [] || $form->published_at !== null) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $this->inserted = $form;
        $this->context = new NativeFormCreationContext(
            NativeFormCreationContext::PROFILE,
            $this->actorId,
            $this->workspaceId,
            $form->id,
        );

        return $this->context;
    }

    public function saved(array $saved): void
    {
        $this->assertOpen();
        if ($this->stage !== 'saving' || $this->context === null || $this->inserted === null
            || ($saved['form'] ?? null) !== $this->inserted || ($saved['status'] ?? null) !== 'created'
            || ($saved['definition_revision'] ?? null) !== 1
            || ($saved['etag'] ?? null) !== $this->inserted->definitionEtag()) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $this->assertInsertedRow();
        $this->stage = 'saved';
    }

    public function assertParent(NativeEntitlementScope $scope): Form
    {
        $this->assertOpen();
        if ($this->stage !== 'saved' || $scope !== $this->parent || $this->resultScope !== null
            || $scope->lifecycleBinding() !== $this->binding) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $scope->assertUser($this->actorId);
        $this->assertInsertedRow();

        return $this->inserted;
    }

    public function install(NativeEntitlementScope $scope): void
    {
        if (! $this->open || ! $this->owner->owns($this) || $this->stage !== 'saved' || $this->resultScope !== null
            || $this->connection->getPdo() !== $this->pdo || ! $this->pdo->inTransaction()
            || ! app(NativeEntitlementRoots::class)->owns($this->connection, $scope)
            || $scope->lifecycleBinding() !== $this->binding || $scope->transactionLevel() !== $this->level) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $this->resultScope = $scope;
        $this->stage = 'result';
        $this->assertOpen();
    }

    public function assertComplete(): void
    {
        $this->assertOpen();
        if ($this->stage !== 'result' || $this->resultScope === null) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $this->assertInsertedRow();
        $this->resultScope->assertUnchanged();
    }

    public function resultScope(): ?NativeEntitlementScope
    {
        if (! $this->owner->owns($this)) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }

        return $this->resultScope;
    }

    public function close(): void
    {
        $this->open = false;
    }

    public static function sameDefinition(array $left, array $right): bool
    {
        if (count($left) !== count($right)) {
            return false;
        }
        foreach ($left as $key => $value) {
            if (! array_key_exists($key, $right) || $right[$key] !== $value) {
                return false;
            }
        }

        return true;
    }

    private function assertInsertedRow(): void
    {
        if ($this->inserted === null || $this->context === null || ! $this->inserted->exists
            || ! $this->inserted->wasRecentlyCreated || $this->inserted->id !== $this->context->formId
            || $this->inserted->getConnection() !== $this->connection) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $row = Form::on($this->connection->getName())->whereKey($this->context->formId)->first();
        if ($row === null || $row->workspace_id !== $this->workspaceId || $row->creator_id !== $this->actorId
            || $row->definition_revision !== 1 || $row->visibility !== 'draft'
            || $row->properties !== [] || $row->published_at !== null) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        foreach ($this->definition as $key => $value) {
            if ($row->getAttribute($key) !== $value) {
                throw new EntitlementException(EntitlementFailure::HistoryChanged);
            }
        }
    }
}
