<?php

use App\Service\Mcp\Schemas\AuthoringSchemas;
use Illuminate\Container\Container;
use Tests\Helpers\McpContractSources;
use Tests\Helpers\McpSafeFixtures;

it('constructs authoring results and previews from explicit metadata without a Laravel application', function () {
    $previous = Container::getInstance();
    Container::setInstance(new Container());
    try {
        $settings = McpContractSources::registry()->get('forms.settings.draft');
        $registry = McpSafeFixtures::registry();
        $names = array_values(array_filter(
            $settings->variants,
            fn (string $variant): bool => preg_match('/\A[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*\z/', $variant) === 1,
        ));

        foreach (AuthoringSchemas::OPERATIONS as $operation) {
            foreach (['saved', 'unchanged'] as $state) {
                $result = $registry->get($operation)->output->cases[$state]->properties['data'];
                expect($result->properties['changed_settings']->items->constraints['enum'])->toBe($names);
            }
            $preview = AuthoringSchemas::preview($operation, $settings);
            expect($preview->properties['changes']->items->properties['setting']->constraints['enum'])->toBe($names)
                ->and($preview->properties['operation_type']->constraints['enum'])->toBe([$operation]);
        }
    } finally {
        Container::setInstance($previous);
    }
});

it('rejects another operation as authoring settings metadata rather than falling back to application state', function () {
    $operation = McpContractSources::registry()->get('forms.fields.draft');

    expect(fn () => AuthoringSchemas::saved($operation))->toThrow(InvalidArgumentException::class)
        ->and(fn () => AuthoringSchemas::preview('forms.fields.draft', $operation))->toThrow(InvalidArgumentException::class)
        ->and(fn () => AuthoringSchemas::settingNames($operation))->toThrow(InvalidArgumentException::class);
});
