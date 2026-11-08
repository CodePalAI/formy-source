<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Requests\AiAttachmentRequest;
use App\Http\Requests\AiChatFormRequest;
use App\Http\Requests\AiGenerateFieldsRequest;
use App\Http\Requests\AiGenerateFormRequest;
use App\Http\Requests\AiGenerateFormulaRequest;
use App\Http\Requests\AiReadDocumentRequest;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\AiAttachmentStore;
use App\Service\AI\AiAttachmentTypes;
use App\Service\AI\AiCompletionAcceptance;
use App\Service\AI\AiUsagePayload;
use App\Service\AI\AiWorkspaceContext;
use App\Service\AI\Documents\DocumentConversionLimits;
use App\Service\AI\DocumentText\DocumentTextExtractors;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Service\AI\Prompts\Form\PresentationIntent;
use App\Service\AI\Prompts\Form\PresentationRules;
use App\Service\Plans\PlanPolicy;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\UploadSecurityService;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Illuminate\Support\Facades\Storage;

class AiFormController extends Controller
{
    public function __construct(
        private AiCompletionAcceptance $completionAcceptance,
        private AiAttachmentStore $attachments,
    ) {
    }

    /**
     * Take one file into staging, ahead of the request that will read it.
     *
     * Nothing is charged and no model is called. The upload happens while the
     * author is still writing, so pressing generate is instant rather than
     * starting a transfer they believed had already finished - and removing a
     * file they picked by mistake costs them nothing.
     */
    public function storeAttachment(AiAttachmentRequest $request)
    {
        $attachment = $this->attachments->store($request->file('file'), $request->user());

        return $this->success([
            'attachment' => $attachment->toClientArray(),
        ]);
    }

    public function generateForm(AiGenerateFormRequest $request)
    {
        $workspace = $request->aiWorkspace();
        $attachments = $this->attachments->resolve(
            $request->input('attachment_ids', []),
            $request->user(),
        );

        // Files named but no longer staged - already spent by an earlier run,
        // or cleaned up after a day - leave nothing to build from when no
        // description came with them. Charging for that would build a form
        // out of nothing.
        if ($attachments === [] && trim((string) $request->input('form_prompt', '')) === '') {
            throw ValidationException::withMessages([
                'attachment_ids' => trans('messages.ai_form.attachments_gone'),
            ]);
        }

        // Read before anything is built, so a description that asks for one
        // question at a time is generated under focused rules from the start.
        $params = PresentationIntent::apply(
            $this->generationParams($request, $workspace),
            (string) $request->input('form_prompt', ''),
        );

        $completion = $this->completionAcceptance->accept($request->user(), [
            'form_prompt' => (string) $request->input('form_prompt', ''),
            'generation_params' => $params,
            // Metadata only - the files stay in staging until the job that
            // reads them deletes them, so a completion row never carries a copy
            // of somebody's paperwork into the database or the queue.
            'context' => $attachments === [] ? null : [
                'attachments' => array_map(
                    static fn ($attachment) => $attachment->toArray(),
                    $attachments,
                ),
            ],
            // Present when the author reached generation by uploading a scan.
            // That read was already charged, and this is the other half of the
            // same import, so it is not charged again.
            'source_completion_id' => $request->input('source_completion_id'),
            'ip' => $request->ip(),
            'user_id' => $request->user()->id,
        ], $workspace);

        return $this->success([
            'message' => trans('messages.ai_form.working'),
            'ai_form_completion_id' => $completion->id,
            // The experience the form is being built in. Differs from the one
            // sent only when the description asked for it and nobody had chosen,
            // and the composer shows the change rather than discovering it in
            // the editor.
            'presentation_style' => $params['presentation_style'] ?? PresentationRules::MODE_CLASSIC,
            'ai_usage' => $this->aiUsage($request->user(), $workspace),
        ]);
    }

    /**
     * The generation parameters, with the plan's field ceiling and paid-feature
     * entitlements folded in.
     *
     * Derived here rather than accepted from the request on purpose: they decide
     * how large a form the model is allowed to build and which paid settings it
     * may author, and a caller that could name its own ceiling could talk its
     * way past the plan. `AiGenerateFormRequest` validates `generation_params`
     * down to `presentation_style` and who chose it, so neither key can arrive
     * from outside in the first place.
     */
    private function generationParams(Request $request, ?Workspace $workspace = null): array
    {
        $params = $request->input('generation_params', []);
        $limit = PlanPolicy::fieldsPerFormAllowance($request->user(), $workspace);

        if ($limit !== null) {
            $params['field_limit'] = $limit;
        }

        // A form generated for an organisation's workspace is built to the
        // contract's plan; anywhere else to the author's own, as before.
        return $this->withPlanCapabilities(
            $params,
            $request->user(),
            PlanPolicy::workspaceUnderContract($workspace) ? $workspace : null,
        );
    }

    /**
     * Tell the AI pipeline which paid capabilities this account actually has.
     *
     * Unbound generation uses the account's plan. Existing-form tools resolve
     * the target workspace: its save-time entitlement can differ from the
     * requesting collaborator's own subscription.
     */
    private function withPlanCapabilities(array $params, ?User $user, ?Workspace $workspace = null): array
    {
        $params[GeneratedFormCapabilities::PARAM_KEY] = $workspace
            ? GeneratedFormCapabilities::forWorkspace($workspace)
            : GeneratedFormCapabilities::forUser($user);

        return $params;
    }

    /**
     * Read an uploaded paper form into a reviewable field list.
     *
     * Returns a completion id rather than the result: reading a photographed
     * multi-page contract can take the better part of a minute, so it polls on
     * the same `show` route as every other AI job.
     *
     * The upload is stored under `tmp/` until the job starts. From there it is
     * either retained for the configured admin support window or deleted after
     * use when retention is disabled.
     */
    public function readDocument(AiReadDocumentRequest $request, UploadSecurityService $uploadSecurity)
    {
        $file = $request->file('file');

        // Sniffed rather than trusted: the `mimes` rule reads the extension,
        // and the mime type is what decides whether the document is handed to
        // the model as an image or as a PDF.
        $inspection = $uploadSecurity->inspectUploadedFile($file, allowAiDocumentText: true);
        $mimeType = DocumentTextExtractors::canonicalMimeForFile($file->getPathname(), $file->getClientOriginalName())
            ?? $inspection->mimeType;

        $path = $file->store(FileUploadPathService::getTmpFileUploadPath());
        $workspace = $request->aiWorkspace();

        try {
            $completion = $this->completionAcceptance->accept($request->user(), [
                'type' => AiFormCompletion::TYPE_FORM_DOCUMENT,
                'form_prompt' => $file->getClientOriginalName(),
                'context' => [
                    'file_path' => $path,
                    'file_name' => $file->getClientOriginalName(),
                    'mime_type' => $mimeType,
                    'file_size' => (int) $file->getSize(),
                ],
                'ip' => $request->ip(),
                'user_id' => $request->user()->id,
            ], $workspace);
        } catch (\Throwable $exception) {
            Storage::delete($path);
            throw $exception;
        }

        return $this->success([
            'message' => trans('messages.ai_form.reading_document'),
            'ai_form_completion_id' => $completion->id,
            'ai_usage' => $this->aiUsage($request->user(), $workspace),
        ]);
    }

    /**
     * The request this form was generated from, for the assistant to open with.
     *
     * The conversation in the editor used to start from nothing, which made the
     * assistant's first answer worse than every answer after it: the owner had
     * already said what the form was for - often in several sentences, often
     * with the scan it was built from - and then had to say it again. Seeding
     * the transcript with the original request puts the assistant in the same
     * position on turn one as it is on turn five.
     *
     * Read from the recorded link rather than inferred. `AiProvenance` can
     * grade a probable origin from block ids, and that is right for an operator
     * looking at a support ticket; it is wrong here, because a guess shown to
     * the owner as "this is what you asked for" is a lie in the one place they
     * would never think to check it.
     */
    public function origin(Request $request, Form $form)
    {
        $this->authorize('update', $form);

        $completion = AiFormCompletion::where('form_id', $form->id)
            ->where('type', AiFormCompletion::TYPE_FORM)
            ->orderBy('id')
            ->first();

        if ($completion === null) {
            return $this->success(['ai_origin' => null]);
        }

        $attachments = $completion->context['attachments'] ?? [];

        return $this->success([
            'ai_origin' => [
                'prompt' => (string) $completion->form_prompt,
                // Names and types only. Owners do not get retained-file access;
                // this is a record of what was sent, not an offer to open it.
                'attachments' => array_values(array_map(
                    static fn ($attachment) => [
                        'name' => (string) ($attachment['name'] ?? ''),
                        'mime_type' => (string) ($attachment['mime_type'] ?? ''),
                        'size' => (int) ($attachment['size'] ?? 0),
                    ],
                    is_array($attachments) ? $attachments : [],
                )),
                'created_at' => optional($completion->created_at)->toIso8601String(),
            ],
        ]);
    }

    public function show(AiFormCompletion $aiFormCompletion)
    {
        if (!$aiFormCompletion->isReadableBy(request()->user())) {
            return $this->error([
                'message' => trans('messages.ai_form.unauthorized'),
            ], 403);
        }

        return $this->success([
            'message' => trans('messages.ai_form.ready'),
            'ai_form_completion' => $aiFormCompletion,
        ]);
    }

    public function generateFields(AiGenerateFieldsRequest $request)
    {
        $formId = $this->authorizedFormId($request);
        $workspace = $formId !== null ? Form::findOrFail($formId)->workspace : null;
        $contextWorkspace = $workspace ?? $request->aiWorkspace();
        $completion = $this->completionAcceptance->accept($request->user(), [
            'type' => AiFormCompletion::TYPE_FIELDS,
            'form_prompt' => $request->input('fields_prompt'),
            'form_id' => $formId,
            'context' => $request->input('current_form_structure'),
            'generation_params' => $this->withPlanCapabilities(
                $request->input('generation_params', []),
                $request->user(),
                $workspace ?? (PlanPolicy::workspaceUnderContract($contextWorkspace) ? $contextWorkspace : null),
            ),
            'ip' => $request->ip(),
            'user_id' => $request->user()->id,
        ], $contextWorkspace);

        return $this->success([
            'message' => trans('messages.ai_form.generating'),
            'ai_form_completion_id' => $completion->id,
            'ai_usage' => $this->aiUsage($request->user(), $contextWorkspace),
        ]);
    }

    public function generateFormula(AiGenerateFormulaRequest $request)
    {
        $formId = $this->authorizedFormId($request);
        $workspace = $formId !== null ? Form::findOrFail($formId)->workspace : $request->aiWorkspace();
        $completion = $this->completionAcceptance->accept($request->user(), [
            'type' => AiFormCompletion::TYPE_FORMULA,
            'form_prompt' => $request->input('formula_prompt'),
            'form_id' => $formId,
            'context' => $request->input('context', []),
            'ip' => $request->ip(),
            'user_id' => $request->user()->id,
        ], $workspace);

        return $this->success([
            'message' => trans('messages.ai_formula.working'),
            'ai_form_completion_id' => $completion->id,
            'ai_usage' => $this->aiUsage($request->user(), $workspace),
        ]);
    }

    /**
     * One turn of the editor's conversational form assistant.
     *
     * The form travels in the request rather than being loaded here on purpose:
     * the author is talking about the form on their screen, which routinely
     * holds unsaved edits. See `AiChatFormRequest` for how that input is
     * bounded.
     */
    public function chat(AiChatFormRequest $request)
    {
        $formId = $this->authorizedFormId($request);
        $workspace = $formId !== null
            ? Form::findOrFail($formId)->workspace
            : $this->chatWorkspace($request);
        $params = $this->withPlanCapabilities($request->input('generation_params', []), $request->user(), $workspace);
        $params['field_limit'] = $workspace
            ? PlanPolicy::workspaceLimit($workspace, 'fields_per_form')
            : PlanPolicy::fieldsPerFormAllowance($request->user());

        $completion = $this->completionAcceptance->accept($request->user(), [
            'type' => AiFormCompletion::TYPE_FORM_CHAT,
            'form_prompt' => (string) $request->input('chat_prompt', ''),
            'form_id' => $formId,
            'context' => [
                'form' => $request->input('current_form_structure', []),
                'focus_field_ids' => $request->input('focus_field_ids', []),
                'history' => $request->input('history', []),
                'workspace_id' => $workspace?->id,
                'attachments' => array_map(
                    static fn ($attachment) => $attachment->toArray(),
                    $this->attachments->resolve($request->input('attachment_ids', []), $request->user()),
                ),
            ],
            'generation_params' => $params,
            // Present when the turn acts on a scan the author just uploaded.
            // The read was charged; this turn rides on it. See the migration
            // adding the column.
            'source_completion_id' => $request->input('source_completion_id'),
            'ip' => $request->ip(),
            'user_id' => $request->user()->id,
        ], $workspace);

        return $this->success([
            'message' => trans('messages.ai_form_chat.working'),
            'ai_form_completion_id' => $completion->id,
            // The charge for this turn has already been taken, so the counter
            // returned here is the one the author has left *after* it. A
            // conversation is the easiest way in the product to spend an
            // allowance without noticing, and the billing screen is three
            // clicks away — saying it here is what keeps "it just stopped
            // working" from being the first sign.
            'ai_usage' => $this->aiUsage($request->user(), $workspace),
        ]);
    }

    private function chatWorkspace(Request $request): ?Workspace
    {
        if (! $request->filled('workspace_id')) {
            return null;
        }

        $workspace = $request->user()->workspaces()->findOrFail((int) $request->input('workspace_id'));
        $this->authorize('create', [Form::class, $workspace]);

        return $workspace;
    }

    /**
     * The author's monthly AI position, for a surface that wants to show it
     * before spending anything.
     *
     * Its own endpoint rather than a field on the user or workspace payload:
     * the figure moves with every generation anywhere in the product, and one
     * baked into a cached resource would be stale exactly when it matters —
     * on the turn that runs out.
     */
    public function usage(Request $request)
    {
        // The workspace on screen, when the client names one: inside an
        // organisation's workspace the figure is the organisation's pool.
        $workspace = AiWorkspaceContext::resolve($request->user(), null, $request->query('workspace_id'));

        return $this->success([
            'ai_usage' => $this->aiUsage($request->user(), $workspace),
            'ai_limits' => $this->aiLimits($request->user(), $workspace),
        ]);
    }

    /**
     * What this account may attach to one AI request.
     *
     * Sent to the client so the picker can refuse a file before it is uploaded
     * rather than after. A limit the browser does not know is a limit the
     * author discovers by waiting for a 12MB upload to fail.
     *
     * Separate from `ai_usage` because that payload is null on an unlimited
     * tier and on self-hosted installs - both of which still have a per-file
     * ceiling and a combined-size ceiling to respect.
     */
    private function aiLimits(User $user, ?Workspace $workspace = null): array
    {
        return [
            'document_conversion' => DocumentConversionLimits::toArray(),
            'attachments_per_request' => PlanPolicy::aiAttachmentsAllowance($user, $workspace)
                ?? AiAttachmentTypes::MAX_FILES_CEILING,
            'attachment_max_bytes' => AiAttachmentTypes::MAX_KILOBYTES_PER_FILE * 1024,
            'attachments_total_max_bytes' => AiAttachmentTypes::MAX_TOTAL_KILOBYTES * 1024,
            'attachments_target_plan' => pricing_enabled()
                ? PlanPolicy::minimumTierForLimit(
                    'ai_attachments_per_request',
                    (int) (PlanPolicy::aiAttachmentsAllowance($user, $workspace) ?? 0) + 1,
                    PlanPolicy::tierForActor($user, $workspace),
                )
                : null,
        ];
    }

    /**
     * The author's monthly AI position, or null when there is nothing to show:
     * a self-hosted install meters nothing, and an unlimited tier has no figure
     * to count down.
     */
    private function aiUsage(User $user, ?Workspace $workspace = null): ?array
    {
        return AiUsagePayload::for($user, $workspace);
    }

    /**
     * Resolve optional edit context without letting a caller file prompts under
     * a form they cannot modify.
     */
    private function authorizedFormId(Request $request): ?int
    {
        if (!$request->filled('form_id')) {
            return null;
        }

        $form = Form::findOrFail((int) $request->input('form_id'));
        $this->authorize('update', $form);

        return $form->id;
    }
}
