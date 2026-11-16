<?php

namespace App\Service\Payments;

use App\Models\Forms\Form;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * A response refused because the payment it would owe cannot be taken.
 *
 * The respondent is told in neutral words: nothing about the owner's plan,
 * terminal or configuration is theirs to see. The owner hears about it
 * (PaymentAlerter), at most once per form per window, once the refused
 * write has rolled back.
 */
final class RespondentPaymentRefusal extends HttpException
{
    public const UNAVAILABLE = 'payment_unavailable';

    public const AMOUNT = 'payment_amount_unavailable';

    private function __construct(
        public readonly string $refusalCode,
        public readonly ?Form $form,
        public readonly ?string $reason,
    ) {
        parent::__construct(422, self::messageFor($refusalCode));
    }

    public static function unavailable(?Form $form, ?string $reason): self
    {
        return new self(self::UNAVAILABLE, $form, $reason);
    }

    public static function amount(Form $form, string $reason): self
    {
        return new self(self::AMOUNT, $form, $reason);
    }

    public static function messageFor(string $code): string
    {
        return $code === self::AMOUNT
            ? trans('messages.payments.respondent.amount_unavailable')
            : trans('messages.payments.respondent.unavailable');
    }

    public function render($request): JsonResponse
    {
        if ($this->form !== null && $this->reason !== null) {
            $alerter = app(PaymentAlerter::class);
            $this->refusalCode === self::AMOUNT
                ? $alerter->amountRefused($this->form, $this->reason)
                : $alerter->formUnavailable($this->form, $this->reason);
        }

        return response()->json([
            'type' => 'error',
            'code' => $this->refusalCode,
            'message' => $this->getMessage(),
        ], 422)->header('Cache-Control', 'no-store');
    }
}
