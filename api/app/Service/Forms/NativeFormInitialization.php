<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use Closure;
use Illuminate\Database\Events\TransactionCommitted;
use Illuminate\Database\Events\TransactionRolledBack;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use LogicException;

final class NativeFormInitialization
{
    private ?NativeFormInitializationFrame $frame = null;
    private bool $observing = false;

    public function __construct(
        private readonly NativeEntitlementRoots $roots,
        private readonly FormDefinitionOperations $definitions,
    ) {
    }

    public function __serialize(): array
    {
        throw new LogicException('Native form initialization cannot be serialized.');
    }

    /** The callback includes commit and the first Result projection, not only the native save. */
    public function run(User $actor, Workspace $workspace, array $definition, Closure $work): mixed
    {
        $this->assertCanonical();
        if ($this->frame !== null || DB::transactionLevel() < 1 || DB::connection() !== $workspace->getConnection()) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $parent = $this->roots->active(new EntitlementReadSet(EntitlementProfile::FormDefinition, [$workspace->id]));
        $parent->assertUser($actor->id);
        $this->assertBlank($actor, $workspace, $definition);
        $this->observeTransactions();

        return $workspace->getConnection()->transaction(function () use ($parent, $actor, $workspace, $definition, $work): mixed {
            $frame = new NativeFormInitializationFrame($this, $parent, $actor, $workspace, $definition);
            $this->frame = $frame;
            try {
                $result = $work();
                $frame->assertComplete();

                return $result;
            } finally {
                try {
                    $this->roots->closeInitializedResult($frame);
                } finally {
                    $frame->close();
                    $this->frame = null;
                }
            }
        });
    }

    public function create(User $actor, Workspace $workspace, array $definition): array
    {
        $this->assertCanonical();
        $frame = $this->frame ?? throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        $frame->begin($actor, $workspace, $definition);
        $this->assertBlank($actor, $workspace, $definition);
        $saved = $this->definitions->create($actor, $workspace, $definition);
        $frame->saved($saved);
        $this->roots->openInitializedResult($frame);

        return $saved;
    }

    public function eventContext(Form $form): ?NativeFormCreationContext
    {
        $this->assertCanonical();

        return $this->frame?->capture($form);
    }

    public function owns(NativeFormInitializationFrame $frame): bool
    {
        // Keep issuer identity usable for finally cleanup even if the canonical binding is withdrawn.
        return $this->frame === $frame;
    }

    private function assertCanonical(): void
    {
        if (! app()->bound(self::class) || app(self::class) !== $this) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
    }

    private function assertBlank(User $actor, Workspace $workspace, array $definition): void
    {
        if (! is_string($definition['title'] ?? null)) {
            throw new EntitlementException(EntitlementFailure::InvalidReadSet);
        }
        $prepared = $this->definitions->previewCreate($actor, $workspace, [
            'title' => $definition['title'], 'visibility' => 'draft', 'properties' => [],
        ]);
        if (! NativeFormInitializationFrame::sameDefinition($prepared['data'], $definition)
            || $prepared['warnings'] !== [] || $prepared['cleanings'] !== []
            || $prepared['plan_limit_warning'] !== null || $prepared['email_verification_warning'] !== null) {
            throw new EntitlementException(EntitlementFailure::HistoryChanged);
        }
    }

    private function observeTransactions(): void
    {
        if ($this->observing) {
            return;
        }
        $this->observing = true;
        Event::listen(
            [TransactionCommitted::class, TransactionRolledBack::class],
            function (TransactionCommitted|TransactionRolledBack $event): void {
                $frame = $this->frame;
                if ($frame !== null && $event->connection === $frame->connection
                    && ($event instanceof TransactionRolledBack || $event->connection->transactionLevel() < $frame->level)) {
                    try {
                        $this->roots->closeInitializedResult($frame);
                    } finally {
                        $frame->close();
                    }
                }
            },
        );
    }
}
