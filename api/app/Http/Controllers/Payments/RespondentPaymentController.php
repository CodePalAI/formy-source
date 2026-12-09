<?php

namespace App\Http\Controllers\Payments;

use App\Http\Controllers\Controller;
use App\Models\Forms\Form;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use App\Service\Payments\PaymentCheckout;
use App\Service\Payments\PaymentVerifier;
use App\Service\Payments\RespondentPaymentView;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The payer's side of a payment, reached with the resume token they got on
 * submitting (and in the address the payment page sends them back to).
 *
 * The token is the only key. These answer even when the form has since been
 * closed or protected with a password: the response was accepted, and paying
 * for it is the respondent's right until the request expires.
 */
class RespondentPaymentController extends Controller
{
    /** Pages checked when the payer comes back, newest first. */
    private const VERIFY_LIMIT = 3;

    public function __construct(private readonly RespondentPaymentView $view)
    {
    }

    public function show(Form $form, string $paymentToken): JsonResponse
    {
        $payment = $this->payment($form, $paymentToken);

        return $this->respond($payment, $form);
    }

    /**
     * Only `new_tab` is read from the body: the amount, the product and the
     * installments are the ones the response was stored with.
     */
    public function checkout(Request $request, Form $form, string $paymentToken, PaymentCheckout $checkout): JsonResponse
    {
        $payment = $this->payment($form, $paymentToken);
        $page = $checkout->start($payment, $form, $request->boolean('new_tab'));

        return response()->json(['redirect_url' => $page['redirect_url']])->header('Cache-Control', 'no-store');
    }

    /**
     * Ask the provider now, rather than wait for its webhook: the payer is
     * looking at the screen.
     */
    public function verify(Form $form, string $paymentToken, PaymentVerifier $verifier): JsonResponse
    {
        $payment = $this->payment($form, $paymentToken);

        if (!$payment->isPaid() && $payment->status !== FormPayment::STATUS_NEEDS_REVIEW) {
            $attempts = $payment->attempts()
                ->whereIn('status', [PaymentAttempt::STATUS_OPEN, PaymentAttempt::STATUS_DECLINED])
                ->whereNotNull('provider_session_id')
                ->latest('id')
                ->limit(self::VERIFY_LIMIT)
                ->get();

            foreach ($attempts as $attempt) {
                $verifier->verify($attempt);
                if ($payment->refresh()->isPaid()) {
                    break;
                }
            }
        }

        return $this->respond($payment->refresh(), $form);
    }

    private function payment(Form $form, string $token): FormPayment
    {
        $payment = FormPayment::findByResumeToken($token);
        abort_if($payment === null || (int) $payment->form_id !== (int) $form->id, 404, trans('messages.payments.respondent.not_found'));

        return $payment;
    }

    private function respond(FormPayment $payment, Form $form): JsonResponse
    {
        return response()->json($this->view->for($payment, $form))->header('Cache-Control', 'no-store');
    }
}
