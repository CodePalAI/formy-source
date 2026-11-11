<?php

namespace App\Http\Controllers\BulkSend;

use App\Http\Controllers\Controller;
use App\Models\BulkSendRecipient;
use App\Services\BulkSend\BulkInviteTokenSigner;
use App\Services\BulkSend\InvalidBulkInviteTokenException;
use Illuminate\Http\Request;

/**
 * The recipient's end of a fill batch. Public: the token is the credential.
 *
 * This endpoint deliberately returns almost nothing. It resolves an invite to
 * a form slug and the recipient's own details, and the client then loads that
 * form through the ordinary public form path. The alternative — serving the
 * form itself from here — would fork every piece of public form behaviour
 * (visibility, closing dates, password protection, partial submissions,
 * quotas) into a second implementation that would inevitably drift.
 *
 * Opening is recorded here rather than on submit, because "18 sent, 11 opened,
 * 4 answered" is the whole point of tracking a batch: it separates *people who
 * never saw it* from *people who saw it and did not act*, which call for two
 * completely different follow-ups.
 */
class BulkInviteController extends Controller
{
    public function show(Request $request, string $token)
    {
        $recipient = $this->resolve($token);
        $bulk = $recipient->bulkSend;
        $form = $bulk?->form;

        abort_if($bulk === null || $form === null, 404);

        $alreadyCompleted = $recipient->status === BulkSendRecipient::STATUS_COMPLETED;

        // First open only, and never for somebody who has already answered.
        // Re-reading a link should not keep rewriting the timestamp, or
        // "opened 3 minutes ago" would really mean "last looked at 3 minutes
        // ago" and the funnel would lose its earliest signal.
        if ($recipient->opened_at === null && ! $alreadyCompleted) {
            $recipient->forceFill([
                'opened_at' => now(),
                'status' => $recipient->status === BulkSendRecipient::STATUS_SENT
                    ? BulkSendRecipient::STATUS_OPENED
                    : $recipient->status,
            ])->save();
        }

        return response()->json([
            'form_slug' => $form->slug,
            'already_completed' => $alreadyCompleted,
            'recipient' => [
                'name' => $recipient->name,
                'email' => $recipient->email,
                'phone' => $recipient->phone,
            ],
        ]);
    }

    /**
     * Token → live invite, or 404.
     *
     * Both failure modes collapse to 404 on purpose. Distinguishing "no such
     * invite" from "invite already revoked" tells an unauthenticated caller
     * which of their guesses hit a real batch.
     */
    private function resolve(string $token): BulkSendRecipient
    {
        try {
            $payload = BulkInviteTokenSigner::fromConfig()->verify($token);
        } catch (InvalidBulkInviteTokenException) {
            abort(404, trans('messages.bulk_send.invite_invalid'));
        }

        $recipient = BulkSendRecipient::with('bulkSend.form')
            ->where('id', $payload['rid'])
            ->where('bulk_send_id', $payload['bid'])
            ->first();

        abort_if($recipient === null, 404, trans('messages.bulk_send.invite_invalid'));

        // Answering spends the hash, so somebody returning to their own link
        // after filling the form in would otherwise be met with a bare 404 —
        // indistinguishable from a forgery, and the one case where "you have
        // already done this" is both true and worth saying. Safe to answer
        // because the signature above already proved we minted this token for
        // this recipient; the hash only decides whether it is still live.
        if ($recipient->invite_token_hash === null
            && $recipient->status === BulkSendRecipient::STATUS_COMPLETED) {
            return $recipient;
        }

        // The signature proves we minted it; only the stored hash proves it is
        // still the *current* invite. Sending a reminder re-mints, overwriting
        // this hash and so revoking every earlier link for that person.
        abort_unless(
            is_string($recipient->invite_token_hash)
            && hash_equals($recipient->invite_token_hash, BulkInviteTokenSigner::hash($token)),
            404,
            trans('messages.bulk_send.invite_invalid')
        );

        return $recipient;
    }
}
