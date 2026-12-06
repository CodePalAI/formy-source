<?php

namespace App\Http\Controllers\Review;

use App\Models\Review\ReviewDocument;
use App\Models\Review\ReviewFinding;
use App\Models\Workspace;
use App\Service\Review\ReviewPresenter;
use App\Service\Review\ReviewSummarizer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * Staff's say on one finding: not a problem (with the reason, kept for the
 * audit), back to open, or seen. Dismissing changes the verdict and the
 * counts on the spot — a dismissed blocking finding no longer blocks.
 */
class ReviewFindingController extends ReviewController
{
    public function update(Request $request, Workspace $workspace, string $finding, ReviewPresenter $presenter): JsonResponse
    {
        abort_unless(Str::isUuid($finding), 404);
        $data = $request->validate([
            'status' => ['sometimes', 'in:open,dismissed'],
            'reason' => ['required_if:status,dismissed', 'nullable', 'string', 'min:2', 'max:500'],
            'seen' => ['sometimes', 'boolean'],
        ], [
            'reason.required_if' => trans('review.finding.reason_required'),
        ]);

        $model = ReviewFinding::query()->where('workspace_id', $workspace->id)->whereKey($finding)->firstOrFail();
        $document = ReviewDocument::query()->forWorkspace($workspace)->whereKey($model->document_id)->firstOrFail();

        if (isset($data['status'])) {
            $dismiss = $data['status'] === ReviewFinding::STATUS_DISMISSED;
            $model->forceFill([
                'status' => $data['status'],
                'dismissed_reason' => $dismiss ? trim((string) $data['reason']) : null,
                'dismissed_by' => $dismiss ? $this->user($request)->id : null,
                'dismissed_at' => $dismiss ? now() : null,
            ]);
        }
        if (array_key_exists('seen', $data)) {
            $model->seen_at = $data['seen'] ? now() : null;
        }
        $model->save();

        $this->recount($document);

        return response()->json([
            'finding' => $presenter->finding($model),
            'document' => $presenter->detail($document->fresh(['findings'])),
        ]);
    }

    private function recount(ReviewDocument $document): void
    {
        $findings = $document->findings()->get();
        $open = $findings->where('status', ReviewFinding::STATUS_OPEN);
        $blocking = $open->where('severity', ReviewFinding::SEVERITY_BLOCKING)->count();
        $review = $open->where('severity', ReviewFinding::SEVERITY_REVIEW)->count();
        $notes = $open->where('severity', ReviewFinding::SEVERITY_NOTE)->count();
        $counts = (array) ($document->counts ?? []);
        $counts['blocking'] = $blocking;
        $counts['review'] = $review;
        $counts['note'] = $notes;
        $counts['dismissed'] = $findings->where('status', ReviewFinding::STATUS_DISMISSED)->count();
        $verdict = $blocking > 0 ? ReviewDocument::VERDICT_BLOCKED : ($review > 0 ? ReviewDocument::VERDICT_REVIEW : ReviewDocument::VERDICT_READY);
        $progress = (array) ($document->progress ?? []);
        $progress['message_he'] = ReviewSummarizer::verdictSentence($verdict, $blocking, $review, $notes);
        $changes = ['counts' => $counts, 'verdict' => $verdict, 'progress' => $progress];

        // The summary and the agent message follow what is still open, unless
        // staff already rewrote the message themselves: then it is theirs.
        $openRows = $open->sortBy('number')->map(static fn (ReviewFinding $f) => [
            'severity' => $f->severity, 'page' => $f->page, 'title_he' => $f->title_he, 'fix_he' => $f->fix_he,
        ])->values()->all();
        $passed = count(array_filter((array) ($document->checks ?? []), static fn ($check) => ($check['status'] ?? '') === 'pass'));
        $form = (array) ($document->form ?? []);
        $people = (array) ($document->people ?? []);
        $changes['summary_he'] = ReviewSummarizer::summary($verdict, $openRows, $passed, $form, $people, (bool) ($progress['partial'] ?? false));
        if ($document->agent_message_edited_at === null) {
            $changes['agent_message_he'] = ReviewSummarizer::agentMessage($openRows, $form, $people, (array) ($document->agent ?? []));
        }
        $document->forceFill($changes)->save();
    }
}
