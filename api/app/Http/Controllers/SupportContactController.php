<?php

namespace App\Http\Controllers;

use App\Http\Requests\SupportContactRequest;
use App\Mail\SupportContactMail;
use App\Service\Contact\SupportContactRetryGuard;
use App\Service\Email\EmailSupport;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

class SupportContactController extends Controller
{
    public function store(
        SupportContactRequest $request,
        SupportContactRetryGuard $retryGuard,
        EmailSupport $support,
    ): JsonResponse {
        $recipient = $support->address();
        if ($recipient === null) {
            Log::warning('Support contact rejected: no valid support recipient configured.');
            return response()->json([
                'message' => trans('messages.support_contact.unavailable'),
                'code' => 'support_unavailable',
            ], 503);
        }

        return $retryGuard->run($request, function () use ($request, $recipient) {
            $reference = (string) Str::uuid();
            $payload = $request->safe()->only(['email', 'name', 'topic', 'message', 'page']);
            Mail::to($recipient)->send(new SupportContactMail($payload, $reference));

            return response()->json([
                'message' => trans('messages.support_contact.success'),
                'reference' => $reference,
            ], 202);
        });
    }
}
