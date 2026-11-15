<?php

namespace App\Services\Messaging\Drivers;

use App\Services\Messaging\Contracts\MessagingProvider;
use App\Services\Messaging\MessageResult;
use App\Services\Messaging\OutboundMessage;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * Writes the message to the log and reports success.
 *
 * The default driver, so an install with no credentials still exercises the
 * whole path — channel selection, template rendering, status transitions —
 * and a developer can read the exact text that would have been sent.
 *
 * The number is masked. Local logs get copied into issues and screenshots,
 * and a signing invitation carries the mobile number of someone who never
 * agreed to appear in our debugging output.
 */
final class LogProvider implements MessagingProvider
{
    public function send(OutboundMessage $message): MessageResult
    {
        Log::info('messaging.log_driver.send', [
            'channel' => $message->channel,
            'to' => $message->to->masked(),
            'region' => $message->to->region,
            'body' => $message->body,
            'template_sid' => $message->templateSid,
            'template_variables' => $message->templateVariables,
            'context' => $message->context,
        ]);

        return MessageResult::sent($this->name(), 'log-' . Str::uuid()->toString());
    }

    public function supports(string $channel): bool
    {
        return OutboundMessage::isChannel($channel);
    }

    public function name(): string
    {
        return 'log';
    }
}
