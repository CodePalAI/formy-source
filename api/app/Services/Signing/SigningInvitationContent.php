<?php

declare(strict_types=1);

namespace App\Services\Signing;

use App\Models\Forms\FormSigningStep;

final class SigningInvitationContent
{
    public static function subject(string $action, string $title, string $sender, string $locale): string
    {
        $key = match ($action) {
            FormSigningStep::ACTION_SIGN => 'messages.mail.subject.signing_invitation_sign',
            FormSigningStep::ACTION_CC => 'messages.mail.subject.signing_invitation_copy',
            default => 'messages.mail.subject.signing_invitation_approve',
        };

        return trans($key, ['form' => $title, 'sender' => $sender], $locale);
    }

    public static function body(
        string $action,
        ?string $name,
        string $title,
        string $sender,
        string $url,
        string $locale,
    ): string {
        $key = match ($action) {
            FormSigningStep::ACTION_SIGN => 'messages.signing.message.invitation_sign',
            FormSigningStep::ACTION_CC => 'messages.signing.message.invitation_copy',
            default => 'messages.signing.message.invitation_approve',
        };

        return trans($key, [
            'name' => $name ?: trans('messages.signing.message.fallback_name', [], $locale),
            'document' => $title,
            'sender' => $sender,
            'url' => $url,
        ], $locale);
    }

    public static function variables(
        ?string $name,
        string $title,
        string $sender,
        string $url,
        string $locale,
    ): array {
        return [
            '1' => $name ?: trans('messages.signing.message.fallback_name', [], $locale),
            '2' => $title,
            '3' => $sender,
            '4' => $url,
        ];
    }
}
