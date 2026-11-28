<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormVersion;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Auth\EmailVerificationGate;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Forms\AutoNumber\AutoNumberFormat;
use App\Service\Forms\AutoNumber\AutoNumberSeries;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\SignedAllowance;
use App\Service\Privacy\FormPrivacyPolicy;
use App\Service\AI\FormChat\FormChatOutputValidator;
use Closure;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Arr;
use Illuminate\Validation\ValidationException;

final class FormDefinitionOperations
{
    public function __construct(
        private readonly FormVersionSnapshotter $snapshots,
        private readonly EmailFieldSubmissionCopyService $submissionCopies,
        private readonly UserAuthorizationLock $actors,
    ) {
    }

    public function read(User $actor, Form $target, Closure $reader, string $ability = 'view'): mixed
    {
        return $this->withLiveForm($actor, $target, $reader, $ability);
    }

    public function withLiveForm(User $actor, Form $target, Closure $operation, string $ability): mixed
    {
        $parents = app(FormIntegrationParentLock::class);
        $parents->assertActorMayEnter($actor, $target);
        Gate::forUser($actor)->authorize($ability, $target);

        return $target->getConnection()->transaction(function () use ($actor, $target, $operation, $ability, $parents) {
            $this->lockActor($actor);
            $workspace = Workspace::whereKey($target->workspace_id)->lockForUpdate()->firstOrFail();
            $form = Form::whereKey($target->id)->where('workspace_id', $workspace->id)->lockForUpdate()->firstOrFail();
            $form->setRelation('workspace', $workspace);
            Gate::forUser($actor)->authorize($ability, $form);

            return $parents->forActor($actor, $form, fn () => $operation($form));
        });
    }

    /**
     * The adapter authorizes before parsing an HTTP precondition. Recheck here
     * under the lock, including for queued operations whose membership changed.
     *
     * `$replay` runs instead of `$operation` when the caller's revision is
     * behind the form's. It returns the operation's result only when the
     * request is a replay of a write that already landed, and null otherwise,
     * which keeps the 412.
     */
    public function locked(
        User $actor,
        Form $target,
        int $expectedRevision,
        Closure $operation,
        string $ability = 'update',
        array $additionalWorkspaceIds = [],
        ?Closure $replay = null,
    ): mixed {
        app(FormIntegrationParentLock::class)->assertActorMayEnter($actor, $target, $additionalWorkspaceIds);
        Gate::forUser($actor)->authorize($ability, $target);

        return $target->getConnection()->transaction(function () use (
            $actor,
            $target,
            $expectedRevision,
            $operation,
            $ability,
            $additionalWorkspaceIds,
            $replay
        ) {
            $this->lockActor($actor);
            $workspaceIds = array_unique([$target->workspace_id, ...$additionalWorkspaceIds]);
            sort($workspaceIds, SORT_NUMERIC);
            Workspace::whereIn('id', $workspaceIds)->orderBy('id')->lockForUpdate()->get();
            $locked = Form::withTrashed()->whereKey($target->id)->lockForUpdate()->firstOrFail();
            $locked->load('workspace');
            $actor->unsetRelation('workspaces');
            Gate::forUser($actor)->authorize($ability, $locked);
            $stale = null;
            try {
                FormRevision::check($locked, $expectedRevision);
            } catch (\App\Exceptions\FormRevisionException $conflict) {
                if ($replay === null
                    || $conflict->errorCode !== 'form_revision_conflict'
                    || $locked->definition_revision <= $expectedRevision) {
                    throw $conflict;
                }
                $stale = $conflict;
            }
            if (!in_array($locked->workspace_id, $workspaceIds)) {
                throw new \App\Exceptions\FormRevisionException('form_revision_conflict', 412, $locked);
            }

            $result = $stale === null ? $operation($locked) : ($replay($locked) ?? throw $stale);
            $target->setRawAttributes($locked->getAttributes(), true);
            $target->setRelations($locked->getRelations());

            return $result;
        });
    }

    /** Prepares an authorized creation candidate without saving or allocating an identity. */
    public function previewCreate(User $actor, Workspace $workspace, array $input): array
    {
        Gate::forUser($actor)->authorize('ownsWorkspace', $workspace);
        Gate::forUser($actor)->authorize('create', [Form::class, $workspace]);
        $validator = new FormDefinitionValidator(null, $workspace);
        $data = $validator->validate(array_replace([
            // Importers used these database defaults before sharing this boundary.
            'language' => 'he', 'theme' => 'default', 'presentation_style' => 'classic',
            'width' => 'centered', 'size' => 'md', 'border_radius' => 'small',
            'dark_mode' => 'auto', 'color' => '#3B82F6', 'uppercase_labels' => true,
            'no_branding' => false, 'transparent_background' => false,
        ], $input));
        $cleaner = (new FormCleaner())->processData($data, null, $workspace)->simulateCleaning($workspace);
        $data = $cleaner->getData();
        $planWarning = null;
        $verificationWarning = null;
        if ($data['visibility'] === 'public' && !EmailVerificationGate::canPublishForms($actor)) {
            $data['visibility'] = 'draft';
            $verificationWarning = EmailVerificationGate::buildPublishWarning([
                'outcome' => 'saved_as_draft', 'surface' => 'forms.store',
            ]);
        } elseif ($data['visibility'] === 'public' && !PlanPolicy::canActivateForm($workspace)) {
            $data['visibility'] = 'draft';
            $planWarning = PlanPolicy::buildLimitWarning(
                limitCode: 'active_forms_soft',
                feature: 'forms',
                limit: (int) PlanPolicy::workspaceLimit($workspace, 'forms'),
                current: PlanPolicy::activeFormCount($workspace),
            );
        }

        return [
            'data' => $data,
            'cleanings' => $cleaner->getPerformedCleanings(),
            'warnings' => PlanPolicy::buildStripWarnings($validator->planStripWarnings ?: $cleaner->getRawCleanings()),
            'plan_limit_warning' => $planWarning,
            'email_verification_warning' => $verificationWarning,
        ];
    }

    /**
     * @param  bool  $autoKeep  The editor is keeping an opened, unedited form
     *                          by itself. The form stays unauthored until its
     *                          first real edit, and an identical untouched
     *                          draft from the same start is reused, not copied.
     */
    public function create(User $actor, Workspace $workspace, array $input, ?array $templateSource = null, bool $autoKeep = false): array
    {
        Gate::forUser($actor)->authorize('ownsWorkspace', $workspace);
        Gate::forUser($actor)->authorize('create', [Form::class, $workspace]);

        return $workspace->getConnection()->transaction(function () use ($actor, $workspace, $input, $templateSource, $autoKeep) {
            $this->lockActor($actor);
            $workspace = Workspace::whereKey($workspace->id)->lockForUpdate()->firstOrFail();
            $actor->unsetRelation('workspaces');
            $prepared = $this->previewCreate($actor, $workspace, $input);
            $data = $prepared['data'];
            $autoKeep = $autoKeep && $data['visibility'] === 'draft';
            $autoKeepKey = $autoKeep ? $this->autoKeepKey($input, $data) : null;
            if ($autoKeepKey !== null && ($kept = $this->untouchedAutoKeptDraft($actor, $workspace, $autoKeepKey)) !== null) {
                return [
                    'form' => $kept, 'status' => 'reused',
                    'definition_revision' => $kept->definition_revision, 'etag' => $kept->definitionEtag(),
                    'cleanings' => [], 'warnings' => [],
                    'plan_limit_warning' => null, 'email_verification_warning' => null,
                    'signature_form_opened' => false,
                ];
            }
            $form = new Form($data);
            $form->workspace_id = $workspace->id;
            $form->creator_id = $actor->id;
            $form->setRelation('workspace', $workspace);
            // Where a running number starts, e.g. continuing a paper receipt
            // book: the counter is operational state, not definition, so it
            // is only taken here, when the form is created with a field that
            // numbers responses and a plan that numbers them.
            $firstNumber = filter_var($input['auto_increment_next'] ?? null, FILTER_VALIDATE_INT);
            if (AutoNumberFormat::isValidNumber($firstNumber)
                && PlanPolicy::workspaceHasFeature($workspace, 'generated_ids')
                && AutoNumberSeries::fields($data['properties'] ?? []) !== []) {
                $form->forceFill(['auto_increment_sequence' => $firstNumber - 1]);
            }
            if ($data['visibility'] === 'public') {
                $form->published_at = now();
            }
            if (config('app.self_hosted') && !empty($data['slug'])) {
                $form->slug = $data['slug'];
            }
            $form->templateSourceContext = $templateSource;
            $form->autoKeepContext = $autoKeep;
            $form->auto_keep_key = $autoKeepKey;
            try {
                if (!$form->save() || !$form->exists || !$form->wasRecentlyCreated || $form->getKey() === null) {
                    throw new \RuntimeException('The native form save did not persist the new form.');
                }
            } finally {
                $form->templateSourceContext = null;
                $form->autoKeepContext = false;
            }
            $form->refresh();
            if ($prepared['warnings'] !== []) {
                PlanPolicy::rememberStrippedFeatures($form, $prepared['warnings']);
            }

            return [
                'form' => $form, 'status' => 'created',
                'definition_revision' => $form->definition_revision, 'etag' => $form->definitionEtag(),
                'cleanings' => $prepared['cleanings'], 'warnings' => $prepared['warnings'],
                'plan_limit_warning' => $prepared['plan_limit_warning'],
                'email_verification_warning' => $prepared['email_verification_warning'],
                'signature_form_opened' => SignedAllowance::opensSignatureForm(null, $form),
            ];
        });
    }

    /**
     * What an auto-kept draft was kept from, so opening the same start again
     * finds it. A gallery template is its slug. A built-in starter (the contact
     * form, a demo) has no slug, so it is its content, without the field ids
     * the browser makes up afresh on every open. A generated form is never
     * matched: each generation is its own, and its AI requests attach to it.
     */
    private function autoKeepKey(array $input, array $data): ?string
    {
        $slug = $input['template_source']['slug'] ?? null;
        if (TemplateSourceAttribution::validSlug($slug)) {
            return 'template:' . $slug;
        }
        if (!empty($input['ai_form_completion_ids'])) {
            return null;
        }
        $withoutIds = function (mixed $value) use (&$withoutIds): mixed {
            if (is_object($value)) {
                $value = (array) $value;
            }
            if (!is_array($value)) {
                return $value;
            }
            unset($value['id']);

            return array_map($withoutIds, $value);
        };

        return 'start:' . hash('sha256', json_encode(Form::canonicalDefinitionValue([
            'title' => $data['title'] ?? null,
            'presentation_style' => $data['presentation_style'] ?? null,
            'properties' => $withoutIds($data['properties'] ?? []),
        ])));
    }

    private function untouchedAutoKeptDraft(User $actor, Workspace $workspace, string $key): ?Form
    {
        $form = Form::query()
            ->where('workspace_id', $workspace->id)
            ->where('creator_id', $actor->id)
            ->where('auto_keep_key', $key)
            ->where('visibility', 'draft')
            ->untouchedAutoKept()
            ->latest('id')
            ->lockForUpdate()
            ->first();
        $form?->setRelation('workspace', $workspace);

        return $form;
    }

    private function lockActor(User $actor): void
    {
        // History/audit inserts also lock their User foreign keys. Acquire the
        // canonical actor before workspaces/forms, including outside MCP.
        $current = $this->actors->acquire($actor->id);
        $actor->setRawAttributes($current->getAttributes(), true);
        $actor->setRelations($current->getRelations());
    }

    public function replace(User $actor, Form $target, int $expectedRevision, array $data, ?string $batchId = null): array
    {
        return $this->locked($actor, $target, $expectedRevision, function (Form $locked) use ($actor, $data, $batchId) {
            $prepared = $this->prepare($actor, $locked, $data);

            return $this->persist($actor, $locked, $prepared, $batchId);
        }, replay: fn (Form $locked) => $this->replayed($actor, $locked, $data, $batchId));
    }

    /**
     * A save can commit while its response is lost on the way back: a dropped
     * connection, the editor's deadline, a gateway timeout. The editor cannot
     * tell that from a save that never arrived, so it sends the same request
     * again, still at the revision it started from, and used to get a 412 for
     * its own write: autosave stopped and the author was told someone else had
     * changed the form. The editor cannot settle that by comparing on its side,
     * because only this class knows how a definition is normalized.
     *
     * So a stale write is accepted when, normalized against the current form,
     * it changes nothing, which is exactly what replaying a landed write does.
     * It answers like any unchanged save (`no_op` at the current revision) and
     * writes nothing. Anything else, including a payload that no longer
     * validates against the newer form, keeps the original 412.
     */
    private function replayed(User $actor, Form $locked, array $data, ?string $batchId): ?array
    {
        try {
            $prepared = $this->prepare($actor, $locked, $data);
        } catch (ValidationException|\App\Exceptions\PlanLimitException) {
            return null;
        }
        $candidate = clone $locked;
        $candidate->fill($prepared['data']);
        if ($candidate->definitionIsDirty()) {
            return null;
        }

        return $this->persist($actor, $locked, $prepared, $batchId, onlyIfUnchanged: true);
    }

    public function restoreVersion(User $actor, Form $target, int $expectedRevision, FormVersion $version): array
    {
        return $this->locked($actor, $target, $expectedRevision, function (Form $form) use ($actor, $version) {
            PlanPolicy::assertCanViewAnalytics($form->workspace);
            $version = $form->versions()->whereKey($version->id)->firstOrFail();
            $data = array_replace($this->editableData($form), Arr::except($version->snapshot, [
                'id', 'workspace_id', 'creator_id', 'slug', 'removed_properties', 'published_at',
                'deleted_at', 'pinned_at', 'folder_id', 'definition_revision',
            ]));

            $prepared = $this->prepare($actor, $form, $data);
            // A restore is a trusted, server-side replay of a stored snapshot,
            // so it must put back the server-owned document template that
            // normal mass assignment correctly refuses to accept from a client.
            $prepared['server_owned'] = [
                'document_template' => FormVersionSnapshotter::restoreAttributes($form, $version->snapshot)['document_template'],
            ];

            return $this->persist($actor, $form, $prepared);
        });
    }

    public function restoreBatch(User $actor, Form $target, int $expectedRevision, FormVersion $version): array
    {
        return $this->locked($actor, $target, $expectedRevision, function (Form $form) use ($actor, $version) {
            $version = $form->versions()->whereKey($version->id)->whereNotNull('batch_id')->lockForUpdate()->firstOrFail();
            if ($version->definition_revision === null || $form->definition_revision !== $version->definition_revision + 1) {
                throw new \App\Exceptions\FormRevisionException('form_revision_conflict', 412, $form);
            }
            $data = array_replace($this->editableData($form), Arr::except($version->snapshot, [
                'id', 'workspace_id', 'creator_id', 'slug', 'removed_properties', 'published_at',
                'deleted_at', 'pinned_at', 'folder_id', 'definition_revision',
            ]));
            $prepared = $this->prepare($actor, $form, $data);
            $prepared['server_owned'] = [
                'document_template' => FormVersionSnapshotter::restoreAttributes($form, $version->snapshot)['document_template'],
            ];
            $saved = $this->persist($actor, $form, $prepared);
            $version->delete();

            return $saved;
        });
    }

    public function editableData(Form $form): array
    {
        return array_merge($form->only(array_intersect(array_keys($form->getAttributes()), $form->getFillable())), [
            'repeater_contract_version' => RepeaterSchema::CONTRACT_VERSION,
        ]);
    }

    /** Normalizes without saving the form or calling the side-effectful chat executor. */
    public function prepare(User $actor, Form $form, array $input): array
    {
        Gate::forUser($actor)->authorize('update', $form);
        $validator = new FormDefinitionValidator($form, $form->workspace);
        $data = $validator->validate($input);
        $cleaner = (new FormCleaner())->processData($data, $form)->simulateCleaning($form->workspace);
        $data = FormPrivacyPolicy::stripMaskedKeysFromUpdate($form, $cleaner->getData());
        $data['properties'] = RepeaterArchivist::retainRemovedFields($form->properties ?? [], $data['properties']);

        $liveIds = array_column($data['properties'], 'id');
        $removed = $form->removed_properties;
        foreach ($form->properties ?? [] as $field) {
            if (!str_starts_with($field['type'], 'nf-') && !in_array($field['id'], $liveIds, true)) {
                $removed[] = $field;
            }
        }
        // Historical IDs are never accepted from a caller or dropped by restore.
        $data['removed_properties'] = array_values(collect($removed)->unique('id')->all());
        $candidate = clone $form;
        $candidate->fill($data);
        if ($candidate->definitionIsDirty()) {
            $data['pdf_settings'] = $this->submissionCopies->projectedPdfSettings($candidate);
        }
        $semantics = FormChatOutputValidator::validate($form->properties ?? [], $data['properties'], $data);
        if (!$semantics['valid']) {
            throw ValidationException::withMessages(['properties' => trans('messages.form.form_definition_references_invalid')]);
        }

        return [
            'data' => $data,
            'cleanings' => $cleaner->getPerformedCleanings(),
            'warnings' => PlanPolicy::buildStripWarnings(
                $validator->planStripWarnings ?: $cleaner->getRawCleanings(),
            ),
        ];
    }

    /**
     * Must execute within locked(), never from a preview.
     *
     * `$onlyIfUnchanged` is for a stale replay: it writes nothing and returns
     * null if the definition would change after all, server-owned stamps
     * included.
     */
    private function persist(User $actor, Form $form, array $prepared, ?string $batchId = null, bool $onlyIfUnchanged = false): ?array
    {
        if ($form->getConnection()->transactionLevel() === 0) {
            throw new \LogicException('Form persistence requires the definition transaction.');
        }
        Gate::forUser($actor)->authorize('update', $form);
        $data = $prepared['data'];
        if (($data['visibility'] ?? $form->visibility) === 'public' && $form->visibility !== 'public') {
            EmailVerificationGate::assertCanPublishForms($actor, ['surface' => 'forms.update', 'form_id' => $form->id]);
            PlanPolicy::assertCanActivateForm($form->workspace, $form->id);
        }
        $before = clone $form;
        FormPrivacyPolicy::stampActivation($form, $data);
        if (($data['visibility'] ?? null) === 'public' && $form->published_at === null) {
            $data['published_at'] = now();
        }
        if (config('app.self_hosted') && !empty($data['slug'])) {
            $form->slug = $data['slug'];
        }
        $form->fill($data);
        // Server-owned, non-fillable attributes that a caller must never be
        // able to set. Deliberately read from a sibling key rather than from
        // `data`: `data` is client input that survived validation, so keying
        // this off it would silently become a forgery vector the day someone
        // adds a `document_template` validation rule.
        foreach ($prepared['server_owned'] ?? [] as $attribute => $value) {
            $form->forceFill([$attribute => $value]);
        }
        $changed = $form->definitionIsDirty();
        if ($changed && $onlyIfUnchanged) {
            $form->setRawAttributes($before->getAttributes(), true);

            return null;
        }
        if ($changed) {
            $this->snapshots->snapshot($before, $actor->id, $batchId);
            $this->submissionCopies->reconcile($form, saveSettings: false);
            if (!$form->save()) {
                throw new \RuntimeException('The native form save did not persist the definition change.');
            }
        } else {
            $form->setRawAttributes($before->getAttributes(), true);
        }
        if ($prepared['warnings'] !== []) {
            PlanPolicy::rememberStrippedFeatures($form, $prepared['warnings']);
        }

        return [
            'form' => $form,
            'status' => $changed ? 'updated' : 'no_op',
            'definition_revision' => $form->definition_revision,
            'etag' => $form->definitionEtag(),
            'warnings' => $prepared['warnings'],
            'cleanings' => $prepared['cleanings'],
            // A signature form went live with this write. The caller states the
            // signed-document balance once the transaction is over; it is never
            // a reason to refuse the write.
            'signature_form_opened' => $changed && SignedAllowance::opensSignatureForm($before, $form),
        ];
    }
}
