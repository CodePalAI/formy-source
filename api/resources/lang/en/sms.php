<?php

return [
    'validation' => [
        'contract_excluded' => 'SMS delivery is excluded from this workspace’s contract. Email delivery remains available.',
        'mobile_number' => 'Enter a valid mobile number that can receive SMS. Landlines are not supported.',
        'consent_field' => 'Choose a visible, enabled checkbox with the exact approved SMS consent text shown in setup and no checked default. PDF-only fields cannot be used.',
        'message_length' => 'The final SMS must contain at most 1,000 UTF-8 characters, including field values. It will not be shortened.',
        'configure_permission' => 'Open the SMS settings and confirm recipient permission before enabling this integration.',
    ],
    'attributes' => [
        'recipient_mode' => 'recipient mode',
        'recipients' => 'mobile recipients',
        'phone_field_id' => 'phone field',
        'consent_field_id' => 'SMS consent checkbox',
        'fixed_consent_confirmed' => 'recipient consent confirmation',
        'message' => 'SMS message',
    ],
];
