<?php

use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\Disclosure;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Contracts\OperationSemantics;
use App\Service\Mcp\Contracts\Risk;
use Tests\Helpers\McpContractSources;

beforeEach(function () {
    $this->registry = McpContractSources::registry();
});

it('provides stable immutable planning contracts and exact many-to-many route lookup', function () {
    $contract = $this->registry->get('forms.fields.draft');
    expect($contract->version)->toBe(1)
        ->and($contract->classification)->toBe(Classification::Direct)
        ->and($contract->semantics->writesFormDefinition)->toBeTrue()
        ->and($contract->semantics->revision)->toBe('required')
        ->and($contract->input->id)->toBe('forms.fields.draft.input.v1')
        ->and($contract->input->state)->toBe('planned')
        ->and((new ReflectionClass($contract))->isReadOnly())->toBeTrue();

    $matched = array_map(fn ($operation) => $operation->id, $this->registry->forRoute('put', '/open/forms/{form}'));
    expect($matched)->toContain('forms.fields.draft', 'forms.fields.live', 'forms.password', 'forms.privacy')
        ->and($this->registry->forRoute('GET', 'unregistered'))->toBe([])
        ->and($this->registry->forRoute('PUT', '/api/open/forms/{form}'))->toBe([]);
    expect(fn () => $this->registry->get('not.registered'))->toThrow(OutOfBoundsException::class, 'not.registered');
});

it('never advertises implemented adapters or executable schemas from source availability', function () {
    foreach ($this->registry->all() as $operation) {
        expect($operation->implementation)->toBe($operation->classification === Classification::Excluded ? 'not_applicable' : 'planned');
        expect($operation->input->state)->toBe('planned');
        expect($operation->output->state)->toBe('planned');
        expect($operation->owner)->not->toBeEmpty();
        expect($operation->requiredTests)->not->toBeEmpty();
    }
    foreach (['workspaces.sso.read', 'workspaces.sso.configure', 'workspaces.sso.credentials', 'account.sso.authenticate'] as $id) {
        expect($this->registry->get($id)->availability)->toBe('disabled_in_checkout');
    }
    expect($this->registry->get('forms.import.remote')->availability)->toBe('legacy_unwired');
});

it('keeps grants explicit and ANDs disclosure and conditional sensitive-data requirements', function () {
    foreach (Grant::cases() as $grant) {
        expect($grant->defaultGranted())->toBeFalse();
    }
    foreach ($this->registry->all() as $operation) {
        expect($operation->authorization->transportPlans)->toBe('all')
            ->and($operation->authorization->patEligibility)->toBe('unchanged');
    }
    expect($this->registry->get('submissions.export')->authorization->grants)
        ->toContain(Grant::ExportsCreate, Grant::SubmissionsRead);
    expect($this->registry->get('submissions.export')->authorization->disclosureGrants)->toContain(Grant::ArtifactsRead);
    foreach ([Disclosure::Responses, Disclosure::Aggregates, Disclosure::Contacts, Disclosure::Participants, Disclosure::Members, Disclosure::Artifact] as $disclosure) {
        expect($disclosure->conditionalGrants())->toContain(Grant::SensitiveDataRead);
    }
    expect(Disclosure::Members->requiredGrants())->toBe([Grant::WorkspacesMembersRead]);
});

it('records account and tenant boundaries without silently enlarging form-limited connections', function () {
    $create = $this->registry->get('workspaces.create');
    expect($create->semantics->target)->toBe('principal')
        ->and($create->authorization->rule)->toBe('workspace.create')
        ->and($create->authorization->object)->toContain('does not add it', 'fresh explicit consent')
        ->and($create->authorization->grants)->toBe([Grant::WorkspacesCreate])
        ->and(Grant::WorkspacesCreate->category())->toBe('administrative')
        ->and($create->requiredTests)->toContain('no-tenant-grant-expansion', 'form-limited-grant-containment');

    foreach ($this->registry->all() as $operation) {
        if ($operation->authorization->rule === 'form.write') {
            expect($operation->authorization->object)
                ->toContain('explicit workspace-level create authority', 'independently granted source form and destination workspace');
        }
    }
});

it('separates frozen metadata collections from whole-workspace authority', function () {
    $pairs = [
        'forms.list' => ['form_collection', 'form.collection.read', Grant::FormsRead],
        'workspaces.read' => ['workspace_navigation', 'workspace.navigation.read', Grant::WorkspacesRead],
    ];
    foreach ($pairs as $id => [$target, $rule, $grant]) {
        $contract = $this->registry->get($id);
        expect($contract->semantics->target)->toBe($target)
            ->and($contract->semantics->selection)->toBe('frozen')
            ->and($contract->semantics->risk)->toBe(Risk::Read)
            ->and($contract->semantics->mutates)->toBeFalse()
            ->and($contract->semantics->writesFormDefinition)->toBeFalse()
            ->and($contract->semantics->revision)->toBe('not_applicable')
            ->and($contract->semantics->provider)->toBe('none')
            ->and($contract->semantics->job)->toBe('none')
            ->and($contract->semantics->approval)->toBe('none')
            ->and($contract->semantics->idempotency)->toBe('not_applicable')
            ->and($contract->classification)->toBe(Classification::Direct)
            ->and($contract->authorization->rule)->toBe($rule)
            ->and($contract->authorization->grants)->toBe([$grant])
            ->and($contract->requiredTests)->toContain('frozen-page-and-peek-bounds', 'empty-collection-vs-ungranted-denial', 'no-tenant-grant-expansion');
    }
    expect($this->registry->get('forms.list')->authorization->object)
        ->toContain('before filtering/counting/ordering/pagination', 'Stored empty consent form lists remain invalid', 'no synthetic anchor');
    expect($this->registry->get('workspaces.read')->authorization->object)
        ->toContain('nonempty explicitly granted workspaces.read universe', 'no account-level grant or token-scope-only substitute');

    $collections = array_filter($this->registry->all(), fn ($operation) => in_array($operation->semantics->target, ['form_collection', 'workspace_navigation'], true));
    expect(array_keys($collections))->toBe(array_keys($pairs));
});

it('rejects every non-read risk for either read-collection target', function () {
    foreach ($this->registry->manifest()['operations'] as $definition) {
        if (! in_array($definition['id'], ['forms.list', 'workspaces.read'], true)) {
            continue;
        }
        foreach (Risk::cases() as $risk) {
            if ($risk !== Risk::Read) {
                expect(fn () => OperationSemantics::fromArray($definition['semantics'], $risk, $definition['id']))
                    ->toThrow(InvalidArgumentException::class, 'read-collection targets require their exact operation');
            }
        }
    }
});

it('requires real Formy approval, revisions, idempotency and frozen mutating selections', function () {
    foreach ($this->registry->all() as $operation) {
        $semantics = $operation->semantics;
        if ($operation->classification === Classification::ApprovalGated) {
            expect($semantics->approval)->toBe('fresh_formy')
                ->and($semantics->idempotency)->toBe('required');
        }
        if ($semantics->risk === Risk::DraftEdit) {
            expect($semantics->target)->toBe('draft_only')
                ->and($semantics->provider)->toBe('none');
        }
        if ($semantics->writesFormDefinition) {
            expect($semantics->revision)->toBeIn(['required', 'initialize']);
        }
        if ($semantics->mutates && $semantics->target === 'selection') {
            expect($semantics->selection)->toBe('frozen');
        }
    }
});

it('rejects malformed or unsafe operation declarations with actionable errors', function (string $id, array $patch, string $error) {
    $manifest = $this->registry->manifest();
    foreach ($manifest['operations'] as &$definition) {
        if ($definition['id'] === $id) {
            $definition = array_replace($definition, $patch);
        }
    }
    unset($definition);
    expect(fn () => OperationRegistry::fromArray($manifest))->toThrow(InvalidArgumentException::class, $error);
})->with([
    'empty ID' => ['forms.read', ['id' => ''], 'non-empty text'],
    'invalid ID' => ['forms.read', ['id' => 'arbitrary tool'], 'stable dotted'],
    'invalid version' => ['forms.read', ['version' => 0], 'positive integer'],
    'unknown risk' => ['forms.read', ['risk' => 'safe_by_model'], 'expected one of'],
    'risk/classification mismatch' => ['forms.read', ['classification' => 'approval_gated'], 'requires direct'],
    'unknown grant' => ['forms.read', ['grants' => ['admin:*']], 'expected one of'],
    'duplicate grants' => ['forms.read', ['grants' => ['forms.metadata.read', 'forms.metadata.read']], 'duplicate values'],
    'missing destructive opt-in' => ['contacts.delete', ['grants' => ['contacts.manage']], 'destructive opt-in'],
    'missing administrative opt-in' => ['workspaces.create', ['grants' => ['workspaces.read']], 'administrative opt-in'],
    'direct privileged grant' => ['forms.read', ['grants' => ['workspaces.security.manage']], 'cannot be classified direct'],
    'secret result projection' => ['forms.read', ['disclosure' => 'raw_credentials'], 'expected one of'],
    'secret browser result' => ['credentials.create', ['disclosure' => 'credential_metadata'], 'never credentials'],
    'browser credential input' => ['credentials.create', ['input' => 'configuration'], 'never credentials'],
    'ordinary operation browser fallback' => ['forms.read', ['output' => 'continuation'], 'unclassified browser continuation'],
    'fake readiness' => ['forms.read', ['implementation' => 'implemented'], 'unknown keys [implementation]'],
    'handler injection' => ['forms.read', ['handler' => 'Controller@arbitrary'], 'unknown keys [handler]'],
    'wildcard route' => ['forms.read', ['routes' => ['GET admin/*']], 'never wildcard'],
    'leading ingress' => ['forms.read', ['routes' => ['GET /api/open/forms']], 'invalid route'],
    'external URL as route' => ['forms.read', ['routes' => ['GET https://example.test/data']], 'invalid route'],
    'malformed route template' => ['forms.read', ['routes' => ['GET open/forms/{form']], 'invalid route'],
    'source traversal' => ['forms.read', ['sources' => ['api/../../outside']], 'without traversal'],
    'absolute source' => ['forms.read', ['sources' => ['/private/source']], 'repository-relative'],
    'unknown catalog' => ['forms.read', ['catalogs' => ['invented']], 'unknown catalog'],
    'unknown schema' => ['forms.read', ['output' => 'return_secrets'], 'unknown output'],
    'generic SQL tool' => ['forms.read', ['tool' => 'formy_sql'], 'forbidden generic tool'],
    'generic proxy tool' => ['forms.read', ['tool' => 'formy_proxy'], 'forbidden generic tool'],
    'generic execute tool' => ['forms.read', ['tool' => 'formy_execute'], 'forbidden generic tool'],
    'generic shell tool' => ['forms.read', ['tool' => 'formy_shell'], 'forbidden generic tool'],
    'excluded tool' => ['excluded.staff', ['tool' => 'formy_get_staff'], 'excluded operations'],
    'excluded output' => ['excluded.staff', ['output' => 'page'], 'excluded operations'],
    'ordinary browser escape hatch' => ['forms.read', ['browser_step' => 'open_dashboard'], 'reserved for genuine'],
    'malformed semantics' => ['forms.read', ['semantics' => null], 'expected a non-empty object'],
    'malformed variants' => ['forms.read', ['variants' => 'read'], 'expected a non-empty list'],
    'generic form collection rule' => ['forms.list', ['rule' => 'form.read'], 'exact read-collection rule'],
    'generic workspace collection rule' => ['workspaces.read', ['rule' => 'workspace.read'], 'exact read-collection rule'],
    'form collection account grant' => ['forms.list', ['grants' => ['context.read']], 'exact read-collection rule'],
    'navigation form grant' => ['workspaces.read', ['grants' => ['forms.metadata.read']], 'exact read-collection rule'],
    'form collection disclosure change' => ['forms.list', ['disclosure' => 'metadata'], 'exact read-collection rule'],
    'navigation disclosure change' => ['workspaces.read', ['disclosure' => 'form_definition'], 'exact read-collection rule'],
    'form collection rule reuse' => ['forms.read', ['rule' => 'form.collection.read'], 'exact read-collection rule'],
    'navigation rule reuse' => ['forms.read', ['rule' => 'workspace.navigation.read'], 'exact read-collection rule'],
]);

it('rejects unsafe semantic downgrades', function (string $id, array $patch, string $error) {
    $manifest = $this->registry->manifest();
    foreach ($manifest['operations'] as &$definition) {
        if ($definition['id'] === $id) {
            $definition['semantics'] = array_replace($definition['semantics'], $patch);
        }
    }
    unset($definition);
    expect(fn () => OperationRegistry::fromArray($manifest))->toThrow(InvalidArgumentException::class, $error);
})->with([
    'live object as draft' => ['forms.fields.draft', ['target' => 'live_form'], 'drafts only'],
    'provider effect as draft' => ['forms.fields.draft', ['provider' => 'delivery'], 'no external effects'],
    'write without revision' => ['forms.fields.draft', ['revision' => 'not_applicable'], 'every form-definition writer'],
    'read provider mutation' => ['forms.read', ['provider' => 'configuration'], 'read cannot dispatch'],
    'live selection' => ['contacts.delete', ['selection' => 'single'], 'frozen selection'],
    'whole-workspace form listing' => ['forms.list', ['target' => 'workspace'], 'canonical read-collection target'],
    'whole-workspace navigation' => ['workspaces.read', ['target' => 'workspace'], 'canonical read-collection target'],
    'synthetic form anchor' => ['forms.list', ['target' => 'form'], 'canonical read-collection target'],
    'account navigation fallback' => ['workspaces.read', ['target' => 'principal'], 'canonical read-collection target'],
    'crossed form target' => ['forms.list', ['target' => 'workspace_navigation'], 'canonical read-collection target'],
    'crossed navigation target' => ['workspaces.read', ['target' => 'form_collection'], 'canonical read-collection target'],
    'unfrozen form collection' => ['forms.list', ['selection' => 'single'], 'read-collection targets require'],
    'unfrozen navigation' => ['workspaces.read', ['selection' => 'none'], 'read-collection targets require'],
    'revisioned read collection' => ['forms.list', ['revision' => 'required'], 'read-collection targets require'],
    'read collection definition writer' => ['forms.list', ['form_definition' => true], 'read-collection targets require'],
    'provider-backed navigation' => ['workspaces.read', ['provider' => 'read'], 'read-collection targets require'],
    'durable navigation' => ['workspaces.read', ['job' => 'durable'], 'read-collection targets require'],
    'other read using collection target' => ['forms.read', ['target' => 'form_collection'], 'read-collection targets require'],
    'draft edit using collection target' => ['forms.fields.draft', ['target' => 'form_collection'], 'read-collection targets require'],
    'workspace creation using navigation target' => ['workspaces.create', ['target' => 'workspace_navigation'], 'read-collection targets require'],
    'workspace administration using navigation target' => ['workspaces.update', ['target' => 'workspace_navigation'], 'read-collection targets require'],
]);

it('independently rejects staff and exclusive secret routes even when labeled harmless', function (string $route, string $error) {
    $manifest = $this->registry->manifest();
    $definition = current(array_filter($manifest['operations'], fn ($entry) => $entry['id'] === 'forms.read'));
    $definition['id'] = 'review.new_operation';
    $definition['routes'] = [$route];
    $manifest['operations'][] = $definition;
    expect(fn () => OperationRegistry::fromArray($manifest))->toThrow(InvalidArgumentException::class, $error);
})->with([
    ['GET admin/newly-added-endpoint', 'must remain excluded'],
    ['POST moderator/impersonate/{user}', 'must remain excluded'],
    ['POST settings/tokens', 'no secret-returning tool'],
    ['POST settings/two-factor/recovery-codes', 'no secret-returning tool'],
    ['POST signing/{token}/submit', 'requires browser completion'],
    ['POST forms/{form}/answer', 'requires browser completion'],
    ['POST open/forms/{form}/integrations/google-sheets/picker-session', 'no secret-returning tool'],
    ['GET open/forms/{form}/mobile-editor-email', 'fresh Formy approval'],
    ['POST open/workspaces/{workspace}/bulk-sends/{bulkSend}/send', 'fresh Formy approval'],
    ['POST open/forms/{form}/integrations/morning/issuances/{issuance}/retry', 'fresh Formy approval'],
    ['POST open/workspaces/{workspace}/forms/trashed/force-delete', 'destructive classification'],
    ['DELETE open/forms/{form}', 'deletion route'],
]);

it('rejects duplicate contracts, malformed root data and unreviewed secret schema profiles', function (Closure $change, string $error) {
    $manifest = $this->registry->manifest();
    $change($manifest);
    expect(fn () => OperationRegistry::fromArray($manifest))->toThrow(InvalidArgumentException::class, $error);
})->with([
    'duplicate operation' => [function (&$manifest) {
        $manifest['operations'][] = $manifest['operations'][0];
    }, 'Duplicate operation ID'],
    'non-list operations' => [function (&$manifest) {
        $manifest['operations'] = ['read' => $manifest['operations'][0]];
    }, 'expected a non-empty list'],
    'wrong root version' => [function (&$manifest) {
        $manifest['version'] = 2;
    }, 'Unsupported'],
    'malformed catalogs' => [function (&$manifest) {
        $manifest['catalogs'] = null;
    }, 'manifest.catalogs'],
    'malformed rule' => [function (&$manifest) {
        $manifest['rules']['form.read'] = 'allow everyone';
    }, 'rule form.read'],
    'malformed schemas' => [function (&$manifest) {
        $manifest['schemas']['output'] = 'secrets';
    }, 'schemas.output'],
    'secret schema profile' => [function (&$manifest) {
        $manifest['schemas']['output']['secrets'] = ['Return plaintext tokens.'];
    }, 'expected one of'],
    'duplicate gap' => [function (&$manifest) {
        $manifest['client_gaps'][] = $manifest['client_gaps'][0];
    }, 'Duplicate client gap'],
]);
