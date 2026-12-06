<?php

namespace App\Mcp\Tools;

/**
 * Human-readable titles for every tool the MCP catalogue can expose, shown by
 * assistants instead of the machine name. Claude's connector directory flags a
 * tool without one, and ChatGPT shows them. Each descriptor carries the title
 * twice, as the tool's `title` and as `annotations.title`, because the MCP
 * schema has both and the directory policy names the annotation.
 *
 * McpToolTitlesTest fails when a planned tool has no entry here, so a tool is
 * never switched on without a title.
 */
final class McpToolTitles
{
    public const TITLES = [
        // Reads.
        'formy_get_context' => 'Get connection context',
        'formy_get_account' => 'Get account details',
        'formy_list_workspaces' => 'List workspaces',
        'formy_list_folders' => 'List folders',
        'formy_list_forms' => 'List forms',
        'formy_get_form' => 'Get a form',
        'formy_get_form_fields' => 'Get form fields',
        'formy_get_form_history' => 'Get form version history',
        'formy_list_integrations' => 'List form integrations',
        'formy_query_submissions' => 'Search responses',
        'formy_get_submission' => 'Get a response',
        'formy_summarize_submissions' => 'Summarize responses',
        'formy_get_artifact' => 'Get export details',
        // Operations and their records.
        'formy_create_draft' => 'Create a draft form',
        'formy_apply_form_changes' => 'Edit a draft form',
        'formy_change_form_visibility' => 'Request publishing or unpublishing forms',
        'formy_trash_forms' => 'Request moving forms to trash',
        'formy_prepare_submission_export' => 'Request a response export',
        'formy_cancel_operation' => 'Request a cancellation',
        'formy_get_operation' => 'Get request status',
        'formy_get_operation_result' => 'Get request result',
    ];

    public static function for(string $name): string
    {
        return self::TITLES[$name] ?? ucfirst(str_replace('_', ' ', preg_replace('/^formy_/', '', $name)));
    }
}
