<?php

return [
    'defaults' => [
        'version' => 1, 'domain' => 'operations', 'classification' => 'direct', 'risk' => 'read',
        'reason' => 'Current authority over the originating operation is required on every read; an operation ID is not a bearer credential.',
        'tool' => 'formy_get_operation', 'browser_step' => null, 'routes' => [],
        'sources' => ['client/api/forms.js', 'api/app/Http/Controllers/Forms/FormBulkTextReplaceController.php', 'api/app/Http/Controllers/Forms/FormSubmissionController.php'],
        'catalogs' => ['entitlements'], 'rule' => 'jobs', 'grants' => ['operations.read'], 'disclosure' => 'metadata',
        'semantics' => [
            'target' => 'operation', 'form_definition' => false, 'revision' => 'not_applicable',
            'job' => 'existing_job_adapter', 'provider' => 'none', 'selection' => 'single',
            'notes' => 'Only explicitly installed ledger adapters and per-origin projections are executable. Registry entries and existing cache poll endpoints alone do not provide durable authorization, revocation or result retention.',
        ],
        'input' => 'operation', 'output' => 'job', 'owner' => 'mcp-durable-jobs',
        'docs' => 'docs/development/mcp-operation-contracts.mdx#jobs-and-release-state',
        'tests' => ['originating-domain-authority', 'revoke-during-job', 'restart-and-cache-expiry', 'bounded-item-outcomes', 'no-arbitrary-retry'],
        'example' => 'Read actual progress for an owned operation after reconnect, subject to current grants and redaction.',
        'availability' => 'new_shared_operation',
    ],
    'operations' => [
        [
            'id' => 'operations.list', 'intent' => 'List only the current connection/actor permitted operations, approvals and domain jobs.',
            'tool' => 'formy_list_operations', 'variants' => ['own_operations', 'awaiting_approval', 'active_jobs', 'recent_receipts'],
            'input' => 'query', 'output' => 'page',
        ],
        [
            'id' => 'operations.status', 'intent' => 'Read durable status/progress for exports, bulk changes and document imports.',
            'variants' => ['submission_export', 'form_pdf_archive', 'bulk_replace', 'bulk_notice', 'bulk_undo', 'document_import'],
            'routes' => ['GET open/forms/{form}/submissions/export/status/{jobId}', 'GET open/forms/bulk-pdf/{workspace}/status/{jobId}', 'GET open/forms/bulk-replace/{workspace}/status/{jobId}', 'GET open/forms/bulk-notice/{workspace}/status/{jobId}', 'GET open/forms/bulk-undo/{workspace}/status/{jobId}', 'POST open/forms/bulk-import/{workspace}/status'],
            'availability' => 'existing_surface',
        ],
        [
            'id' => 'operations.result', 'intent' => 'Read actual saved outcomes, bounded item failures and permitted artifact metadata.',
            'tool' => 'formy_get_operation_result', 'variants' => ['receipt', 'partial_outcomes', 'warnings', 'artifact_metadata', 'uncertain'],
            'semantics' => ['notes' => 'Originating action/data grants are rechecked even for idempotency replay. Artifact bytes require artifacts.read and current disclosure authorization via artifacts.redeem, not only operations.read.'],
        ],
        [
            'id' => 'operations.cancel', 'intent' => 'Request fresh approval to stop a supported pending operation or its unstarted work without provider recall or rollback.',
            'classification' => 'approval_gated', 'risk' => 'configuration',
            'reason' => 'Cancellation changes execution state and may have domain consequences; supported state/provider rules and fresh confirmation apply.',
            'tool' => 'formy_cancel_operation', 'variants' => ['pending_approval', 'queued', 'unstarted_items', 'supported_running_cancel'],
            'grants' => ['operations.cancel', 'operations.read'],
            'docs' => 'docs/development/mcp-cancellation.mdx#input-and-source-eligibility',
            'semantics' => ['revision' => 'required', 'job' => 'durable', 'notes' => 'The bounded v1 control requires an immutable source proof and fresh approval. It stops pending approvals and unstarted effects using the existing ledger fences; no provider recall, arbitrary execution or rollback. Original and current source action/data grants remain required.'],
            'input' => 'operation', 'output' => 'approval',
        ],
        [
            'id' => 'operations.reconcile', 'intent' => 'Route an uncertain operation to a specifically supported domain reconciliation workflow.',
            'classification' => 'approval_gated', 'risk' => 'configuration',
            'reason' => 'A job grant never authorizes arbitrary retry, provider execution or financial recovery without the originating domain grant.',
            'tool' => 'formy_reconcile_operation', 'variants' => ['provider_receipt_lookup', 'supported_domain_reconciliation'],
            'grants' => ['operations.reconcile'],
            'semantics' => ['revision' => 'required', 'job' => 'durable', 'provider' => 'read', 'notes' => 'Intersect operations.reconcile with the exact domain contract, e.g. finance.reconcile or integrations.replay. Never dispatch by an arbitrary class/job name.'],
            'input' => 'operation', 'output' => 'approval',
        ],
    ],
];
