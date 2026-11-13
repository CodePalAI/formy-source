<?php

namespace App\Http\Controllers;

use App\Http\Requests\AbuseReportRequest;
use App\Mail\AbuseReportMail;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Public "report offensive content" endpoint.
 *
 * Backs the native reporting form on /report-content and /report-abuse.
 * Previously these pages embedded a hosted form via iframe; that form never
 * existed in this deployment's database, so the embed rendered a 404. This
 * self-contained endpoint removes that dependency entirely: the report is
 * emailed to the configured moderation recipient (falling back to the
 * `ADMIN_EMAILS` deployment list) and can never 404.
 */
class AbuseReportController extends Controller
{
    public function store(AbuseReportRequest $request): JsonResponse
    {
        $recipients = $this->resolveRecipients();
        if (count($recipients) === 0) {
            Log::warning('Abuse report rejected: no moderation recipient configured.');
            return response()->json([
                'message' => trans('messages.abuse_report.unavailable'),
            ], 503);
        }

        $payload = $request->only(['reason', 'reported_url', 'details', 'reporter_email']);

        $meta = [
            'ip' => $request->ip(),
            'user_agent' => substr((string) $request->userAgent(), 0, 500),
            'referer' => substr((string) $request->headers->get('referer', ''), 0, 500),
            'submitted_at' => Carbon::now()->toIso8601String(),
        ];

        Mail::to($recipients)->send(new AbuseReportMail($payload, $meta));

        return response()->json([
            'message' => trans('messages.abuse_report.success'),
        ], 202);
    }

    /**
     * Resolve the moderation mailbox, falling back to the deployment admin
     * emails so reports are never silently dropped.
     *
     * @return list<string>
     */
    private function resolveRecipients(): array
    {
        $recipient = config('formy.moderation.recipient');
        if (is_string($recipient) && trim($recipient) !== '') {
            return array_values(array_filter(array_map('trim', explode(',', $recipient))));
        }

        $admin = (array) config('opnform.admin_emails', []);
        return array_values(array_filter(array_map('trim', $admin)));
    }
}
