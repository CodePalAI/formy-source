<?php

namespace App\Service\Forms\Submissions\Files;

use App\Models\User;
use App\Service\Forms\FormRevision;
use App\Service\Forms\Submissions\SubmissionRevision;
use JsonException;
use JsonSerializable;
use LogicException;

final readonly class SubmissionFileTarget implements JsonSerializable
{
    private function __construct(
        public SubmissionFilePrincipalKind $kind,
        public ?int $actorId,
        public int $workspaceId,
        public int $formId,
        public int $formRevision,
        public ?int $submissionId,
        public ?int $submissionRevision,
        private array $answers,
        public ?PublicSubmissionFileAuthority $publicAuthority,
    ) {
        SubmissionRevision::parse($workspaceId);
        SubmissionRevision::parse($formId);
        FormRevision::parse($formRevision);
        if (($submissionId === null) !== ($submissionRevision === null)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }
        if ($submissionId !== null) {
            SubmissionRevision::parse($submissionId);
            SubmissionRevision::parse($submissionRevision);
        }
        self::answerJson($answers);
    }

    public static function ownerCreate(User $actor, int $workspaceId, int $formId, int $formRevision, array $answers = []): self
    {
        return new self(
            SubmissionFilePrincipalKind::OwnerCreate,
            self::actorId($actor),
            $workspaceId,
            $formId,
            $formRevision,
            null,
            null,
            $answers,
            null,
        );
    }

    public static function ownerUpdate(
        User $actor,
        int $workspaceId,
        int $formId,
        int $submissionId,
        int $formRevision,
        int $submissionRevision,
        array $answers = [],
    ): self {
        return new self(
            SubmissionFilePrincipalKind::OwnerUpdate,
            self::actorId($actor),
            $workspaceId,
            $formId,
            $formRevision,
            $submissionId,
            $submissionRevision,
            $answers,
            null,
        );
    }

    public static function publicAnswer(PublicSubmissionFileAuthority $authority): self
    {
        $authority->assertCurrent();

        return new self(
            SubmissionFilePrincipalKind::PublicAnswer,
            null,
            $authority->workspaceId,
            $authority->formId,
            $authority->formRevision,
            $authority->submissionId,
            $authority->submissionRevision,
            $authority->answers(),
            $authority,
        );
    }

    public function field(string $fieldId): SubmissionFileIntent
    {
        return new SubmissionFileIntent($this, $fieldId);
    }

    public function answers(): array
    {
        return $this->answers;
    }

    public function binding(): string
    {
        return hash('sha256', json_encode([
            'version' => 1, 'kind' => $this->kind->value, 'actor_id' => $this->actorId,
            'workspace_id' => $this->workspaceId, 'form_id' => $this->formId,
            'form_revision' => $this->formRevision, 'submission_id' => $this->submissionId,
            'submission_revision' => $this->submissionRevision,
            'answers' => hash('sha256', self::answerJson($this->answers)),
            'public_request' => $this->publicAuthority?->binding(),
        ], JSON_THROW_ON_ERROR));
    }

    public function __serialize(): array
    {
        throw new LogicException('Native file intents cannot be serialized.');
    }

    public function jsonSerialize(): never
    {
        throw new LogicException('Native file intents cannot be serialized.');
    }

    public function __debugInfo(): array
    {
        return ['kind' => $this->kind->value];
    }

    private static function actorId(User $actor): int
    {
        if (!$actor->exists || !is_int($actor->id) || get_class($actor) !== User::class
            || $actor->currentAccessToken() !== null) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }

        return SubmissionRevision::parse($actor->id);
    }

    private static function answerJson(array $answers): string
    {
        array_walk_recursive($answers, static function (mixed $value): void {
            if (!is_scalar($value) && $value !== null) {
                throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
            }
        });
        try {
            $json = json_encode($answers, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION, 32);
        } catch (JsonException) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }
        if (strlen($json) > 1048576) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }

        return $json;
    }
}
