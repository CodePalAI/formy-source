<?php

namespace App\Service\Mcp\Authoring;

use App\Exceptions\FormRevisionException;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\FormChat\FormSettingsCatalog;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormDraftChangeService;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Projections\FieldDefinition;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Privacy\FormPrivacyPolicy;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;
use stdClass;

final readonly class DraftAuthoringDomain
{
    public function __construct(
        private DraftAuthoringArguments $inputs,
        private AuthoringReferences $references,
        private FormDraftChangeService $drafts,
        private FormDefinitionOperations $definitions,
        private McpGrantAuthorizer $grants,
        private SafeContractValidator $contracts,
    ) {
    }

    public function target(McpPolicyContext $context, stdClass $arguments): Form
    {
        $form = Form::query()->whereKey($arguments->form_id)->where('workspace_id', $arguments->workspace_id)->first();
        if ($form === null || Gate::forUser($context->actor())->denies('update', $form)) {
            throw new McpOAuthException('access_denied', 403);
        }

        return $form;
    }

    public function lock(McpPolicyContext $context, stdClass $arguments): void
    {
        $this->transaction();
        $this->target($context, $arguments);
        Workspace::query()->whereKey($arguments->workspace_id)->lockForUpdate()->firstOrFail();
        $form = Form::query()->whereKey($arguments->form_id)->where('workspace_id', $arguments->workspace_id)->lockForUpdate()->first();
        if ($form === null || Gate::forUser($context->actor())->denies('update', $form)) {
            throw new McpOAuthException('access_denied', 403);
        }
        $form->integrations()->orderBy('id')->lockForUpdate()->get(['id']);
    }

    public function plan(McpCredentialContext $context, string $operation, stdClass $arguments): AuthoringPlan
    {
        $this->transaction();

        return $this->native(fn () => $this->definitions->locked(
            $context->actor(),
            $this->target($context, $arguments),
            $arguments->expected_revision,
            function (Form $form) use ($context, $operation, $arguments): AuthoringPlan {
                if ($form->visibility !== 'draft' || $form->trashed()) {
                    throw new OperationException(OperationFailure::NotConfigured);
                }
                $this->references->assertSupported($form);
                $this->references->assertEditable($form, $operation, $arguments);
                if ($form->integrations()->exists()) {
                    throw new OperationException(OperationFailure::NotConfigured);
                }
                $authorization = $this->grants->authorize($context, $operation, get_object_vars($arguments));
                $ids = $authorization->targets[0]->fieldIds;
                $stored = $this->references->fields($form);
                $added = [];
                foreach ($arguments->changes ?? [] as $change) {
                    if (($change->kind ?? null) === 'add') {
                        $added[] = $change->field->id;
                    }
                }
                $fields = [];
                foreach ($ids as $id) {
                    if (isset($stored[$id])) {
                        $fields[] = FieldDefinition::fromStored($stored[$id]);
                    } elseif (! in_array($id, $added, true)) {
                        throw new OperationException(OperationFailure::InvalidInput);
                    }
                }
                $selection = new FieldSelection(
                    $form->workspace_id,
                    $form->id,
                    $form->definition_revision,
                    $fields,
                    mayAddFields: $this->inputs->needsWholeForm($operation, $arguments),
                );
                $arguments = $this->contracts->input($operation, $arguments, $selection);
                $before = clone $form;
                $batch = $operation === 'forms.settings.draft'
                    ? ['settings' => DraftAuthoringArguments::native($arguments->changes)]
                    : $this->inputs->batch($operation, $arguments, array_intersect_key($stored, array_fill_keys($ids, true)));
                if ($operation === 'forms.settings.draft') {
                    $prepared = $this->definitions->prepare($context->actor(), $form, $this->settings($form, $batch));
                    $candidate = clone $form;
                    $candidate->fill($prepared['data']);
                    $native = [
                        'form' => $candidate, 'status' => $candidate->definitionIsDirty() ? 'would_update' : 'no_op',
                        'definition_revision' => $form->definition_revision, 'etag' => $form->definitionEtag(),
                        'warnings' => $prepared['warnings'], 'cleanings' => $prepared['cleanings'], 'generated_ids' => [],
                    ];
                } else {
                    $native = $this->drafts->preview($context->actor(), $form, $arguments->expected_revision, $batch);
                }
                // A strip is not fulfillment of the requested change. Do not persist it.
                if ($native['warnings'] !== [] || $native['cleanings'] !== []) {
                    throw new OperationException(OperationFailure::Forbidden);
                }

                return new AuthoringPlan($before, $native['form'], $arguments, $batch, $ids, $native);
            },
        ));
    }

    public function apply(McpCredentialContext $context, string $operation, AuthoringPlan $plan): array
    {
        $this->transaction();

        return $this->native(fn () => $operation === 'forms.settings.draft'
            ? $this->definitions->replace(
                $context->actor(),
                $plan->before,
                $plan->arguments->expected_revision,
                $this->settings($plan->before, $plan->batch),
            ) + ['generated_ids' => []]
            : $this->drafts->apply($context->actor(), $plan->before, $plan->arguments->expected_revision, $plan->batch));
    }

    public function data(Form $form): array
    {
        $data = $this->definitions->editableData($form);
        // Match Form::definitionChanges, not MCP request canonicalization.
        foreach ($data as $key => $value) {
            if ($form->hasCast($key, ['array', 'object', 'json']) && $value === null) {
                $data[$key] = [];
            } elseif (in_array($key, ['closed_text', 'submitted_text', 'max_submissions_reached_text'], true)) {
                $data[$key] = (string) $value;
            }
        }

        return $data;
    }

    private function settings(Form $form, array $batch): array
    {
        $data = $this->definitions->editableData($form);
        foreach ($batch['settings'] as $change) {
            [$group, $key] = explode('.', $change['setting'], 2);
            $descriptor = FormSettingsCatalog::spec()[$group][$key];
            [$container, $target] = FormSettingsCatalog::target($key, $descriptor);
            if ($container === null && FormPrivacyPolicy::isProtected($form)
                && array_key_exists($target, FormPrivacyPolicy::MASKED_FORM_ATTRIBUTES)) {
                throw new OperationException(OperationFailure::Forbidden);
            }
            if ($container === null) {
                $data[$target] = $change['value'];
            } else {
                $data[$container] = array_replace($data[$container] ?? [], [$target => $change['value']]);
            }
        }

        return $data;
    }

    private function native(Closure $callback): mixed
    {
        try {
            return Workspace::withoutPersistentAttributeCache(fn () => User::withoutPersistentAttributeCache($callback));
        } catch (FormRevisionException) {
            throw new OperationException(OperationFailure::StaleProposal);
        } catch (ValidationException) {
            throw new OperationException(OperationFailure::InvalidInput);
        }
    }

    private function transaction(): void
    {
        if (DB::transactionLevel() === 0) {
            throw new OperationException(OperationFailure::InvalidState);
        }
    }
}
