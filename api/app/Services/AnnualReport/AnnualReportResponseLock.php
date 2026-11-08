<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use App\Models\AnnualReport\AnnualReportEvent;
use App\Models\AnnualReport\AnnualReportRequest;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Throwable;

/**
 * Nobody changes a signed annual report (rule 2.4.3: "המקבל לא יוכל לשנות את
 * המסמך לאחר שנחתם") — not the signer, and not the workspace's owners or
 * editors either: not through the dashboard's edit, an upload into the
 * response, or any other owner path. A correction is a corrected report sent
 * for a new signature.
 *
 * An annual report's form exists only to hold its one signed response, so
 * every response of such a form is covered. Viewing, downloading, verifying
 * and deleting are unchanged. Every refused attempt is an event in the
 * request's log (rule 2.4.5).
 */
final class AnnualReportResponseLock
{
    /** Is this the response of an annual report's form? */
    public static function covers(FormSubmission $submission): bool
    {
        return AnnualReportRequest::query()->where('form_id', $submission->form_id)->exists();
    }

    /**
     * Refuse a change at the door, and log the attempt.
     *
     * @throws AnnualReportResponseLockedException
     */
    public static function refuseOwnerEdit(FormSubmission $submission, ?User $actor, string $via, ?Request $http = null): void
    {
        $request = AnnualReportRequest::query()->where('form_id', $submission->form_id)->first();
        if ($request === null) {
            return;
        }

        // One entry per person and path a minute: a refused attempt is worth
        // recording, a retry loop is not worth recording a hundred times.
        if (Cache::add('annual-report:edit-refused:' . $request->id . ':' . ($actor?->id ?? 0) . ':' . $via, 1, 60)) {
            try {
                app(AnnualReportEventLog::class)->append(
                    $request,
                    'response_edit_refused',
                    AnnualReportEvent::ACTOR_REPRESENTATIVE,
                    [...AnnualReportEventLog::context($http), 'user_id' => $actor?->id],
                    ['via' => $via],
                );
            } catch (Throwable $exception) {
                report($exception);
            }
        }

        throw new AnnualReportResponseLockedException();
    }

    /**
     * The same refusal deeper down, inside a write's own transaction, where a
     * log entry would roll back with it: a backstop for paths that did not
     * pass through {@see refuseOwnerEdit()} first.
     *
     * @throws AnnualReportResponseLockedException
     */
    public static function assertEditable(FormSubmission $submission): void
    {
        if (self::covers($submission)) {
            throw new AnnualReportResponseLockedException();
        }
    }
}
