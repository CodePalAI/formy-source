<?php

namespace App\Services\Messaging\Contracts;

use App\Services\Messaging\MessageResult;
use App\Services\Messaging\OutboundMessage;

/**
 * A transport that can deliver a message to a phone number.
 *
 * Deliberately narrow. Providers differ enormously in features — delivery
 * receipts, template approval, media, sender pools — and modelling all of it
 * here would make every driver implement most of someone else's product. The
 * signing flow needs exactly one thing: "get this text to this number, and
 * tell me truthfully whether that worked."
 */
interface MessagingProvider
{
    /**
     * Attempt submission to the provider, not proof of handset delivery.
     * Must never throw for an expected provider failure —
     * a rejected number or an exhausted account is a MessageResult::failed(),
     * not an exception, because the caller's job is to fall back to email
     * rather than to abort a signing chain that is otherwise healthy.
     */
    public function send(OutboundMessage $message): MessageResult;

    /**
     * Can this driver actually deliver on the given channel right now?
     *
     * Answered without a network call: the UI asks this to decide whether to
     * offer WhatsApp at all, and a settings screen that stalls on an HTTP
     * request to a misconfigured provider is worse than one that says "not
     * configured".
     */
    public function supports(string $channel): bool;

    /** Stable identifier used in logs and audit records. */
    public function name(): string;
}
