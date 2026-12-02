<?php

namespace App\Service\Mcp\Runtime;

use App\Models\Forms\Form;
use App\Service\AI\FormChat\FormSettingsCatalog;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use DateTimeInterface;
use stdClass;

final readonly class McpReadSnapshots
{
    public function __construct(private MetadataProjector $projector)
    {
    }

    public function account(array $row): array
    {
        foreach (['email_verified', 'two_factor_enabled', 'can_change_email'] as $flag) {
            $row[$flag] = $this->storedScalar($row[$flag], 'bool');
        }

        return $row;
    }

    public function form(Form $form, bool $settings = false): array
    {
        $row = [
            'id' => $form->id,
            'workspace_id' => $form->workspace_id,
            'title' => $form->title,
            'visibility' => $form->visibility,
            'revision' => $form->definition_revision,
            'updated_at' => $this->timestamp($form->updated_at),
        ];
        if ($settings) {
            foreach ($this->projector->settingSources() as $setting => $source) {
                $container = $source['container'];
                $key = $source['key'];
                [$action, $settingKey] = explode('.', $setting, 2);
                $descriptor = FormSettingsCatalog::descriptor($action, $settingKey);
                if ($container === null) {
                    $row[$key] = $this->storedScalar($form->getAttribute($key), $descriptor['kind']);
                } else {
                    $stored = $form->getAttribute($container);
                    if ($stored === null) {
                        continue;
                    }
                    if ($stored instanceof stdClass) {
                        $stored = get_object_vars($stored);
                    }
                    if (!is_array($stored)) {
                        throw new ContractViolation(ErrorCode::InvalidOutput);
                    }
                    if (array_key_exists($key, $stored)) {
                        $row[$container][$key] = $this->storedScalar($stored[$key], $descriptor['kind']);
                    }
                }
            }
        }

        return $row;
    }

    private function storedScalar(mixed $value, string $kind): mixed
    {
        // SQLite stores boolean columns as 0/1; never coerce tool arguments.
        return $kind === 'bool' && in_array($value, [0, 1], true) ? (bool) $value : $value;
    }

    public function timestamp(?DateTimeInterface $value): string
    {
        if ($value === null) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }

        return \Carbon\CarbonImmutable::instance($value)->utc()->format('Y-m-d\TH:i:s\Z');
    }

    public function properties(Form $form, FieldSelection $selection): array
    {
        $metadata = static fn (array $field): array => array_intersect_key($field, array_flip([
            'id', 'name', 'type', 'required', 'hidden', 'secret_input', 'file_upload',
        ]));
        $properties = [];
        foreach ($form->properties as $property) {
            if (!is_array($property) || !is_string($property['id'] ?? null) || !$selection->contains($property['id'])) {
                continue;
            }
            $field = $metadata($property);
            if (($property['type'] ?? null) === 'repeater') {
                foreach (['fields', 'removed_fields'] as $key) {
                    $children = array_filter(
                        $property['repeater'][$key] ?? [],
                        static fn (mixed $child): bool => is_array($child) && is_string($child['id'] ?? null)
                            && $selection->contains($property['id'].'::'.$child['id']),
                    );
                    $field['repeater'][$key] = array_values(array_map(
                        static fn (array $child): array => [...$metadata($child), 'archived' => $key === 'removed_fields'],
                        $children,
                    ));
                }
            }
            $properties[] = $field;
        }

        return $properties;
    }
}
