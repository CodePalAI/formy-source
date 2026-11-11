<?php

namespace Tests\Helpers;

use App\Service\Mcp\Schemas\DraftSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use LogicException;
use stdClass;

final class McpDraftLogicVectors
{
    public static function input(?array $logic = null): stdClass
    {
        return self::object([
            'workspace_id' => 12, 'form_id' => 42, 'expected_revision' => 7,
            'idempotency_key' => McpSafeFixtures::UUID, 'field_ids' => ['name'],
            'logic' => $logic ?? McpDraftLogic::rule(),
        ]);
    }

    public static function object(array $value): stdClass
    {
        return json_decode(json_encode($value, JsonValue::FLAGS), false, 32, JSON_THROW_ON_ERROR);
    }

    public static function depth(int $groups): array
    {
        $node = McpDraftLogic::rule()['conditions'];
        for ($index = 0; $index < $groups; $index++) {
            $node = ['kind' => 'group', 'operator' => $index % 2 === 0 ? 'and' : 'or', 'children' => [$node]];
        }

        return McpDraftLogic::rule($node);
    }

    public static function nodes(int $count, string $kind = 'number'): array
    {
        $leaf = $kind === 'text'
            ? ['kind' => 'text', 'field_id' => 'source', 'operator' => 'equals', 'value' => '']
            : McpDraftLogic::rule()['conditions'];
        $children = array_fill(0, 7, $leaf);
        $children[] = ['kind' => 'group', 'operator' => 'or', 'children' => array_fill(0, $count - 9, $leaf)];

        return McpDraftLogic::rule(['kind' => 'group', 'operator' => 'and', 'children' => $children]);
    }

    public static function bytes(int $bytes): array
    {
        $logic = self::nodes(DraftSchemas::LOGIC_NODES, 'text');
        $remaining = $bytes - strlen(json_encode($logic, JsonValue::FLAGS));
        $fill = static function (array &$node) use (&$fill, &$remaining): void {
            if ($node['kind'] === 'group') {
                foreach ($node['children'] as &$child) {
                    $fill($child);
                }
                unset($child);

                return;
            }
            $characters = min(DraftSchemas::LOGIC_TEXT, intdiv(max(0, $remaining), 4));
            $node['value'] = str_repeat("\u{1f642}", $characters);
            $remaining -= 4 * $characters;
            $ascii = min(DraftSchemas::LOGIC_TEXT - $characters, max(0, $remaining));
            $node['value'] .= str_repeat('a', $ascii);
            $remaining -= $ascii;
        };
        $fill($logic['conditions']);
        if ($remaining !== 0 || strlen(json_encode($logic, JsonValue::FLAGS)) !== $bytes) {
            throw new LogicException('The synthetic encoded-byte fixture did not meet its exact boundary.');
        }

        return $logic;
    }

    /** Common-keyword parity and stronger PHP checks are deliberately separate. */
    public static function all(): array
    {
        $cases = [];
        $add = static function (string $name, stdClass $input, bool $shape, ?bool $semantic = null, string $layer = 'schema', ?bool $jsonSchema = null) use (&$cases): void {
            $cases[$name] = [
                'name' => $name, 'layer' => $layer, 'input_json' => JsonValue::canonical($input),
                'expected_php_shape' => $shape, 'expected_php_semantics' => $semantic ?? $shape,
                'expected_json_schema' => $jsonSchema ?? $shape,
            ];
        };
        $clear = self::input();
        unset($clear->logic);
        $add('legacy_clear', $clear, true);
        $add('number_assignment', self::input(), true);
        foreach (['null' => null, 'empty_object' => new stdClass(), 'empty_list' => [], 'false' => false] as $name => $value) {
            $input = self::input();
            $input->logic = $value;
            $add('logic_'.$name, $input, false);
        }
        foreach (['conditions', 'actions'] as $key) {
            $input = self::input();
            unset($input->logic->{$key});
            $add('missing_'.$key, $input, false);
        }
        foreach ([
            'text' => ['kind' => 'text', 'field_id' => 'source', 'operator' => 'contains', 'value' => ''],
            'date' => ['kind' => 'date', 'field_id' => 'day', 'operator' => 'on_or_after', 'value' => '2028-02-29'],
            'option' => ['kind' => 'option', 'field_id' => 'choice', 'operator' => 'equals', 'option_id' => 'one'],
            'state' => ['kind' => 'state', 'field_id' => 'accepted', 'operator' => 'is_checked'],
            'length' => ['kind' => 'length', 'field_id' => 'source', 'operator' => 'content_length_equals', 'value' => 0],
        ] as $kind => $node) {
            $add($kind.'_assignment', self::input(McpDraftLogic::rule($node)), true);
        }
        foreach (['text', 'number', 'date', 'option', 'field'] as $kind) {
            $literal = match ($kind) {
                'text' => ['value' => 'Approved text'],
                'number' => ['value' => -0.125],
                'date' => ['value' => '2028-02-29'],
                'option' => ['option_id' => 'one'],
                'field' => ['field_id' => 'source'],
            };
            $add('set_'.$kind, self::input(McpDraftLogic::rule(actions: [
                ['kind' => 'set-value', 'value' => ['kind' => $kind] + $literal],
            ])), true);
        }
        foreach (['show-block', 'hide-block', 'require-answer', 'make-it-optional', 'enable-block', 'disable-block', 'skip-to-page'] as $kind) {
            $action = ['kind' => $kind] + ($kind === 'skip-to-page' ? ['field_id' => 'page'] : []);
            $add('action_'.$kind, self::input(McpDraftLogic::rule(actions: [$action])), true);
        }
        foreach ([
            'integer' => 1, 'integral_float' => 1.0, 'negative_zero' => -0.0,
            'fraction' => 0.30000000000000004, 'exponent' => 1.0e-10,
            'minimum' => -1.0e15, 'maximum' => 1.0e15,
        ] as $name => $value) {
            $input = self::input();
            $input->logic->conditions->value = $value;
            $add('number_'.$name, $input, true);
        }
        foreach ([
            'string' => '10', 'null' => null, 'boolean' => true, 'list' => [], 'object' => new stdClass(),
            'under_minimum' => -1000000000000001, 'over_maximum' => 1000000000000001,
        ] as $name => $value) {
            $input = self::input();
            $input->logic->conditions->value = $value;
            $add('number_'.$name, $input, false);
        }
        foreach ([
            'metadata' => ['property_meta', (object) ['id' => 'secret', 'type' => 'text', 'name' => 'Spoof']],
            'native_identifier' => ['identifier', 'secret'],
            'unknown_key' => ['provider', 'not-allowed'],
        ] as $name => [$key, $value]) {
            $input = self::input();
            $input->logic->conditions->{$key} = $value;
            $add($name, $input, false);
        }
        foreach (['matches_regex', 'exists_in_submissions', 'past_week', 'php_execute'] as $operator) {
            $input = self::input();
            $input->logic->conditions->operator = $operator;
            $add('unsupported_'.$operator, $input, false);
        }
        $add('group_depth_exact', self::input(self::depth(DraftSchemas::LOGIC_GROUP_DEPTH)), true);
        $add('group_depth_over', self::input(self::depth(DraftSchemas::LOGIC_GROUP_DEPTH + 1)), false);
        foreach ([0, 8, 9] as $count) {
            $logic = McpDraftLogic::rule([
                'kind' => 'group', 'operator' => 'and', 'children' => array_fill(0, $count, McpDraftLogic::rule()['conditions']),
            ]);
            $add('children_'.$count, self::input($logic), $count === 8);
        }
        $add('condition_nodes_exact', self::input(self::nodes(DraftSchemas::LOGIC_NODES)), true, true, 'budget');
        $add('condition_nodes_over', self::input(self::nodes(DraftSchemas::LOGIC_NODES + 1)), true, false, 'budget');
        $add('logic_bytes_exact', self::input(self::bytes(DraftSchemas::LOGIC_BYTES)), true, true, 'budget');
        $add('logic_bytes_over', self::input(self::bytes(DraftSchemas::LOGIC_BYTES + 1)), true, false, 'budget');
        foreach ([0, 200, 201] as $count) {
            $input = self::input(McpDraftLogic::rule([
                'kind' => 'text', 'field_id' => 'source', 'operator' => 'equals', 'value' => str_repeat("\u{05d0}", $count),
            ]));
            $add('text_characters_'.$count, $input, $count <= 200);
        }
        foreach (['2027-02-29', '2028-02-30', '0000-01-01', '2028-02-29T00:00:00Z'] as $date) {
            $add('invalid_date_'.$date, self::input(McpDraftLogic::rule([
                'kind' => 'date', 'field_id' => 'day', 'operator' => 'equals', 'value' => $date,
            ])), false);
        }
        foreach ([0, 50, 51] as $count) {
            $input = self::input();
            $input->field_ids = array_map(static fn ($index) => 'field_'.$index, range(1, max(1, $count)));
            if ($count === 0) {
                $input->field_ids = [];
            }
            $add('targets_'.$count, $input, $count === 50);
        }
        $duplicate = self::input();
        $duplicate->field_ids = ['name', 'name'];
        $add('duplicate_target', $duplicate, false);
        $extra = self::input();
        $extra->execute = true;
        $add('unknown_root_key', $extra, false);
        $state = self::input(McpDraftLogic::rule(['kind' => 'state', 'field_id' => 'amount', 'operator' => 'is_empty', 'value' => true]));
        $add('state_explicit_literal', $state, false);
        foreach ([
            'empty' => [],
            'duplicate' => [['kind' => 'hide-block'], ['kind' => 'hide-block']],
            'unknown' => [['kind' => 'send-webhook']],
            'extra_keys' => [['kind' => 'hide-block', 'field_id' => 'source']],
        ] as $name => $actions) {
            $add('actions_'.$name, self::input(McpDraftLogic::rule(actions: $actions)), false);
        }
        $contradictory = self::input(McpDraftLogic::rule(actions: [['kind' => 'hide-block'], ['kind' => 'show-block']]));
        $add('contradictory_actions', $contradictory, true, false, 'semantic');
        $duplicateKind = self::input(McpDraftLogic::rule(actions: [
            ['kind' => 'skip-to-page', 'field_id' => 'page_one'], ['kind' => 'skip-to-page', 'field_id' => 'page_two'],
        ]));
        $add('duplicate_action_kind', $duplicateKind, true, false, 'semantic');
        $length = self::input(McpDraftLogic::rule([
            'kind' => 'length', 'field_id' => 'source', 'operator' => 'content_length_equals', 'value' => 1.0,
        ]));
        $add('length_integral_float_token', $length, false, false, 'php_scalar_type', true);
        foreach (['<span mention-field-id="source">Source</span>', '{source}'] as $index => $value) {
            $add('implicit_reference_'.$index, self::input(McpDraftLogic::rule([
                'kind' => 'text', 'field_id' => 'source', 'operator' => 'equals', 'value' => $value,
            ])), true, false, 'semantic');
        }

        return $cases;
    }

    public static function native(): array
    {
        $fields = array_column([
            ['id' => 'name', 'type' => 'text', 'name' => 'Target'],
            ['id' => 'source', 'type' => 'text', 'name' => 'Source'],
            ['id' => 'amount', 'type' => 'number', 'name' => 'Amount'],
            ['id' => 'page', 'type' => 'nf-page-break', 'name' => 'Page'],
            ['id' => 'next_page', 'type' => 'nf-page-break', 'name' => 'Next page'],
            ['id' => 'choice', 'type' => 'select', 'name' => 'Choice', 'select' => [
                'options' => [['id' => 'one', 'name' => 'Current option'], ['id' => 'two', 'name' => 'Second option']],
            ]],
        ], null, 'id');
        $cases = [];
        $add = static function (string $name, array $logic, array $definitions, bool $accepted, string $target = 'name', ?string $error = null) use (&$cases): void {
            $input = self::input($logic);
            $input->field_ids = [$target];
            $cases[$name] = [
                'name' => $name, 'layer' => 'native_binding', 'input_json' => JsonValue::canonical($input),
                'fields' => array_values($definitions), 'target_id' => $target,
                'expected_json_schema' => true, 'expected_php_shape' => true,
                'expected_php_native' => $accepted, 'expected_php_native_error' => $accepted ? null : ($error ?? 'invalid_input'),
            ];
        };
        $number = McpDraftLogic::rule();
        $text = McpDraftLogic::rule(['kind' => 'text', 'field_id' => 'source', 'operator' => 'equals', 'value' => '']);
        $option = McpDraftLogic::rule(['kind' => 'option', 'field_id' => 'choice', 'operator' => 'equals', 'option_id' => 'one']);
        $route = McpDraftLogic::rule(actions: [['kind' => 'skip-to-page', 'field_id' => 'next_page']]);
        $set = McpDraftLogic::rule(actions: [['kind' => 'set-value', 'value' => ['kind' => 'field', 'field_id' => 'source']]]);
        $add('bound_number', $number, $fields, true);
        $add('bound_option_name', $option, $fields, true);
        $add('bound_route', $route, $fields, true, 'page');
        $add('bound_field_value', $set, $fields, true);
        $displayHidden = $fields;
        $displayHidden['source']['hidden'] = true;
        $add('display_hidden_is_not_secret', $text, $displayHidden, true);
        $secret = $fields;
        $secret['source']['secret_input'] = true;
        $add('secret_predicate', $text, $secret, false, error: 'forbidden');
        $add('secret_value_source', $set, $secret, false, error: 'forbidden');
        $wrongType = $fields;
        $wrongType['amount']['type'] = 'text';
        $add('actual_type_beats_input_kind', $number, $wrongType, false);
        $wrongSource = $fields;
        $wrongSource['source']['type'] = 'number';
        $add('field_value_type_mismatch', $set, $wrongSource, false);
        $missing = $fields;
        unset($missing['amount']);
        $add('missing_authorized_definition', $number, $missing, false);
        $duplicateIds = $fields;
        $duplicateIds['choice']['select']['options'][1]['id'] = 'one';
        $add('duplicate_option_id', $option, $duplicateIds, false);
        $duplicateNames = $fields;
        $duplicateNames['choice']['select']['options'][1]['name'] = 'Current option';
        $add('ambiguous_option_name', $option, $duplicateNames, false);
        $foreignOption = $option;
        $foreignOption['conditions']['option_id'] = 'another-form-option';
        $add('foreign_option', $foreignOption, $fields, false);
        $wrongPage = $fields;
        $wrongPage['next_page']['type'] = 'text';
        $add('wrong_destination_type', $route, $wrongPage, false, 'page');
        $add('wrong_routing_target', $route, $fields, false);
        $add('empty_literal_is_not_a_clear', McpDraftLogic::rule(actions: [
            ['kind' => 'set-value', 'value' => ['kind' => 'text', 'value' => '']],
        ]), $fields, false);

        return $cases;
    }
}
