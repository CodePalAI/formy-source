<?php

/*
 * "Second look" (proposal review). Findings, summaries and the agent message
 * are always Hebrew — the proposals are Hebrew; these are the API's own
 * messages for an English interface.
 */

return [
    'not_available' => 'Second look is not available in this workspace.',
    'read_only' => 'You have read-only access to this workspace.',
    'not_member' => 'You do not have access to this workspace.',
    'paused' => 'New checks in Second look are paused for now. Proposals already checked are saved and open to read.',

    'upload' => [
        'no_files' => 'No files were selected.',
        'too_many' => 'You can upload up to :count files at a time.',
        'too_large' => 'The file is too large. The limit is :size MB.',
        'not_pdf' => 'Only PDF files can be checked.',
        'daily_limit' => 'You have reached today\'s check allowance (:count). You can continue tomorrow, or contact us to raise it.',
        'failed' => 'The file could not be saved. Please try again.',
        'accepted' => '{0} No file was accepted.|{1} One proposal is being checked.|[2,*] :count proposals are being checked.',
    ],

    'document' => [
        'not_found' => 'The proposal was not found. It may have been deleted, or its retention period has ended.',
        'deleted' => 'The proposal and everything kept about it were deleted.',
        'not_failed' => 'Only a failed check can be retried.',
    ],

    'finding' => [
        'reason_required' => 'Say briefly why this is not a problem.',
    ],
];
