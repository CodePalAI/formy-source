<?php

/*
| The WhatsApp welcome: one short tutorial video Formy sends a new account
| holder on WhatsApp after they give their mobile number.
|
| `notices` is the registry of texts shown directly under the phone field.
| The client shows exactly one of them, word for word, and sends its key as
| `whatsapp_notice`; the server records consent only for a notice whose
| `purposes` include the message being sent, on each of its `channels`. A key
| that is missing or not listed here means the number is kept and no message
| ever follows.
|
| `welcome_v2` also names SMS: under it alone, a number that turns out not to
| be on WhatsApp may be sent the same tutorial once by SMS instead.
|
| Never edit a published text in place. Add a new version and point the client
| at it, so every consent row keeps naming the words that person actually saw.
*/

return [
    'notices' => [
        'welcome_v1' => [
            'text' => 'נשלח לכם לוואטסאפ סרטון הדרכה קצר מ-Formy. בלי ספאם, ואפשר להפסיק בכל רגע בתשובה "הסר".',
            'purposes' => ['account_welcome'],
            'channels' => ['whatsapp'],
        ],
        'welcome_v2' => [
            'text' => 'נשלח לכם לוואטסאפ סרטון הדרכה קצר מ-Formy (או ב-SMS, אם אין לכם וואטסאפ). בלי ספאם, ואפשר להפסיק בכל רגע בתשובה "הסר".',
            'purposes' => ['account_welcome'],
            'channels' => ['whatsapp', 'sms'],
        ],
        'contact_v1' => [
            'text' => 'נשתמש במספר כדי לזהות אתכם כשתפנו לתמיכה, ואם יהיה צורך, כדי ליצור איתכם קשר לגבי החשבון. בלי ספאם.',
            'purposes' => [],
            'channels' => [],
        ],
    ],
];
