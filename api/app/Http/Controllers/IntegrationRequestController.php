<?php

namespace App\Http\Controllers;

use App\Http\Requests\IntegrationRequestRequest;
use App\Mail\IntegrationRequestMail;
use App\Models\Forms\Form;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * In-app "we didn't find the integration we need" endpoint.
 *
 * Backs the request panel at the bottom of the integration catalogue modal.
 * Authenticated, so the requester is identified from the session instead of
 * being asked to retype a name and an email they already gave us; the
 * request is emailed to the configured integrations mailbox (falling back
 * to the `ADMIN_EMAILS` deployment list).
 */
class IntegrationRequestController extends Controller
{
    public function store(IntegrationRequestRequest $request): JsonResponse
    {
        $recipients = $this->resolveRecipients();
        if (count($recipients) === 0) {
            Log::warning('Integration request rejected: no recipient configured.');
            return response()->json([
                'message' => trans('messages.integration_request.unavailable'),
            ], 503);
        }

        $user = $request->user();
        $payload = [
            'tool' => trim((string) $request->input('tool')),
            'details' => trim((string) $request->input('details', '')),
        ];

        // The originating form is only useful context, so a stale or
        // inaccessible id degrades to "no context" rather than to an error.
        $form = $request->filled('form_id')
            ? Form::find($request->integer('form_id'))
            : null;
        if ($form && $user && ! $user->can('view', $form)) {
            $form = null;
        }

        $requester = [
            'id' => $user?->id,
            'name' => $user?->name,
            'email' => $user?->email,
            'form_id' => $form?->id,
            'form_title' => $form?->title,
        ];

        $meta = [
            'ip' => $request->ip(),
            'user_agent' => substr((string) $request->userAgent(), 0, 500),
            'referer' => substr((string) $request->headers->get('referer', ''), 0, 500),
            'submitted_at' => Carbon::now()->toIso8601String(),
        ];

        Mail::to($recipients)->send(new IntegrationRequestMail($payload, $requester, $meta));

        return response()->json([
            'message' => trans('messages.integration_request.success'),
        ], 202);
    }

    /**
     * Resolve the integration-requests mailbox, falling back to the
     * deployment admin emails so requests are never silently dropped.
     *
     * @return list<string>
     */
    private function resolveRecipients(): array
    {
        $recipient = config('formy.integrations.request_recipient');
        if (is_string($recipient) && trim($recipient) !== '') {
            return array_values(array_filter(array_map('trim', explode(',', $recipient))));
        }

        $admin = (array) config('opnform.admin_emails', []);
        return array_values(array_filter(array_map('trim', $admin)));
    }
}
