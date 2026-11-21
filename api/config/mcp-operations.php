<?php

return [
    'queue' => 'mcp-effects',
    'request_bytes' => 65536,
    'proposal_bytes' => 131072,
    'result_bytes' => 65536,
    'effect_bytes' => 32768,
    'max_items' => 500,
    'approval_seconds' => 900,
    'decision_seconds' => 300,
    'lease_seconds' => 90,
    'max_attempts' => 3,
    'backoff_seconds' => [5, 30, 120],
    'retention_seconds' => 604800,
    'lifetime_seconds' => 604800,
    'execution_seconds' => 86400,
    'dispatch_interval_seconds' => 60,
];
