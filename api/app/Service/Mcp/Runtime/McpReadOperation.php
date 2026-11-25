<?php

namespace App\Service\Mcp\Runtime;

enum McpReadOperation: string
{
    case Context = 'context.current';
    case Account = 'account.profile.read';
    case Workspaces = 'workspaces.read';
    case Folders = 'workspaces.folders.read';
    case Forms = 'forms.list';
    case Form = 'forms.read';
    case Fields = 'forms.fields.inspect';
    case History = 'forms.history.read';
    case Integrations = 'integrations.read';
    case Submissions = 'submissions.query';
    case Submission = 'submissions.detail';
    case Analytics = 'submissions.analytics';
    case Artifact = 'artifacts.redeem';

    public function paginated(): bool
    {
        return in_array($this, [self::Workspaces, self::Folders, self::Forms, self::History, self::Integrations, self::Submissions], true);
    }

    public function description(): string
    {
        return match ($this) {
            self::Context => 'Read the current delegated actor and explicitly consented workspace/form bounds. No credentials or browser session data.',
            self::Account => 'Read your current name, email, verification and security flags. Requires explicit account.read; no credentials or workspace data.',
            self::Workspaces => 'List currently permitted workspace names and roles in ascending workspace ID order. Use a null cursor for the first page.',
            self::Folders => 'List folder IDs, names, native colors and positions in ascending folder ID order. Requires explicit whole-workspace consent and current membership. No form counts or contained forms. Use a null cursor for the first page.',
            self::Forms => 'List permitted form summaries in one granted workspace, in ascending form ID order. No submission counts, search or cross-workspace query.',
            self::Form => 'Read safe_definition_v1: permitted field metadata, reviewed scalar settings and the current persisted revision. Not a round-trip editable definition.',
            self::Fields => 'Read current permitted field metadata and explicitly permitted repeater children. Secret fields and defaults are never returned.',
            self::History => 'List version metadata in ascending version ID order. Requires whole-form field authority and the existing history entitlement. No snapshots or diffs.',
            self::Integrations => 'List integration types and active/inactive status in ascending integration ID order. Inventory only; no configuration, destinations or provider credentials.',
            self::Submissions => 'Query authorized completed or partial submissions with explicitly selected fields and bounded filters, sorting and pagination. No unrestricted data or raw provider payloads.',
            self::Submission => 'Read one authorized submission with explicitly selected fields and safe historical-schema provenance. No unrestricted submission resource.',
            self::Analytics => 'Read authorized submission counts, missingness and selected-field summaries from a bounded query. Denied fields cannot influence filters or returned aggregates.',
            self::Artifact => 'Read metadata for an artifact owned by the current connection. Requires current originating-operation and disclosure permissions; no permanent or broad bearer download URL.',
        };
    }
}
