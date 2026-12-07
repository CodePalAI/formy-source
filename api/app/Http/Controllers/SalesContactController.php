<?php

namespace App\Http\Controllers;

use App\Http\Requests\SalesContactRequest;
use App\Mail\SalesContactRequestMail;
use App\Service\Sales\SalesContactRetryGuard;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use League\Flysystem\FilesystemException;
use RuntimeException;

/**
 * Public homepage "צרו קשר" submission endpoint.
 *
 * Resolves the configured sales recipient (or falls back to the existing
 * `ADMIN_EMAILS` deployment list), buffers attachments to disk so the
 * queued mailable can pick them up on the worker, and returns a single
 * localized success/failure shape that the marketing client renders.
 */
class SalesContactController extends Controller
{
    public function store(
        SalesContactRequest $request,
        \App\Service\Marketing\MetaConversions $metaConversions,
        SalesContactRetryGuard $retryGuard,
    ): JsonResponse {
        return $retryGuard->run($request, fn () => $this->submit($request, $metaConversions));
    }

    private function submit(
        SalesContactRequest $request,
        \App\Service\Marketing\MetaConversions $metaConversions,
    ): JsonResponse {
        $recipients = $this->resolveRecipients();
        if (count($recipients) === 0) {
            Log::warning('Sales contact submission rejected: no recipient configured.');
            return response()->json([
                'message' => trans('messages.sales_contact.unavailable'),
            ], 503);
        }

        $payload = [
            ...$request->only(['name', 'email', 'phone', 'company', 'subject', 'message', 'source', 'source_cta']),
            'request_type' => $request->input('request_type') ?: 'brief',
        ];

        // Buffer to the *default* disk (S3 in production), never the container-local
        // one: the mailable is queued and runs in a separate worker task, so an
        // absolute storage_path() from this container would not exist there and the
        // attachments would be silently dropped from the delivered email.
        $disk = (string) config('filesystems.default');

        $attachmentsMeta = [];
        $bufferedPaths = [];
        $buffered = false;
        try {
            foreach ((array) $request->file('attachments', []) as $upload) {
                $path = $upload->store('sales-contact', $disk);
                if (! is_string($path) || $path === '') {
                    throw new RuntimeException('Cannot buffer sales attachment.');
                }
                $bufferedPaths[] = $path;
                $attachmentsMeta[] = [
                    'name' => $upload->getClientOriginalName(),
                    'disk' => $disk,
                    'path' => $path,
                    'mime' => $upload->getClientMimeType(),
                    'size_human' => $this->humanSize($upload->getSize() ?: 0),
                ];
            }
            $buffered = true;
        } finally {
            // Only failures before Mail::send are known not to have queued files.
            if (! $buffered && $bufferedPaths !== []) {
                try {
                    if (! Storage::disk($disk)->delete($bufferedPaths)) {
                        Log::error('Sales contact pre-mail attachment cleanup failed.');
                    }
                } catch (FilesystemException $exception) {
                    report($exception);
                }
            }
        }

        $meta = [
            'ip' => $request->ip(),
            'user_agent' => substr((string) $request->userAgent(), 0, 500),
            'referer' => substr((string) $request->headers->get('referer', ''), 0, 500),
            'submitted_at' => Carbon::now()->toIso8601String(),
        ];

        Mail::to($recipients)->send(new SalesContactRequestMail($payload, $attachmentsMeta, $meta));

        $eventId = \App\Service\Marketing\MetaConversions::leadEventId((string) Str::uuid());
        $metaConversions->recordLead(
            $payload,
            $request,
            is_array($request->input('acquisition')) ? $request->input('acquisition') : [],
            $eventId,
        );

        return response()->json([
            'message' => trans('messages.sales_contact.success'),
            'marketing_event' => [
                'name' => \App\Service\Marketing\MetaConversions::LEAD,
                'id' => $eventId,
                'data' => [
                    'content_name' => 'Unlimited sales inquiry',
                    'content_category' => 'sales',
                    'status' => 'submitted_inquiry',
                ],
            ],
        ], 202);
    }

    /**
     * @return list<string>
     */
    private function resolveRecipients(): array
    {
        $recipient = config('formy.sales.recipient');
        if (is_string($recipient) && trim($recipient) !== '') {
            return array_values(array_filter(array_map('trim', explode(',', $recipient))));
        }

        $admin = (array) config('opnform.admin_emails', []);
        return array_values(array_filter(array_map('trim', $admin)));
    }

    private function humanSize(int $bytes): string
    {
        if ($bytes < 1024) {
            return $bytes . ' B';
        }
        $units = ['KB', 'MB', 'GB'];
        $value = $bytes / 1024;
        foreach ($units as $unit) {
            if ($value < 1024) {
                return number_format($value, $value < 10 ? 1 : 0) . ' ' . $unit;
            }
            $value /= 1024;
        }
        return number_format($value, 1) . ' TB';
    }
}
