<?php

return [
    'version' => 1,
    'route_files' => ['api/routes/api.php', 'api/routes/fireberry.php', 'api/routes/api-external.php', 'api/routes/api-mvp.php', 'api/routes/mcp.php', 'api/routes/mcp-approvals.php', 'api/routes/mcp-artifacts.php', 'api/routes/mcp-resource.php'],
    'client_files' => [
        'client/api/admin.js', 'client/api/auth.js', 'client/api/backoffice.js',
        'client/api/base.js', 'client/api/billing.js', 'client/api/cashcow.js', 'client/api/contacts.js',
        'client/api/content.js', 'client/api/documentTemplates.js', 'client/api/emailConsent.js', 'client/api/emailPreferences.js', 'client/api/evidence.js', 'client/api/fireberry.js', 'client/api/forms.js',
        'client/api/index.js', 'client/api/mcp.js', 'client/api/morning.js', 'client/api/oauth.js',
        'client/api/oidc.js', 'client/api/payments.js', 'client/api/signing.js', 'client/api/support.js',
        'client/api/templates.js', 'client/api/tokens.js', 'client/api/uploads.js',
        'client/api/workspace.js',
        'client/api/studio.js',
        'client/api/review.js',
        'client/api/annualReports.js',
        'client/api/batch-fill.js',
        'client/api/employees.js',
        'client/api/employeePortal.js',
    ],
    'domain_files' => [
        'forms.php', 'data.php', 'contacts-sending.php', 'integrations.php',
        'workspace.php', 'account-billing.php', 'jobs.php', 'excluded.php',
    ],
    'client_gaps' => [
        [
            'file' => 'client/api/workspace.js', 'signature' => 'GET open/workspaces/{}',
            'operation' => 'workspaces.read', 'kind' => 'unwired_wrapper',
            'reason' => 'workspaceApi.get has no route; customer workspace details currently arrive in the authorized workspace list.',
        ],
        [
            'file' => 'client/api/billing.js', 'signature' => 'GET subscription',
            'operation' => 'billing.read', 'kind' => 'unwired_wrapper',
            'reason' => 'getSubscription is stale. The reachable customer workflow is subscription/overview.',
        ],
        [
            'file' => 'client/api/content.js', 'signature' => 'GET content/plans',
            'operation' => 'context.capabilities', 'kind' => 'unwired_wrapper',
            'reason' => 'No standalone plans endpoint. PlanPolicy and content/feature-flags carry the current matrix.',
        ],
        [
            'file' => 'client/api/oidc.js', 'signature' => 'GET oidc-connections',
            'operation' => 'excluded.legacy_clients', 'kind' => 'dead_non_customer_wrapper',
            'reason' => 'Global OIDC management is unregistered and not customer workspace SSO.',
        ],
        [
            'file' => 'client/api/oidc.js', 'signature' => 'POST oidc-connections',
            'operation' => 'excluded.legacy_clients', 'kind' => 'dead_non_customer_wrapper',
            'reason' => 'Global OIDC creation is unregistered and must not become an MCP administration escape hatch.',
        ],
        [
            'file' => 'client/api/oidc.js', 'signature' => 'GET oidc-connections/{}',
            'operation' => 'excluded.legacy_clients', 'kind' => 'dead_non_customer_wrapper',
            'reason' => 'Global OIDC detail is unregistered; do not invent an enterprise implementation.',
        ],
        [
            'file' => 'client/api/oidc.js', 'signature' => 'PATCH oidc-connections/{}',
            'operation' => 'excluded.legacy_clients', 'kind' => 'dead_non_customer_wrapper',
            'reason' => 'Global OIDC update is unregistered and outside customer workspace scope.',
        ],
        [
            'file' => 'client/api/oidc.js', 'signature' => 'DELETE oidc-connections/{}',
            'operation' => 'excluded.legacy_clients', 'kind' => 'dead_non_customer_wrapper',
            'reason' => 'Global OIDC deletion is unregistered and outside customer workspace scope.',
        ],
    ],
    'client_dynamic_paths' => [
        // Signed consent links append the reader's raw query string verbatim.
        'client/api/emailConsent.js' => [
            'POST email/unsubscribe{}' => ['POST email/unsubscribe'],
            'GET email/resubscribe{}' => ['GET email/resubscribe'],
        ],
        'client/api/emailPreferences.js' => [
            'GET email/preferences{}' => ['GET email/preferences'],
            'POST email/preferences{}' => ['POST email/preferences'],
        ],
        'client/api/oidc.js' => [
            'GET @url' => ['GET auth/{}/callback'],
        ],
        // A new form's turn and its render share one helper that bounds the wait.
        'client/api/studio.js' => [
            'POST @url' => ['POST studio/{}/generate', 'POST studio/{}/generated/{}/render'],
        ],
        'client/api/uploads.js' => [
            'POST {}/upload-file' => ['POST forms/{}/upload-file', 'POST open/forms/{}/submissions/{}/upload-file'],
            'POST {}/signed-storage-url' => ['POST forms/{}/signed-storage-url', 'POST open/forms/{}/submissions/{}/signed-storage-url'],
            'POST {}/uploads/complete' => ['POST forms/{}/uploads/complete', 'POST open/forms/{}/submissions/{}/uploads/complete'],
        ],
        'client/api/forms.js' => [
            'POST open/forms/{}/integrations/{}/sheets-columns/{}' => [
                'POST open/forms/{}/integrations/{}/sheets-columns/remove',
                'POST open/forms/{}/integrations/{}/sheets-columns/recover',
                'POST open/forms/{}/integrations/{}/sheets-columns/cancel',
                'POST open/forms/{}/integrations/{}/sheets-columns/recheck',
            ],
        ],
    ],
];
