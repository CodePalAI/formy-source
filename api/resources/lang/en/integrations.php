<?php

return [
    'sheets_links' => [
        'mode_label' => 'attachment link destination',
        'source_label' => 'Google Drive connection',
        'mode_invalid' => 'Choose Formy, the verified Google Drive file, or its containing folder.',
        'source_required' => 'Choose an active Google Drive connection on this form with a connected Google account and file access. Its conditions must allow the same responses.',
        'disabled' => 'Verified Drive links are not available on this installation yet. Existing opted-in deliveries are held without fallback links.',
        'sender_busy' => 'A spreadsheet write or column change needs confirmation first. Recheck it without resending before changing attachment links.',
        'legacy_deferred' => 'Older deliveries need confirmation or a compatible saved snapshot before this connection can adopt Drive links. Nothing was changed or resent.',
        'destination_pending' => 'Finish preparing the existing spreadsheet before choosing Drive links. No settings were changed.',
        'preflight_failed' => 'The existing spreadsheet or its column inventory could not be verified. Check the saved Google connection and file, then try again. No settings were changed.',
        'unsupported_layout' => 'Verified Drive links currently require a plain-grid tab, not a Google Table. Keep Formy links on this connection; its current settings and rows were not changed.',
    ],
    'sheets_delivery' => [
        'uncertain' => [
            'reference' => ':rows row(s) were prepared. We did not receive definitive confirmation that they were appended.',
            'action' => 'Open the form’s Google Sheets settings and choose “Check deliveries without resending” under “Spreadsheet columns”. This reads the commit receipt even after tracking columns were removed; it does not resend responses.',
        ],
        'failing' => [
            'action' => 'Open the form’s Google Sheets settings and review the connection’s message. Use read-only recheck first when offered. Do not recreate removed columns or paste responses whose delivery is still uncertain.',
        ],
    ],
];
