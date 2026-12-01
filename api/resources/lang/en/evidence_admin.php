<?php

return [
    'errors' => [
        'operator_required' => 'Only the owner can do this, from the operator session on his Mac (scripts/evidence-operator.sh, signed in with Touch ID). The console can pause the service and place holds, but it cannot resume the service or release a hold.',
        'plane_unreachable_pause' => 'The evidence plane is unreachable. The pause was not performed. Use the CLI break-glass path documented in the pause runbook.',
    ],
    'incident_notice' => [
        'body' => "Draft Privacy Protection Authority notice under Regulation 11(d) — counsel review required before sending.\n\nPrepared at: :prepared_at\nPlane state: :plane_state\nChanged at: :changed_at\nReason code: :reason_code\nRequest counts by state: :counts\nEstimated time window: :window\n\nIncident description: [להשלמה: factual description]\nAffected data categories: [להשלמה: categories]\nEstimated scope: [להשלמה: records/customers]\nContainment and preservation: protected evidence service status reviewed/paused as needed; operational logs and evidence are preserved.\nContact for follow-up: [להשלמה: name and role].",
    ],
    'alerts' => [
        'request_attention' => ['subject' => '[Formy] Evidence request needs attention', 'title' => 'Evidence request needs attention', 'body' => 'A protected evidence request moved to attention_required.'],
        'plane_paused' => ['subject' => '[Formy] Evidence service paused', 'title' => 'Evidence service paused', 'body' => 'The protected evidence service was paused.'],
        'plane_resumed' => ['subject' => '[Formy] Evidence service resumed', 'title' => 'Evidence service resumed', 'body' => 'The protected evidence service was resumed after readiness checks.'],
        'change_emergency' => ['subject' => '[Formy] Emergency control change proposed', 'title' => 'Emergency control change proposed', 'body' => 'A control change was proposed with an emergency reason.'],
        'change_approved' => ['subject' => '[Formy] Control change approved', 'title' => 'Control change approved', 'body' => 'A signing-service control change was approved.'],
        'change_executed' => ['subject' => '[Formy] Control change executed', 'title' => 'Control change executed', 'body' => 'A signing-service control change was executed or recorded for deployment reference.'],
        'change_payload_mismatch' => ['subject' => '[Formy] Control change failed', 'title' => 'Control change failed', 'body' => 'The proposal digest no longer matches the stored payload.'],
        'hold_placed' => ['subject' => '[Formy] Evidence hold placed', 'title' => 'Evidence hold placed', 'body' => 'A hold was placed on a request or workspace.'],
        'notice_posted' => ['subject' => '[Formy] Status notice posted', 'title' => 'Status notice posted', 'body' => 'A status notice was posted for the evidence service.'],
        'incident_notice_sent' => ['subject' => '[Formy] Incident notice marked sent', 'title' => 'Incident notice marked sent', 'body' => 'An authority notice draft was marked as sent.'],
        'security_key_added' => ['subject' => '[Formy] Security key added', 'title' => 'Security key added', 'body' => 'An operator security key was added.'],
        'security_key_removed' => ['subject' => '[Formy] Security key removed', 'title' => 'Security key removed', 'body' => 'An operator security key was removed or revoked.'],
        'step_up_repeated_failures' => ['subject' => '[Formy] Repeated step-up failures', 'title' => 'Repeated step-up failures', 'body' => 'Three WebAuthn step-up failures occurred within ten minutes.'],
        'step_up_counter_regression' => ['subject' => '[Formy] WebAuthn counter regression', 'title' => 'WebAuthn counter regression', 'body' => 'A WebAuthn assertion was rejected because its signature counter moved backwards.'],
        'emergency_operator_use' => ['subject' => '[Formy] Emergency operator use', 'title' => 'Emergency operator use', 'body' => 'An emergency contact used the signing-service console.'],
        'request_retry' => ['subject' => '[Formy] Evidence request retried', 'title' => 'Evidence request retried', 'body' => 'A protected evidence request was retried from attention_required.'],
        'security_key_counter_regression' => ['subject' => '[Formy] Security key counter regression', 'title' => 'Security key counter regression', 'body' => 'A security key assertion was rejected because its signature counter moved backwards.'],
        'plane_control_failed' => ['subject' => '[Formy] Plane control failed', 'title' => 'Plane control failed', 'body' => 'A pause or resume control call to the evidence plane failed.'],
        'change_execute_failed' => ['subject' => '[Formy] Change execution failed', 'title' => 'Change execution failed', 'body' => 'A signing-service control change failed during execution.'],
        'default' => ['subject' => '[Formy] Evidence alert :code', 'title' => 'Evidence alert :code', 'body' => 'A protected evidence service alert was emitted.'],
    ],
];
