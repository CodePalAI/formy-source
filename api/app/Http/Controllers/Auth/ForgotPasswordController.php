<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Jobs\Auth\SendPasswordResetLink;
use Illuminate\Foundation\Auth\SendsPasswordResetEmails;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ForgotPasswordController extends Controller
{
    use SendsPasswordResetEmails;

    /**
     * Create a new controller instance.
     *
     * @return void
     */
    public function __construct()
    {
        $this->middleware('guest');
    }

    /**
     * Start a password reset without revealing whether the address is registered.
     *
     * Laravel's default answers 200 for a known address and 400 "we can't find a
     * user with that email address" for an unknown one, which turns the reset
     * form into a free membership oracle: anyone can walk a list of addresses and
     * learn which of those people hold an account here. For a product whose
     * customers are businesses collecting signed documents, that is worth
     * harvesting on its own, before any password is ever guessed.
     *
     * So every caller gets the same answer, and the actual work happens on the
     * queue (see {@see SendPasswordResetLink}) so the response time cannot be
     * read as the answer either.
     *
     * The address is lowercased and trimmed first: emails are persisted
     * lowercased and Postgres compares case-sensitively, so without this a user
     * whose mobile keyboard capitalized the first letter -- which is the default
     * -- would be silently dropped and never receive a link. LoginController
     * normalizes for the same reason.
     */
    public function sendResetLinkEmail(Request $request): JsonResponse
    {
        $requestedEmail = $request->input('email');

        if (is_string($requestedEmail)) {
            $request->merge(['email' => strtolower(trim($requestedEmail))]);
        }

        $this->validateEmail($request);

        $email = $request->string('email')->toString();

        // Under the `sync` driver "queueing" would run inline and hand the timing
        // signal straight back; dispatchAfterResponse keeps it off the clock the
        // caller can measure. Self-hosted installs run sync by default.
        if (config('queue.default') === 'sync') {
            SendPasswordResetLink::dispatchAfterResponse($email);
        } else {
            SendPasswordResetLink::dispatch($email);
        }

        return response()->json([
            'status' => trans('passwords.sent_if_exists'),
        ]);
    }
}
