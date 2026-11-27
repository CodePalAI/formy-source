<?php

namespace App\Http\Controllers\Studio;

use App\Http\Requests\Studio\StudioDocumentIndexRequest;
use App\Http\Requests\Studio\StudioUploadRequest;
use App\Http\Resources\Studio\StudioDocumentResource;
use App\Http\Resources\Studio\StudioDocumentVersionResource;
use App\Jobs\Studio\InspectStudioDocument;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use App\Models\Studio\StudioRunItem;
use App\Models\Workspace;
use App\Service\Studio\StudioAudit;
use App\Service\Studio\StudioFormImporter;
use App\Service\Studio\Engine\DocsEngineException;
use App\Service\Studio\Engine\StudioStartingException;
use App\Service\Studio\StudioLibrary;
use App\Service\Studio\StudioOriginalFormat;
use App\Service\Studio\StudioPageRenderer;
use App\Service\Studio\StudioStorage;
use App\Service\Studio\StudioUploader;
use App\Service\Studio\StudioVersioning;
use App\Service\Studio\StudioVersionNumbers;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * The library: list with health stats, upload, detail with versions,
 * download, rollback to any version, soft delete.
 */
class StudioDocumentController extends StudioController
{
    public function index(StudioDocumentIndexRequest $request, Workspace $workspace, StudioLibrary $library)
    {
        $query = $library->query($workspace, $request->filters());

        // "Select all N matching": every id behind the current filter, so
        // the client can send an explicit selection to a run or an export.
        if ($request->boolean('ids_only')) {
            $total = (clone $query)->count();

            return response()->json([
                'ids' => (clone $query)->limit(StudioDocumentIndexRequest::MAX_IDS)->pluck('id'),
                'total' => $total,
                'truncated' => $total > StudioDocumentIndexRequest::MAX_IDS,
            ]);
        }

        // The whole library in one compact answer, for the library map.
        if ($request->input('view') === 'index') {
            $index = $library->index($workspace);
            $response = response()->json($index['body'])->setEtag($index['etag']);
            // Turns the answer into an empty 304 when the client has this one.
            $response->isNotModified($request);

            return $response;
        }

        $documents = $library->withListRelations($query)->paginate((int) $request->integer('per_page', 50));
        // Each row's current version and count as people number them.
        StudioVersionNumbers::apply($documents->getCollection());

        return StudioDocumentResource::collection($documents)->additional([
            'stats' => $library->publicStats($workspace),
            'folders' => $library->folders($workspace),
        ]);
    }

    public function store(StudioUploadRequest $request, Workspace $workspace, StudioUploader $uploader): JsonResponse
    {
        $user = $this->user($request);
        $accepted = [];
        $rejected = [];

        foreach (array_values((array) $request->file('files', [])) as $index => $file) {
            $name = (string) $file->getClientOriginalName();
            $result = $uploader->store($workspace, $user, $file, $request->folderFor($index, $name));

            if (isset($result['document'])) {
                $accepted[] = [
                    'index' => $index,
                    'filename' => $name,
                    'document' => (new StudioDocumentResource($result['document']))->resolve($request),
                ];

                continue;
            }

            $rejected[] = [
                'index' => $index,
                'filename' => $name,
                'code' => $result['code'],
                'message' => $result['message'],
                'duplicate_of' => $result['duplicate_of'] ?? null,
            ];
        }

        return $this->success([
            'message' => trans_choice('studio.upload.accepted', count($accepted), ['count' => count($accepted)]),
            'accepted' => $accepted,
            'rejected' => $rejected,
        ]);
    }

    public function show(Request $request, Workspace $workspace, string $document): JsonResponse
    {
        $document = $this->document($workspace, $document);
        $document->load(['currentVersion', 'versions' => fn ($query) => $query->with(['creator:id,name', 'run:id,instruction'])->orderByDesc('number')]);
        $numbers = StudioVersionNumbers::of([$document->id])[$document->id];
        StudioVersionNumbers::apply([$document]);

        foreach ($document->versions as $version) {
            $version->setRelation('document', $document);
        }
        // The versions that reached the library, newest first; a run's result
        // nobody approved is a proposal under it, with no number.
        $versions = $document->versions->filter(fn (StudioDocumentVersion $version) => $version->displayNumber !== null)
            ->sortByDesc(fn (StudioDocumentVersion $version) => $version->displayNumber)->values();
        $storage = app(StudioStorage::class);
        $proposals = $document->versions->filter(fn (StudioDocumentVersion $version) => isset($numbers['proposals'][(string) $version->id]))
            ->map(function (StudioDocumentVersion $version) use ($numbers, $storage) {
                $state = $numbers['proposals'][(string) $version->id]['state'];

                return [
                    'id' => $version->id,
                    'run' => $version->run === null ? null : ['id' => $version->run->id, 'instruction' => $version->run->instruction],
                    'state' => $state,
                    'label_he' => trans('studio.document.proposal.' . $state, [], 'he'),
                    'thumbnail_url' => $storage->urlOrNull($version->thumbnail_path, 60),
                    'created_at' => optional($version->created_at)->toIso8601String(),
                ];
            })->values();

        $runs = StudioRunItem::query()
            ->where('document_id', $document->id)
            ->where('is_preview', false)
            // A run hidden from the lists is hidden here too.
            ->whereHas('run', fn ($run) => $run->whereNull('hidden_at'))
            ->with('run:id,instruction,status,created_at')
            ->latest()
            ->limit(20)
            ->get()
            ->filter(fn (StudioRunItem $item) => $item->run !== null)
            ->map(fn (StudioRunItem $item) => [
                'id' => $item->run->id,
                'instruction' => $item->run->instruction,
                'status' => $item->run->status,
                'created_at' => optional($item->run->created_at)->toIso8601String(),
                'item' => ['id' => $item->id, 'status' => $item->status, 'grade' => $item->grade],
            ])
            ->values();

        $data = (new StudioDocumentResource($document))->resolve($request);
        $text = $document->currentVersion?->text_excerpt;

        return response()->json(['document' => $data + [
            'versions' => StudioDocumentVersionResource::collection($versions)->resolve($request),
            'proposals' => $proposals,
            'text_excerpt' => $text === null ? null : mb_substr($text, 0, 3000),
            'runs' => $runs,
        ]]);
    }

    /**
     * A short-lived link to one version's file, in the format the document
     * was uploaded in: a changed DOC (a DOCX version) is converted back, or
     * goes out as the DOCX with `conversion: "failed"` and a message. JSON by
     * default, because the client authenticates with a header a browser
     * navigation cannot carry; `?redirect=1` answers with the redirect itself.
     */
    public function download(Request $request, Workspace $workspace, string $document, string $version, StudioStorage $storage, StudioOriginalFormat $original)
    {
        $document = $this->document($workspace, $document);
        $version = $this->version($document, $version);

        abort_unless($storage->exists($version->storage_path), 404, trans('studio.document.file_missing'));

        $file = $original->file($document, $version);
        StudioVersionNumbers::mark($version, StudioVersionNumbers::of([$document->id])[$document->id]);
        $name = StudioStorage::safeFilename(match (true) {
            // A run's result nobody approved: a proposal, with no number.
            $version->displayNumber === null => trans('studio.document.proposal_filename', ['title' => $document->title], 'he'),
            $version->displayNumber === 1 => $document->original_filename,
            default => $document->title . ' v' . $version->displayNumber,
        }, $file['format']);
        $link = $storage->temporaryUrl($file['path'], $name);

        StudioAudit::record(StudioAudit::DOWNLOADED, $workspace->id, $this->user($request), $document, [
            'document_id' => $document->id,
            'version_id' => $version->id,
            'version' => $version->displayNumber,
            'format' => $file['format'],
            'conversion' => $file['conversion'],
        ]);

        if ($request->boolean('redirect')) {
            return redirect()->away($link['url']);
        }

        return response()->json($link + [
            'file_name' => $name,
            'format' => $file['format'],
            'conversion' => $file['conversion'],
            // Converted, and the engine's check of the DOC found a difference worth a look.
            'flagged' => $file['flagged'],
            'message' => match (true) {
                $file['conversion'] === null => null,
                $file['flagged'] => trans('studio.export.download_converted_flagged'),
                $file['conversion'] === StudioOriginalFormat::CONVERTED => trans('studio.export.download_converted'),
                $file['conversion'] === StudioOriginalFormat::KEPT_DOCX => trans('studio.export.download_' . StudioOriginalFormat::noteKey($file)),
                $file['conversion'] === StudioOriginalFormat::UNAVAILABLE => trans('studio.export.download_conversion_unavailable'),
                default => trans('studio.export.download_conversion_failed'),
            },
        ]);
    }

    /**
     * Page images of one version, rendered once by the engine and kept.
     */
    public function pages(Request $request, Workspace $workspace, string $document, string $version, StudioPageRenderer $renderer): JsonResponse
    {
        $document = $this->document($workspace, $document);
        $version = $this->version($document, $version);

        try {
            return response()->json(['pages' => $renderer->pages($document, $version)]);
        } catch (DocsEngineException $exception) {
            if ($exception->isStarting()) {
                StudioStartingException::answered('pages');
            }

            return response()->json([
                'message' => $exception->userMessage(),
                'code' => $exception->errorCode,
                'pages' => [],
            ], 503);
        }
    }

    public function rollback(Request $request, Workspace $workspace, string $document, StudioVersioning $versioning): JsonResponse
    {
        $document = $this->document($workspace, $document);
        $data = $request->validate(['version_id' => ['required', 'string']]);
        $version = $this->version($document, $data['version_id']);
        $previous = $document->current_version_id;
        // Only a version that reached the library: the history is no way around approving a run.
        StudioVersionNumbers::mark($version, StudioVersionNumbers::of([$document->id])[$document->id]);
        abort_if($version->displayNumber === null, 422, trans('studio.document.restore_not_applied'));

        $versioning->makeCurrent($document, $version);

        StudioAudit::record(StudioAudit::DOCUMENT_ROLLED_BACK, $workspace->id, $this->user($request), $document, [
            'document_id' => $document->id,
            'from_version_id' => $previous,
            'to_version_id' => $version->id,
            'to_version' => $version->displayNumber,
        ]);

        return $this->showFresh($request, $workspace, $document, trans('studio.document.rolled_back', ['number' => $version->displayNumber]));
    }

    public function reinspect(Request $request, Workspace $workspace, string $document): JsonResponse
    {
        $document = $this->document($workspace, $document);
        abort_if($document->current_version_id === null, 404, trans('studio.document.version_not_found'));

        $document->forceFill(['inspection_status' => StudioDocument::INSPECTION_PENDING, 'inspection_error' => null])->save();
        InspectStudioDocument::dispatch($document->current_version_id);

        return $this->success(['message' => trans('studio.document.reinspect_queued')]);
    }

    /**
     * The form made an online form, as "ייבוא מסמכים" would: read and built
     * as a draft. Progress is `POST /forms/bulk-import/{workspace}/status`
     * with the completion id.
     */
    public function importForm(Request $request, Workspace $workspace, string $document, StudioFormImporter $importer): JsonResponse
    {
        // The same gates as the bulk import it rides on, and as creating a
        // form: a member who may write forms (an API token needs forms-write).
        $this->authorize('ownsWorkspace', $workspace);
        $this->authorize('create', [\App\Models\Forms\Form::class, $workspace]);
        $document = $this->document($workspace, $document);
        $completion = $importer->import($workspace, $this->user($request), $document, $request->ip());

        return response()->json([
            'message' => trans('studio.import.queued'),
            'completion_id' => $completion->id,
            'file_name' => $completion->form_prompt,
            'status' => $completion->status,
        ], 202);
    }

    public function destroy(Request $request, Workspace $workspace, string $document): JsonResponse
    {
        $document = $this->document($workspace, $document);
        $document->delete();

        StudioAudit::record(StudioAudit::DELETED, $workspace->id, $this->user($request), $document, [
            'document_id' => $document->id,
            'title' => $document->title,
        ]);

        return $this->success(['message' => trans('studio.document.deleted')]);
    }

    /** A version of this document, by id or by number. */
    private function version(StudioDocument $document, string $key): StudioDocumentVersion
    {
        $query = StudioDocumentVersion::query()->where('document_id', $document->id);

        if (Str::isUuid($key)) {
            $query->whereKey($key);
        } elseif (ctype_digit($key)) {
            $query->where('number', (int) $key);
        } else {
            abort(404, trans('studio.document.version_not_found'));
        }

        $version = $query->first();
        abort_if($version === null, 404, trans('studio.document.version_not_found'));

        return $version;
    }

    private function showFresh(Request $request, Workspace $workspace, StudioDocument $document, string $message): JsonResponse
    {
        $response = $this->show($request, $workspace, $document->id);
        $payload = $response->getData(true);

        return response()->json($payload + ['message' => $message]);
    }
}
