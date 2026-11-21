<?php

namespace App\Http\Controllers\Forms;

use App\Http\Controllers\Controller;
use App\Http\Resources\FormSubmissionResource;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\SaveForLater\ResumeLinks;
use App\Service\Forms\SubmissionUrlService;
use App\Services\Evidence\Admission\ProfileAdmission;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;

/**
 * "שמירה והמשך אחר כך": what an emailed resume link opens, and the
 * respondent's way to cancel it.
 *
 * Both are POSTs, so a token never sits in a URL the server logs, and both
 * reply no-store and no-referrer: an open link's reply is somebody's answers.
 * A link that no longer opens says why (expired, replaced by a newer one,
 * already sent, no longer offered) and nothing else about the draft.
 */
class ResumeLinkController extends Controller
{
    public function __construct(private readonly ResumeLinks $links)
    {
    }

    public function open(Request $request, Form $form): JsonResponse
    {
        $link = $this->links->find($form, $request->input('token'));
        if ($link === null) {
            return $this->reply([
                'status' => 'not_found',
                'message' => trans('messages.save_for_later.link.not_found'),
            ], 404);
        }

        $status = $this->links->statusOf($form, $link);
        if ($status === ResumeLinks::STATUS_OPEN
            && (Gate::forUser(null)->denies('answer', $form)
                || app(ProfileAdmission::class)->evaluate($form)?->profile === 'protected')) {
            $status = ResumeLinks::STATUS_UNAVAILABLE;
        }
        if ($status !== ResumeLinks::STATUS_OPEN) {
            return $this->reply(array_filter([
                'status' => $status,
                'message' => trans('messages.save_for_later.link.' . $status),
                'expired_at' => $status === ResumeLinks::STATUS_EXPIRED ? $link->expires_at->toIso8601String() : null,
            ]));
        }

        $draft = $link->submission;
        $draft->setRelation('form', $form);
        $response = (new FormSubmissionResource($draft))->editablePublicResponse()->toArray($request);
        $response['data'] = ResumeLinks::withoutSignatures($form, $response['data'] ?? []);
        if ($link->opened_at === null) {
            $link->forceFill(['opened_at' => now()])->save();
        }
        // The step is restored only into the same fields and pages: an edit
        // that moved or removed one may have moved that step too.
        $position = $link->position ?? [];
        $samePlace = ($position['layout'] ?? null) === ResumeLinks::layoutOf($form);

        return $this->reply([
            'status' => ResumeLinks::STATUS_OPEN,
            ...$response,
            'position' => $samePlace
                ? ['page' => $position['page'] ?? null, 'history' => $position['history'] ?? []]
                : null,
            'form_changed' => ! $samePlace,
            'saved_at' => $draft->updated_at?->toIso8601String(),
            // The address the link went to, which the page keeps the link
            // current under; whoever holds the link was sent it there.
            'email' => $link->email,
            'expires_at' => $link->expires_at->toIso8601String(),
            'has_signature' => ResumeLinks::formHasSignature($form),
        ]);
    }

    /**
     * Cancel the draft's live links: from the confirmation ("שינוי כתובת")
     * by the draft's own identifier, which only its browser holds, or by the
     * link itself.
     */
    public function revoke(Request $request, Form $form): JsonResponse
    {
        $draft = null;
        $hash = $request->input('submission_hash');
        if (is_string($hash) && Str::isUuid($hash)) {
            $draft = SubmissionUrlService::resolveSubmission($form, $hash);
        } elseif (($link = $this->links->find($form, $request->input('token'))) !== null) {
            $draft = $link->submission;
        }
        if ($draft === null || $draft->status !== FormSubmission::STATUS_PARTIAL) {
            return $this->reply([
                'status' => 'not_found',
                'message' => trans('messages.save_for_later.link.not_found'),
            ], 404);
        }

        return $this->reply([
            'status' => ResumeLinks::STATUS_REVOKED,
            'revoked' => $this->links->revokeFor($draft),
        ]);
    }

    private function reply(array $body, int $status = 200): JsonResponse
    {
        return response()->json($body, $status)
            ->header('Cache-Control', 'no-store')
            ->header('Referrer-Policy', 'no-referrer');
    }
}
