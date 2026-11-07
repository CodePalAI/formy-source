<?php

namespace App\Services\Messaging\Drivers;

use App\Services\Messaging\Contracts\MessagingProvider;
use App\Services\Messaging\MessageResult;
use App\Services\Messaging\OutboundMessage;

/**
 * Delivers nothing and says so.
 *
 * The honest "this deployment does not do SMS" setting. Distinct from the log
 * driver: this one reports the channel as unavailable, so the builder UI stops
 * offering WhatsApp and every send falls back to email instead of appearing to
 * have worked.
 */
final class NullProvider implements MessagingProvider
{
    public function send(OutboundMessage $message): MessageResult
    {
        return MessageResult::unavailable(
            $this->name(),
            'Messaging is disabled on this deployment (FORMY_MESSAGING_DRIVER=null).'
        );
    }

    public function supports(string $channel): bool
    {
        return false;
    }

    public function name(): string
    {
        return 'null';
    }
}
