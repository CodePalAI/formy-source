<?php

namespace App\Service\AI\Guest;

use RuntimeException;

/**
 * Why a guest conversion was not accepted, with the status to answer it with.
 *
 * `reason` is a stable code the converter widget branches on; `message` is
 * the sentence it shows. Every refusal that a free account would get past says
 * so, because that is the honest way past it.
 */
final class GuestAiRefusal extends RuntimeException
{
    public function __construct(
        public readonly string $reason,
        public readonly int $status,
        string $message,
    ) {
        parent::__construct($message);
    }

    public static function paused(): self
    {
        return new self('paused', 503, trans('messages.guest_ai.paused'));
    }

    public static function unavailable(): self
    {
        return new self('ai_unavailable', 503, trans('messages.ai_form.ai_unavailable'));
    }

    public static function budget(): self
    {
        return new self('budget_exhausted', 503, trans('messages.guest_ai.budget_exhausted'));
    }

    public static function busy(): self
    {
        return new self('busy', 503, trans('messages.guest_ai.busy'));
    }

    public static function limit(string $which, int $count): self
    {
        return $which === GuestAiLimits::DEVICE_LIMIT
            ? new self(GuestAiLimits::DEVICE_LIMIT, 429, trans('messages.guest_ai.device_limit', ['count' => $count]))
            : new self(GuestAiLimits::IP_LIMIT, 429, trans('messages.guest_ai.ip_limit'));
    }

    public static function captcha(): self
    {
        return new self('captcha', 422, trans('messages.guest_ai.captcha'));
    }

    public static function type(): self
    {
        return new self('type', 422, trans('messages.guest_ai.type'));
    }

    public static function unreadable(): self
    {
        return new self('unreadable', 422, trans('messages.guest_ai.unreadable'));
    }

    public static function tooLong(int $max): self
    {
        return new self('too_long', 422, trans('messages.guest_ai.too_long', ['max' => $max]));
    }
}
