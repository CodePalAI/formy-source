<?php

namespace App\Http\Controllers\Payments;

use App\Http\Controllers\Controller;
use App\Http\Resources\Payments\FormPaymentResource;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Payments\FormPayment;
use App\Models\User;
use App\Service\Payments\OwnerPaymentActions;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * A response's payment, from the owner's side: check it now, copy the
 * payer's link, or cancel the request. Editors of the form only; read-only
 * members see the payment in the response but cannot act on it.
 */
class FormSubmissionPaymentController extends Controller
{
    public function __construct(private readonly OwnerPaymentActions $actions)
    {
    }

    public function check(Request $request, Form $form, int $submission_id): JsonResponse
    {
        [$payment, $user] = $this->authorized($request, $form, $submission_id);
        $payment = $this->actions->check($payment, $user);

        return $this->success([
            'message' => trans('messages.payments.owner.checked.'.$payment->status),
            'payment' => new FormPaymentResource($payment->load('connection')),
        ]);
    }

    public function link(Request $request, Form $form, int $submission_id): JsonResponse
    {
        [$payment, $user] = $this->authorized($request, $form, $submission_id);
        $url = $this->actions->link($payment, $form, $user);
        if ($url === null) {
            return $this->error(['message' => trans('messages.payments.owner.link_unavailable')], 409);
        }

        return $this->success(['url' => $url])->header('Cache-Control', 'no-store');
    }

    public function cancel(Request $request, Form $form, int $submission_id): JsonResponse
    {
        [$payment, $user] = $this->authorized($request, $form, $submission_id);
        if (!$this->actions->cancel($payment, $form, $user)) {
            return $this->error(['message' => trans('messages.payments.owner.cancel_unavailable')], 409);
        }

        return $this->success([
            'message' => trans('messages.payments.owner.cancelled'),
            'payment' => new FormPaymentResource($payment->refresh()->load('connection')),
        ]);
    }

    /** @return array{0: FormPayment, 1: User} */
    private function authorized(Request $request, Form $form, int $submissionId): array
    {
        $user = $request->user();
        abort_unless($user instanceof User, 403);

        /** @var FormSubmission $submission */
        $submission = $form->submissions()->whereKey($submissionId)->firstOrFail();
        $submission->setRelation('form', $form);
        $this->authorize('update', $submission);

        $payment = FormPayment::query()
            ->where('form_id', $form->id)
            ->where('form_submission_id', $submission->id)
            ->first();
        abort_if($payment === null, 404, trans('messages.payments.owner.not_found'));

        return [$payment, $user];
    }
}
