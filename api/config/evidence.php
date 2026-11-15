<?php

$parseList = static fn (?string $value): array => array_values(array_filter(
    array_map('trim', explode(',', (string) $value)),
    static fn (string $item): bool => $item !== ''
));

$parseLowerList = static fn (?string $value): array => array_map(
    static fn (string $item): string => strtolower($item),
    $parseList($value)
);

$appUrl = (string) config('app.url', 'https://formy.co.il');
$frontUrl = (string) config('app.front_url', $appUrl);
$rpHost = parse_url($frontUrl, PHP_URL_HOST) ?: parse_url($appUrl, PHP_URL_HOST) ?: 'formy.co.il';

return [
    'enabled' => (bool) env('FORMY_EVIDENCE_ENABLED', false),
    'environment' => env('FORMY_EVIDENCE_ENVIRONMENT', 'development'),
    'plane_driver' => env('FORMY_EVIDENCE_PLANE_DRIVER', 'fake'),
    'plane_url' => env('FORMY_EVIDENCE_PLANE_URL'),
    'plane_region' => env('FORMY_EVIDENCE_PLANE_REGION', 'il-central-1'),
    'plane_capture_role_arn' => env('FORMY_EVIDENCE_PLANE_CAPTURE_ROLE_ARN'),
    'plane_control_role_arn' => env('FORMY_EVIDENCE_PLANE_CONTROL_ROLE_ARN'),
    // Regional STS endpoint in the application's own region. Its session tokens are
    // valid in opt-in regions such as il-central-1; global-endpoint tokens are not.
    'plane_sts_region' => env('FORMY_EVIDENCE_PLANE_STS_REGION', env('AWS_DEFAULT_REGION', 'us-east-1')),
    // Tracks config/filesystems.php ('default' => FILESYSTEM_DRIVER), as config/pdf.php does.
    // Production sets FILESYSTEM_DRIVER=s3 and never FILESYSTEM_DISK, so reading only the
    // latter put staging and packages on each container's own disk, invisible to the
    // queue workers. FILESYSTEM_DISK stays as a fallback for self-hosted .env files.
    'storage_disk' => env('FORMY_EVIDENCE_STORAGE_DISK', env('FILESYSTEM_DRIVER', env('FILESYSTEM_DISK', 'local'))),
    'legacy_blinding_secret' => env('FORMY_EVIDENCE_LEGACY_BLINDING_SECRET'),

    'allowlist' => [
        'version' => 'allowlist/v1',
        'approved_at' => '2026-09-23T05:53:23.940Z',
        'lawyer_review' => 'pending_before_ga',
        'groups' => [
            'allowed' => ['business_agreement', 'consent_waiver', 'employment', 'health_intake', 'private_registration', 'operational_record'],
            'lawyer_first' => ['residential_lease_brokerage', 'tax_national_insurance_form', 'medical_consent_formal', 'finance_credit_insurance'],
            'blocked' => ['will', 'notarial_affidavit', 'real_estate_transfer', 'enduring_power_of_attorney', 'court_filing', 'tax_invoice_bookkeeping', 'personal_status', 'witness_or_in_person'],
            'unlisted' => ['general'],
        ],
        'capacity' => [
            'self' => ['*'],
            'organization_representative' => ['*'],
            'parent_or_guardian' => ['consent_waiver', 'health_intake', 'private_registration', 'operational_record'],
        ],
    ],

    'retention' => [
        'signed_records_years' => null,
        'recommended_signed_records_years' => 7,
        'lock_days' => 30,
        'logs_months' => 24,
        'scratch_days' => 7,
        'quarantine_days' => 30,
        'closure_notice_days' => 90,
        'public_material_years' => 7,
    ],

    'lease' => [
        'min_remaining_seconds' => 5,
        'request_timeout_seconds' => 3,
    ],
    'processing' => [
        'claim_seconds' => 120,
        'backoff_base_seconds' => 30,
        'backoff_max_seconds' => 3600,
        'max_attempts' => 12,
        'plane_timeout_seconds' => 20,
    ],
    'copy' => [
        'session_hours' => (int) env('FORMY_EVIDENCE_COPY_SESSION_HOURS', 24),
        'email_days' => (int) env('FORMY_EVIDENCE_COPY_EMAIL_DAYS', 7),
    ],
    'limits' => [
        'object_bytes' => 26214400,
        'request_bytes' => 104857600,
        'objects' => 40,
    ],
    'binding' => [
        'ttl_hours' => 24,
        'secret' => env('FORMY_EVIDENCE_BINDING_SECRET'),
    ],
    'step_up' => [
        'ttl_seconds' => (int) env('FORMY_EVIDENCE_STEP_UP_TTL_SECONDS', 300),
    ],
    'security_keys' => [
        // A newly registered key approves only the actions in
        // EvidenceStepUp::NEW_KEY_PURPOSES until it is this many hours old.
        'cooling_off_hours' => max(0, (int) env('FORMY_EVIDENCE_SECURITY_KEY_COOLING_OFF_HOURS', 24)),
    ],
    'change_delay_hours' => (int) env('FORMY_EVIDENCE_CHANGE_DELAY_HOURS', 24),
    'alert_emails' => $parseLowerList(env('FORMY_EVIDENCE_ALERT_EMAILS', '')),
    'emergency_contacts' => $parseLowerList(env('FORMY_EVIDENCE_EMERGENCY_CONTACT_EMAILS', '')),
    'pilot_workspace_ids' => array_map('strval', $parseList(env('FORMY_EVIDENCE_PILOT_WORKSPACE_IDS', ''))),
    'staging_disk' => env('FORMY_EVIDENCE_STORAGE_DISK', env('FILESYSTEM_DRIVER', env('FILESYSTEM_DISK', 'local'))),
    'webauthn' => [
        'rp_id' => env('FORMY_EVIDENCE_WEBAUTHN_RP_ID', $rpHost),
        'rp_name' => env('FORMY_EVIDENCE_WEBAUTHN_RP_NAME', 'Formy'),
        'allowed_origins' => $parseList(env('FORMY_EVIDENCE_WEBAUTHN_ALLOWED_ORIGINS', $frontUrl)),
    ],
    'trust' => [
        // Directory holding the pinned trust bundle per environment (<environment>.json),
        // committed after each plane deployment. The app verifies plane signatures only
        // against this copy, never against a bundle fetched at run time.
        'path' => env('FORMY_EVIDENCE_TRUST_BUNDLE_PATH', resource_path('evidence/trust')),
    ],
    'fake_plane' => [
        // Development and test only; null keeps the fake plane in memory.
        'state_path' => env('FORMY_EVIDENCE_FAKE_PLANE_STATE_PATH', storage_path('app/evidence-fake-plane')),
    ],
    'notice_version' => 'evidence-notice/v1',
    'profiles' => [
        'protected' => 'formy.s1.ordinary/v1',
        'standard' => 'formy.s0.legacy',
    ],
];
