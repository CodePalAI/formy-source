<?php

namespace App\Services\Messaging\Welcome;

use App\Models\Messaging\WhatsappWelcomeRule;
use App\Services\Messaging\MetaTemplateFactory;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;

/**
 * Builds the welcome message for one rule, checking its video first.
 *
 * A rule whose video Meta could not fetch falls back to the default rule's
 * video and sentence together, because the sentence describes the video.
 * The continue button keeps the account's own destination either way.
 */
final class WelcomeMessageBuilder
{
    public function __construct(
        private readonly WelcomeRules $rules,
        private readonly WelcomeVideoCheck $videos,
    ) {
    }

    /**
     * @param  array<string, mixed>  $context  ledger correlation only, never sent
     * @return array{message: ?OutboundMessage, rule: WhatsappWelcomeRule, reason: ?string}
     */
    public function build(
        WhatsappWelcomeRule $rule,
        PhoneNumber $to,
        ?string $name,
        string $intent,
        ?string $templateSlug,
        array $context,
    ): array {
        $chosen = $rule;
        $video = $this->usableVideo($rule);

        if ($video === null) {
            $default = $this->rules->default();
            $video = $default === null ? null : $this->usableVideo($default);
            if ($video === null) {
                return ['message' => null, 'rule' => $rule, 'reason' => 'video_unavailable'];
            }
            $chosen = $default;
        }

        $firstName = WelcomeRules::firstName($name);
        $template = MetaTemplateFactory::accountWelcome(
            $firstName,
            $chosen->topic,
            $video,
            WelcomeRules::continueSuffix($rule->continue_path, $templateSlug, $intent),
        );

        if ($template === null) {
            return ['message' => null, 'rule' => $chosen, 'reason' => 'template_error'];
        }

        return [
            'message' => new OutboundMessage(
                to: $to,
                channel: OutboundMessage::CHANNEL_WHATSAPP,
                body: "שלום {$firstName}, ברוכים הבאים ל-Formy. סרטון הדרכה קצר שמראה איך {$chosen->topic}.",
                context: $context,
                metaTemplate: $template,
                purpose: OutboundMessage::PURPOSE_ACCOUNT_WELCOME,
            ),
            'rule' => $chosen,
            'reason' => null,
        ];
    }

    private function usableVideo(WhatsappWelcomeRule $rule): ?string
    {
        $url = WelcomeRules::absoluteUrl($rule->video_url);

        return $url !== null && $this->videos->check($url)['ok'] ? $url : null;
    }
}
