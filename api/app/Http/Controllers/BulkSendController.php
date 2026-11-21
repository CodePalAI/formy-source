<?php

namespace App\Http\Controllers;

use App\Models\BulkSend;
use App\Models\BulkSendRecipient;
use App\Models\Contact;
use App\Models\ContactGroup;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Workspace;
use App\Service\Plans\PlanPolicy;
use App\Service\Forms\FormRevision;
use App\Http\Resources\FormResource;
use App\Services\BulkSend\BulkSendDocumentBuilder;
use App\Services\BulkSend\BulkSendPreflight;
use App\Services\BulkSend\BulkSendService;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

/**
 * Sending one document to a list of people.
 *
 * The estimate endpoint exists so the cost is visible before the commitment.
 * A batch that runs out of quota half-way leaves some recipients legally
 * committed to a document the rest can never receive, and no amount of error
 * handling afterwards can unwind that.
 */
class BulkSendController extends Controller
{
    /**
     * How many resolved recipients the estimate hands back for review.
     *
     * Enough to recognise a list; not so many that the response becomes a
     * download. Beyond this the count is what matters, not the names.
     */
    private const PREVIEW_LIMIT = 200;

    /**
     * How many forms the picker is willing to carry.
     *
     * Each row drags its `properties` blob along to price the form, so an
     * unbounded list is a multi-megabyte read for a workspace that has been
     * building forms for years. Sendable forms are ordered first, so the cap
     * can only ever cut into forms that could not be bulk-sent anyway.
     */
    private const FORM_LIMIT = 200;

    public function index(Request $request, Workspace $workspace)
    {
        $this->authorize('view', $workspace);

        return response()->json([
            'bulk_sends' => BulkSend::forWorkspace($workspace->id)
                // One-person sends an integration started (CashCow's after-
                // purchase forms) live in that integration's own activity;
                // here they would bury the batches people sent by hand.
                ->whereNull('origin')
                ->with('form:id,title')
                // How many people actually answered. A fill batch's `sent_count`
                // says the invitations went out, which is not the question the
                // owner is asking when they come back to the list a week later.
                ->withCount([
                    'recipients as completed_count' => fn ($query) => $query
                        ->where('status', BulkSendRecipient::STATUS_COMPLETED),
                    // Documents the row check kept back. Counted apart from
                    // failures: nothing was attempted, and nothing to retry.
                    'recipients as skipped_count' => fn ($query) => $query
                        ->where('status', BulkSendRecipient::STATUS_SKIPPED),
                ])
                ->latest()
                ->limit(50)
                ->get(),
        ]);
    }

    public function show(Request $request, Workspace $workspace, BulkSend $bulkSend)
    {
        $this->authorize('view', $workspace);
        $this->assertOwned($workspace, $bulkSend);

        $grouped = $bulkSend->group_by_label !== null;
        $recipients = $bulkSend->recipients()
            ->orderBy('id')
            // A grouped document is several people in turn, and "sent" says
            // nothing about which of them has signed. The chain is read in two
            // queries for the whole batch, never one per document.
            ->when($grouped, fn ($query) => $query->with([
                'submission:id,revision,meta,routing_status',
                'submission.participants:id,form_submission_id,revision,routing_order,label,name,email,action,status,meta',
            ]))
            ->get();

        if ($grouped) {
            $recipients->each(function (BulkSendRecipient $recipient): void {
                $recipient->setAttribute('chain', $this->documentChain($recipient));
                $recipient->unsetRelation('submission');
            });
        }

        return response()->json([
            'bulk_send' => $bulkSend
                ->loadCount([
                    'recipients as completed_count' => fn ($query) => $query
                        ->where('status', BulkSendRecipient::STATUS_COMPLETED),
                    'recipients as skipped_count' => fn ($query) => $query
                        ->where('status', BulkSendRecipient::STATUS_SKIPPED),
                ])
                ->load('form:id,title'),
            'recipients' => $recipients,
        ]);
    }

    /**
     * Where one grouped document's round stands, signer by signer.
     *
     * `done` acted, `next` has the link now, `waiting` comes later, `skipped`
     * was an optional step nobody was named for. A document that never went
     * out has no chain: its row says why instead.
     *
     * @return list<array{order:int,label:?string,name:?string,email:?string,action:string,status:string,shared_email:bool}>|null
     */
    private function documentChain(BulkSendRecipient $recipient): ?array
    {
        $submission = $recipient->submission;
        if ($submission === null) {
            return null;
        }

        $chain = $submission->participants
            ->where('revision', $submission->revision)
            ->where('routing_order', '>=', 1)
            ->sortBy([['routing_order', 'asc'], ['id', 'asc']])
            ->map(fn (FormSubmissionParticipant $participant) => [
                'order' => (int) $participant->routing_order,
                'label' => $participant->label,
                'name' => $participant->name,
                'email' => $participant->email,
                'action' => $participant->action,
                'status' => match ($participant->status) {
                    FormSubmissionParticipant::STATUS_COMPLETED => 'done',
                    FormSubmissionParticipant::STATUS_NOTIFIED,
                    FormSubmissionParticipant::STATUS_VIEWED => 'next',
                    FormSubmissionParticipant::STATUS_PENDING => 'waiting',
                    FormSubmissionParticipant::STATUS_DECLINED,
                    FormSubmissionParticipant::STATUS_CHANGES_REQUESTED => 'declined',
                    default => (string) $participant->status,
                },
                // One mailbox for several of the document's signers: each has
                // their own link, but the inbox alone does not say who acted.
                'shared_email' => is_int(($participant->meta ?? [])['shared_email'] ?? null),
            ])
            ->values()
            ->all();

        $skipped = ($submission->meta ?? [])['signing_skipped_steps'][(string) $submission->revision] ?? [];
        foreach (is_array($skipped) ? $skipped : [] as $skip) {
            if (! is_array($skip)) {
                continue;
            }
            $chain[] = [
                'order' => (int) ($skip['routing_order'] ?? 0),
                'label' => $skip['label'] ?? null,
                'name' => null,
                'email' => null,
                'action' => (string) ($skip['action'] ?? FormSigningStep::ACTION_SIGN),
                'status' => 'skipped',
                'shared_email' => false,
            ];
        }
        usort($chain, fn (array $a, array $b) => $a['order'] <=> $b['order']);

        return $chain;
    }

    /**
     * Which forms can this workspace actually bulk-send?
     *
     * The forms *list* payload is trimmed to id/title, so a picker built on it
     * cannot tell a form that routes somewhere from one that does not — and
     * choosing the wrong one is only discovered after the estimate. Answered
     * here instead, with the per-recipient cost attached so the picker can
     * price a choice before it is made.
     */
    public function forms(Request $request, Workspace $workspace)
    {
        $this->authorize('view', $workspace);

        $service = BulkSendService::make();

        $forms = Form::where('workspace_id', $workspace->id)
            // Trimmed to what the picker needs. `properties` has to come along
            // because the cost depends on whether the form collects the
            // respondent's own signature, but the rest of a form row — custom
            // code, SEO metadata, theming — is dead weight multiplied by every
            // form in the workspace.
            ->select([
                'id', 'title', 'slug', 'updated_at', 'workspace_id', 'definition_revision',
                'signing_flow_enabled', 'properties', 'visibility', 'closes_at',
                'description',
            ])
            // Loaded rather than counted per form: the cost of each form is
            // derived from its steps, and asking the database once per form
            // turns a picker into a hundred queries. The routing columns come
            // along because the picker now shows the chain itself — "who is
            // asked, in what order" is the question behind every one of the
            // warnings this screen used to state without explaining.
            ->with([
                'signingSteps' => fn ($query) => $query
                    ->select([
                        'id', 'form_id', 'action', 'routing_order', 'label',
                        'assignment_mode', 'assigned_name', 'assigned_email',
                        'delivery_channel', 'is_optional', 'assigned_field_id',
                        'assigned_phone_field_id',
                    ])
                    ->orderBy('routing_order')
                    ->orderBy('id'),
            ])
            // Sendable first in SQL as well as in PHP, so the cap below can
            // only ever truncate the tail of forms that could not be sent
            // anyway.
            ->orderByDesc('signing_flow_enabled')
            ->orderByDesc('updated_at')
            ->limit(self::FORM_LIMIT)
            ->get()
            ->map(fn (Form $form) => [
                'id' => $form->id,
                'definition_revision' => $form->definition_revision,
                'etag' => $form->definitionEtag(),
                'title' => $form->title,
                'slug' => $form->slug,
                'description' => $form->description,
                'updated_at' => $form->updated_at?->toIso8601String(),
                'signing_steps_count' => $form->signingSteps->count(),
                // The flag alone is not enough: a form switched on and then
                // emptied routes nowhere, and would send documents nobody is
                // ever asked to sign while reporting complete success.
                'has_signing_flow' => (bool) $form->signing_flow_enabled
                    && $form->signingSteps->isNotEmpty(),
                // Which half of that is missing decides what the owner has to
                // go and do, and "no signing round" alone does not say: a form
                // with the feature switched off needs a different click from
                // one that was switched on and left empty.
                'signing_flow_enabled' => (bool) $form->signing_flow_enabled,
                'document_cost' => $service->documentCostPerRecipient($form),
                // The three facts that tell two forms with the same title
                // apart, which is the whole of the picker's job when a
                // workspace holds four copies of "Contact form".
                'fields_count' => $this->questionCount($form),
                // Enough to head a spreadsheet column and match it back to a
                // field, and no more: the picker never renders a form, so the
                // blocks themselves — help text, options, logic — would be a
                // large payload nothing reads. Without this the import screen
                // cannot offer a column per field at all, which is the whole
                // of how a batch gives each recipient their own price.
                'fields' => $this->fillableFields($form),
                'visibility' => $form->visibility,
                'is_closed' => $form->is_closed,
                'signing_steps' => $this->signingChain($form),
                // How many people one document can carry when rows are grouped
                // into it, in the order a group's rows fill them. The import
                // screen needs this before any estimate exists: a column that
                // groups four owners per flat is no use against a form with
                // room for two, and saying so after the upload is too late.
                'signer_slots' => $this->signerSlots($form),
            ])
            // Sendable forms first; within each group the most recently edited,
            // which is overwhelmingly the one being sent.
            ->sortByDesc('has_signing_flow')
            ->values();

        return response()->json(['forms' => $forms]);
    }

    /**
     * How many questions a recipient is actually asked.
     *
     * Layout blocks — headings, dividers, page breaks, images — are `nf-`
     * prefixed and are not questions. Neither is a hidden block: it carries a
     * prefilled value and is never put to anybody. Counting either would tell
     * an owner their two-question form has nine, which is worse than saying
     * nothing — and would disagree with the list the preview renders from the
     * same rules a few pixels below the number.
     */
    /**
     * The fields a spreadsheet column can fill, named as the owner sees them.
     *
     * Hidden blocks are included, unlike `questionCount`: a hidden field is
     * one nobody is asked to answer, which is exactly the kind a sender fills
     * in on the recipient's behalf.
     *
     * @return list<array{id: string, name: string, type: string}>
     */
    private function fillableFields(Form $form): array
    {
        return collect($form->properties ?? [])
            ->filter(fn ($block) => is_array($block)
                && is_string($block['type'] ?? null)
                && ! str_starts_with($block['type'], 'nf-')
                && filled($block['id'] ?? null))
            ->map(fn ($block) => [
                'id' => (string) $block['id'],
                'name' => (string) ($block['name'] ?? ''),
                'type' => (string) $block['type'],
            ])
            ->values()
            ->all();
    }

    private function questionCount(Form $form): int
    {
        return collect($form->properties ?? [])
            ->filter(fn ($block) => is_array($block)
                && is_string($block['type'] ?? null)
                && ! str_starts_with($block['type'], 'nf-')
                && ($block['hidden'] ?? false) !== true)
            ->count();
    }

    /**
     * The chain, in the order it runs.
     *
     * Sent so the picker can show *who* is asked for *what* rather than a bare
     * "3 signing steps". Equal routing orders are a parallel group — everyone
     * at that order is invited at once — which is why the order travels
     * instead of being inferred from the array index.
     */
    private function signingChain(Form $form): array
    {
        return $form->signingSteps
            ->map(fn (FormSigningStep $step) => [
                'id' => $step->id,
                'routing_order' => $step->routing_order,
                'action' => $step->action,
                'label' => $step->label,
                'delivery_channel' => $step->delivery_channel,
                'assignment_mode' => $step->assignment_mode,
                'is_optional' => $step->isOptional(),
                'assigned_field_id' => $step->assignment_mode === FormSigningStep::ASSIGNMENT_FROM_FIELD
                    ? $step->assigned_field_id
                    : null,
                // The name is what a human recognises; the address is the
                // fallback when nobody bothered to type one. A `from_field`
                // step has neither — it is resolved per submission — and says
                // so by leaving this null.
                'assignee' => $step->assignment_mode === FormSigningStep::ASSIGNMENT_FROM_FIELD
                    ? null
                    : ($step->assigned_name ?: $step->assigned_email),
            ])
            ->values()
            ->all();
    }

    /**
     * The people one document of this form is addressed to, in signing order.
     *
     * @return list<array{index:int,mode:string,field_id:?string,required:bool,label:?string}>
     */
    private function signerSlots(Form $form): array
    {
        return array_map(fn (array $slot) => [
            'index' => $slot['index'],
            'mode' => $slot['mode'],
            'field_id' => $slot['field_id'],
            'required' => $slot['required'],
            'label' => $slot['label'],
        ], BulkSendDocumentBuilder::fromSteps($form->signingSteps)->slots());
    }

    /**
     * What would this cost? Asked before anything is created, so the owner can
     * see the number next to their remaining quota and decide.
     *
     * It is also the row check: every row, grouped into the documents it will
     * become, run through the same planner the send uses, so a row that would
     * fail is named before anything is sent rather than after.
     */
    public function estimate(Request $request, Workspace $workspace)
    {
        $this->authorize('view', $workspace);

        PlanPolicy::assertCanUseBulkSend($workspace);

        $data = $request->validate($this->recipientRules());

        $form = $this->resolveForm($workspace, (int) $data['form_id']);
        $mode = $data['mode'] ?? BulkSend::MODE_SIGN;
        $preflight = BulkSendPreflight::run(
            $form,
            $this->resolveRecipients($workspace, $data),
            $mode,
            (array) ($data['grouping'] ?? []),
        );
        // Priced on what the send will attempt: one unit per document, however
        // many people sign it, and nothing for a row kept back.
        $documents = array_values(array_filter($preflight->documents(), [BulkSendPreflight::class, 'dispatches']));
        $estimate = BulkSendService::make()->estimate($form, count($documents), $mode);

        // A step the form itself cannot address fails every document the same
        // way, and no row can fix it. Refused here rather than sent to fail.
        if ($preflight->hasFormProblem()) {
            $estimate['blockers'][] = 'chain_unroutable';
            $estimate['can_send'] = false;
        }

        return response()->json(array_merge(
            $estimate,
            // What the list lost on the way in. A batch that quietly addresses
            // 38 people when 40 were selected is the kind of thing an owner
            // only notices when two of them never mention the document.
            [
                'duplicates_removed' => $preflight->duplicateCount(),
                'invalid_removed' => $preflight->invalidCount(),
                // Who, not just how many.
                //
                // Reviewing a batch means recognising the names on it — that
                // the list quietly includes the CEO, or that the supplier who
                // left last year is still on it. The client cannot rebuild
                // this list itself: the union and its deduplication happen
                // here, so anything it drew from its own sources would be a
                // different list from the one being sent.
                //
                // Capped, because the point is recognition and nobody reads
                // the four thousandth row.
                'preview' => collect($documents)
                    ->take(self::PREVIEW_LIMIT)
                    ->map(fn (array $document) => [
                        'email' => $document['email'],
                        'name' => $document['name'],
                        // What this person's copy will actually say. These are
                        // prices and package names on an agreement somebody is
                        // about to sign, and a spreadsheet column that landed
                        // on the wrong question looks exactly like one that
                        // landed on the right one until it has been read back.
                        //
                        // Taken from the resolved list rather than from the
                        // uploaded file, so it survives deduplication and shows
                        // what is going to be written, not what was typed.
                        'prefill' => (array) $document['prefill'],
                    ])
                    ->values(),
                'preview_truncated' => count($documents) > self::PREVIEW_LIMIT,
                'preflight' => $preflight->response(),
            ],
        ));
    }

    public function store(Request $request, Workspace $workspace)
    {
        $this->authorize('update', $workspace);

        PlanPolicy::assertCanUseBulkSend($workspace);

        $data = $request->validate(array_merge($this->recipientRules(), [
            'name' => ['nullable', 'string', 'max:120'],
            'send_now' => ['nullable', 'boolean'],
            'scheduled_at' => $this->scheduleRules(),
        ]));

        $form = $this->resolveForm($workspace, (int) $data['form_id']);

        $service = BulkSendService::make();
        $bulk = $service->prepare(
            $form,
            $this->resolveRecipients($workspace, $data),
            $data['name'] ?? null,
            $request->user(),
            \App\Service\Forms\Submissions\SubmissionRevision::formFromRequest($request),
            $data['mode'] ?? BulkSend::MODE_SIGN,
            (array) ($data['grouping'] ?? []),
        );
        $preflight = $service->lastPreflight();

        if ($request->boolean('send_now')) {
            // PlanLimitException propagates deliberately: the client renders
            // it as the same upgrade prompt any signed submission produces,
            // and the batch stays in draft so nothing was half-sent.
            $bulk = BulkSendService::make()->dispatch($request->user(), $bulk);
        } elseif (filled($data['scheduled_at'] ?? null)) {
            // Checked after `send_now` rather than alongside it: a client that
            // sends both is asking for two different things, and "now" is the
            // one a person pressing a button meant.
            $bulk = BulkSendService::make()->schedule($bulk, Carbon::parse($data['scheduled_at']));
        }

        return response()->json([
            'bulk_send' => $bulk,
            // What the row check kept back, so the confirmation can say so
            // rather than letting "sent" stand for the whole sheet.
            'preflight' => $preflight === null ? null : [
                'summary' => $preflight->summary(),
                'duplicates' => $preflight->duplicates(),
                'duplicate_count' => $preflight->duplicateCount(),
            ],
        ], 201);
    }

    /**
     * Park a prepared batch until a stated moment, or cancel a parked one.
     *
     * A null `scheduled_at` cancels: the owner changed their mind about when,
     * and expressing that as a separate DELETE would make the client hold two
     * code paths for one control.
     */
    public function schedule(Request $request, Workspace $workspace, BulkSend $bulkSend)
    {
        $this->authorize('update', $workspace);
        $this->assertOwned($workspace, $bulkSend);

        // Same entitlement the send itself demands. A batch scheduled across a
        // downgrade is caught again on release, but refusing here means the
        // owner finds out while they are looking at the control.
        PlanPolicy::assertCanUseBulkSend($workspace);

        $data = $request->validate([
            'scheduled_at' => $this->scheduleRules(),
        ]);

        $service = BulkSendService::make();

        if (blank($data['scheduled_at'] ?? null)) {
            return response()->json(['bulk_send' => $service->cancelSchedule($bulkSend)]);
        }

        try {
            $bulk = $service->schedule($bulkSend, Carbon::parse($data['scheduled_at']));
        } catch (\InvalidArgumentException $e) {
            // Only reachable when the clock crosses the requested minute
            // between validation and the write.
            abort(422, trans('messages.bulk_send.schedule_in_past'));
        }

        return response()->json(['bulk_send' => $bulk]);
    }

    /**
     * @return array<int,mixed>
     */
    private function scheduleRules(): array
    {
        return [
            'nullable',
            'date',
            // `after:now` and not `after_or_equal`: a batch scheduled for this
            // exact second is one the release tick has already passed.
            'after:now',
            'before:' . now()->addDays((int) config('bulk_send.max_schedule_days', 365))->toDateTimeString(),
        ];
    }

    public function send(Request $request, Workspace $workspace, BulkSend $bulkSend)
    {
        $this->authorize('update', $workspace);
        $this->assertOwned($workspace, $bulkSend);

        // Re-checked here and not only at creation: a batch can sit in draft
        // across a downgrade, and the entitlement that matters is the one held
        // at the moment the documents actually go out.
        PlanPolicy::assertCanUseBulkSend($workspace);
        BulkSendService::make()->assertAdmitted($request->user(), $bulkSend);

        // Re-sending a batch already in flight would double every recipient.
        abort_if($bulkSend->isInFlight(), 409, trans('messages.bulk_send.already_sending'));

        // A finished batch with failures is not finished from the owner's
        // point of view: some of their people never got the document. Pressing
        // send again should chase exactly those, so the failed rows go back to
        // pending and the dispatcher — which only ever processes pending —
        // picks them up. Everyone already delivered to is untouched, so nobody
        // receives the document twice.
        $retryable = $bulkSend->recipients()
            ->where('status', BulkSendRecipient::STATUS_FAILED)
            ->count();

        if ($retryable > 0) {
            $bulkSend->recipients()
                ->where('status', BulkSendRecipient::STATUS_FAILED)
                ->update([
                    'status' => BulkSendRecipient::STATUS_PENDING,
                    'error' => null,
                    'updated_at' => now(),
                ]);
        }

        abort_if(
            $retryable === 0 && $bulkSend->status === BulkSend::STATUS_COMPLETED,
            409,
            trans('messages.bulk_send.already_sent')
        );

        return response()->json(['bulk_send' => BulkSendService::make()->dispatch($request->user(), $bulkSend)]);
    }

    /**
     * @return array<string,array<int,string>>
     */
    /**
     * Give the selected form the one signing step a sign batch needs.
     *
     * Separate from `store` because the owner presses it while looking at a
     * blocker, before there is a batch to attach it to.
     */
    public function ensureRecipientStep(Request $request, Workspace $workspace)
    {
        $this->authorize('update', $workspace);

        PlanPolicy::assertCanUseBulkSend($workspace);

        $data = $request->validate([
            'form_id' => ['required', 'integer'],
        ]);

        $form = $this->resolveForm($workspace, (int) $data['form_id']);

        $this->authorize('update', $form);
        $saved = BulkSendService::make()->ensureRecipientStep($request->user(), $form, FormRevision::fromRequest($request, $form));
        return response()->json([
            'form' => new FormResource($saved),
        ])->header('ETag', $saved->definitionEtag());
    }

    /**
     * Chase the people in a fill batch who have not answered yet.
     *
     * Fill-only. A sign batch is already chased by the signing chain's own
     * reminder cadence, and a second schedule would mail the same person twice
     * from two systems that know nothing about each other.
     */
    public function remind(Request $request, Workspace $workspace, BulkSend $bulkSend)
    {
        $this->authorize('update', $workspace);
        $this->assertOwned($workspace, $bulkSend);

        PlanPolicy::assertCanUseBulkSend($workspace);

        abort_unless($bulkSend->isFill(), 422, trans('messages.bulk_send.not_fill_mode'));

        $sent = BulkSendService::make()->remind($bulkSend);

        return response()->json([
            'sent' => $sent,
            'message' => trans('messages.bulk_send.reminders_sent', ['count' => $sent]),
            'bulk_send' => $bulkSend->fresh(),
        ]);
    }

    private function recipientRules(): array
    {
        return [
            'form_id' => ['required', 'integer'],
            // Which of the two things "bulk send" means. Defaulted rather than
            // required so an older client, which knows only about sending a
            // prepared document, keeps behaving exactly as it did.
            'mode' => ['nullable', Rule::in(BulkSend::MODES)],
            // Legacy single-group form of the same thing, kept so an older
            // client keeps working.
            'contact_group_id' => ['nullable', 'integer'],
            'contact_group_ids' => ['nullable', 'array', 'max:500'],
            'contact_group_ids.*' => ['integer'],
            // Capped like `recipients` below. These arrive from the client and
            // become a `whereIn`, so an unbounded array is an unbounded query.
            'contact_ids' => ['nullable', 'array', 'max:5000'],
            'contact_ids.*' => ['integer'],
            // Addresses that are not in the book: a pasted list, a CSV export
            // from somewhere else. Requiring them to be saved as contacts
            // first turns a one-off send into an address-book chore.
            'recipients' => ['nullable', 'array', 'max:5000'],
            // Not required: a row with no address is still a row of the
            // sheet, and the row check names it rather than the whole upload
            // being refused over one empty cell.
            'recipients.*.email' => ['nullable', 'string', 'max:255'],
            'recipients.*.name' => ['nullable', 'string', 'max:255'],
            'recipients.*.phone' => ['nullable', 'string', 'max:32'],
            // Where the row sits in the uploaded sheet, so every issue can be
            // named by the line the owner will go and fix.
            'recipients.*.row' => ['nullable', 'integer', 'min:1', 'max:1000000'],
            // The grouping column's value. Rows sharing one become a single
            // document, signed in row order.
            'recipients.*.group' => ['nullable', 'string', 'max:191'],
            'grouping' => ['nullable', 'array'],
            'grouping.enabled' => ['nullable', 'boolean'],
            'grouping.column_label' => ['nullable', 'string', 'max:100'],
            // What this recipient's own copy of the form opens with, keyed by
            // field id. Capped because it arrives from an uploaded spreadsheet:
            // a wide sheet should be refused outright rather than stored as
            // hundreds of answers to questions the form does not ask. Keys that
            // do not name a real field are dropped when the batch is prepared.
            'recipients.*.prefill' => ['nullable', 'array', 'max:100'],
        ];
    }

    private function resolveForm(Workspace $workspace, int $formId): Form
    {
        $form = Form::where('workspace_id', $workspace->id)->find($formId);

        abort_if($form === null, 404);

        return $form;
    }

    /**
     * Everyone this batch is addressed to, from every source at once.
     *
     * Groups, hand-picked contacts and pasted addresses are a union rather
     * than alternatives, because that is how the lists actually get built:
     * "everyone in HR, plus these two from finance, plus the three the
     * accountant just emailed over".
     *
     * Gathered, not judged: the row check (`BulkSendPreflight`) deduplicates
     * and reports unusable rows, the same way for the estimate and the send,
     * so what the review showed is what is stored. Contacts come first, then
     * sheet rows in sheet order.
     *
     * @param  array<string,mixed>  $data
     * @return list<Contact|array<string,mixed>>
     */
    private function resolveRecipients(Workspace $workspace, array $data): array
    {
        $groupIds = array_filter(array_merge(
            (array) ($data['contact_group_ids'] ?? []),
            filled($data['contact_group_id'] ?? null) ? [$data['contact_group_id']] : [],
        ));

        $sourced = collect();

        if ($groupIds !== []) {
            // Always re-scoped to the workspace: ids arrive from the client,
            // and one from elsewhere would otherwise address a batch to
            // another team's address book.
            $groups = ContactGroup::forWorkspace($workspace->id)
                ->whereIn('id', $groupIds)
                ->with('contacts')
                ->get();

            // A group that cannot be found is a silently smaller send, so it
            // is an error rather than an omission.
            abort_if($groups->count() !== count(array_unique($groupIds)), 404);

            $sourced = $sourced->concat($groups->flatMap->contacts);
        }

        if (filled($data['contact_ids'] ?? null)) {
            $sourced = $sourced->concat(
                Contact::forWorkspace($workspace->id)
                    ->whereIn('id', (array) $data['contact_ids'])
                    ->get()
            );
        }

        return $sourced->concat((array) ($data['recipients'] ?? []))->values()->all();
    }

    private function assertOwned(Workspace $workspace, BulkSend $bulkSend): void
    {
        abort_if($bulkSend->workspace_id !== $workspace->id, 404);
    }
}
