<?php

namespace App\Service\Forms\Submissions\Files;

use Illuminate\Support\Str;

/** Only a genuine held frame can attest that this recoverable record was actually held. */
final readonly class CompletionReleaseManifest
{
    public const VERSION = 1;
    public const MAX_OBJECTS = 100;

    /** @param list<string> $objectIds */
    public function __construct(
        public string $frameId,
        public string $targetBinding,
        public SubmissionFileBackendIdentity $backend,
        public array $objectIds,
        public array $stripes,
    ) {
        if (!Str::isUuid($frameId) || strtolower($frameId) !== $frameId
            || !preg_match('/\A[a-f0-9]{64}\z/', $targetBinding)
            || self::canonicalIds($objectIds) !== $objectIds
            || self::coordinates($frameId, $targetBinding, $objectIds) !== $stripes) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
    }

    public static function canonicalIds(array $ids): array
    {
        if (!array_is_list($ids) || count($ids) > self::MAX_OBJECTS) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        }
        foreach ($ids as $id) {
            if (!is_string($id) || !Str::isUuid($id) || strtolower($id) !== $id) {
                throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
            }
        }
        if (count(array_unique($ids)) !== count($ids)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidPrepared);
        }
        sort($ids, SORT_STRING);

        return $ids;
    }

    public static function coordinate(string $frameId, string $targetBinding): int
    {
        return hexdec(substr(hash('sha256', "formy-completion-release-v1\0".$frameId."\0".$targetBinding), 0, 4))
            % SubmissionFileConfiguration::STRIPES;
    }

    public static function coordinates(string $frameId, string $targetBinding, array $objectIds): array
    {
        $stripes = [self::coordinate($frameId, $targetBinding)];
        foreach ($objectIds as $id) {
            $stripes[] = hexdec(substr(hash('sha256', $id), 0, 4)) % SubmissionFileConfiguration::STRIPES;
        }
        $stripes = array_values(array_unique($stripes));
        sort($stripes, SORT_NUMERIC);

        return $stripes;
    }

    public function record(): array
    {
        return [
            'version' => self::VERSION,
            'frame_id' => $this->frameId,
            'target_binding' => $this->targetBinding,
            'backend' => $this->backend->record(),
            'object_ids' => $this->objectIds,
            'stripes' => $this->stripes,
        ];
    }

    public static function fromRecord(array $record): self
    {
        $keys = ['version', 'frame_id', 'target_binding', 'backend', 'object_ids', 'stripes'];
        if (count($record) !== count($keys) || array_diff(array_keys($record), $keys) !== []
            || ($record['version'] ?? null) !== self::VERSION
            || !is_string($record['frame_id'] ?? null) || !is_string($record['target_binding'] ?? null)
            || !is_array($record['backend'] ?? null) || !is_array($record['object_ids'] ?? null)
            || !is_array($record['stripes'] ?? null)) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }

        return new self(
            $record['frame_id'],
            $record['target_binding'],
            SubmissionFileBackendIdentity::fromRecord($record['backend']),
            $record['object_ids'],
            $record['stripes'],
        );
    }

    public function binding(): string
    {
        return hash('sha256', json_encode($this->record(), JSON_THROW_ON_ERROR));
    }
}
