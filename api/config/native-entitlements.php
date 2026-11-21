<?php

return [
    // Set only after the documented writer drain and operator-epoch advance.
    'authority_generation' => (int) env('FORMY_NATIVE_ENTITLEMENT_AUTHORITY_GENERATION', 0),
    'max_workspace_roots' => 32,
    'max_user_roots' => 256,
    'max_membership_edges' => 4096,
    'max_fact_rows' => 4096,
];
