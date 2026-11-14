<?php

namespace App\Models\Forms;

use Illuminate\Database\Eloquent\Model;

/**
 * One answer an author refused to have suggested on their behalf.
 *
 * Holds a hash rather than the answer. A refusal only has to answer "is this
 * one of the ones they said no to?", and keeping a second copy of a
 * respondent's words — in a row that survives the submission being deleted —
 * would make removal the opposite of erasure.
 */
class FormSuggestionDismissal extends Model
{
    protected $fillable = ['form_id', 'field_id', 'value_hash'];

    /**
     * Case and surrounding space are not a different answer.
     */
    public static function hash(string $value): string
    {
        return hash('sha256', mb_strtolower(trim($value)));
    }
}
