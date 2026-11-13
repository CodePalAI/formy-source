<?php

namespace App\Http\Requests\Concerns;

use App\Models\Forms\AI\AiFormCompletion;
use Illuminate\Validation\Rule;

trait ValidatesAiCompletionIds
{
    private const AI_COMPLETION_IDS_MAX = 100;

    /**
     * AI work can finish while a form is unsaved or while a save is already in
     * flight. Only unclaimed completions owned by this caller may cross a save
     * boundary, plus, when saving an existing form, ones that form already
     * claimed: a save whose response was lost is sent again with the same ids.
     *
     * @return array<string, mixed>
     */
    protected function aiCompletionRules(?int $claimingFormId = null): array
    {
        return [
            'ai_form_completion_ids' => ['sometimes', 'array', 'max:' . self::AI_COMPLETION_IDS_MAX],
            'ai_form_completion_ids.*' => [
                'integer',
                'distinct',
                Rule::exists('ai_form_completions', 'id')->where(
                    fn ($query) => $query
                        ->where('user_id', $this->user()?->id)
                        ->where(fn ($claim) => $claimingFormId === null
                            ? $claim->whereNull('form_id')
                            : $claim->whereNull('form_id')->orWhere('form_id', $claimingFormId))
                ),
            ],
        ];
    }

    /**
     * The document read a request is built from, when the author got here by
     * uploading a scan.
     *
     * Importing a paper form is two model calls - read the document, then build
     * something from what was read - for one thing the author asked for.
     * Naming the read here is what lets the second half ride on the charge the
     * first already took. See the migration adding `source_completion_id` for
     * why one read buys exactly one follow-up.
     *
     * @return array<int, mixed>
     */
    protected function sourceCompletionRules(): array
    {
        return [
            'nullable',
            'integer',
            // Must be this caller's own finished read. Ownership is checked in
            // the query rather than after the fact so a guessed id reads as
            // "does not exist" instead of confirming someone else's.
            Rule::exists('ai_form_completions', 'id')->where(
                fn ($query) => $query
                    ->where('user_id', $this->user()?->id)
                    ->where('type', AiFormCompletion::TYPE_FORM_DOCUMENT)
                    ->where('status', AiFormCompletion::STATUS_COMPLETED)
            ),
            // Already spent. The unique index on the column is the real
            // guarantee; this exists so the ordinary case - a reloaded tab
            // replaying the same read - is a clean 422 rather than a race lost
            // against the database.
            Rule::unique('ai_form_completions', 'source_completion_id'),
        ];
    }
}
