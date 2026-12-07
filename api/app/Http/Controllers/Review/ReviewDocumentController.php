<?php

namespace App\Http\Controllers\Review;

use App\Http\Requests\Review\ReviewUploadRequest;
use App\Jobs\Review\RunProposalReview;
use App\Models\Review\ReviewDocument;
use App\Models\Workspace;
use App\Service\Review\ReviewEraser;
use App\Service\Review\ReviewPersister;
use App\Service\Review\ReviewPresenter;
use App\Service\Review\ReviewUploader;
use App\Service\Review\ReviewValidators;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * The queue (list, drop, delete) and one review (its answer, the agent
 * message, a re-check with a corrected file, a retry).
 */
class ReviewDocumentController extends ReviewController
{
    public function index(Request $request, Workspace $workspace, ReviewPresenter $presenter): JsonResponse
    {
        $request->validate([
            'status' => ['nullable', Rule::in(['processing', 'done', 'failed'])],
            'verdict' => ['nullable', Rule::in(ReviewDocument::VERDICTS)],
            'q' => ['nullable', 'string', 'max:120'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $query = ReviewDocument::query()->forWorkspace($workspace)->with('findings:id,document_id,page,locations,severity,status')->latest();
        match ($request->input('status')) {
            'processing' => $query->whereIn('status', [ReviewDocument::STATUS_QUEUED, ReviewDocument::STATUS_PROCESSING]),
            'done' => $query->where('status', ReviewDocument::STATUS_DONE),
            'failed' => $query->where('status', ReviewDocument::STATUS_FAILED),
            default => null,
        };
        if ($request->filled('verdict')) {
            $query->where('status', ReviewDocument::STATUS_DONE)->where('verdict', $request->input('verdict'));
        }
        $q = trim((string) $request->input('q', ''));
        if ($q !== '') {
            $digits = preg_replace('/\D+/', '', $q) ?? '';
            $query->where(function ($where) use ($q, $digits) {
                $where->where('search_terms', 'like', '%' . addcslashes($q, '%_\\') . '%');
                if (strlen($digits) >= 5 && strlen($digits) <= 10) {
                    // An ID number is searched by its keyed hash; it is never stored in clear.
                    $where->orWhere('search_terms', 'like', '%id:' . ReviewValidators::idHash($digits) . '%');
                }
            });
        }

        $page = $query->paginate((int) $request->integer('per_page', 30));

        return response()->json([
            'data' => collect($page->items())->map(fn (ReviewDocument $document) => $presenter->item($document))->values(),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'total' => $page->total(),
            ],
            'counts' => $this->counts($workspace),
        ]);
    }

    public function store(ReviewUploadRequest $request, Workspace $workspace, ReviewUploader $uploader, ReviewPresenter $presenter): JsonResponse
    {
        $user = $this->user($request);
        $accepted = [];
        $rejected = [];
        foreach (array_values((array) $request->file('files', [])) as $index => $file) {
            $result = $uploader->store($workspace, $user, $file);
            if (isset($result['document'])) {
                $accepted[] = [
                    'index' => $index,
                    'filename' => (string) $file->getClientOriginalName(),
                    'duplicate' => (bool) ($result['duplicate'] ?? false),
                    'document' => $presenter->item($result['document']),
                ];
            } else {
                $rejected[] = [
                    'index' => $index,
                    'filename' => (string) $file->getClientOriginalName(),
                    'code' => $result['code'],
                    'message' => $result['message'],
                ];
            }
        }

        return response()->json([
            'message' => trans_choice('review.upload.accepted', count($accepted), ['count' => count($accepted)]),
            'accepted' => $accepted,
            'rejected' => $rejected,
        ], $accepted === [] ? 422 : 201);
    }

    public function show(Request $request, Workspace $workspace, string $document, ReviewPresenter $presenter): JsonResponse
    {
        return response()->json(['document' => $presenter->detail($this->document($workspace, $document))]);
    }

    /** The agent message as staff edited it. */
    public function update(Request $request, Workspace $workspace, string $document, ReviewPresenter $presenter): JsonResponse
    {
        $data = $request->validate(['agent_message_he' => ['required', 'string', 'max:6000']]);
        $model = $this->document($workspace, $document);
        $model->forceFill([
            'agent_message_he' => ReviewValidators::redactCards($data['agent_message_he']),
            'agent_message_edited_at' => now(),
        ])->save();

        return response()->json(['document' => $presenter->detail($model)]);
    }

    /**
     * "מחיקה עכשיו": the PDF, its thumbnails and every finding go now; the
     * row stays as a tombstone with no content until the purge removes it.
     */
    public function destroy(Request $request, Workspace $workspace, string $document, ReviewEraser $eraser): JsonResponse
    {
        $eraser->erase($this->document($workspace, $document));

        return response()->json(['message' => trans('review.document.deleted')]);
    }

    /** A corrected version of the proposal, checked and compared with this one. */
    public function recheck(ReviewUploadRequest $request, Workspace $workspace, string $document, ReviewUploader $uploader, ReviewPresenter $presenter): JsonResponse
    {
        $previous = $this->document($workspace, $document);
        $file = array_values((array) $request->file('files', []))[0] ?? null;
        abort_if($file === null, 422, trans('review.upload.no_files'));
        $result = $uploader->store($workspace, $this->user($request), $file, $previous);
        if (! isset($result['document'])) {
            return response()->json(['message' => $result['message'], 'code' => $result['code']], 422);
        }

        return response()->json(['document' => $presenter->item($result['document'])], 201);
    }

    /** Try a failed (or stuck) check again, on the file already stored. */
    public function retry(Request $request, Workspace $workspace, string $document, ReviewPresenter $presenter, ReviewPersister $persister): JsonResponse
    {
        $model = $this->document($workspace, $document);
        abort_unless($model->status === ReviewDocument::STATUS_FAILED, 422, trans('review.document.not_failed'));
        $model->forceFill([
            'status' => ReviewDocument::STATUS_QUEUED,
            'stage' => null,
            'error_code' => null,
            'error_message_he' => null,
            'progress' => ['pages_total' => $model->page_count, 'pages_done' => 0],
        ])->save();
        RunProposalReview::dispatch($model->id);

        return response()->json(['document' => $presenter->item($model->fresh())]);
    }

    /** @return array<string, int> */
    private function counts(Workspace $workspace): array
    {
        $rows = ReviewDocument::query()->forWorkspace($workspace)
            ->selectRaw('status, verdict, count(*) as n')
            ->groupBy('status', 'verdict')
            ->get();
        $counts = ['all' => 0, 'processing' => 0, 'blocked' => 0, 'review' => 0, 'ready' => 0, 'failed' => 0];
        foreach ($rows as $row) {
            $counts['all'] += (int) $row->n;
            if (in_array($row->status, [ReviewDocument::STATUS_QUEUED, ReviewDocument::STATUS_PROCESSING], true)) {
                $counts['processing'] += (int) $row->n;
            } elseif ($row->status === ReviewDocument::STATUS_FAILED) {
                $counts['failed'] += (int) $row->n;
            } elseif (isset($counts[(string) $row->verdict])) {
                $counts[(string) $row->verdict] += (int) $row->n;
            }
        }

        return $counts;
    }
}
