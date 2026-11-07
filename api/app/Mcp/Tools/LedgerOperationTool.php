<?php

namespace App\Mcp\Tools;

use App\Service\Mcp\Contracts\Risk;
use App\Service\Mcp\Runtime\McpOperationBinding;
use App\Service\Mcp\Runtime\McpOperationInvocation;
use App\Service\Mcp\Schemas\ErrorEnvelope;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ValueSchema;
use Laravel\Mcp\Server\Tool;
use LogicException;

final class LedgerOperationTool extends Tool
{
    /** @var array<string, McpOperationBinding> */
    private readonly array $bindings;

    private readonly ValueSchema $input;

    /** @param non-empty-list<McpOperationBinding> $bindings */
    public function __construct(array $bindings)
    {
        if (! array_is_list($bindings) || $bindings === [] || count($bindings) > 64) {
            throw new LogicException('An MCP operation family requires a bounded nonempty binding list.');
        }
        foreach ($bindings as $binding) {
            if (! $binding instanceof McpOperationBinding || $binding->operation->plannedTool === null) {
                throw new LogicException('An MCP operation family requires canonical typed bindings.');
            }
        }
        usort($bindings, static fn (McpOperationBinding $left, McpOperationBinding $right): int =>
            strcmp($left->operation->id, $right->operation->id));
        $this->name = $bindings[0]->operation->plannedTool;
        $cases = $indexed = [];
        foreach ($bindings as $binding) {
            if ($binding->operation->plannedTool !== $this->name || isset($indexed[$binding->operation->id])) {
                throw new LogicException('An MCP tool can combine only distinct operations in its exact canonical family.');
            }
            $native = $binding->schema->input;
            if ($native->type !== 'object' || $native->allowsNull || isset($native->properties['operation'])) {
                throw new LogicException('The operation selector is reserved outside the exact native object input.');
            }
            $cases[$binding->operation->id] = ValueSchema::object(
                ['operation' => ValueSchema::enum([$binding->operation->id])] + $native->properties,
                ['operation', ...$native->required],
                $native->constraints['minProperties'] + 1,
            );
            $indexed[$binding->operation->id] = $binding;
        }
        $this->bindings = $indexed;
        $this->input = ValueSchema::variant('operation', $cases);
        $this->description = 'Each call selects one registered operation. Reuse the same UUID idempotency key for retries; never use a new key to retry an uncertain effect.'
            ."\n".implode("\n", array_map(static fn (McpOperationBinding $binding): string =>
                $binding->operation->id.': '.$binding->description, $bindings));
        if (mb_strlen($this->description) > 16384) {
            throw new LogicException('An MCP operation family description exceeds its bounded contract.');
        }
    }

    public function select(mixed $arguments): McpOperationInvocation
    {
        $validated = (new SchemaValidator())->validate($this->input, $arguments);
        $binding = $this->bindings[$validated->operation];
        unset($validated->operation);

        return new McpOperationInvocation($binding, $validated);
    }

    public function toArray(): array
    {
        $title = McpToolTitles::for($this->name());

        return [
            'name' => $this->name(),
            'title' => $title,
            'description' => $this->description,
            'inputSchema' => [
                '$schema' => 'https://json-schema.org/draft/2020-12/schema',
                'type' => 'object',
            ] + $this->input->jsonSchema(),
            'outputSchema' => [
                '$schema' => 'https://json-schema.org/draft/2020-12/schema',
                'type' => 'object',
                'oneOf' => [
                    ...array_values(array_map(static fn (McpOperationBinding $binding): array =>
                        $binding->output->schema()->jsonSchema(), $this->bindings)),
                    ErrorEnvelope::schema()->jsonSchema(),
                ],
            ],
            'annotations' => [
                'title' => $title,
                'readOnlyHint' => false,
                'destructiveHint' => array_filter($this->bindings, static fn (McpOperationBinding $binding): bool =>
                    $binding->operation->semantics->risk !== Risk::DraftEdit) !== [],
                'idempotentHint' => true,
                // Native safety processing can contact platform providers even for local draft edits.
                'openWorldHint' => true,
            ],
        ];
    }
}
