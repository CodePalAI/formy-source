<?php

return [
    'enabled' => env('JOURNEY_ENABLED', true),
    // Enable only after masked replay and public-surface validation.
    'replay_enabled' => env('JOURNEY_REPLAY_ENABLED', false),
    'public_enabled' => env('JOURNEY_PUBLIC_ENABLED', false),
    'context_hours' => 168,
    'proof_minutes' => 30,
    'retention_days' => 90,
    'limits' => [
        'request_bytes' => 262144,
        'events' => 50,
        'context_visits' => 2000,
        'visit_clicks' => 500,
        'visit_segments' => 120,
        'visit_replay_bytes' => 5242880,
        'context_replay_bytes' => 20971520,
        'sessions_per_page' => 20,
        'visits_per_session' => 100,
        'clicks_per_visit' => 100,
    ],
    'throttle' => ['contexts' => 10, 'events' => 120, 'replay' => 30],
];
