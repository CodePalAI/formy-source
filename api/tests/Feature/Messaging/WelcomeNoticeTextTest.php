<?php

/*
 * The client shows the notices under the phone field word for word as the
 * server registers them, because the registered text is what a consent row
 * says the person saw.
 */

it('ships every notice text word for word in the client', function () {
    $he = json_decode(file_get_contents(base_path('../client/i18n/lang/he.json')), true, flags: JSON_THROW_ON_ERROR);

    expect([
        'welcome_v1' => data_get($he, 'auth.phone.notice_welcome'),
        'welcome_v2' => data_get($he, 'auth.phone.notice_welcome_sms'),
        'contact_v1' => data_get($he, 'auth.phone.notice_contact'),
    ])->toBe(collect(config('whatsapp_welcome.notices'))->map(fn (array $notice) => $notice['text'])->all());
});
