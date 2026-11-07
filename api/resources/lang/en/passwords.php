<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Password Reset Language Lines
    |--------------------------------------------------------------------------
    |
    | The following language lines are the default lines which match reasons
    | that are given by the password broker for a password update attempt
    | has failed, such as for an invalid token or invalid new password.
    |
    */

    'reset' => 'Your password has been reset!',
    'sent' => 'We have emailed your password reset link!',
    'sent_if_exists' => 'If an account exists for that email address, we have sent it a password reset link.',
    'reset_throttled_email' => 'A reset link was already sent to that address. Please check your spam folder, then try again in a few minutes.',
    'reset_throttled_ip' => 'Too many reset requests from this connection. Please try again in a few minutes.',
    'throttled' => 'Please wait before retrying.',
    'token' => 'This password reset token is invalid.',
    'user' => "We can't find a user with that email address.",
    /*
     * The product name belongs in a password-reset subject: it is the mail
     * most often imitated by phishing, and a reader deciding whether to trust
     * it should not have to open it to learn which account it concerns.
     * The headline takes the h1 slot that "Hello!" used to spend.
     */
    'reset_email_subject' => 'Reset your :app password',
    'reset_email_headline' => 'Reset your password',
    'reset_email_preheader' => 'The link is valid for :count minutes. If you did not request it, no action is needed.',
    'reset_email_intro' => 'You are receiving this email because we received a password reset request for your account.',
    'reset_email_action' => 'Reset Password',
    'reset_email_expire' => 'This password reset link will expire in :count minutes.',
    'reset_email_outro' => 'If you did not request a password reset, no further action is required.',

];
