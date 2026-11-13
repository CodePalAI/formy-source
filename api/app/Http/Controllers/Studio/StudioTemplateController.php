<?php

namespace App\Http\Controllers\Studio;

use App\Http\Requests\Studio\StudioQuickTemplateRequest;
use App\Http\Requests\Studio\StudioTemplateAssetRequest;
use App\Http\Requests\Studio\StudioTemplateDescribeRequest;
use App\Http\Requests\Studio\StudioTemplateFileRequest;
use App\Http\Requests\Studio\UpdateStudioTemplateRequest;
use App\Http\Resources\Studio\StudioTemplateResource;
use App\Models\Studio\StudioTemplate;
use App\Models\Workspace;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\DocsEngineException;
use App\Service\Studio\Engine\StudioStartingException;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\Studio\StudioAiUsage;
use App\Service\Studio\StudioAudit;
use App\Service\Studio\StudioStorage;
use App\Service\Studio\StudioTemplateDescriber;
use App\Service\Studio\StudioTemplateReading;
use App\Service\Studio\StudioTemplateRenderer;
use App\Service\Studio\StudioTemplates;
use App\Service\Studio\StudioUploader;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * R2: the templates new forms are generated in. A Word file the
 * organisation already prints on (read by the engine into pages and parts,
 * with the region a form's content goes into), a quick template built from a
 * few fields with a live preview, Formy's neutral one, and their management.
 */
class StudioTemplateController extends StudioController
{
    public function index(Request $request, Workspace $workspace, StudioTemplates $templates): JsonResponse
    {
        return response()->json(['data' => StudioTemplateResource::collection($templates->list($workspace))->resolve($request)]);
    }

    public function show(Request $request, Workspace $workspace, string $template, StudioTemplates $templates): JsonResponse
    {
        return $this->detail($request, $templates->find($workspace, $template));
    }

    /** A Word file as a new template: 202, read in the background; poll `show`. */
    public function storeWord(StudioTemplateFileRequest $request, Workspace $workspace, StudioTemplates $templates): JsonResponse
    {
        $template = $templates->createWord($workspace, $this->user($request), $request->file('file'), $request->input('name_he'));
        $this->audit($request, $workspace, $template, 'word');

        return $this->detail($request, $template->fresh() ?? $template, 202, ['message' => trans('studio.template.uploaded')]);
    }

    /** A new file for a Word template: 202, read again. */
    public function replaceFile(StudioTemplateFileRequest $request, Workspace $workspace, string $template, StudioTemplates $templates): JsonResponse
    {
        $template = $templates->replaceFile($templates->find($workspace, $template), $request->file('file'));
        $this->audit($request, $workspace, $template, 'file');

        return $this->detail($request, $template->fresh() ?? $template, 202, ['message' => trans('studio.template.uploaded')]);
    }

    public function storeQuick(StudioQuickTemplateRequest $request, Workspace $workspace, StudioTemplates $templates): JsonResponse
    {
        $template = $templates->createQuick($workspace, $this->user($request), $request->fields());
        $this->audit($request, $workspace, $template, 'quick');

        return $this->detail($request, $template, 201);
    }

    /** The quick builder's live preview: a sample form in the fields as they are now. */
    public function quickPreview(StudioQuickTemplateRequest $request, Workspace $workspace, StudioTemplates $templates, StudioTemplateRenderer $renderer): JsonResponse
    {
        // The draft reads its pictures from the storage, before any drawing: a failure there is said the same way.
        $draft = $this->orUnavailable(fn () => $templates->draft($workspace, $request->fields()), trans('studio.template.preview_failed'));

        return $this->pages($request, $renderer, $draft);
    }

    /** "Describe in words": the builder's fields a person's few words set, and what changed, in Hebrew. */
    public function describe(StudioTemplateDescribeRequest $request, Workspace $workspace, StudioTemplateDescriber $describer, StudioAiUsage $usage): JsonResponse
    {
        // Not offered until switched on (studio:describe --on): said politely, never an error of the person's.
        abort_unless(StudioTemplateDescriber::available(), 409, trans('studio.template.describe.unavailable'));

        $text = (string) $request->input('text', '');
        $user = $this->user($request);
        $key = null;
        // Words to read are a request to the model, charged as one; nothing to read is no call, and free.
        if (StudioTemplateDescriber::needsModel($text)) {
            $key = $usage->charge($workspace, $user, EnterpriseAiQuota::OP_STUDIO_DESCRIBE, StudioAiUsage::describeKey((string) Str::uuid()), [
                'source_type' => 'studio_template_describe',
            ])?->idempotency_key;
            StudioAudit::record(StudioAudit::CHAT_ASKED, $workspace->id, $user, null, [
                'surface' => 'template_describe',
                'length' => mb_strlen(trim($text)),
            ]);
        }

        try {
            $described = StudioAiUsage::within($user->id, $workspace->id, fn () => $describer->describe($text, (array) $request->input('fields', [])));
        } catch (Throwable $exception) {
            if ($key !== null) {
                $usage->refund($key, 'model_failed');
            }

            throw $exception;
        }

        return response()->json($described);
    }

    /** A sample form in the template, as it would be generated. */
    public function test(Request $request, Workspace $workspace, string $template, StudioTemplates $templates, StudioTemplateRenderer $renderer): JsonResponse
    {
        $template = $templates->find($workspace, $template);
        abort_if($template->statusName() === StudioTemplate::STATUS_ANALYZING, 409, trans('studio.template.analyzing'));
        abort_if($template->statusName() === StudioTemplate::STATUS_FAILED, 422, trans('studio.template.failed'));
        if ($template->isWord()) {
            $templates->assertWordTemplates();
            $templates->assertPlaceMarked($template);
        }

        return $this->pages($request, $renderer, $template);
    }

    public function update(UpdateStudioTemplateRequest $request, Workspace $workspace, string $template, StudioTemplates $templates): JsonResponse
    {
        $template = $templates->update($templates->find($workspace, $template), $request->changes());
        $this->audit($request, $workspace, $template, 'update');

        return $this->detail($request, $template);
    }

    public function duplicate(Request $request, Workspace $workspace, string $template, StudioTemplates $templates): JsonResponse
    {
        $copy = $templates->duplicate($templates->find($workspace, $template), $this->user($request));
        $this->audit($request, $workspace, $copy, 'duplicate');

        return $this->detail($request, $copy, 201);
    }

    public function destroy(Request $request, Workspace $workspace, string $template, StudioTemplates $templates): Response
    {
        $template = $templates->find($workspace, $template);
        $templates->delete($template);

        StudioAudit::record(StudioAudit::TEMPLATE_DELETED, $workspace->id, $this->user($request), $template, [
            'template_id' => $template->id,
            'name' => $template->name,
            'kind' => $template->kindName(),
        ]);

        return response()->noContent();
    }

    /** A logo for a quick template: 201 `{asset_id, url}`. */
    public function storeAsset(StudioTemplateAssetRequest $request, Workspace $workspace, StudioTemplates $templates): JsonResponse
    {
        return response()->json($templates->storeAsset($workspace, $request->file('file')), 201);
    }

    /**
     * The template API from before kinds: a name, settings, and optionally a
     * base DOCX and a logo, in one call.
     */
    public function store(Request $request, Workspace $workspace, StudioStorage $storage, StudioTemplates $templates): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'settings' => ['nullable', 'array'],
            'settings.*' => ['nullable'],
            'is_default' => ['nullable', 'boolean'],
            'base_docx' => ['nullable', 'file', 'max:' . (int) config('studio.upload.max_kilobytes', 25 * 1024)],
            'logo' => ['nullable', 'file', 'max:2048', 'mimes:png,jpg,jpeg'],
        ]);
        $templates->assertRoom($workspace);

        // Text, a switch or the lines under the name; never a file's path, which only the server sets.
        $settings = array_filter(
            array_intersect_key((array) ($data['settings'] ?? []), array_flip(StudioTemplate::requestSettingsKeys())),
            static fn ($value, string $key) => $key === 'administration_lines'
                ? is_array($value) && array_is_list($value) && collect($value)->every(static fn ($line) => is_string($line))
                : is_scalar($value),
            ARRAY_FILTER_USE_BOTH,
        );

        $template = new StudioTemplate([
            'workspace_id' => $workspace->id,
            'name' => $data['name'],
            'settings' => $settings,
            'is_default' => (bool) ($data['is_default'] ?? false),
            'created_by' => $this->user($request)->id,
        ]);
        $template->id = $template->newUniqueId();

        if ($request->hasFile('base_docx')) {
            $file = $request->file('base_docx');
            abort_unless(StudioUploader::detectFormat((string) $file->getRealPath()) === 'docx', 422, trans('studio.upload.unsupported'));
            $path = $storage->templatePath($workspace->id, $template->id, 'template.docx');
            $storage->put($path, (string) file_get_contents((string) $file->getRealPath()));
            $template->base_docx_path = $path;
        }

        if ($request->hasFile('logo')) {
            $logo = $request->file('logo');
            $path = $storage->templatePath($workspace->id, $template->id, 'logo.' . Str::lower($logo->getClientOriginalExtension() ?: 'png'));
            $storage->put($path, (string) file_get_contents((string) $logo->getRealPath()));
            $template->settings = array_merge((array) $template->settings, ['logo_path' => $path]);
        }

        if ($template->is_default) {
            StudioTemplate::forWorkspace($workspace)->update(['is_default' => false]);
        }

        $template->save();

        return response()->json(['template' => (new StudioTemplateResource($template))->resolve($request)], 201);
    }

    /**
     * @param  array<string, mixed>  $extra
     */
    private function detail(Request $request, StudioTemplate $template, int $status = 200, array $extra = []): JsonResponse
    {
        return response()->json(['template' => StudioTemplateResource::detail($template)->resolve($request)] + $extra, $status);
    }

    /** Sample pages, or a Hebrew reason with none when the engine cannot draw them now. */
    private function pages(Request $request, StudioTemplateRenderer $renderer, StudioTemplate $template): JsonResponse
    {
        try {
            $drawnFrom = is_array($template->analysis) ? array_diff_key($template->analysis, ['sample_warnings' => true]) : null;
            $sample = $renderer->sample($template, null, $this->drawingGuard($request));
            $drawn = (array) ($sample['warnings'] ?? []);
            // A saved Word template keeps what its last sample said, for its card.
            if ($template->exists && $template->isWord() && $drawnFrom !== null) {
                $template->forceFill(['analysis' => ['sample_warnings' => $drawn] + $template->analysis]);
                $this->keepSampleWarnings($template, $drawnFrom, $drawn);
            }

            return response()->json([
                'pages' => $sample['pages'],
                // Where the engine drew each group, when it says so; else none.
                'parts' => $sample['parts'],
                'styles_available' => app(DocsEngineClient::class)->drawsTemplateStyles(),
                'describe_available' => StudioTemplateDescriber::available(),
                // What is worth saying about the template and this sample, each with its next step.
                'warnings' => StudioTemplateReading::warnings($template, $template->isWord() ? [] : $drawn),
            ]);
        } catch (DocsEngineException $exception) {
            Log::info('Studio template preview failed', ['template_id' => $template->id, 'code' => $exception->errorCode, 'error' => $exception->getMessage()]);
            if ($exception->isStarting()) {
                StudioStartingException::answered('template preview');
            }

            return $this->previewFailed($exception->errorCode);
        } catch (Throwable $exception) {
            if (self::answers($exception)) {
                throw $exception;
            }
            // Anything else on the way (a picture the storage cannot give now): the same answer, reported.
            report($exception);

            return $this->previewFailed('unexpected');
        }
    }

    /**
     * What a sample said, kept on the template as it is now, and only when
     * nothing else of it changed while the sample was drawn (up to 45 s): a
     * part marked or a file read again in the meantime stays, and its own
     * sample says what it says.
     *
     * @param  array<string, mixed>  $drawnFrom  the template's reading the sample was drawn from
     * @param  list<string>  $drawn
     */
    private function keepSampleWarnings(StudioTemplate $template, array $drawnFrom, array $drawn): void
    {
        DB::transaction(function () use ($template, $drawnFrom, $drawn) {
            $now = StudioTemplate::query()->whereKey($template->id)->lockForUpdate()->first();
            $analysis = $now?->analysis;
            if (! is_array($analysis) || array_diff_key($analysis, ['sample_warnings' => true]) != $drawnFrom || ($analysis['sample_warnings'] ?? []) === $drawn) {
                return;
            }
            $now->forceFill(['analysis' => ['sample_warnings' => $drawn] + $analysis])->save();
        });
    }

    private function previewFailed(?string $code): JsonResponse
    {
        return response()->json([
            'message' => trans('studio.template.preview_failed'),
            'code' => $code,
            'pages' => [],
            // What the builder offers does not wait for the engine.
            'describe_available' => StudioTemplateDescriber::available(),
        ], 503);
    }

    private function audit(Request $request, Workspace $workspace, StudioTemplate $template, string $change): void
    {
        StudioAudit::record(StudioAudit::TEMPLATE_SAVED, $workspace->id, $this->user($request), $template, [
            'template_id' => $template->id,
            'kind' => $template->kindName(),
            'change' => $change,
        ]);
    }
}
