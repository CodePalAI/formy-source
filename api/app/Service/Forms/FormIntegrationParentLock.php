<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\User;
use Closure;
use Illuminate\Database\Connection;
use Illuminate\Database\Eloquent\Model;
use LogicException;
use WeakMap;

/** Persistence fencing only; native application operations still authorize the actor. */
final class FormIntegrationParentLock
{
    /** @var WeakMap<Connection, array{actor_id: ?int, workspace_id: int, form_id: int}>|null */
    private static ?WeakMap $scopes = null;

    public function assertActorMayEnter(User $actor, Form $form, array $additionalWorkspaceIds = []): void
    {
        $this->assertCompatible($form->getConnection(), (int) $form->id, (int) $form->workspace_id, (int) $actor->id);
        $scope = self::$scopes[$form->getConnection()] ?? null;
        if ($scope !== null && array_diff($additionalWorkspaceIds, [$scope['workspace_id']]) !== []) {
            throw new LogicException('A nested integration write cannot acquire a different workspace root.');
        }
    }

    public function forActor(User $actor, Form $form, Closure $operation): mixed
    {
        $this->assertActorMayEnter($actor, $form);

        return $this->scoped($form->getConnection(), [
            'actor_id' => (int) $actor->id,
            'workspace_id' => (int) $form->workspace_id,
            'form_id' => (int) $form->id,
        ], $operation);
    }

    public function persist(Model $integration, Closure $write, bool $restoring = false): mixed
    {
        if ($integration->exists && $integration->isDirty('form_id')) {
            throw new LogicException('Integration parent changes require a dedicated authorized transfer operation.');
        }
        $restoring = $restoring || ($integration->isDirty('deleted_at') && $integration->getAttribute('deleted_at') === null);
        if ($integration->exists && ! $restoring) {
            return $write();
        }

        $connection = $integration->getConnection();
        $formId = (int) $integration->getAttribute('form_id');
        $this->assertCompatible($connection, $formId);

        return $connection->transaction(function () use ($integration, $connection, $formId, $write) {
            $form = Form::on($integration->getConnectionName())->whereKey($formId)
                ->lockForUpdate()->firstOrFail(['id', 'workspace_id', 'deleted_at']);
            $this->assertCompatible($connection, $formId, (int) $form->workspace_id);
            $scope = self::$scopes[$connection] ?? [
                'actor_id' => null, 'workspace_id' => (int) $form->workspace_id, 'form_id' => $formId,
            ];

            return $this->scoped($connection, $scope, $write);
        });
    }

    private function assertCompatible(Connection $connection, int $formId, ?int $workspaceId = null, ?int $actorId = null): void
    {
        $scope = self::$scopes[$connection] ?? null;
        if ($scope !== null && (
            $scope['form_id'] !== $formId
            || ($workspaceId !== null && $scope['workspace_id'] !== $workspaceId)
            || ($actorId !== null && $scope['actor_id'] !== $actorId)
        )) {
            throw new LogicException('A nested integration write cannot acquire a different actor or parent root.');
        }
    }

    private function scoped(Connection $connection, array $scope, Closure $operation): mixed
    {
        if ($connection->transactionLevel() < 1) {
            throw new LogicException('Integration parent scopes require an active transaction.');
        }
        self::$scopes ??= new WeakMap();
        $previous = self::$scopes[$connection] ?? null;
        self::$scopes[$connection] = $scope;
        try {
            return $operation();
        } finally {
            if ($previous === null) {
                unset(self::$scopes[$connection]);
            } else {
                self::$scopes[$connection] = $previous;
            }
        }
    }
}
