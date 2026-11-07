<?php

/*
| Formy for Fireberry is Hebrew-only; this file mirrors the Hebrew keys so a
| request in another locale still gets a sentence rather than a key.
*/

return [

    'errors' => [
        'unavailable' => 'Formy is not available in Fireberry right now. Forms already sent keep working.',
        'org_not_allowed' => 'Formy is not open to this Fireberry organization yet.',
        'session_expired' => 'Please sign in to Formy again.',
        'origin_not_allowed' => 'This request came from somewhere that may not talk to Formy.',
        'invalid_identity' => 'We could not identify the Fireberry user. Refresh the page and try again.',
        'code_cooldown' => 'We just sent a code. You can ask for a new one in :seconds seconds.',
        'code_expired' => 'The code expired. Ask for a new one.',
        'code_invalid' => 'That code is wrong. :attempts attempts left.',
        'code_invalid_last' => 'That code is wrong. Ask for a new one.',
        'code_too_many_attempts' => 'Too many attempts. Ask for a new code in a few minutes.',
        'attempt_not_found' => 'This sign-in is no longer active. Start again.',
        'popup_required' => 'This account uses two-step verification, so it connects in the Formy window.',
        'staff_popup_required' => 'A Formy staff account connects only through the Formy window.',
        'not_workspace_admin' => 'You can only connect a workspace you administer.',
        'connected_elsewhere' => 'This organization is already connected to another Formy workspace.',
        'pending_approval' => 'Your request to join is waiting for :owner to approve it.',
        'access_revoked' => 'Your access to Formy in this organization was removed. Ask whoever connected Formy.',
        'manage_only' => 'Only someone who manages Formy in this organization can change this.',
        'owner_only' => 'Only whoever connected Formy to this organization can do this.',
        'blocked_account' => 'This Formy account is blocked. Contact us through the site chat.',
        'token_invalid' => 'Fireberry did not accept the token. Check you copied all of it from your Fireberry profile.',
        'token_unreachable' => 'We could not check the token with Fireberry right now. Try again in a moment.',
        'token_other_org' => 'The token belongs to another Fireberry organization. Copy a token from this one.',
        'write_failed' => 'Fireberry did not accept the update right now. The answers are saved in Formy; try again in a moment.',
    ],

    'mail' => [
        'connect_code' => [
            'subject' => 'Your code to connect Formy in Fireberry: :code',
            'preheader' => 'The code is valid for :minutes minutes and is for you only.',
            'headline' => 'Connecting Formy from Fireberry',
            'greeting' => 'Hi :name 👋',
            'greeting_anonymous' => 'Hi 👋',
            'intro' => 'Enter this code in the Formy panel in Fireberry:',
            'ttl' => 'The code is valid for :minutes minutes.',
            'ignore' => 'If you did not ask to connect Formy, you can ignore this email. Without the code nobody can connect as you.',
        ],
    ],

    'workspace' => [
        'default_name' => 'Formy in Fireberry',
        'default_icon' => '🔥',
    ],

    'send' => [
        'sms' => 'Hi :name, :sender asks you to fill in ":form": :url',
        'sms_no_name' => 'Hi, :sender asks you to fill in ":form": :url',
        'whatsapp' => 'Hi :name, here is ":form" to fill in: :url',
        'whatsapp_no_name' => 'Hi, here is ":form" to fill in: :url',
        'mail_subject' => ':sender asks you to fill in ":form"',
        'mail_preheader' => 'The form already knows some of your details; it takes a few minutes.',
        'mail_greeting' => 'Hi :name,',
        'mail_greeting_anonymous' => 'Hi,',
        'mail_intro' => ':sender asks you to fill in ":form". Some details are already filled in, so only what is missing remains.',
        'mail_cta' => 'Fill in the form',
        'mail_expiry' => 'This link is personal and valid until :date. Do not share it.',
        'errors' => [
            'template_unavailable' => 'This form is not available right now. Pick another or check it on the Formy page.',
            'mapping_broken' => 'A form field no longer matches the Fireberry fields. Fix the mapping on the Formy page before sending.',
            'invalid_record' => 'We could not identify the record. Refresh the page and try again.',
            'phone_required' => 'A valid mobile number is needed to send a message.',
            'email_required' => 'A valid email address is needed to send by email.',
            'tests_exhausted' => 'You used all :cap free tests. Sending to a customer starts a 14-day Basic trial.',
            'locked' => 'Sending new forms needs the Basic plan. Everything already sent keeps working.',
            'limit_reached' => 'This month\'s signed documents are used up. Forms already sent keep working.',
            'sms_allowance' => 'The trial SMS messages are used up. Send by WhatsApp from your phone or by email.',
            'sms_failed' => 'The message was not sent. Send by WhatsApp from your phone or copy the link.',
            'sms_unavailable' => 'SMS cannot be sent from here right now. Send by WhatsApp from your phone, by email or with a link.',
        ],
    ],

    'recap' => [
        'subject_day10' => 'What Formy did in Fireberry in 10 days',
        'subject_day13' => 'One day left in your Formy for Fireberry trial',
        'subject_ended' => 'Your Formy for Fireberry trial ended',
        'preheader' => ':sent forms sent, :signed signed, :fields fields updated on cards.',
        'headline_day10' => 'Ten days of Formy in Fireberry',
        'headline_day13' => 'One day left in your trial',
        'headline_ended' => 'Your trial ended',
        'greeting' => 'Hi :name,',
        'stats' => 'So far: :sent forms sent from cards, :signed signed, and :fields fields updated on cards without typing.',
        'stats_empty' => 'No form has gone to a customer yet. Open a card in Fireberry and send from the Formy panel.',
        'day10' => 'Four days of the trial are left. Sending after that needs the :plan plan.',
        'day13' => 'The trial ends tomorrow. Forms already sent keep working, and every template and mapping is kept.',
        'ended' => 'Sending new forms waits for an upgrade. Everything already sent still gets filled in and written to cards, and the history stays.',
        'price' => ':plan plan: ₪:monthly a month, or ₪:yearly a month billed yearly.',
        'cta' => 'Upgrade from Formy in Fireberry',
    ],

];
