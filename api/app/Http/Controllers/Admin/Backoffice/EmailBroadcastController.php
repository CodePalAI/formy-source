<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Admin\Backoffice\Concerns\SortsBackofficeLists;
use App\Http\Controllers\Controller;
use App\Http\Resources\Admin\Backoffice\EmailBroadcastResource;
use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailBroadcastRecipient;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailSegment;
use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailAudienceResolver;
use App\Service\Email\EmailAudiencePreview;
use App\Service\Email\EmailBroadcastDispatcher;
use App\Service\Email\EmailBroadcastReview;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * One-off campaigns.
 *
 * The design rule throughout: **nothing here starts a send by accident.**
 * Saving produces a draft. Scheduling requires a time. Sending requires an
 * explicit call to `send`, and that call is the only one that materialises a
 * recipient list. An admin who fat-fingers a form field ends up with a wrong
 * draft, never a wrong campaign in flight.
 *
 * The second rule: **a campaign in flight is immutable.** Editing the template
 * or audience halfway through would mean two different emails going out under
 * one name with no record of who got which, so `update` refuses once sending
 * has begun. Pausing and stopping stay available, because those are the
 * actions somebody needs when they have noticed a mistake.
 */
class EmailBroadcastController extends Controller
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
            'newest' => ['email_broadcasts.created_at', 'desc'],
            'oldest' => ['email_broadcasts.created_at', 'asc'],
            'name' => ['email_broadcasts.name', 'asc'],
            'scheduled' => ['email_broadcasts.scheduled_at', 'asc'],
        ];
    }

    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(Request $request)
    {
        $request->validate([
            'q' => 'nullable|string|max:255',
            'status' => 'nullable|in:'.implode(',', array_merge(['all'], EmailBroadcast::STATUSES)),
            'per_page' => 'nullable|integer|min:1|max:'.self::PER_PAGE_MAX,
            'sort' => $this->backofficeSortRule(self::sorts()),
        ]);

        $query = EmailBroadcast::query()
            ->select('email_broadcasts.*')
            ->with(['segment:id,uuid,name', 'creator:id,name,email']);

        if ($term = trim((string) $request->input('q'))) {
            $query->where(function ($q) use ($term) {
                $q->where('name', 'like', '%'.$term.'%')
                    ->orWhere('description', 'like', '%'.$term.'%')
                    ->orWhere('template_key', 'like', '%'.$term.'%');
            });
        }

        if (($status = (string) $request->input('status', 'all')) !== 'all' && $status !== '') {
            $query->where('status', $status);
        }

        $this->applyBackofficeSort(
            $query,
            $request->input('sort'),
            self::sorts(),
            'newest',
            'email_broadcasts.id',
        );

        return EmailBroadcastResource::collection(
            $query->paginate((int) $request->input('per_page', self::PER_PAGE_DEFAULT))->withQueryString()
        );
    }

    public function summary()
    {
        $byStatus = EmailBroadcast::query()
            ->groupBy('status')
            ->selectRaw('status, count(*) as aggregate')
            ->pluck('aggregate', 'status')
            ->all();

        return response()->json([
            'total' => array_sum($byStatus),
            'by_status' => collect(EmailBroadcast::STATUSES)
                ->mapWithKeys(fn (string $status) => [$status => (int) ($byStatus[$status] ?? 0)])
                ->all(),
            // What is moving right now, and what is waiting to move. Both go
            // stale the moment the scheduler stops, which is the point.
            'in_flight' => EmailBroadcast::query()
                ->where('status', EmailBroadcast::STATUS_SENDING)
                ->count(),
            'pending_recipients' => EmailBroadcastRecipient::query()
                ->whereIn('status', [
                    EmailBroadcastRecipient::STATUS_PENDING,
                    EmailBroadcastRecipient::STATUS_CLAIMED,
                ])
                ->whereHas('broadcast', fn ($q) => $q->where('status', EmailBroadcast::STATUS_SENDING))
                ->count(),
            'overdue' => EmailBroadcast::query()->dueForRelease()->count(),
        ]);
    }

    /**
     * Everything the composer needs: templates it may send, saved segments,
     * and the audience filter catalogue.
     */
    public function options(EmailAudienceResolver $audience)
    {
        return response()->json([
            'templates' => EmailTemplate::query()
                ->where('status', EmailTemplate::STATUS_ACTIVE)
                ->orderBy('name')
                ->get(['uuid', 'key', 'name', 'category'])
                ->map(fn (EmailTemplate $t) => [
                    'uuid' => $t->uuid,
                    'key' => $t->key,
                    'name' => $t->name,
                    'category' => $t->category,
                ]),
            'segments' => EmailSegment::query()
                ->orderBy('name')
                ->get(['uuid', 'key', 'name', 'cached_size'])
                ->map(fn (EmailSegment $s) => [
                    'uuid' => $s->uuid,
                    'key' => $s->key,
                    'name' => $s->name,
                    'cached_size' => $s->cached_size,
                ]),
            'filters' => collect($audience->catalog())
                ->map(fn (array $spec, string $key) => $spec + ['key' => $key])
                ->values(),
            'presets' => $audience->presets(),
            'default_throttle' => (int) config('email.broadcasts.default_throttle_per_minute', 60),
        ]);
    }

    public function show(string $uuid, EmailBroadcastReview $reviewer)
    {
        $broadcast = EmailBroadcast::query()
            ->with(['segment:id,uuid,key,name,filter', 'creator:id,name,email'])
            ->where('uuid', $uuid)
            ->firstOrFail();

        return (new EmailBroadcastResource($broadcast))
            ->additional([
                'engagement' => $this->engagement($broadcast),
                'delivery' => $reviewer->delivery($broadcast),
            ]);
    }

    public function store(Request $request, EmailAudienceResolver $audience)
    {
        $broadcast = DB::transaction(function () use ($request, $audience) {
            $data = $this->validatePayload($request, $audience);

            // Always a draft, whatever the client asked for. Saving must never
            // be the thing that starts mailing people.
            return EmailBroadcast::create($data + [
                'status' => EmailBroadcast::STATUS_DRAFT,
                'created_by' => $request->user()->id,
            ]);
        });

        return (new EmailBroadcastResource($broadcast->fresh(['segment', 'creator'])))
            ->response()
            ->setStatusCode(201);
    }

    public function update(Request $request, string $uuid, EmailAudienceResolver $audience)
    {
        $broadcast = DB::transaction(function () use ($request, $uuid, $audience) {
            $broadcast = EmailBroadcast::query()->where('uuid', $uuid)->lockForUpdate()->firstOrFail();

            if (! $broadcast->isEditable()) {
                throw ValidationException::withMessages([
                    'status' => __('A broadcast that has started sending cannot be edited. Stop it and duplicate it instead.'),
                ]);
            }

            $data = $this->validatePayload($request, $audience);
            if (! $request->has('context')) {
                unset($data['context']);
            }
            // Editing a scheduled send is a new draft, never an amendment to
            // an approval that will silently mail different content later.
            $data['dispatch_snapshot'] = null;
            $data['status'] = EmailBroadcast::STATUS_DRAFT;
            $data['scheduled_at'] = null;
            $broadcast->update($data);

            return $broadcast;
        });

        return new EmailBroadcastResource($broadcast->fresh(['segment', 'creator']));
    }

    /**
     * Schedule, send now, pause, resume or stop.
     *
     * One endpoint rather than five, because these are the same decision made
     * at different times, and an operator reaching for "stop" should not have
     * to resubmit the campaign body to get there.
     */
    public function transition(Request $request, string $uuid, EmailBroadcastDispatcher $dispatcher)
    {
        $broadcast = EmailBroadcast::query()->where('uuid', $uuid)->firstOrFail();

        $request->validate([
            'action' => 'required|in:schedule,send,pause,resume,stop,unschedule',
            'scheduled_at' => 'required_if:action,schedule|nullable|date|after:now',
            'review_fingerprint' => 'required_if:action,send,schedule,resume|nullable|string|regex:/^[a-f0-9]{64}$/',
        ]);

        $action = (string) $request->input('action');

        if (in_array($action, ['schedule', 'unschedule'], true)) {
            DB::transaction(function () use ($broadcast, $request, $action) {
                $current = EmailBroadcast::query()->whereKey($broadcast->id)->lockForUpdate()->firstOrFail();

                if (! $current->isEditable()
                    || ($action === 'unschedule' && $current->status !== EmailBroadcast::STATUS_SCHEDULED)) {
                    throw ValidationException::withMessages(['status' => __('This broadcast cannot be rescheduled.')]);
                }

                if ($action === 'schedule') {
                    $reviewer = app(EmailBroadcastReview::class);
                    $review = $reviewer->assertMatches(
                        $current,
                        'schedule',
                        $request->input('review_fingerprint'),
                        $request->date('scheduled_at'),
                    );
                    $reviewer->approve($current, $review, $request->user());
                }

                $current->forceFill([
                    'status' => $action === 'schedule' ? EmailBroadcast::STATUS_SCHEDULED : EmailBroadcast::STATUS_DRAFT,
                    'scheduled_at' => $action === 'schedule' ? $request->date('scheduled_at') : null,
                    'dispatch_snapshot' => $action === 'schedule' ? $current->dispatch_snapshot : null,
                ])->save();
            });
        } else {
            match ($action) {
                'send' => $dispatcher->start($broadcast, $request->input('review_fingerprint'), $request->user()),
                'pause' => $dispatcher->pause($broadcast),
                // Resume uses the locked recipient list, not the current filter.
                'resume' => $dispatcher->resume($broadcast, $request->input('review_fingerprint'), $request->user()),
                'stop' => $dispatcher->stop($broadcast, 'stopped_by_admin'),
                default => null,
            };
        }

        return new EmailBroadcastResource($broadcast->fresh(['segment', 'creator']));
    }

    public function review(Request $request, string $uuid, EmailBroadcastReview $reviewer)
    {
        $request->validate([
            'action' => 'required|in:send,schedule,resume',
            'scheduled_at' => 'required_if:action,schedule|nullable|date|after:now',
        ]);
        $broadcast = EmailBroadcast::query()->with(['segment', 'creator'])
            ->where('uuid', $uuid)->firstOrFail();

        return response()->json($reviewer->inspect(
            $broadcast,
            $request->input('action'),
            $request->date('scheduled_at'),
        )['response']);
    }

    /**
     * Send one copy to a chosen address.
     *
     * Allowed on a draft and repeatable, because getting the copy right takes
     * more than one look at it.
     */
    public function test(Request $request, string $uuid, EmailBroadcastDispatcher $dispatcher)
    {
        $broadcast = EmailBroadcast::query()->where('uuid', $uuid)->firstOrFail();

        $request->validate(['email' => 'required|email']);

        if ($broadcast->template() === null) {
            throw ValidationException::withMessages([
                'template_key' => __('This broadcast points at a template that no longer exists.'),
            ]);
        }

        $outcome = $dispatcher->testOutcome(
            $broadcast,
            (string) $request->input('email'),
            $request->user(),
        );

        return response()->json([
            'sent' => $outcome->isAccepted(),
            'reason' => $outcome->reason,
            'outcome' => $outcome->outcome,
            'message_uuid' => $outcome->message?->uuid,
        ]);
    }

    /**
     * Who is in this audience, without committing to anything.
     *
     * Returns a count and a small sample. The sample is what catches a filter
     * that is technically valid and completely wrong — the count alone would
     * not.
     */
    public function preview(Request $request, EmailAudienceResolver $audience, EmailAudiencePreview $preview)
    {
        $request->validate([
            'segment_uuid' => 'nullable|uuid',
            'filter' => 'nullable|array',
            'template_key' => 'nullable|string|max:191',
            'page' => 'nullable|integer|min:1',
            'per_page' => 'nullable|integer|min:1|max:100',
            'q' => 'nullable|string|max:255',
            'eligibility' => 'nullable|in:all,eligible,excluded',
        ]);

        $filter = $this->resolveFilter($request, $audience);
        $template = null;
        if ($key = $request->input('template_key')) {
            $template = EmailTemplate::query()->where('key', $key)->first();
            if ($template === null) {
                throw ValidationException::withMessages(['template_key' => __('The selected template no longer exists.')]);
            }
        }
        if ($template === null && in_array($request->input('eligibility'), ['eligible', 'excluded'], true)) {
            throw ValidationException::withMessages(['eligibility' => __('Select a template before filtering by eligibility.')]);
        }

        return response()->json($preview->forFilter(
            $filter,
            $template,
            $request->only(['page', 'per_page', 'q', 'eligibility']),
        )['payload']);
    }

    public function recipients(Request $request, string $uuid)
    {
        $broadcast = EmailBroadcast::query()->where('uuid', $uuid)->firstOrFail();

        $request->validate([
            'status' => 'nullable|in:all,pending,claimed,sent,skipped,failed,uncertain',
            'q' => 'nullable|string|max:255',
            'per_page' => 'nullable|integer|min:1|max:'.self::PER_PAGE_MAX,
        ]);

        $query = $broadcast->recipients()
            ->with(['message:id,uuid,status,delivered_at,bounced_at,complained_at,first_opened_at,first_clicked_at'])
            ->orderBy('id');

        if (($status = (string) $request->input('status', 'all')) !== 'all' && $status !== '') {
            $query->where('status', $status);
        }

        if ($term = trim((string) $request->input('q'))) {
            $query->where('email', 'like', '%'.$term.'%');
        }

        $paginated = $query->paginate((int) $request->input('per_page', self::PER_PAGE_DEFAULT))
            ->withQueryString();

        $paginated->getCollection()->transform(fn (EmailBroadcastRecipient $r) => [
            'id' => $r->id,
            'email' => $r->email,
            'name' => $r->name,
            'status' => $r->status,
            'delivery_status' => $r->message?->status,
            'delivered_at' => $r->message?->delivered_at?->toIso8601String(),
            'bounced_at' => $r->message?->bounced_at?->toIso8601String(),
            'complained_at' => $r->message?->complained_at?->toIso8601String(),
            'skip_reason' => $r->skip_reason,
            'error' => $r->error,
            'sent_at' => $r->sent_at?->toIso8601String(),
            'message_uuid' => $r->message?->uuid,
            'opened' => $r->message?->first_opened_at !== null,
            'clicked' => $r->message?->first_clicked_at !== null,
        ]);

        return response()->json($paginated);
    }

    public function destroy(string $uuid, EmailBroadcastDispatcher $dispatcher)
    {
        DB::transaction(function () use ($uuid) {
            $broadcast = EmailBroadcast::query()->where('uuid', $uuid)->lockForUpdate()->firstOrFail();

            if ($broadcast->status === EmailBroadcast::STATUS_SENDING) {
                throw ValidationException::withMessages([
                    'status' => __('Stop the broadcast before deleting it.'),
                ]);
            }

            $broadcast->delete();
        });

        return response()->json(['deleted' => true]);
    }

    private function validatePayload(Request $request, EmailAudienceResolver $audience): array
    {
        $data = $request->validate([
            'name' => 'required|string|max:255',
            'description' => 'nullable|string|max:2000',
            'template_key' => 'required|string|exists:email_templates,key',
            'segment_uuid' => 'nullable|uuid',
            'audience_filter' => 'nullable|array',
            'throttle_per_minute' => 'nullable|integer|min:1|max:10000',
            'context' => 'nullable|array',
        ]);

        $filter = (array) ($data['audience_filter'] ?? []);

        if (isset($data['audience_filter'])) {
            $audience->validate($filter, 'audience_filter');
        }

        $segmentId = null;

        if (! empty($data['segment_uuid'])) {
            // Hold this lock until the broadcast write commits, alongside the
            // deletion guard. A disappeared selection is never an inline send.
            $segment = EmailSegment::query()
                ->where('uuid', $data['segment_uuid'])
                ->lockForUpdate()
                ->first();

            if ($segment === null) {
                throw ValidationException::withMessages(['segment_uuid' => __('The selected segment no longer exists.')]);
            }

            $audience->validate((array) $segment->filter, 'segment_uuid');
            $segmentId = $segment->id;
        }

        return [
            'name' => $data['name'],
            'description' => $data['description'] ?? null,
            'template_key' => $data['template_key'],
            'email_segment_id' => $segmentId,
            // A saved segment wins. Keeping a stale ad-hoc filter alongside it
            // would leave two answers to "who is this going to".
            'audience_filter' => $segmentId === null ? $filter : null,
            'throttle_per_minute' => (int) ($data['throttle_per_minute']
                ?? config('email.broadcasts.default_throttle_per_minute', 60)),
            'context' => $data['context'] ?? null,
        ];
    }

    private function resolveFilter(Request $request, EmailAudienceResolver $audience): array
    {
        if ($uuid = $request->input('segment_uuid')) {
            $segment = EmailSegment::query()->where('uuid', $uuid)->first();

            if ($segment === null) {
                throw ValidationException::withMessages(['segment_uuid' => __('The selected segment no longer exists.')]);
            }
            $filter = (array) ($segment->filter ?? []);
        } else {
            $filter = (array) $request->input('filter', []);
        }

        $audience->validate($filter);

        return $filter;
    }

    /**
     * Opens and clicks, read from the ledger rather than counted separately.
     *
     * One source of truth: the same rows the Messages screen shows, filtered
     * to this broadcast. A second set of counters on the broadcast itself
     * would eventually disagree with it, and there would be no way to know
     * which was right.
     */
    private function engagement(EmailBroadcast $broadcast): array
    {
        $row = EmailMessage::query()
            ->where('source_type', EmailBroadcast::class)
            ->where('source_id', $broadcast->id)
            ->selectRaw('count(*) as total')
            ->selectRaw('sum(case when sent_at is not null or status in (?, ?, ?, ?) then 1 else 0 end) as accepted', [
                EmailMessage::STATUS_SENT, EmailMessage::STATUS_DELIVERED, EmailMessage::STATUS_BOUNCED, EmailMessage::STATUS_COMPLAINED,
            ])
            ->selectRaw('sum(case when status not in (?, ?, ?) then 1 else 0 end) as attempted', [
                EmailMessage::STATUS_SUPPRESSED, EmailMessage::STATUS_SHADOW, EmailMessage::STATUS_CANCELLED,
            ])
            ->selectRaw('sum(case when delivered_at is not null then 1 else 0 end) as delivered')
            ->selectRaw('sum(case when first_opened_at is not null then 1 else 0 end) as opened')
            ->selectRaw('sum(case when first_clicked_at is not null then 1 else 0 end) as clicked')
            ->selectRaw('sum(case when bounced_at is not null then 1 else 0 end) as bounced')
            ->selectRaw('sum(case when complained_at is not null then 1 else 0 end) as complained')
            ->first();

        $accepted = (int) ($row->accepted ?? 0);

        return [
            'total' => (int) ($row->total ?? 0),
            'accepted' => $accepted,
            'attempted' => (int) ($row->attempted ?? 0),
            'delivered' => (int) ($row->delivered ?? 0),
            'opened' => (int) ($row->opened ?? 0),
            'clicked' => (int) ($row->clicked ?? 0),
            'bounced' => (int) ($row->bounced ?? 0),
            'complained' => (int) ($row->complained ?? 0),
            // Null rather than zero when nothing has been sent, so the UI can
            // say "no data" instead of drawing a 0% that looks like failure.
            'rate_denominator' => 'accepted',
            'open_rate' => $accepted > 0 ? round(((int) $row->opened / $accepted) * 100, 1) : null,
            'click_rate' => $accepted > 0 ? round(((int) $row->clicked / $accepted) * 100, 1) : null,
            // The two numbers that decide whether the sending domain survives
            // the campaign. A complaint rate creeping toward 0.3% is the
            // signal to stop, and it is unreadable as a raw count.
            'bounce_rate' => $accepted > 0 ? round(((int) $row->bounced / $accepted) * 100, 1) : null,
            'complaint_rate' => $accepted > 0 ? round(((int) $row->complained / $accepted) * 100, 1) : null,
        ];
    }
}
