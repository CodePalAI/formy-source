<?php

namespace App\Service\Fireberry\Send;

use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\OutboundMessage;

/**
 * Whether Formy can text a customer from a Fireberry card.
 *
 * Only when SMS can reach a phone for the workspace (MessageDispatcher::
 * canDeliver) through a provider that needs no per-recipient consent: a send
 * from a CRM card records none yet (an open product question for Milestone
 * 2), so through a managed provider such as Micropay every message would be
 * refused. Where SMS cannot be delivered the components neither offer it nor
 * mention the trial's SMS, and the server refuses an SMS send before it
 * creates a link or starts the trial.
 */
final class FireberrySms
{
    /** For a workspace, or for the installation when there is none yet. */
    public static function available(?int $workspaceId): bool
    {
        $dispatcher = MessageDispatcher::make();

        return $dispatcher->canDeliver(OutboundMessage::CHANNEL_SMS, $workspaceId)
            && ! $dispatcher->requiresRecipientConsent(OutboundMessage::CHANNEL_SMS);
    }
}
