<?php

/*
| Secure electronic-signature configuration.
|
| Covers the signer identity-verification (email OTP) feature: the HMAC token
| that proves an email was verified, and the one-time-code lifecycle. Secrets
| derive from APP_KEY by default so a fresh install works without extra env,
| but every deployment SHOULD set FORMY_SIGNATURE_IDENTITY_SECRET explicitly.
*/

return [

    // HMAC secret for the signer-identity verification token. Mirrors the
    // PdfPayloadSigner derivation so the platform works out of the box while
    // still allowing an explicit, rotated secret in production.
    'identity_signing_secret' => env(
        'FORMY_SIGNATURE_IDENTITY_SECRET',
        hash('sha256', 'formy-signer-identity:' . ((string) env('APP_KEY', 'app-key-missing')))
    ),

    // How long a confirmed identity token stays valid. Must comfortably exceed
    // the time a signer needs to finish the form and submit after verifying.
    'identity_token_ttl_seconds' => (int) env('FORMY_SIGNATURE_IDENTITY_TOKEN_TTL_SECONDS', 1800),

    // One-time passcode lifecycle.
    'otp' => [
        'length' => (int) env('FORMY_SIGNATURE_OTP_LENGTH', 6),
        'ttl_seconds' => (int) env('FORMY_SIGNATURE_OTP_TTL_SECONDS', 600),
        // Wrong-code attempts allowed before the code is invalidated.
        'max_attempts' => (int) env('FORMY_SIGNATURE_OTP_MAX_ATTEMPTS', 5),
        // Minimum seconds between code requests for the same form+email.
        'resend_cooldown_seconds' => (int) env('FORMY_SIGNATURE_OTP_RESEND_COOLDOWN_SECONDS', 30),
    ],

    // Route throttle: code requests / confirmations allowed per minute per IP.
    'verification_throttle_per_minute' => (int) env('FORMY_SIGNATURE_VERIFICATION_THROTTLE_PER_MINUTE', 10),

    // Route throttle: public evidence-verification lookups per minute per IP.
    'verify_throttle_per_minute' => (int) env('FORMY_SIGNATURE_VERIFY_THROTTLE_PER_MINUTE', 30),

    /*
    | Optional external organization-seal hook (disabled by default).
    |
    | Only the no-op `null` driver is implemented; enabling it records "skipped".
    | An unsupported enabled driver throws instead of falling back to `null`.
    | Disabled sealing leaves ordinary signing unchanged, regardless of driver.
    | No provider API, certificate service or cryptographic artifact validation
    | is implemented here. A future integration needs a contracted, tested
    | adapter and legal review; a server seal does not upgrade a person's
    | signature to an advanced, qualified or Israeli certified tier.
    */
    'seal' => [
        'enabled' => (bool) env('FORMY_SIGNATURE_SEAL_ENABLED', false),
        'driver' => env('FORMY_SIGNATURE_SEAL_DRIVER', 'null'),
    ],

];
