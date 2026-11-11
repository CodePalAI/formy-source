<?php

namespace App\Http\Controllers\CashCow;

use App\Http\Controllers\Controller;
use App\Jobs\CashCow\SendCashCowOrderFormJob;
use App\Models\BulkSendRecipient;
use App\Models\CashCow\CashCowAutomation;
use App\Models\CashCow\CashCowOrderDispatch;
use App\Models\Forms\FormSubmissionParticipant;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * What happened to each paying customer: the order, the form it triggered, and
 * how far it got — received, sent, opened, filled or signed — or exactly why
 * it stopped, in words the merchant can act on.
 */
class CashCowAppActivityController extends Controller
{
    use ResolvesLinkedCashCowStore;

    private const PER_PAGE = 20;

    /** Stopped for a reason that a second try, after a fix, can get past. */
    private const RETRYABLE = [
        'quota', 'plan', 'form_unavailable', 'form_changed', 'mapping_broken', 'no_actor', 'access_lost',
        'cashcow_unreachable', 'invite_limit', 'send_failed', 'no_email', 'unavailable', 'order_not_found',
    ];

    public function index(Request $request): JsonResponse
    {
        $store = $this->linkedStore($request);
        $filter = (string) $request->query('filter', 'all');

        $query = CashCowOrderDispatch::query()
            ->whereHas('order', fn ($order) => $order->where('cashcow_store_id', $store->id))
            ->with(['order', 'automation.form', 'recipient'])
            ->orderByDesc('id');

        match ($filter) {
            'waiting' => $query->whereIn('status', [CashCowOrderDispatch::STATUS_QUEUED, CashCowOrderDispatch::STATUS_SENDING, CashCowOrderDispatch::STATUS_SENT])
                ->where(fn ($inner) => $inner->whereNull('bulk_send_recipient_id')
                    ->orWhereHas('recipient', fn ($recipient) => $recipient->whereNull('completed_at'))),
            'done' => $query->where(fn ($inner) => $inner->where('status', CashCowOrderDispatch::STATUS_COMPLETED_ON_STORE)
                ->orWhereHas('recipient', fn ($recipient) => $recipient->whereNotNull('completed_at'))),
            'attention' => $query->where('status', CashCowOrderDispatch::STATUS_FAILED),
            default => null,
        };

        $page = $query->paginate(self::PER_PAGE);
        $participants = $this->participants($page->getCollection());

        return response()->json([
            'items' => $page->getCollection()->map(fn (CashCowOrderDispatch $dispatch) => $this->present($dispatch, $participants))->values(),
            'page' => $page->currentPage(),
            'has_more' => $page->hasMorePages(),
            'counts' => [
                'attention' => CashCowOrderDispatch::query()
                    ->whereHas('order', fn ($order) => $order->where('cashcow_store_id', $store->id))
                    ->where('status', CashCowOrderDispatch::STATUS_FAILED)
                    ->count(),
            ],
        ]);
    }

    public function retry(Request $request, int $dispatch): JsonResponse
    {
        $store = $this->linkedStore($request);

        $found = CashCowOrderDispatch::query()
            ->whereHas('order', fn ($order) => $order->where('cashcow_store_id', $store->id))
            ->with(['recipient', 'automation'])
            ->findOrFail($dispatch);

        $delivered = $found->recipient !== null && in_array($found->recipient->status, [
            BulkSendRecipient::STATUS_SENT,
            BulkSendRecipient::STATUS_OPENED,
            BulkSendRecipient::STATUS_COMPLETED,
        ], true);

        if ($delivered || ! in_array($found->status, [CashCowOrderDispatch::STATUS_FAILED, CashCowOrderDispatch::STATUS_SKIPPED], true)
            || ! in_array($found->reason, self::RETRYABLE, true)) {
            return response()->json([
                'message' => trans('messages.cashcow.activity.cannot_retry'),
                'code' => 'cashcow.cannot_retry',
            ], 409);
        }

        if ($found->automation === null || $found->automation->status !== CashCowAutomation::STATUS_ACTIVE) {
            return response()->json([
                'message' => trans('messages.cashcow.activity.rule_paused'),
                'code' => 'cashcow.rule_paused',
            ], 409);
        }

        // A failed recipient never received anything, so the retry starts a
        // fresh one-person send; nothing that was delivered is ever repeated.
        $found->forceFill([
            'status' => CashCowOrderDispatch::STATUS_QUEUED,
            'reason' => null,
            'last_error' => null,
            'bulk_send_id' => null,
            'bulk_send_recipient_id' => null,
            'scheduled_for' => now(),
        ])->save();

        SendCashCowOrderFormJob::dispatch($found->id);

        return response()->json(['item' => $this->present($found->fresh(['order', 'automation.form', 'recipient']), collect())]);
    }

    /** @return \Illuminate\Support\Collection<int, FormSubmissionParticipant> by submission id */
    private function participants($dispatches)
    {
        $submissionIds = $dispatches
            ->filter(fn (CashCowOrderDispatch $dispatch) => $dispatch->automation?->mode === CashCowAutomation::MODE_SIGN)
            ->map(fn (CashCowOrderDispatch $dispatch) => $dispatch->recipient?->form_submission_id)
            ->filter()
            ->values();

        if ($submissionIds->isEmpty()) {
            return collect();
        }

        return FormSubmissionParticipant::query()
            ->whereIn('form_submission_id', $submissionIds)
            ->orderBy('id')
            ->get()
            ->groupBy('form_submission_id')
            ->map(fn ($group) => $group->first());
    }

    /** @return array<string,mixed> */
    private function present(CashCowOrderDispatch $dispatch, $participants): array
    {
        $order = $dispatch->order;
        $automation = $dispatch->automation;
        $recipient = $dispatch->recipient;
        $participant = $recipient?->form_submission_id ? $participants->get($recipient->form_submission_id) : null;
        $sign = $automation?->mode === CashCowAutomation::MODE_SIGN;

        $openedAt = $sign ? $participant?->first_viewed_at : $recipient?->opened_at;
        $completedAt = $sign
            ? ($participant?->status === FormSubmissionParticipant::STATUS_COMPLETED ? $participant->completed_at : null)
            : $recipient?->completed_at;

        $form = $automation?->form;

        return [
            'id' => $dispatch->id,
            'status' => $dispatch->status,
            'scheduled_for' => $dispatch->status === CashCowOrderDispatch::STATUS_QUEUED ? $dispatch->scheduled_for?->toIso8601String() : null,
            'reason' => $dispatch->reason,
            'reason_message' => $dispatch->reason ? trans('messages.cashcow.activity.reasons.'.$dispatch->reason) : null,
            'can_retry' => in_array($dispatch->status, [CashCowOrderDispatch::STATUS_FAILED, CashCowOrderDispatch::STATUS_SKIPPED], true)
                && in_array($dispatch->reason, self::RETRYABLE, true),
            'order' => [
                'number' => $order?->cashcow_order_id,
                'customer_name' => $order?->customer_name,
                'total' => $order?->total === null ? null : (float) $order->total,
                'ordered_at' => $order?->ordered_at?->toIso8601String(),
            ],
            'form' => $form === null ? null : ['title' => $form->title, 'slug' => $form->slug],
            'mode' => $automation?->mode,
            'steps' => [
                'received_at' => ($order?->created_at)?->toIso8601String(),
                'sent_at' => $dispatch->sent_at?->toIso8601String(),
                'opened_at' => $openedAt?->toIso8601String(),
                'completed_at' => $completedAt?->toIso8601String(),
                'completed_on_store' => $dispatch->status === CashCowOrderDispatch::STATUS_COMPLETED_ON_STORE,
            ],
            'sms' => $recipient?->phone_delivery ? [
                'accepted' => (bool) ($recipient->phone_delivery['accepted'] ?? false),
            ] : null,
            'responses_url' => $form === null ? null : front_url('/forms/'.$form->slug.'/show/submissions'),
        ];
    }
}
