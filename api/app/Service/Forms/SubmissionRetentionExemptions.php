<?php

namespace App\Service\Forms;

use App\Models\Forms\FormSubmission;
use App\Models\Morning\MorningDocumentIssuance;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Relations\Relation;

/**
 * Submissions that automatic retention must never destroy.
 *
 * Kept as its own collaborator so both the retention service (which selects
 * what to purge) and the deletion service (which enforces the guard at the
 * point of deletion) can share one definition without depending on each other.
 *
 * Two classes are protected:
 *
 * Signed submissions carry `meta.signature_evidence`, including a SHA-256
 * digest of the answers that makes post-submission tampering detectable — the
 * property Israel's Electronic Signature Law 5761-2001 attaches to a secure
 * electronic signature. The signature is only worth anything for as long as the
 * evidence exists, so purging a signed response on a timer would quietly
 * demolish the customer's own legal position in a dispute.
 *
 * Submissions with a Morning document issuance back a tax document. The
 * issuance ledger deliberately survives the submission (its foreign key is
 * `nullOnDelete`), but the link from the invoice back to the response that
 * produced it does not, and that link is what an accountant reconciles against.
 *
 * Retention is a data-minimisation tool, and neither of these is data the
 * controller is free to minimise away automatically. Both remain deletable by
 * hand — this guard constrains the timer, not the owner.
 */
class SubmissionRetentionExemptions
{
    /**
     * Restrict a submissions query to rows that may be purged.
     *
     * Accepts a relation as well as a builder so callers can pass
     * `$form->submissions()` straight through without unwrapping it.
     */
    public function excludeProtected(Builder|Relation $query): Builder|Relation
    {
        return $query->whereNot(fn (Builder $inner) => $this->constrainToProtected($inner));
    }

    /**
     * Restrict a submissions query to rows that are protected.
     *
     * The alternatives are wrapped in their own group. Chaining `orWhere`
     * straight onto the caller's query would let the OR escape the constraints
     * already on it — `where form_id = ? and updated_at <= ? and is_signed`
     * OR'd with two unqualified clauses matches protected submissions belonging
     * to every other form and workspace.
     */
    public function constrainToProtected(Builder|Relation $query): Builder|Relation
    {
        return $query->where(function (Builder $inner) {
            $inner
                ->where('is_signed', true)
                ->orWhereNotNull('meta->signature_evidence')
                ->orWhereExists(function ($existsQuery) {
                    $existsQuery->selectRaw('1')
                        ->from((new MorningDocumentIssuance())->getTable())
                        ->whereColumn(
                            'morning_document_issuances.form_submission_id',
                            'form_submissions.id'
                        );
                });
        });
    }

    /**
     * Whether a single, already-loaded submission is protected.
     */
    public function isProtected(FormSubmission $submission): bool
    {
        if ($submission->is_signed) {
            return true;
        }

        if (is_array(($submission->meta ?? [])['signature_evidence'] ?? null)) {
            return true;
        }

        return MorningDocumentIssuance::query()
            ->where('form_submission_id', $submission->id)
            ->exists();
    }
}
