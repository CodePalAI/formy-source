<?php

namespace App\Service\Payments;

use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Why a respondent cannot open a payment page right now. The words are the
 * respondent's: neutral, and saying their answers are kept.
 */
final class PaymentFlowException extends HttpException
{
    public const PAUSED = 'payment_paused';

    public const UNAVAILABLE = 'payment_unavailable';

    public const NOT_PAYABLE = 'payment_not_payable';

    public const ATTEMPTS_EXHAUSTED = 'payment_attempts_exhausted';

    public const PROVIDER_UNAVAILABLE = 'payment_provider_unavailable';

    private const STATUS = [
        self::PAUSED => 503,
        self::UNAVAILABLE => 422,
        self::NOT_PAYABLE => 409,
        self::ATTEMPTS_EXHAUSTED => 429,
        self::PROVIDER_UNAVAILABLE => 502,
    ];

    public function __construct(public readonly string $flowCode, public readonly array $extra = [])
    {
        parent::__construct(self::STATUS[$flowCode] ?? 422, trans('messages.payments.respondent.'.$flowCode));
    }

    public function render($request): JsonResponse
    {
        return response()->json([
            'type' => 'error',
            'code' => $this->flowCode,
            'message' => $this->getMessage(),
        ] + $this->extra, $this->getStatusCode())->header('Cache-Control', 'no-store');
    }
}
