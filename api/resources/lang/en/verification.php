<?php

return [

    'verified' => 'Your email has been verified!',
    'invalid' => 'The verification link is invalid.',
    'email_changed' => 'The account\'s email changed during verification, so it was not marked verified. The row now shows the new address.',
    'already_verified' => 'The email is already verified.',
    'user' => 'We can\'t find a user with that e-mail address.',
    'sent' => 'We have e-mailed your verification link!',
    'sent_if_needed' => 'If an account with that address still needs verifying, we have e-mailed it a verification link.',
    /*
     * Carries the product name for the same reason the welcome subject does:
     * this is the re-send, reaching someone who asked a second time and is
     * scanning a full inbox for it. Sentence case matches the rest of the
     * bundle; the stock Laravel string was Title Case.
     */
    'email_subject' => 'Verify your email address for :app',
    'email_code' => 'Your email verification code: **:code**. Type it in :app; it is valid for :hours hours.',
    'email_intro' => 'You can also click the button below to verify your email address.',
    'email_action' => 'Verify Email Address',
    'email_expires' => 'This link is valid for :hours hours. If it expires, you can request a new one from your account.',
    'email_outro' => 'If you did not create an account, no further action is required.',

    /*
     * Welcome variant. Sent only on the very first email, straight after
     * registration (EmailVerificationSender::SOURCE_REGISTRATION). It greets by
     * name and explains what verification unlocks; it deliberately carries no
     * onboarding link list. See the Hebrew bundle for the full rationale.
     */
    'welcome_subject' => 'Verify your email address for :app',
    'welcome_greeting' => 'Hi :name,',
    'welcome_intro' => 'Thanks for signing up to :app.',
    'welcome_code_intro' => 'To publish forms on :app, we need to confirm this address is yours. Here is your 6-digit code:',
    'welcome_code_ttl' => 'Type it in :app when you publish your first form. The code is valid for :hours hours.',
    'welcome_link_intro' => 'Rather click? This button verifies the address just the same:',
    'welcome_action_intro' => 'One last thing: let us confirm this email address is really yours.',
    'welcome_action' => 'Verify Email Address',
    'welcome_soft_gate' => 'Verifying unlocks publishing forms and collecting responses, so it is worth confirming now to have everything ready.',
    'welcome_outro' => 'If you did not sign up to :app, you can ignore this email and the account will stay inactive.',

    // See the Hebrew bundle for why these exist.
    'welcome_headline' => 'Your email verification code',
    'welcome_preheader' => 'A 6-digit code to verify your email, valid for :hours hours. Verifying unlocks publishing.',
    'email_headline' => 'Verify your email address',
    'email_preheader' => 'A quick confirmation of your address. The link is valid for :hours hours.',

    'code' => [
        'cooldown' => 'We already sent a code. You can request a new one in :seconds seconds.',
        'expired' => 'That code has expired. Please request a new one.',
        'invalid' => 'That code is not correct. Check your email and try again.',
        'too_many_attempts' => 'Too many incorrect attempts. Please request a new code.',
    ],

];
