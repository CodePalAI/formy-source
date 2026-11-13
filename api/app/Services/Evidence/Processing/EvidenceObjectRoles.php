<?php

namespace App\Services\Evidence\Processing;

final class EvidenceObjectRoles
{
    public const DATABASE_TO_CONTRACT = [
        'approval_input' => 'approval-input',
        'consent_event' => 'consent-event',
        'definition' => 'form-definition',
        'document' => 'rendition',
        'signature_image' => 'signature-image',
        'attachment' => 'attachment',
        'certificate' => 'completion-certificate',
    ];

    public static function contract(string $role): string
    {
        return self::DATABASE_TO_CONTRACT[$role] ?? str_replace('_', '-', $role);
    }

    public static function extension(string $mediaType): string
    {
        return match (strtolower($mediaType)) {
            'application/json' => 'json',
            'application/pdf' => 'pdf',
            'image/png' => 'png',
            'image/jpeg', 'image/jpg' => 'jpg',
            'image/gif' => 'gif',
            'image/webp' => 'webp',
            default => 'bin',
        };
    }
}
