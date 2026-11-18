<?php

declare(strict_types=1);

namespace Tests\Unit\Forms\Submissions;

use App\Service\Forms\Submissions\Completion\CompletionLimits;
use App\Service\Forms\Submissions\Completion\PotentialCompletionAdmission;
use stdClass;
use Tests\Helpers\NativeEntitlements;

/** Structural test data only: no native actor, issuer, root, permission or persisted receipt. */
final class CompletionFixtures
{
    public static function uuid(int $number): string
    {
        return sprintf('10000000-0000-4000-8000-%012d', $number);
    }

    public static function limits(int $newPreparations = 100): CompletionLimits
    {
        return CompletionLimits::fromPreparationAllowance($newPreparations);
    }

    public static function identity(): stdClass
    {
        $witness = NativeEntitlements::witnessValue();
        $witness->profile = 'submission.quota';

        return (object) [
            'origin' => 'owner_prepared_replace_v1',
            'actor_id' => 7,
            'actor_security_revision' => 3,
            'workspace_id' => 11,
            'form_id' => 23,
            'submission_id' => 99,
            'original_form_revision' => 4,
            'original_submission_revision' => 7,
            'target_binding' => hash('sha256', 'original-native-target'),
            'entitlement_witness' => $witness,
        ];
    }

    public static function deadlines(): stdClass
    {
        return (object) [
            'origin_at' => '2026-09-22T08:00:00.000000Z',
            'original_authority_until' => '2026-09-23T08:00:00.000000Z',
            'original_privacy_until' => '2026-12-21T08:00:00.000000Z',
            'publication_until' => '2026-09-23T08:00:00.000000Z',
            'payload_until' => '2026-10-06T08:00:00.000000Z',
            'tombstone_until' => '2026-12-21T08:00:00.000000Z',
        ];
    }

    public static function bounds(array $overrides = []): stdClass
    {
        return (object) array_replace([
            'responses' => 1, 'integrations' => 0, 'lifecycle_definitions' => 0, 'lifecycle_runs' => 0,
            'destinations' => 0, 'effects' => 1, 'file_occurrences' => 0, 'managed_occurrences' => 0, 'new_preparations' => 0,
            'diagnostics' => 0, 'audits' => 0,
        ], $overrides);
    }

    public static function selection(string $family = 'cache_invalidation', string $variant = 'native_counters_v1', int $number = 0): stdClass
    {
        return (object) [
            'key' => hash('sha256', 'selection-'.$number),
            'family' => $family, 'variant' => $variant, 'integration_id' => null,
            'maximum_effects' => 1, 'maximum_destinations' => 0,
            'recipient_mode' => 'none', 'recipient_bindings' => [], 'depends_on' => [],
        ];
    }

    public static function potential(): stdClass
    {
        return (object) [
            'format_version' => 1, 'stage' => 'potential',
            'identity' => self::identity(), 'deadlines' => self::deadlines(),
            'preparation_allowance' => 100,
            'projection' => (object) [
                'validated_input_json' => '{"answer":"value"}',
                'stored_candidate_json' => '{"answer":"value"}',
                'samples' => [], 'unresolved' => [],
            ],
            'bounds' => self::bounds(),
            'integration_ids' => [], 'lifecycle_definition_ids' => [], 'lifecycle_run_ids' => [],
            'selections' => [self::selection()],
        ];
    }

    public static function effect(int $position = 0, string $family = 'cache_invalidation', string $variant = 'native_counters_v1'): stdClass
    {
        return (object) [
            'item_id' => self::uuid(200 + $position),
            'position' => $position,
            'selection_key' => hash('sha256', 'selection-'.$position),
            'family' => $family, 'variant' => $variant, 'integration_id' => null,
            'destination' => null, 'native_record_id' => null, 'native_record_ownership' => null,
            'file_occurrences' => [], 'observation_id' => null,
        ];
    }

    public static function envelope(PotentialCompletionAdmission $potential): stdClass
    {
        $value = $potential->value();
        $answers = '{"answer":"value"}';

        return (object) [
            'format_version' => 1, 'stage' => 'accepted_snapshot',
            'completion_id' => self::uuid(100), 'potential_digest' => $potential->digest(),
            'identity' => $value->identity,
            'accepted' => (object) [
                'form_revision' => 4, 'submission_revision' => 8,
                'accepted_at' => '2026-09-22T08:00:01.000000Z',
                'status' => 'completed', 'was_completed' => true,
                'answers_sha256' => hash('sha256', $answers), 'document_sha256' => null,
            ],
            'deadlines' => $value->deadlines,
            'answers_json' => $answers, 'meta_json' => '{}', 'schema_json' => '[]',
            'integrations' => [], 'lifecycle' => (object) ['definition_ids' => [], 'run_ids' => []],
            'files' => [], 'file_evidence' => null, 'effects' => [self::effect()], 'diagnostics' => [], 'audits' => [],
            'delivery_context' => (object) ['version' => 1, 'drive_delivery_ids' => new stdClass()],
            'sheets_delivery_ids' => [], 'due_participant_ids' => [],
        ];
    }

    public static function integration(int $id, string $kind = 'email'): stdClass
    {
        $message = in_array($kind, ['email', 'sms'], true);

        return (object) [
            'id' => $id, 'kind' => $kind, 'provider_account_id' => $kind === 'email' ? null : 70,
            'settings' => (object) [
                'version' => 1, 'source_digest' => hash('sha256', 'settings-'.$id),
                'locale' => 'en', 'field_ids' => ['answer'],
                'subject' => $message ? 'Submission' : null,
                'body' => $message ? 'Recorded template' : null,
                'body_format' => $message ? 'text' : null,
                'attachment_representation' => 'none',
                'sheets_protocol' => $kind === 'google_sheets' ? 'v2' : null,
                'row_mode' => $kind === 'google_sheets' ? 'item_rows' : null,
            ],
        ];
    }

    public static function destination(string $kind = 'email', int $number = 1): stdClass
    {
        return (object) [
            'kind' => $kind,
            'recipient' => match ($kind) {
                'email' => 'recipient'.$number.'@example.test',
                'phone' => '+1202555'.str_pad((string) $number, 4, '0', STR_PAD_LEFT),
                default => null,
            },
            'provider_account_id' => $kind === 'email' ? null : 70,
            'identity_sha256' => hash('sha256', 'destination-'.$kind.'-'.$number),
        ];
    }

    public static function notificationPair(int $count = 1, bool $computed = false): array
    {
        $input = self::potential();
        $input->bounds = self::bounds(['integrations' => $count, 'destinations' => $count, 'effects' => $count]);
        $input->selections = [];
        if ($computed) {
            $input->projection->unresolved = ['auto_id', 'authoritative_computed'];
        }
        for ($position = 0; $position < $count; $position++) {
            $id = 31 + $position;
            $input->integration_ids[] = $id;
            $selection = self::selection('notification', 'email', $position);
            $selection->integration_id = $id;
            $selection->maximum_destinations = 1;
            $selection->recipient_mode = $computed ? 'computed' : 'exact';
            $selection->recipient_bindings = $computed ? [] : [hash('sha256', CompletionLimits::encode(self::destination('email', $position + 1)))];
            $selection->depends_on = $computed ? ['auto_id'] : [];
            $input->selections[] = $selection;
        }
        $potential = PotentialCompletionAdmission::fromValue($input, self::limits());
        $snapshot = self::envelope($potential);
        $snapshot->effects = [];
        for ($position = 0; $position < $count; $position++) {
            $snapshot->integrations[] = self::integration(31 + $position);
            $effect = self::effect($position, 'notification', 'email');
            $effect->integration_id = 31 + $position;
            $effect->destination = self::destination('email', $position + 1);
            $snapshot->effects[] = $effect;
        }

        return [$potential, $snapshot];
    }

    public static function file(int $index = 0, string $source = 'retained_same_response'): stdClass
    {
        $new = $source === 'new_preparation';
        $id = self::uuid(400 + $index);
        $generation = self::uuid(800 + $index);
        $backend = hash('sha256', 'original-backend');
        $path = 'objects/'.$id.'/'.$generation.'.bin';
        $reference = 'native-file:'.$id.':'.$generation;
        $slot = (object) [
            'schema_collection' => 'properties', 'field_order' => 0, 'field_id' => 'file',
            'container_shape' => 'list', 'attachment_index' => $index, 'entry_key' => $index,
        ];

        return (object) [
            'format_version' => 1, 'occurrence_key' => hash('sha256', 'unbound-test-occurrence-'.$index),
            'accepted_slot' => $slot, 'retained_from' => $new ? null : clone $slot,
            'reference' => $reference, 'origin' => $source,
            'source' => (object) [
                'kind' => 'managed', 'key' => hash('sha256', "native-file-v1\0".$backend."\0".$id."\0".$generation),
                'object' => (object) [
                    'id' => $id, 'generation' => $generation, 'backend_binding' => $backend,
                    'workspace_id' => 11, 'form_id' => 23, 'field_id' => 'file',
                    'principal_kind' => 'owner_update', 'actor_id' => $new ? 7 : 19,
                    'form_revision' => $new ? 4 : 2, 'submission_id' => 99, 'submission_revision' => $new ? 7 : 3,
                    'intent_binding' => hash('sha256', 'original-file-intent-'.$index), 'source_kind' => 'upload',
                    'disk' => 'native-submission-files-v1', 'path' => $path, 'reference' => $reference,
                    'reserved_bytes' => 10,
                    'expires_at' => $new ? '2026-09-23T08:00:00.000000Z' : '2026-09-01T08:00:00.000000Z',
                    'cleanup_seconds' => 172_800,
                    'created_at' => $new ? '2026-09-22T08:00:00.000000Z' : '2026-08-31T08:00:00.000000Z',
                ],
                'content' => (object) [
                    'bytes' => 10, 'digest' => hash('sha256', 'file-'.$index),
                    'mime_type' => 'text/plain', 'name' => 'document-'.$index.'.txt',
                ],
                'adopted_submission_id' => 99,
                'registration' => (object) [
                    'id' => 5000 + $index, 'form_submission_id' => 99, 'path' => $path,
                    'path_hash' => hash('sha256', $path), 'disk' => 'native-submission-files-v1', 'workspace_id' => 11,
                ],
            ],
        ];
    }

    public static function legacyFile(int $index = 0, string $reference = 'document%20name.txt'): stdClass
    {
        $file = self::file($index);
        $file->reference = $reference;
        $name = urldecode($reference);
        $path = 'forms/23/submissions/'.$name;
        $file->source = (object) [
            'kind' => 'legacy', 'disk' => 'local', 'path' => $path, 'name' => $name,
            'key' => hash('sha256', "local\0".$path),
        ];

        return $file;
    }

    public static function filePair(array $files, int $allowance = 100): array
    {
        $input = self::potential();
        $input->preparation_allowance = $allowance;
        $input->bounds->file_occurrences = count($files);
        $input->bounds->managed_occurrences = count(array_filter($files, static fn (stdClass $file): bool => $file->source->kind === 'managed'));
        $newObjects = [];
        foreach ($files as $file) {
            if ($file->origin === 'new_preparation') {
                $newObjects[$file->source->key] = true;
            }
        }
        $input->bounds->new_preparations = count($newObjects);
        $potential = PotentialCompletionAdmission::fromValue($input, self::limits($allowance));
        $snapshot = self::envelope($potential);
        $snapshot->files = $files;
        self::bindFiles($snapshot);

        return [$potential, $snapshot];
    }

    public static function bindFiles(stdClass $snapshot): void
    {
        $snapshot->answers_json = CompletionLimits::encode((object) [
            'answer' => 'value', 'file' => array_column($snapshot->files, 'reference'),
        ]);
        $snapshot->schema_json = '{"properties":[{"id":"file","type":"files","name":"Stored files"}],"removed_properties":[]}';
        $snapshot->file_evidence = (object) [
            'format_version' => 1,
            'original_answers_json' => CompletionLimits::encode((object) [
                'answer' => 'old value',
                'file' => array_map(static fn (stdClass $file): ?string => $file->origin === 'new_preparation' ? null : $file->reference, $snapshot->files),
            ]),
            'original_answers_sha256' => '',
            'original_schema_json' => $snapshot->schema_json,
            'original_schema_sha256' => '', 'accepted_schema_sha256' => '', 'source_binding' => '',
        ];
        self::refreshFileBindings($snapshot);
    }

    public static function refreshFileBindings(stdClass $snapshot): void
    {
        $snapshot->accepted->answers_sha256 = hash('sha256', $snapshot->answers_json);
        $header = $snapshot->file_evidence;
        $header->original_answers_sha256 = hash('sha256', $header->original_answers_json);
        $header->original_schema_sha256 = hash('sha256', $header->original_schema_json);
        $header->accepted_schema_sha256 = hash('sha256', $snapshot->schema_json);
        $header->source_binding = hash('sha256', "formy-native-completion-file-source-v1\0".CompletionLimits::encode((object) [
            'completion_id' => $snapshot->completion_id, 'identity' => $snapshot->identity, 'accepted' => $snapshot->accepted,
            'deadlines' => $snapshot->deadlines,
            'original_answers_sha256' => $header->original_answers_sha256,
            'original_schema_sha256' => $header->original_schema_sha256,
            'accepted_schema_sha256' => $header->accepted_schema_sha256,
        ]));
        foreach ($snapshot->files as $file) {
            $file->occurrence_key = hash('sha256', "formy-native-completion-file-occurrence-v1\0".CompletionLimits::encode((object) [
                'source_binding' => $header->source_binding, 'accepted_slot' => $file->accepted_slot,
                'retained_from' => $file->retained_from, 'reference' => $file->reference,
                'origin' => $file->origin, 'source_key' => $file->source->key,
                'source_sha256' => hash('sha256', CompletionLimits::encode($file->source)),
            ]));
        }
    }

    public static function diagnostic(int $number = 0): stdClass
    {
        return (object) [
            'id' => self::uuid(1200 + $number), 'variant' => 'computed_tamper_overwritten', 'level' => 'info',
            'context' => (object) [
                'workspace_id' => 11, 'form_id' => 23, 'submission_id' => 99,
                'field_id' => null, 'integration_id' => null, 'fields' => ['calculated'],
                'count' => 1, 'cap' => null, 'length' => null, 'reason' => 'supplied_computed_value', 'detail' => null,
            ],
        ];
    }

    public static function audit(): stdClass
    {
        return (object) [
            'id' => self::uuid(1300), 'without_respondent_identity' => true,
            'snapshot' => (object) [
                'category' => 'submission', 'action' => 'submission.completed', 'actor_id' => 7,
                'actor_type' => 'user', 'actor_role' => null, 'actor_name' => 'Example Owner',
                'actor_email' => 'owner@example.test', 'impersonator_id' => null, 'status' => 'success',
                'summary' => 'Partial form submission completed.', 'workspace_id' => 11,
                'target_type' => 'App\\Models\\Forms\\FormSubmission', 'target_id' => '99',
                'url' => null, 'route' => null, 'method' => null, 'referrer' => null, 'search_query' => null,
                'session_id' => null, 'meta' => (object) ['form_id' => 23, 'status' => 'completed'],
                'ip' => null, 'country' => null, 'device' => null, 'browser' => null, 'platform' => null,
                'duration_ms' => null, 'user_agent' => null,
            ],
        ];
    }

    public static function receiptItem(string $state = 'pending', int $position = 0): stdClass
    {
        $started = in_array($state, ['attempt_started', 'accepted', 'delivered', 'uncertain', 'succeeded'], true);
        $evidence = match ($state) {
            'accepted' => 'provider_acceptance',
            'delivered' => 'provider_delivery',
            'succeeded' => 'local_callback',
            default => null,
        };

        return (object) [
            'item_id' => self::uuid(200 + $position), 'position' => $position,
            'family' => $state === 'succeeded' ? 'cache_invalidation' : 'notification',
            'variant' => $state === 'succeeded' ? 'native_counters_v1' : 'email',
            'state' => $state,
            'code' => match ($state) {
                'uncertain' => 'unknown_effect',
                'cancelled', 'expired' => $state,
                'failed_safe' => 'not_sent',
                'refused' => 'authority_changed',
                'held' => 'release_unknown',
                default => null,
            },
            'attempt_started_at' => $started ? '2026-09-22T08:00:02.000000Z' : null,
            'native_record_id' => null,
            'evidence' => $evidence === null ? null : (object) [
                'kind' => $evidence, 'identity_sha256' => hash('sha256', 'observed-evidence-'.$position),
                'observed_at' => '2026-09-22T08:00:03.000000Z',
            ],
        ];
    }

    public static function receipt(): stdClass
    {
        return (object) [
            'format_version' => 1, 'kind' => 'native_completion_observation',
            'observed_at' => '2026-09-22T08:00:04.000000Z',
            'identity' => (object) [
                'workspace_id' => 11, 'form_id' => 23, 'submission_id' => 99,
                'original_form_revision' => 4, 'original_submission_revision' => 7,
            ],
            'write' => (object) [
                'state' => 'committed', 'changed' => true, 'form_revision' => 4,
                'submission_revision' => 8, 'status' => 'completed',
            ],
            'completion_id' => self::uuid(100), 'release' => 'awaiting_release',
            'publication' => 'awaiting_release', 'items' => [self::receiptItem()],
        ];
    }
}
