<?php

declare(strict_types=1);

namespace App\Services\Evidence\Capture;

final class DisclosureRegistry
{
    private const TEXTS = [
        'he-v2' => [
            'he' => 'החתימה שלך נחתמת אלקטרונית. בעת החתימה נתעד את מועד החתימה, כתובת ה-IP והדפדפן שלך, וטביעת אצבע קריפטוגרפית של מה שאישרת, כדי שניתן יהיה לזהות שינוי שייעשה ברשומה לאחר מכן. זוהי חתימה אלקטרונית רגילה.',
            'en' => 'Your signature is captured electronically. When you sign we record the signing time, your IP address and browser, and a cryptographic fingerprint of what you approved, so that a later change to the record can be detected. This is an ordinary electronic signature.',
        ],
    ];

    public function text(string $version, string $locale): ?string
    {
        return self::TEXTS[$version][$locale] ?? null;
    }
}
