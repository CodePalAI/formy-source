<?php

use App\Models\BulkSend;
use App\Service\AI\FormChat\FormNotificationCatalog;
use App\Service\AI\FormChat\FormSettingsCatalog;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use App\Service\AI\Prompts\Form\FormFieldSchemas;
use App\Service\Forms\Computed\ArithmeticExpressionEvaluator;
use App\Service\Forms\Import\FormImportService;
use App\Service\Forms\SubmissionExportWriter;
use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\CoverageInspector;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Services\Contacts\ContactImporter;
use Tests\Helpers\McpContractSources;

beforeEach(function () {
    $this->registry = McpContractSources::registry();
    $this->inspector = new CoverageInspector($this->registry);
});

it('classifies every exact customer and non-customer route including the retained MVP and self-hosted variants', function () {
    $actual = McpContractSources::signatures();
    $errors = $this->inspector->routeErrors($actual);
    expect($errors)->toBe([], implode("\n", $errors))
        ->and($actual)->toContain('GET healthcheck', 'GET stripe/payment/{id}', 'POST stripe/webhook', 'POST external/make/webhook', 'GET mcp/artifacts/{artifact}/content');
    $hosted = array_column(McpContractSources::routes(false), 'signature');
    expect($hosted)->not->toContain('GET healthcheck');
});

it('keeps protected artifact retrieval classified as binary transport rather than a generated tool', function () {
    $operations = $this->registry->forRoute('GET', 'mcp/artifacts/{artifact}/content');

    expect($operations)->toHaveCount(1)
        ->and($operations[0]->id)->toBe('excluded.binary_transport')
        ->and($operations[0]->classification)->toBe(Classification::Excluded)
        ->and($operations[0]->plannedTool)->toBeNull();
});

it('fails actionably for new route methods and removed source endpoints', function () {
    $actual = McpContractSources::signatures();
    $actual[] = 'PATCH open/forms/{form}/new-capability';
    $actual = array_values(array_diff($actual, ['GET external/forms/{form}/fields']));
    $errors = implode("\n", $this->inspector->routeErrors($actual));
    expect($errors)->toContain(
        'Unclassified route [PATCH open/forms/{form}/new-capability]',
        'Missing source route [GET external/forms/{form}/fields]',
        'forms.fields.inspect',
    );
});

it('keeps staff middleware and controllers excluded independently of operation labels', function () {
    foreach (McpContractSources::routes() as $route) {
        $staff = str_contains($route['action'], '\\Admin\\')
            || str_contains($route['action'], '\\Moderator\\')
            || array_intersect($route['middleware'], ['admin', 'moderator']) !== [];
        if ($staff) {
            [$method, $uri] = explode(' ', $route['signature'], 2);
            $operations = $this->registry->forRoute($method, $uri);
            expect($operations)->not->toBeEmpty();
            foreach ($operations as $operation) {
                expect($operation->classification)->toBe(Classification::Excluded, $route['signature']);
            }
        }
    }
});

it('resolves every operation rule catalog client module and documentation source inside this checkout', function () {
    $errors = $this->inspector->sourceErrors(McpContractSources::root());
    expect($errors)->toBe([], implode("\n", $errors));
});

it('detects missing referenced files instead of leaving a believable source citation', function () {
    $manifest = $this->registry->manifest();
    $manifest['operations'][0]['sources'][] = 'api/app/Service/MissingMcpSource.php';
    $errors = (new CoverageInspector(OperationRegistry::fromArray($manifest)))->sourceErrors(McpContractSources::root());
    expect(implode("\n", $errors))->toContain('Missing or out-of-tree source [api/app/Service/MissingMcpSource.php]');
});

it('inventories every static client call and only explicitly recorded unwired or finite dynamic paths', function () {
    $inventory = $this->inspector->clientInventory(McpContractSources::root());
    $errors = $this->inspector->clientErrors($inventory);
    expect($errors)->toBe([], implode("\n", $errors));
    expect(array_keys($inventory))->toBe($this->registry->manifest()['client_files']);
    expect(array_sum(array_map('count', $inventory)))->toBeGreaterThan(300);
});

it('fails for new client calls and stale gap or dynamic-path exceptions', function () {
    $inventory = $this->inspector->clientInventory(McpContractSources::root());
    $inventory['client/api/forms.js'][] = ['signature' => 'GET open/forms/new-workflow', 'line' => 999];
    $gap = $this->registry->manifest()['client_gaps'][0];
    $inventory[$gap['file']] = array_values(array_filter($inventory[$gap['file']], fn ($call) => $call['signature'] !== $gap['signature']));
    $inventory['client/api/studio.js'] = array_values(array_filter($inventory['client/api/studio.js'], fn ($call) => $call['signature'] !== 'POST @url'));
    $errors = implode("\n", $this->inspector->clientErrors($inventory));
    expect($errors)->toContain('unclassified API call [GET open/forms/new-workflow]', 'Stale client gap', 'Stale dynamic mapping');
});

it('requires deliberate gap reconciliation when a formerly missing route becomes classified', function () {
    $manifest = $this->registry->manifest();
    foreach ($manifest['operations'] as &$operation) {
        if ($operation['id'] === 'workspaces.read') {
            $operation['routes'][] = 'GET open/workspaces/{workspace}';
        }
    }
    unset($operation);
    $inspector = new CoverageInspector(OperationRegistry::fromArray($manifest));
    $errors = $inspector->clientErrors($inspector->clientInventory(McpContractSources::root()));
    expect(implode("\n", $errors))->toContain('stale gap [GET open/workspaces/{}] now has a classified route');
});

it('covers canonical fields settings subkeys notification subkeys formulas providers imports and bulk modes without cloning schemas', function () {
    $root = McpContractSources::root();
    $settingKeys = $notificationKeys = [];
    foreach (FormSettingsCatalog::spec() as $action => $fields) {
        foreach (array_keys($fields) as $field) {
            $settingKeys[] = "{$action}.{$field}";
        }
    }
    foreach (FormNotificationCatalog::spec() as $action => $fields) {
        foreach (array_keys($fields) as $field) {
            $notificationKeys[] = "{$action}.{$field}";
        }
    }
    $actions = array_filter((new ReflectionClass(FormChatOperationSchemas::class))->getConstants(), fn ($key) => str_starts_with($key, 'ACTION_'), ARRAY_FILTER_USE_KEY);
    $formController = file_get_contents($root.'/api/app/Http/Controllers/Forms/FormController.php');
    preg_match('/[\'"]action[\'"]\s*=>\s*\[[^\]]*Rule::in\(\[([^\]]+)]\)/', $formController, $bulk);
    expect(array_key_exists(1, $bulk))->toBeTrue('The form bulk-action source moved. Update the canonical catalog extractor rather than copying a stale action list.');
    preg_match_all('/[\'"]([a-z_]+)[\'"]/', $bulk[1], $bulkActions);
    $contactController = file_get_contents($root.'/api/app/Http/Controllers/ContactController.php');
    preg_match('/[\'"]action[\'"]\s*=>\s*\[[^\]]*[\'"]in:([^\'"]+)[\'"]/', $contactController, $contactBulk);
    expect(array_key_exists(1, $contactBulk))->toBeTrue('Update the contact action catalog extractor after moving its validation rule.');

    $catalogs = [
        'field_types' => array_unique([
            ...array_keys(json_decode(file_get_contents($root.'/client/data/blocks_types.json'), true, flags: JSON_THROW_ON_ERROR)),
            ...array_map(function (string $ref) {
                $type = FormFieldSchemas::typeForRef($ref);
                expect($type)->toBeString("The AI field reference [{$ref}] must resolve to a canonical field type.");

                return $type;
            }, FormFieldSchemas::PROPERTY_REFS),
        ]),
        'field_operations' => array_values($actions),
        'settings' => [...FormSettingsCatalog::actions(), ...$settingKeys],
        'notifications' => [...FormNotificationCatalog::actions(), ...$notificationKeys],
        'formulas' => array_keys(ArithmeticExpressionEvaluator::FUNCTIONS),
        'integrations' => array_keys(json_decode(file_get_contents($root.'/client/data/forms/integrations.json'), true, flags: JSON_THROW_ON_ERROR)),
        'imports' => FormImportService::PROVIDERS,
        'contact_import' => ContactImporter::STRATEGIES,
        'contact_bulk' => explode(',', $contactBulk[1]),
        'form_bulk' => $bulkActions[1],
        'send_modes' => BulkSend::MODES,
        'submission_exports' => array_keys(SubmissionExportWriter::FORMATS),
    ];
    $errors = $this->inspector->catalogErrors($catalogs);
    expect($errors)->toBe([], implode("\n", $errors));

    foreach ($settingKeys as $key) {
        $owners = array_filter($this->registry->all(), fn ($operation) => in_array($key, $operation->variants, true));
        expect($owners)->toHaveCount(1, "Each granular setting needs one unambiguous base classification: {$key}.");
    }
});

it('flags newly added provider variants and dangerous settings absent from the semantic registry', function () {
    $errors = $this->inspector->catalogErrors([
        'integrations' => ['new_provider'],
        'settings' => ['set_experience.new_credential_setting'],
    ]);
    expect(implode("\n", $errors))->toContain(
        'Unclassified integrations variant [new_provider]',
        'Unclassified settings variant [set_experience.new_credential_setting]',
    );
});

it('separates access privacy and disclosure settings from generic direct draft settings', function () {
    $draft = $this->registry->get('forms.settings.draft');
    expect($draft->variants)->not->toContain(
        'set_experience.require_signer_identity_verification',
        'set_experience.use_captcha',
        'set_privacy.enable_partial_submissions',
        'set_documents.include_hidden_fields',
    );
    foreach (['forms.availability', 'forms.privacy', 'forms.documents.configure', 'submissions.retention'] as $id) {
        expect($this->registry->get($id)->classification)->toBe(Classification::ApprovalGated);
    }
});

it('records the revision migration obligation for every declared form-definition route and subaction', function () {
    $writers = [
        'POST open/forms', 'PUT open/forms/{form}', 'PATCH open/dashboard/forms/{form}/rename',
        'PATCH open/dashboard/forms/{form}/visibility', 'POST open/forms/{form}/workspace/{workspace}',
        'POST open/forms/{form}/duplicate', 'POST open/forms/import', 'POST open/forms/bulk-import/{workspace}',
        'POST open/forms/bulk/{workspace}', 'POST open/forms/bulk-replace/{workspace}',
        'POST open/forms/bulk-notice/{workspace}', 'POST open/forms/bulk-undo/{workspace}',
        'POST open/workspaces/{workspace}/form-versions/{form}/{version}/restore',
        'POST open/workspaces/{workspace}/bulk-sends/recipient-step',
        'PUT open/forms/{id}/signing-steps', 'PUT open/forms/{form}/email-fields/{fieldId}/submission-copy',
    ];
    foreach ($writers as $signature) {
        [$method, $uri] = explode(' ', $signature, 2);
        $operations = $this->registry->forRoute($method, $uri);
        expect($operations)->not->toBeEmpty($signature);
        foreach ($operations as $operation) {
            expect($operation->semantics->writesFormDefinition)->toBeTrue("{$signature} -> {$operation->id}");
            expect($operation->semantics->revision)->toBeIn(['required', 'initialize']);
        }
    }
});
