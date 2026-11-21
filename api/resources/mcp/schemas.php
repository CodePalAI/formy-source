<?php

return [
    'input' => [
        'query' => [
            'Explicit granted workspace and object bounds; no most-recent-workspace fallback.',
            'Typed allowlisted filters/sort/selected fields; authorize query fields as well as returned fields.',
            'Finite qualified page/result/filter limits, deterministic ordering and opaque tenant/query-bound cursor.',
        ],
        'object' => ['Typed object IDs resolved within granted tenant; reject foreign nested references.', 'Only documented parameters; finite request size and depth.'],
        'new_form' => ['Explicit destination workspace; validated canonical field/settings catalogs.', 'Create draft only, initialize revision, idempotency key, actual saved values and generated-ID mapping.'],
        'draft_changes' => ['Expected revision and idempotency key; server-loaded draft-only target.', 'Atomic bounded deterministic change batch; stable IDs, historical fields, references and repeater schemas.', 'No FormChatTurnExecutor persistence callbacks during validation; live/consequential edits use a separate approved operation.'],
        'configuration' => ['Typed allowlisted domain configuration; no arbitrary execute payload or raw API call.', 'Expected revision where applicable, idempotency key and server-derived immutable semantic preview.', 'Secret fields accepted only by trusted browser; model supplies opaque existing credential references.'],
        'selection' => ['Explicit bounded IDs or server-resolved filter selection, frozen before approval.', 'Per-object revisions, recipient/destination/quota effects and idempotency key.', 'No widening the approved selection during execution; expose item-level failures.'],
        'send' => ['Eligible form, recipient selection, fill/sign mode, channel and explicit schedule/timezone.', 'Freeze recipients/routing/destinations/cost/quota and target revisions before fresh Formy approval.', 'Idempotency key; provider-specific receipt/reconciliation, not a model-supplied confirmation flag.'],
        'upload' => ['Opaque owned upload intent/artifact reference, MIME/size limits and content inspection.', 'No filesystem path, unrestricted fetch URL, base64 bulk payload or ownership supplied by the caller.'],
        'preview' => ['Bounded canonical definition and synthetic inputs only; never a real respondent credential.', 'No submission, delivery, counters or secret evaluation; validate formula/logic dependencies with existing engines.'],
        'continuation' => ['Operation purpose, permitted object and safe first-party return target only.', 'No password, OTP, recovery code, API/provider token, payment credential or human signature through MCP.'],
        'operation' => ['Opaque operation ID plus current actor/client/connection/grant authority.', 'Cancellation/reconciliation is typed and state-specific; no generic job or provider retry.'],
        'none' => ['Not a tool input. Excluded source inventory only.'],
    ],
    'output' => [
        'page' => ['Allowlisted, redacted DTOs only; never serialize owner resources wholesale.', 'Returned count, omissions, applied filters/timezone, continuation and truthful count availability.', 'No passwords, credentials, tokens, recovery codes, cookies or secret-bearing URLs, including metadata and errors.'],
        'object' => ['Allowlisted model-safe projection with actual object state and revision where relevant.', 'No passwords, credentials, tokens, recovery codes, cookies or secret-bearing URLs.'],
        'saved' => ['Actual canonical persisted state, current revision, no-op/changed status, warnings and generated-ID mapping.', 'Report entitlement coercions; a saved draft is not a published form.', 'No secrets or broad owner resource serialization.'],
        'approval' => ['awaiting_approval, immutable semantic preview, operation ID, opaque first-party approval URL and expiry.', 'Never report sent/published/completed before approved execution; expose actual state through the operation receipt.'],
        'job' => ['Durable operation/job reference, queued/running/progress/partial/failed/cancelled/uncertain distinctions.', 'Bounded item failures and safe authorized result/artifact references; current authorization on every poll.'],
        'artifact' => ['Typed artifact ID, purpose, content type, size and expiry; no large inline file.', 'Authenticated redemption with current disclosure authority; bearer signed-link fallback requires explicit reviewed policy.'],
        'validation' => ['Deterministic field-path errors, warnings, dependency graph and bounded synthetic results.', 'Preview has no persisted business effects or provider deliveries.'],
        'continuation' => ['Opaque first-party handoff reference and purpose/status only; never browser/provider credentials or proof.', 'Human/browser completion is independently verified; the model cannot claim completion.'],
        'none' => ['No MCP result. This source must never be advertised as a tool.'],
    ],
];
