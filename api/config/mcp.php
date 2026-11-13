<?php

return [
    'redirect_domains' => [],
    'custom_schemes' => [],
    'authorization_server' => env('FORMY_MCP_ISSUER'),

    'formy' => [
        // OAuth installation is separate from production resource exposure.
        'enabled' => env('FORMY_MCP_ENABLED', false) === true,
        'resource_url' => env('FORMY_MCP_RESOURCE_URL'),

        'artifacts' => [
            'enabled' => env('FORMY_MCP_ARTIFACTS_ENABLED', false) === true,
            'disk' => env('FORMY_MCP_ARTIFACTS_DISK'),
            'limits' => [
                'rows' => 500,
                'snapshot_bytes' => 65536,
                'file_bytes' => 262144,
                'active_per_connection' => 10,
                'retention_seconds' => 3600,
            ],
        ],

        'operations' => [
            'modules' => env('FORMY_MCP_OPERATION_MODULES', '[]'),
            'admission_enabled' => env('FORMY_MCP_OPERATION_ADMISSION_ENABLED', false),
        ],

        'clients' => [
            // Null is uninstalled; an explicit [] installs a closed, empty profile set.
            'profiles' => env('FORMY_MCP_CLIENT_PROFILES'),
            'cache_store' => env('FORMY_MCP_CLIENT_CACHE_STORE'),
            'metadata_limits' => [],
        ],

        'transport' => [
            'allowed_origins' => env('FORMY_MCP_ALLOWED_ORIGINS', '[]'),
            'limits' => [
                'max_body_bytes' => 262144,
                'max_json_depth' => 32,
                'max_id_bytes' => 128,
                'max_method_bytes' => 128,
                'max_name_bytes' => 2048,
                'max_header_bytes' => 4096,
                'max_cursor_bytes' => 256,
                'default_page_size' => 15,
                'max_page_size' => 50,
                'max_catalog_items' => 1000,
            ],
        ],
        'runtime' => [
            'cursor_key' => env('FORMY_MCP_CURSOR_KEY'),
            'max_response_bytes' => 262144,
            'max_source_bytes' => 262144,
            'cursor_ttl_seconds' => 300,
            // Pre-authentication flood guard only. Hosted connectors (Claude.ai,
            // ChatGPT) call from their vendor's shared egress, so this bucket is
            // shared by every customer of that vendor; the per-user and
            // per-connection limits below are the real per-customer limits.
            'requests_per_ip_per_minute' => 1000,
            'requests_per_user_per_minute' => 120,
            'requests_per_connection_per_minute' => 60,
        ],
        'submissions' => [
            'candidate_rows' => 10000,
            'source_bytes' => 16777216,
            'statement_milliseconds' => 2000,
            'groups' => 1000,
        ],

        'oauth' => [
            'enabled' => (bool) env('FORMY_MCP_OAUTH_ENABLED', false),
            'issuance_enabled' => (bool) env('FORMY_MCP_OAUTH_ISSUANCE_ENABLED', true),
            'consent_url' => env('FORMY_MCP_CONSENT_URL'),
            'private_key' => env('FORMY_MCP_PRIVATE_KEY'),
            'public_key' => env('FORMY_MCP_PUBLIC_KEY'),
            'encryption_key' => env('FORMY_MCP_ENCRYPTION_KEY'),
            'access_token_seconds' => 300,
            'authorization_code_seconds' => 60,
            'authorization_request_seconds' => 600,
            'refresh_idle_seconds' => 7 * 86400,
            'refresh_absolute_seconds' => 30 * 86400,
            'consent_seconds' => 90 * 86400,
            'client_secret_seconds' => 365 * 86400,
            'max_connections_per_user' => 25,
            'max_pending_requests' => 1000,
            'max_registered_clients' => 1000,
            'max_workspaces' => 25,
            'max_forms_per_workspace' => 100,
            'max_fields_per_form' => 200,
            'request_bytes' => 32768,
            'json_depth' => 32,
            'registration_enabled' => env('FORMY_MCP_OAUTH_REGISTRATION_ENABLED', false) === true,
            // Existing legacy identities are not retrofitted into managed registrations.
            'registration_profiles' => [],
            'throttle' => [
                'authorize' => 20,
                // Hosted connectors refresh 300-second access tokens from shared
                // vendor egress, so this is effectively a per-vendor-IP budget.
                'token' => 120,
                'register' => 5,
                'browser' => 30,
                'revoke' => 30,
            ],
        ],

        // Qualification inputs, not an assertion of production conformance.
        'protocol' => [
            'request_versions' => ['2026-07-28'],
            'initialize_versions' => ['2025-11-25', '2025-06-18'],
        ],
    ],
];
