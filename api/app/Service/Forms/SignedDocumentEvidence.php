<?php

namespace App\Service\Forms;

use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;

/**
 * When each creator first had a document signed by someone outside their
 * workspace.
 *
 * This is TemplateActivationReport's recipient-completion proxy as one
 * set-based query: a completed response whose signing route completed, with a
 * completed `sign` participant on the current revision who left a signature
 * and an email that is neither the creator's nor a workspace member's. The
 * creator's own test signatures therefore do not count.
 *
 * The response must exist before its route completed, so the earliest
 * `routing_completed_at` is the moment every condition held and a horizon
 * cutoff can be compared against it directly.
 */
class SignedDocumentEvidence
{
    /**
     * @param array<int, int> $creatorIds
     * @return array<int, CarbonImmutable> creator id => first signed document
     */
    public function firstSignedAt(array $creatorIds, CarbonInterface $asOf): array
    {
        $observed = ActivationReportWindow::databaseTime($asOf);
        $first = [];
        foreach (array_chunk(array_values($creatorIds), 1000) as $chunk) {
            $rows = DB::table('form_submissions')
                ->join('forms', 'forms.id', '=', 'form_submissions.form_id')
                ->join('users as creators', 'creators.id', '=', 'forms.creator_id')
                ->whereIn('forms.creator_id', $chunk)
                ->whereNotNull('forms.workspace_id')
                ->whereColumn('forms.created_at', '>=', 'creators.created_at')
                ->where('form_submissions.status', FormSubmission::STATUS_COMPLETED)
                ->where('form_submissions.routing_status', FormSubmission::ROUTING_COMPLETED)
                ->whereColumn('form_submissions.created_at', '>=', 'forms.created_at')
                ->whereColumn('form_submissions.created_at', '<=', 'form_submissions.routing_completed_at')
                ->where('form_submissions.routing_completed_at', '<=', $observed)
                ->whereExists(function ($participants) {
                    $participants->selectRaw('1')->from('form_submission_participants as signers')
                        ->whereColumn('signers.form_submission_id', 'form_submissions.id')
                        ->whereColumn('signers.revision', 'form_submissions.revision')
                        ->where('signers.action', 'sign')
                        ->where('signers.status', FormSubmissionParticipant::STATUS_COMPLETED)
                        ->whereColumn('signers.completed_at', '>=', 'forms.created_at')
                        ->whereColumn('signers.completed_at', '<=', 'form_submissions.routing_completed_at')
                        ->whereRaw("TRIM(signers.signature) <> ''")
                        ->whereRaw("TRIM(signers.email) <> ''")
                        ->whereRaw('LOWER(TRIM(signers.email)) <> LOWER(TRIM(creators.email))')
                        ->whereNotExists(function ($members) {
                            $members->selectRaw('1')->from('user_workspace')
                                ->join('users as members', 'members.id', '=', 'user_workspace.user_id')
                                ->whereColumn('user_workspace.workspace_id', 'forms.workspace_id')
                                ->whereRaw('LOWER(TRIM(members.email)) = LOWER(TRIM(signers.email))');
                        });
                })
                ->groupBy('forms.creator_id')
                ->selectRaw('forms.creator_id as creator_id, MIN(form_submissions.routing_completed_at) as first_signed_at')
                ->get();
            foreach ($rows as $row) {
                $first[(int) $row->creator_id] = CarbonImmutable::parse($row->first_signed_at, config('app.timezone', 'UTC'))->utc();
            }
        }

        return $first;
    }
}
