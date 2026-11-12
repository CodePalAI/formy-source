<?php

namespace Tests\Helpers;

use App\Service\Mcp\Projections\FieldDefinition;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use stdClass;

final class McpSafeFixtures
{
    public const UUID = '01900000-0000-7000-8000-000000000001';

    public const OTHER_UUID = '01900000-0000-7000-8000-000000000002';

    public const TIME = '2026-04-02T12:00:00Z';

    public static function registry(): OperationSchemaRegistry
    {
        return OperationSchemaRegistry::fromDirectories(dirname(__DIR__, 2).'/resources/mcp', dirname(__DIR__, 2).'/resources/data/forms');
    }

    public static function field(string $id, string $type = 'text', array $extra = []): array
    {
        return $extra + ['id' => $id, 'type' => $type, 'name' => ucfirst($id)];
    }

    public static function properties(): array
    {
        return [
            self::field('name'),
            self::field('amount', 'number'),
            self::field('total', 'computed'),
            self::field('choice', 'select'),
            self::field('tags', 'multi_select'),
            self::field('accepted', 'checkbox'),
            self::field('day', 'date'),
            self::field('secret', 'text', ['secret_input' => true]),
            self::field('password', 'password'),
            self::field('upload', 'url', ['file_upload' => true]),
            self::field('signature', 'signature'),
            self::field('lines', 'repeater', ['repeater' => [
                'fields' => [self::field('amount', 'number'), self::field('note')],
                'removed_fields' => [self::field('old', 'text', ['archived' => true])],
            ]]),
            self::field('other_lines', 'repeater', ['repeater' => ['fields' => [self::field('amount', 'number')]]]),
        ];
    }

    /** @param list<string> $ids @param list<string> $sensitive */
    public static function selection(
        array $ids = ['name', 'amount', 'total', 'accepted'],
        array $sensitive = [],
        bool $allowSensitive = false,
        bool $mayAdd = false,
        int $workspace = 12,
        int $form = 42,
        int $revision = 7,
    ): FieldSelection {
        $fields = [];
        foreach ([...self::properties(), self::field('removed')] as $property) {
            if (in_array($property['id'], $ids, true)) {
                $fields[] = FieldDefinition::fromStored($property, in_array($property['id'], $sensitive, true));
            }
            if ($property['type'] === 'repeater') {
                foreach ([...$property['repeater']['fields'], ...($property['repeater']['removed_fields'] ?? [])] as $child) {
                    $id = $property['id'].'::'.$child['id'];
                    if (in_array($id, $ids, true)) {
                        $fields[] = FieldDefinition::fromStored($child, in_array($id, $sensitive, true), $property['id']);
                    }
                }
            }
        }

        return new FieldSelection($workspace, $form, $revision, $fields, $allowSensitive, $mayAdd);
    }

    public static function query(array $overrides = []): stdClass
    {
        return (object) ($overrides + [
            'workspace_id' => 12, 'form_id' => 42, 'status' => 'completed',
            'fields' => ['name', 'amount'], 'filters' => [], 'order' => [],
            'limit' => 10, 'cursor' => null,
        ]);
    }

    public static function draft(array $changes, array $overrides = []): stdClass
    {
        return (object) ($overrides + [
            'workspace_id' => 12, 'form_id' => 42, 'expected_revision' => 7,
            'idempotency_key' => self::UUID, 'changes' => $changes,
        ]);
    }

    public static function submission(array $overrides = []): array
    {
        return $overrides + [
            'id' => 123, 'workspace_id' => 12, 'form_id' => 42,
            'status' => 'completed', 'created_at' => self::TIME,
            'data' => [
                'name' => 'Actual response', 'amount' => '12.50', 'accepted' => false,
                'secret' => 'SECRET_CANARY', 'password' => 'SECRET_CANARY',
                'upload' => 'https://storage.invalid/private?signature=SECRET_CANARY',
                'signature' => 'data:image/png;base64,SECRET_CANARY',
                'lines' => [['amount' => '9.5', 'note' => null, 'old' => 'Stored old value', 'ungranted' => 'SECRET_CANARY']],
            ],
            'meta' => [],
            'token' => 'SECRET_CANARY',
        ];
    }

    public static function form(): array
    {
        return [
            'id' => 42, 'workspace_id' => 12, 'title' => 'A form', 'visibility' => 'draft',
            'revision' => 7, 'updated_at' => self::TIME, 'password' => 'SECRET_CANARY',
            'custom_code' => 'SECRET_CANARY', 'color' => '#aabbcc',
            'seo_meta' => ['page_title' => 'A title', 'secret' => 'SECRET_CANARY'],
        ];
    }

    public static function envelope(string $operation, stdClass $data, string $state = 'read'): stdClass
    {
        return (object) ['kind' => 'result', 'operation' => $operation, 'version' => 1, 'state' => $state, 'data' => $data];
    }

    public static function saved(): stdClass
    {
        return (object) [
            'workspace_id' => 12, 'form_id' => 42, 'previous_revision' => 7, 'revision' => 8,
            'idempotency_key' => self::UUID, 'changed_field_ids' => ['name'], 'changed_settings' => [],
            'etag' => '"form-42-v8"', 'status' => 'updated', 'generated_ids' => [], 'warnings' => [], 'cleanings' => [],
        ];
    }

    public static function job(): stdClass
    {
        return (object) [
            'operation_id' => self::UUID, 'operation_type' => 'submissions.export', 'operation_version' => 1,
            'state' => 'succeeded', 'total' => 1, 'completed' => 1, 'failed' => 0,
            'accepted' => 0, 'uncertain' => 0, 'cancel_requested' => false,
            'artifact_ids' => [self::OTHER_UUID],
            'outcomes' => [(object) ['item_id' => 1, 'state' => 'succeeded', 'code' => null]],
            'outcomes_truncated' => false,
        ];
    }
}
