<?php

namespace App\Http\Controllers\Studio;

use App\Http\Resources\Studio\StudioDocumentResource;
use App\Models\Studio\StudioGeneratedForm;
use App\Models\Studio\StudioTemplate;
use App\Models\Workspace;
use App\Service\Studio\StudioAiUsage;
use App\Service\Studio\StudioFormGenerator;
use App\Service\Studio\StudioStorage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * R2: chat → form spec → DOCX + PDF in the template → the library.
 */
class StudioGenerateController extends StudioController
{
    public function store(Request $request, Workspace $workspace, StudioFormGenerator $generator, StudioStorage $storage): JsonResponse
    {
        $max = (int) config('studio.generate.max_messages', 40);
        $data = $request->validate([
            'template_id' => ['required', 'string', 'uuid'],
            'messages' => ['required', 'array', 'min:1', 'max:' . $max],
            'messages.*.role' => ['required', Rule::in(['user', 'assistant'])],
            'messages.*.content' => ['required', 'string', 'max:4000'],
            'generated_form_id' => ['nullable', 'string', 'uuid'],
            // One id per message, the same when it is sent again; the revision it was written against.
            'turn_id' => ['nullable', 'string', 'uuid'],
            'base_revision' => ['nullable', 'integer', 'min:0'],
        ]);

        $template = StudioTemplate::forWorkspace($workspace)->find($data['template_id']);
        abort_if($template === null, 404, trans('studio.template.not_found'));
        // A Word template is generated in once it has been read.
        abort_if($template->statusName() === StudioTemplate::STATUS_ANALYZING, 409, trans('studio.template.analyzing'));
        abort_if($template->statusName() === StudioTemplate::STATUS_FAILED, 422, trans('studio.template.failed'));
        if ($template->isWord()) {
            app(\App\Service\Studio\StudioTemplates::class)->assertWordTemplates();
            app(\App\Service\Studio\StudioTemplates::class)->assertPlaceMarked($template);
        }

        $form = null;
        if (isset($data['generated_form_id'])) {
            $form = StudioGeneratedForm::forWorkspace($workspace)->find($data['generated_form_id']);
            abort_if($form === null, 404, trans('studio.generate.not_found'));
        }

        $user = $this->user($request);
        $result = StudioAiUsage::within($user->id, $workspace->id, fn () => $generator->generate(
            $workspace,
            $user,
            $template,
            $form,
            array_map(static fn (array $message) => ['role' => $message['role'], 'content' => trim($message['content'])], $data['messages']),
            $data['turn_id'] ?? null,
            isset($data['base_revision']) ? (int) $data['base_revision'] : null,
        ));

        return $this->answer($result, $storage, ['turn_id' => $data['turn_id'] ?? null, 'replayed' => $result['replayed']]);
    }

    /**
     * "ניסיון נוסף" after a layout failure: the stored spec rendered again,
     * no model call, the revision unchanged.
     */
    public function render(Request $request, Workspace $workspace, string $generated, StudioFormGenerator $generator, StudioStorage $storage): JsonResponse
    {
        $data = $request->validate(['base_revision' => ['nullable', 'integer', 'min:0']]);
        $result = $generator->rerender($workspace, $this->generated($workspace, $generated), isset($data['base_revision']) ? (int) $data['base_revision'] : null);

        return $this->answer($result, $storage);
    }

    /**
     * The form as it now is, with the turn's reply; a 409 with the form as
     * it now is, and why nothing was applied, when the call conflicted.
     *
     * @param  array{form: StudioGeneratedForm, reply_he: ?string, error: ?string, conflict: ?string, replayed: bool}  $result
     * @param  array<string, mixed>  $extra
     */
    private function answer(array $result, StudioStorage $storage, array $extra = []): JsonResponse
    {
        $body = $this->shape($result['form'], $storage) + ['reply_he' => $result['reply_he'], 'error' => $result['error']];

        if ($result['conflict'] !== null) {
            return response()->json($body + [
                'conflict' => $result['conflict'],
                'message' => trans('studio.generate.conflict_' . $result['conflict']),
            ], 409);
        }

        return response()->json($body + $extra);
    }

    public function show(Request $request, Workspace $workspace, string $generated, StudioStorage $storage): JsonResponse
    {
        return response()->json($this->shape($this->generated($workspace, $generated), $storage));
    }

    public function save(Request $request, Workspace $workspace, string $generated, StudioFormGenerator $generator): JsonResponse
    {
        $form = $this->generated($workspace, $generated);
        abort_unless($form->status === StudioGeneratedForm::STATUS_READY && ! empty($form->files['docx']), 409, trans('studio.generate.not_ready'));

        $data = $request->validate(['folder' => ['nullable', 'string', 'max:500']]);
        $saved = $generator->save($workspace, $this->user($request), $form, $data['folder'] ?? null);

        return response()->json([
            'document' => (new StudioDocumentResource($saved['document']))->resolve($request),
            'paired_document' => $saved['paired'] === null ? null : (new StudioDocumentResource($saved['paired']))->resolve($request),
            'message' => trans('studio.generate.saved'),
        ], 201);
    }

    private function generated(Workspace $workspace, string $id): StudioGeneratedForm
    {
        abort_unless(Str::isUuid($id), 404, trans('studio.generate.not_found'));
        $form = StudioGeneratedForm::forWorkspace($workspace)->find($id);
        abort_if($form === null, 404, trans('studio.generate.not_found'));

        return $form;
    }

    /**
     * @return array<string, mixed>
     */
    private function shape(StudioGeneratedForm $form, StudioStorage $storage): array
    {
        $files = (array) ($form->files ?? []);

        return [
            'generated_form_id' => $form->id,
            'revision' => (int) $form->revision,
            'status' => $form->status,
            'template_id' => $form->template_id,
            'spec' => $form->spec,
            'chat' => $form->chat ?? [],
            'pages' => array_values(array_map(fn (array $page) => [
                'page' => (int) $page['page'],
                'url' => $storage->temporaryUrl($page['path'], null, 60)['url'],
            ], array_filter((array) ($files['pages'] ?? []), 'is_array'))),
            // Where the engine drew each section on those pages, from the same rendering; null when it said nothing of them.
            'sections' => is_array($files['sections'] ?? null) ? array_values($files['sections']) : null,
            'docx_url' => isset($files['docx']) ? $storage->temporaryUrl($files['docx'], ($form->spec['title'] ?? 'form') . '.docx', 60)['url'] : null,
            'pdf_url' => isset($files['pdf']) ? $storage->temporaryUrl($files['pdf'], ($form->spec['title'] ?? 'form') . '.pdf', 60)['url'] : null,
            'document_id' => $form->document_id,
            // What the engine could not render as asked, in its words.
            'warnings' => array_values((array) ($files['warnings'] ?? [])),
            // The same, in Hebrew, each with its next step.
            'warnings_he' => \App\Service\Studio\StudioTemplateReading::engineWarnings((array) ($files['warnings'] ?? [])),
        ];
    }
}
