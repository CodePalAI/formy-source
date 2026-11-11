<?php

declare(strict_types=1);

namespace App\Service\Forms\Submissions\Completion;

use App\Models\Forms\SubmissionFileObject;
use App\Service\Forms\SubmissionFilePathService;
use App\Service\Forms\Submissions\Files\SubmissionFileConfiguration;
use App\Service\Forms\Submissions\Files\SubmissionFileDescriptor;
use App\Service\Forms\Submissions\Files\SubmissionFileException;
use App\Service\Forms\Submissions\Files\SubmissionFileLocalStore;
use App\Service\Forms\Submissions\Files\SubmissionFilePrincipalKind;
use App\Service\Forms\Submissions\Files\SubmissionFileReference;
use App\Service\Forms\Submissions\Files\SubmissionFileSourceKind;
use App\Service\Storage\FileUploadPathService;
use InvalidArgumentException;
use JsonException;
use JsonSerializable;
use LogicException;
use SensitiveParameter;
use stdClass;

/** Closed historical data only; neither a registration lookup nor a read origin or permit. */
final readonly class CompletionFileEvidence implements JsonSerializable
{
    public const VERSION = 1;
    public const REFERENCE_BYTES = 4_096;
    public const DISK_BYTES = 255;
    public const ENTRY_KEY_BYTES = 1_024;

    private function __construct(
        private string $encoding,
        public int $managedOccurrences,
        public int $newPreparations,
    ) {
    }

    public static function fromSnapshot(#[SensitiveParameter] mixed $input): self
    {
        $snapshot = CompletionLimits::record($input, [
            'completion_id', 'identity', 'accepted', 'deadlines', 'answers_json', 'schema_json', 'files', 'file_evidence',
        ]);
        CompletionLimits::uuid($snapshot->completion_id);
        $snapshot->identity = CompletionLimits::identity($snapshot->identity);
        $snapshot->deadlines = CompletionLimits::deadlines($snapshot->deadlines, $snapshot->identity->entitlement_witness->valid_until);
        $snapshot->answers_json = CompletionLimits::rawJson($snapshot->answers_json, CompletionLimits::ANSWER_BYTES);
        $snapshot->schema_json = CompletionLimits::rawJson($snapshot->schema_json, CompletionLimits::SCHEMA_BYTES);
        $snapshot->accepted = CompletionLimits::accepted($snapshot->accepted, $snapshot->identity, $snapshot->deadlines, $snapshot->answers_json);
        CompletionLimits::encode($snapshot);
        $files = CompletionLimits::items($snapshot->files, CompletionLimits::FILE_OCCURRENCES);
        if ($files === []) {
            if ($snapshot->file_evidence !== null) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }

            return new self(CompletionLimits::encode((object) ['header' => null, 'files' => []]), 0, 0);
        }
        $header = CompletionLimits::record($snapshot->file_evidence, [
            'format_version', 'original_answers_json', 'original_answers_sha256',
            'original_schema_json', 'original_schema_sha256', 'accepted_schema_sha256', 'source_binding',
        ]);
        if ($header->format_version !== self::VERSION) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        $header->original_answers_json = CompletionLimits::rawJson($header->original_answers_json, CompletionLimits::ANSWER_BYTES);
        $header->original_schema_json = CompletionLimits::rawJson($header->original_schema_json, CompletionLimits::SCHEMA_BYTES);
        foreach ([
            [$header->original_answers_sha256, $header->original_answers_json],
            [$header->original_schema_sha256, $header->original_schema_json],
            [$header->accepted_schema_sha256, $snapshot->schema_json],
        ] as [$digest, $raw]) {
            CompletionLimits::digest($digest);
            if (! hash_equals($digest, hash('sha256', $raw))) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
        }
        CompletionLimits::digest($header->source_binding);
        $binding = hash('sha256', "formy-native-completion-file-source-v1\0".CompletionLimits::encode((object) [
            'completion_id' => $snapshot->completion_id,
            'identity' => $snapshot->identity,
            'accepted' => $snapshot->accepted,
            'deadlines' => $snapshot->deadlines,
            'original_answers_sha256' => $header->original_answers_sha256,
            'original_schema_sha256' => $header->original_schema_sha256,
            'accepted_schema_sha256' => $header->accepted_schema_sha256,
        ]));
        if (! hash_equals($binding, $header->source_binding)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        $originalSchema = self::schema($header->original_schema_json);
        $acceptedSchema = self::schema($snapshot->schema_json);
        $originalAnswers = self::rawValue($header->original_answers_json);
        $acceptedAnswers = self::rawValue($snapshot->answers_json);
        $result = $keys = $sources = $origins = $managedObjects = $registrations = $newObjects = [];
        $previous = null;
        $managed = 0;
        foreach ($files as $file) {
            $file = CompletionLimits::record($file, [
                'format_version', 'occurrence_key', 'accepted_slot', 'retained_from', 'reference', 'origin', 'source',
            ]);
            if ($file->format_version !== self::VERSION) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            CompletionLimits::digest($file->occurrence_key);
            CompletionLimits::text($file->reference, self::REFERENCE_BYTES);
            CompletionLimits::choice($file->origin, ['new_preparation', 'retained_same_response']);
            $file->accepted_slot = self::slot($file->accepted_slot, $acceptedSchema, $acceptedAnswers, $file->reference);
            $coordinates = [
                $file->accepted_slot->schema_collection === 'properties' ? 0 : 1,
                $file->accepted_slot->field_order,
                $file->accepted_slot->attachment_index,
            ];
            if (($previous !== null && $coordinates <= $previous) || isset($keys[$file->occurrence_key])) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $previous = $coordinates;
            $keys[$file->occurrence_key] = true;
            if ($file->origin === 'retained_same_response') {
                $file->retained_from = self::slot($file->retained_from, $originalSchema, $originalAnswers, $file->reference);
                if ($file->retained_from->field_id !== $file->accepted_slot->field_id) {
                    throw new CompletionException(CompletionFailure::InvalidEnvelope);
                }
            } elseif ($file->retained_from !== null) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            if (! is_object($file->source) || $file->source::class !== stdClass::class) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $kind = CompletionLimits::choice($file->source->kind ?? null, ['legacy', 'managed']);
            if ($kind === 'legacy') {
                $file->source = self::legacy($file, $snapshot->identity);
            } else {
                $file->source = self::managed($file, $snapshot->identity, $snapshot->accepted);
                $managed++;
                $object = $file->source->object;
                $objectKey = $object->id;
                if (isset($managedObjects[$objectKey]) && $managedObjects[$objectKey] !== $file->source->key) {
                    throw new CompletionException(CompletionFailure::InvalidEnvelope);
                }
                $managedObjects[$objectKey] = $file->source->key;
                $registration = CompletionLimits::encode($file->source->registration);
                $registrationId = $file->source->registration->id;
                if (isset($registrations[$registrationId]) && $registrations[$registrationId] !== $registration) {
                    throw new CompletionException(CompletionFailure::InvalidEnvelope);
                }
                $registrations[$registrationId] = $registration;
                if ($file->origin === 'new_preparation') {
                    $newObjects[$file->source->key] = true;
                }
            }
            $source = CompletionLimits::encode($file->source);
            if (isset($sources[$file->source->key])
                && ($sources[$file->source->key] !== $source || $origins[$file->source->key] !== $file->origin)) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $sources[$file->source->key] = $source;
            $origins[$file->source->key] = $file->origin;
            $key = hash('sha256', "formy-native-completion-file-occurrence-v1\0".CompletionLimits::encode((object) [
                'source_binding' => $binding,
                'accepted_slot' => $file->accepted_slot,
                'retained_from' => $file->retained_from,
                'reference' => $file->reference,
                'origin' => $file->origin,
                'source_key' => $file->source->key,
                'source_sha256' => hash('sha256', $source),
            ]));
            if (! hash_equals($key, $file->occurrence_key)) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $result[] = $file;
        }

        return new self(CompletionLimits::encode((object) ['header' => $header, 'files' => $result]), $managed, count($newObjects));
    }

    private static function schema(#[SensitiveParameter] string $raw): stdClass
    {
        $value = CompletionLimits::record(self::rawValue($raw), ['properties', 'removed_properties']);
        foreach (['properties', 'removed_properties'] as $collection) {
            CompletionLimits::items($value->{$collection}, CompletionLimits::SCHEMA_BYTES);
        }

        return $value;
    }

    private static function rawValue(#[SensitiveParameter] string $raw): mixed
    {
        try {
            return json_decode($raw, false, CompletionLimits::ANSWER_DEPTH, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
    }

    private static function slot(
        #[SensitiveParameter] mixed $input,
        #[SensitiveParameter] stdClass $schema,
        #[SensitiveParameter] mixed $answers,
        #[SensitiveParameter] string $reference,
    ): stdClass {
        $slot = CompletionLimits::record($input, [
            'schema_collection', 'field_order', 'field_id', 'container_shape', 'attachment_index', 'entry_key',
        ]);
        CompletionLimits::choice($slot->schema_collection, ['properties', 'removed_properties']);
        CompletionLimits::field($slot->field_id);
        CompletionLimits::integer($slot->field_order, 0, count($schema->{$slot->schema_collection}) - 1);
        CompletionLimits::integer($slot->attachment_index, 0, CompletionLimits::ANSWER_BYTES);
        CompletionLimits::choice($slot->container_shape, ['scalar', 'list', 'object']);
        $field = $schema->{$slot->schema_collection}[$slot->field_order];
        if (! is_object($field) || $field::class !== stdClass::class
            || ($field->id ?? null) !== $slot->field_id
            || ! SubmissionFilePathService::carriesUploads((array) $field)
            || ! is_object($answers) || $answers::class !== stdClass::class
            || ! property_exists($answers, $slot->field_id)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        $container = $answers->{$slot->field_id};
        if ($slot->container_shape === 'scalar') {
            if (! is_string($container) || $slot->attachment_index !== 0 || $slot->entry_key !== null) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $stored = $container;
        } elseif ($slot->container_shape === 'list') {
            if (! is_array($container) || ! array_is_list($container)
                || ! is_int($slot->entry_key) || $slot->entry_key !== $slot->attachment_index
                || ! array_key_exists($slot->entry_key, $container)) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $stored = $container[$slot->entry_key];
        } else {
            CompletionLimits::text($slot->entry_key, self::ENTRY_KEY_BYTES);
            if (! is_object($container) || $container::class !== stdClass::class) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $keys = array_map(strval(...), array_keys(get_object_vars($container)));
            if (($keys[$slot->attachment_index] ?? null) !== $slot->entry_key) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
            $stored = $container->{$slot->entry_key};
        }
        if (! is_string($stored) || $stored !== $reference) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }

        return $slot;
    }

    private static function legacy(#[SensitiveParameter] stdClass $file, #[SensitiveParameter] stdClass $identity): stdClass
    {
        $source = CompletionLimits::record($file->source, ['kind', 'disk', 'path', 'name', 'key']);
        if ($file->origin !== 'retained_same_response' || $file->reference === '' || $file->reference === '0'
            || str_starts_with($file->reference, 'data:')) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        if (str_starts_with($file->reference, 'native-file:')) {
            $native = null;
            try {
                $native = SubmissionFileReference::fromString($file->reference);
            } catch (SubmissionFileException) {
                // The existing path service deliberately permits an invalid native-looking legacy name.
            }
            if ($native !== null) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
        }
        CompletionLimits::text($source->disk, self::DISK_BYTES);
        CompletionLimits::text($source->path, self::REFERENCE_BYTES + 64);
        CompletionLimits::text($source->name, self::REFERENCE_BYTES);
        CompletionLimits::digest($source->key);
        if ($source->disk === '' || $source->disk === SubmissionFileConfiguration::DISK
            || preg_match('/[\x00-\x1f\x7f]/', $source->disk)
            || str_contains($file->reference.$source->name.$source->path, "\0")
            || str_contains($file->reference, '/') || str_contains($file->reference, '\\')
            || $source->name !== urldecode($file->reference)
            || in_array($source->name, ['0', '.', '..'], true)) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        try {
            $path = FileUploadPathService::getFileUploadPath($identity->form_id, $source->name);
        } catch (InvalidArgumentException) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        if ($source->path !== $path || ! hash_equals($source->key, hash('sha256', $source->disk."\0".$path))) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }

        return $source;
    }

    private static function managed(
        #[SensitiveParameter] stdClass $file,
        #[SensitiveParameter] stdClass $identity,
        #[SensitiveParameter] stdClass $accepted,
    ): stdClass {
        $source = CompletionLimits::record($file->source, [
            'kind', 'key', 'object', 'content', 'adopted_submission_id', 'registration',
        ]);
        $object = CompletionLimits::record($source->object, SubmissionFileObject::IDENTITY);
        $content = CompletionLimits::record($source->content, ['bytes', 'digest', 'mime_type', 'name']);
        $registration = CompletionLimits::record($source->registration, [
            'id', 'form_submission_id', 'path', 'path_hash', 'disk', 'workspace_id',
        ]);
        foreach ([$object->id, $object->generation] as $uuid) {
            CompletionLimits::uuid($uuid);
        }
        foreach ([$source->key, $object->backend_binding, $object->intent_binding, $content->digest, $registration->path_hash] as $digest) {
            CompletionLimits::digest($digest);
        }
        foreach ([$object->workspace_id, $object->form_id, $source->adopted_submission_id,
            $registration->id, $registration->form_submission_id, $registration->workspace_id] as $id) {
            CompletionLimits::identifier($id);
        }
        CompletionLimits::field($object->field_id);
        CompletionLimits::identifier($object->form_revision);
        CompletionLimits::integer($content->bytes, 0, SubmissionFileConfiguration::MAX_OBJECT_BYTES);
        CompletionLimits::integer($object->reserved_bytes, max(1, $content->bytes), SubmissionFileConfiguration::MAX_OBJECT_BYTES);
        CompletionLimits::integer($object->cleanup_seconds, 1, 604_800);
        CompletionLimits::choice($object->principal_kind, array_column(SubmissionFilePrincipalKind::cases(), 'value'));
        CompletionLimits::choice($object->source_kind, array_column(SubmissionFileSourceKind::cases(), 'value'));
        if ($object->principal_kind === SubmissionFilePrincipalKind::PublicAnswer->value) {
            if ($object->actor_id !== null) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
        } else {
            CompletionLimits::identifier($object->actor_id);
        }
        if ($object->submission_id !== null) {
            CompletionLimits::identifier($object->submission_id);
            CompletionLimits::identifier($object->submission_revision);
            if ($object->submission_id !== $identity->submission_id
                || $object->principal_kind === SubmissionFilePrincipalKind::OwnerCreate->value) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
        } elseif ($object->submission_revision !== null
            || $object->principal_kind === SubmissionFilePrincipalKind::OwnerUpdate->value) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        CompletionLimits::text($object->reference, self::REFERENCE_BYTES);
        CompletionLimits::text($content->name, 255);
        CompletionLimits::text($content->mime_type, 127);
        $created = CompletionLimits::instant($object->created_at);
        $expires = CompletionLimits::instant($object->expires_at);
        $acceptedAt = CompletionLimits::instant($accepted->accepted_at);
        if ($expires <= $created || $created > $acceptedAt) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        if ($file->origin === 'new_preparation') {
            if ($object->source_kind === SubmissionFileSourceKind::Signature->value) {
                throw new CompletionException(CompletionFailure::UnsupportedObligation);
            }
            if ($object->principal_kind !== SubmissionFilePrincipalKind::OwnerUpdate->value
                || $object->actor_id !== $identity->actor_id
                || $object->form_revision !== $identity->original_form_revision
                || $object->submission_id !== $identity->submission_id
                || $object->submission_revision !== $identity->original_submission_revision
                || $expires <= $acceptedAt) {
                throw new CompletionException(CompletionFailure::InvalidEnvelope);
            }
        }
        try {
            $reference = SubmissionFileReference::fromString($file->reference);
            $path = SubmissionFileLocalStore::key($object->id, $object->generation);
            new SubmissionFileDescriptor(
                $file->reference, $object->form_id, $source->adopted_submission_id,
                $object->field_id, $content->name, $content->mime_type, $content->bytes,
            );
        } catch (SubmissionFileException) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        if ($reference->id !== $object->id || $reference->generation !== $object->generation
            || $object->reference !== $file->reference || $object->workspace_id !== $identity->workspace_id
            || $object->form_id !== $identity->form_id || $object->field_id !== $file->accepted_slot->field_id
            || $source->adopted_submission_id !== $identity->submission_id
            || $object->disk !== SubmissionFileConfiguration::DISK || $object->path !== $path
            || $registration->form_submission_id !== $source->adopted_submission_id
            || $registration->workspace_id !== $object->workspace_id
            || $registration->disk !== $object->disk || $registration->path !== $object->path
            || ! hash_equals($registration->path_hash, hash('sha256', $path))
            || ! hash_equals($source->key, hash('sha256', "native-file-v1\0".$object->backend_binding."\0".$object->id."\0".$object->generation))) {
            throw new CompletionException(CompletionFailure::InvalidEnvelope);
        }
        $source->object = $object;
        $source->content = $content;
        $source->registration = $registration;

        return $source;
    }

    public function value(): stdClass
    {
        return json_decode($this->encoding, false, 64, JSON_THROW_ON_ERROR);
    }

    public function jsonSerialize(): never
    {
        throw new LogicException('Private completion values require explicit bounded encoding.');
    }

    public function __serialize(): never
    {
        throw new LogicException('Private completion values require explicit bounded encoding.');
    }

    public function __unserialize(#[SensitiveParameter] array $data): never
    {
        throw new LogicException('Private completion values require explicit bounded decoding.');
    }

    public function __debugInfo(): array
    {
        return ['format_version' => self::VERSION, 'encoded_bytes' => strlen($this->encoding)];
    }
}
