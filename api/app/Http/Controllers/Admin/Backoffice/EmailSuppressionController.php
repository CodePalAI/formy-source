<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Admin\Backoffice\Concerns\SortsBackofficeLists;
use App\Http\Controllers\Controller;
use App\Http\Resources\Admin\Backoffice\EmailSuppressionResource;
use App\Models\Email\EmailSuppression;
use App\Service\Email\EmailConsentService;
use Illuminate\Http\Request;

/**
 * The addresses we will not mail, and why.
 *
 * This is the screen an operator opens when somebody says "I never got the
 * email". Without it the answer lives in provider dashboards and the honest
 * response is a shrug; with it the answer is a row saying the address hard
 * bounced on a date, from a specific message.
 *
 * Adding and removing are both audited to the row itself (`created_by`,
 * `source`) rather than only to a log, because the question that follows a
 * removal is always "who let this address back in".
 */
class EmailSuppressionController extends Controller
{
    use SortsBackofficeLists;

    public const PER_PAGE_DEFAULT = 25;
    public const PER_PAGE_MAX = 100;

    /**
     * @return array<string, array{0: string|\Closure, 1: string}>
     */
    public static function sorts(): array
    {
        return [
            'newest' => ['email_suppressions.created_at', 'desc'],
            'oldest' => ['email_suppressions.created_at', 'asc'],
            'email' => ['email_suppressions.email', 'asc'],
        ];
    }

    public function __construct(private readonly EmailConsentService $consent)
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(Request $request)
    {
        $request->validate([
            'q' => 'nullable|string|max:255',
            'scope' => 'sometimes|required|in:'.implode(',', EmailSuppression::SCOPES),
            'reason' => 'nullable|in:'.implode(',', array_merge(['all'], EmailSuppression::REASONS)),
            'per_page' => 'nullable|integer|min:1|max:'.self::PER_PAGE_MAX,
            'sort' => $this->backofficeSortRule(self::sorts()),
        ]);

        $query = EmailSuppression::query()
            ->select('email_suppressions.*')
            ->with('creator:id,name,email');

        if ($term = trim((string) $request->input('q'))) {
            $query->where('email', 'like', '%'.$term.'%');
        }

        if ($request->has('scope')) {
            $query->where('scope', $request->input('scope'));
        }

        if (($reason = (string) $request->input('reason', 'all')) !== 'all' && $reason !== '') {
            $query->where('reason', $reason);
        }

        $this->applyBackofficeSort(
            $query,
            $request->input('sort'),
            self::sorts(),
            'newest',
            'email_suppressions.id',
        );

        return EmailSuppressionResource::collection(
            $query->paginate((int) $request->input('per_page', self::PER_PAGE_DEFAULT))->withQueryString()
        );
    }

    /**
     * Counts per reason, for the tabs above the list.
     */
    public function summary()
    {
        $byReason = EmailSuppression::query()
            ->active()
            ->groupBy('reason')
            ->selectRaw('reason, count(*) as aggregate')
            ->pluck('aggregate', 'reason')
            ->all();

        return response()->json([
            'total' => array_sum($byReason),
            'by_reason' => collect(EmailSuppression::REASONS)
                ->mapWithKeys(fn (string $reason) => [$reason => (int) ($byReason[$reason] ?? 0)])
                ->all(),
        ]);
    }

    /**
     * Suppress an address by hand.
     *
     * Scope is the operator's decision and not inferred, because the two
     * realistic cases pull in opposite directions: a customer asking to be
     * removed entirely wants `all`, and an address that keeps complaining about
     * newsletters must keep receiving its own password resets.
     */
    public function store(Request $request)
    {
        $data = $request->validate([
            'email' => 'required|email|max:191',
            'scope' => 'required|in:'.implode(',', EmailSuppression::SCOPES),
            'note' => 'nullable|string|max:1000',
        ]);

        $suppression = $this->consent->suppress(
            email: $data['email'],
            scope: $data['scope'],
            reason: EmailSuppression::REASON_MANUAL,
            source: 'admin',
            createdBy: $request->user()->id,
            note: $data['note'] ?? null,
        );

        return (new EmailSuppressionResource($suppression->fresh('creator')))
            ->response()
            ->setStatusCode(201);
    }

    /**
     * Remove one suppression.
     *
     * A hard delete, not a soft one. The row's whole purpose is to be consulted
     * before a send, and a soft-deleted row that still blocks mail — or that
     * collides with the unique key when the address bounces again — is worse
     * than no history. The audit trail for removals lives in the audit log.
     */
    public function destroy(Request $request, int $id)
    {
        $suppression = EmailSuppression::query()->findOrFail($id);
        $suppression->delete();

        return response()->json(['deleted' => true]);
    }

    /**
     * Lift voluntary unsubscribes without overriding independent blocks.
     *
     * Manual, bounce and complaint suppressions remain in place. Reviewing
     * and removing an individual suppression is a separate admin action.
     */
    public function resubscribe(Request $request)
    {
        $data = $request->validate(['email' => 'required|email|max:191']);

        return response()->json([
            'removed' => $this->consent->resubscribe($data['email']),
        ]);
    }
}
