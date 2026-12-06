<?php

namespace App\Service\Forms\Submissions\Files;

use Illuminate\Database\Connection;
use JsonSerializable;
use LogicException;
use PDO;
use Throwable;

/** Mutable controls stay private to the genuine staging/stripe invocation. */
final class CompletionReleaseFrame implements JsonSerializable
{
    private CompletionReleaseState $state = CompletionReleaseState::Issued;
    private CompletionWriteObservation $write = CompletionWriteObservation::CallbackNotEntered;
    private ?array $objectIds = null;
    private ?object $stripeControl = null;
    private ?SubmissionFileStripes $lease = null;
    private ?CompletionReleaseManifest $manifest = null;
    private ?SubmissionFileReleaseReport $release = null;
    private ?CompletionReleaseProof $proof = null;
    private ?Throwable $boundaryFailure = null;
    private ?Connection $connection = null;
    private ?PDO $pdo = null;
    private bool $callbackReturned = false;
    private bool $rootedWriteReturned = false;
    private bool $ended = false;

    public function __construct(
        private readonly object $issuerControl,
        private readonly SubmissionFileTarget $target,
        public readonly string $frameId,
        public readonly string $targetBinding,
    ) {
    }

    public function consume(object $control, SubmissionFileTarget $target): void
    {
        $this->assertIssuer($control);
        if ($this->state !== CompletionReleaseState::Issued || $this->target !== $target
            || !hash_equals($this->targetBinding, $target->binding())) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        }
        $this->state = CompletionReleaseState::Armed;
    }

    public function cohort(object $control, array $ids): void
    {
        $this->assertIssuer($control);
        $this->assertArmed();
        if ($this->objectIds !== null) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        }
        $this->objectIds = CompletionReleaseManifest::canonicalIds($ids);
    }

    public function assertArmed(): void
    {
        if ($this->ended || $this->state !== CompletionReleaseState::Armed) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        }
    }

    public function startStripes(object $control, array $ids): void
    {
        $this->assertArmed();
        if ($this->stripeControl !== null || $this->objectIds === null
            || $this->objectIds !== CompletionReleaseManifest::canonicalIds($ids)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        }
        $this->stripeControl = $control;
        $this->state = CompletionReleaseState::Acquiring;
    }

    public function held(object $control, SubmissionFileStripes $lease, CompletionReleaseManifest $manifest): void
    {
        $this->assertStripeControl($control);
        if ($this->state !== CompletionReleaseState::Acquiring
            || $manifest->frameId !== $this->frameId || $manifest->targetBinding !== $this->targetBinding
            || $manifest->objectIds !== $this->objectIds) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        }
        $lease->assertCompletionFrame($this);
        $this->lease = $lease;
        $this->manifest = $manifest;
        $this->state = CompletionReleaseState::Held;
    }

    public function heldManifest(): CompletionReleaseManifest
    {
        if ($this->state !== CompletionReleaseState::Held || $this->lease === null || $this->manifest === null) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
        $this->lease->assertCompletionFrame($this);

        return $this->manifest;
    }

    public function callbackStarting(object $control, Connection $connection): void
    {
        $this->assertIssuer($control);
        $this->heldManifest();
        if ($this->write !== CompletionWriteObservation::CallbackNotEntered || $connection->transactionLevel() !== 1) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
        $this->connection = $connection;
        $this->pdo = $connection->getPdo();
        if (!$this->pdo->inTransaction()) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
        $this->write = CompletionWriteObservation::CommitUnconfirmed;
    }

    public function observeCommit(object $control): void
    {
        $this->assertIssuer($control);
        if ($this->write !== CompletionWriteObservation::CommitUnconfirmed
            || $this->connection === null || $this->pdo === null
            || $this->connection->transactionLevel() !== 0
            || $this->connection->getPdo() !== $this->pdo || $this->pdo->inTransaction()) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
        $this->write = CompletionWriteObservation::CommitObserved;
    }

    public function callbackReturned(object $control): void
    {
        $this->assertIssuer($control);
        $this->callbackReturned = true;
    }

    public function rootedWriteReturned(object $control): void
    {
        $this->assertIssuer($control);
        $this->rootedWriteReturned = true;
    }

    public function stripeRelease(
        object $control,
        SubmissionFileReleaseReport $release,
        ?Throwable $boundaryFailure,
        ?CompletionReleaseProof $proof,
    ): void {
        $this->assertStripeControl($control);
        $this->release = $release;
        $this->boundaryFailure = $boundaryFailure;
        if (!$release->confirmed() || $boundaryFailure !== null) {
            $this->state = CompletionReleaseState::Unknown;
        } elseif ($proof !== null && $this->manifest !== null) {
            SubmissionFileStripes::assertReleaseProof($proof, $this->manifest);
            $this->proof = $proof;
            $this->state = CompletionReleaseState::Released;
        } else {
            $this->state = CompletionReleaseState::Unattested;
        }
    }

    public function finish(object $control): void
    {
        $this->assertIssuer($control);
        $this->ended = true;
        if ($this->state === CompletionReleaseState::Armed) {
            $this->state = CompletionReleaseState::Unattested;
        }
    }

    public function releaseProof(): CompletionReleaseProof
    {
        SubmissionFileStripes::assertEntry();
        if (!$this->ended || $this->state !== CompletionReleaseState::Released
            || $this->proof === null || $this->manifest === null) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
        SubmissionFileStripes::assertReleaseProof($this->proof, $this->manifest);

        return $this->proof;
    }

    public function disposition(): CompletionReleaseDisposition
    {
        return new CompletionReleaseDisposition(
            $this->state, $this->write, $this->callbackReturned, $this->rootedWriteReturned,
            $this->ended, $this->manifest, $this->release, $this->boundaryFailure,
        );
    }

    private function assertIssuer(object $control): void
    {
        if ($control !== $this->issuerControl) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        }
    }

    private function assertStripeControl(object $control): void
    {
        if ($control !== $this->stripeControl || $this->ended) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
    }

    public function __serialize(): array
    {
        throw new LogicException('Completion release frames cannot be serialized.');
    }

    public function __clone(): void
    {
        throw new LogicException('Completion release frames cannot be cloned.');
    }

    public function __unserialize(array $data): void
    {
        throw new LogicException('Completion release frames cannot be restored.');
    }

    public function jsonSerialize(): mixed
    {
        throw new LogicException('Completion release frames cannot be serialized.');
    }

    public function __debugInfo(): array
    {
        return ['release' => $this->state->value, 'write' => $this->write->value, 'ended' => $this->ended];
    }
}
