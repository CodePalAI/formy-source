<?php

namespace App\Services\BulkSend;

use App\Exceptions\BulkInviteCapReachedException;
use App\Exceptions\FormRevisionException;
use App\Exceptions\PlanLimitException;
use App\Jobs\Billing\CheckSignatureQuotaThresholds;
use App\Mail\BulkSend\BulkFillInvitationMail;
use App\Service\Forms\BidiIsolate;
use App\Models\BulkSend;
use App\Models\BulkSendRecipient;
use App\Models\Contact;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\FormRevision;
use App\Service\Plans\PlanPolicy;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\WorkspaceInviteCap;
use App\Services\Signing\SigningFlowService;
use App\Services\Signing\SigningNotifier;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Sends one form to many people.
 *
 * Two things can be meant by that, and the product needs both.
 *
 * **Sign** is one prepared document delivered to a list whose only act is
 * signing it — a standard agreement going out to customers. The design rule
 * throughout: a bulk recipient must end up indistinguishable from someone sent
 * the form by hand. Each gets an ordinary submission, an ordinary signing
 * chain and an ordinary evidence record. A separate "bulk document" would have
 * forked the signing machinery and left these recipients with second-class
 * evidence — exactly the evidence a dispute would test.
 *
 * **Fill** is the opposite and, locally, the commoner one: every recipient
 * supplies *their own* answers. Health declarations, parent consents,
 * employee details, onboarding packs. Nothing is submitted up front; each
 * person gets a personal link to the ordinary public form, and their
 * submission is the ordinary public submission — same validation, same logic,
 * same integrations, same evidence if they sign. The batch's job is only to
 * say who was asked and who has come back.
 *
 * Never Form 101. An electronic Form 101 has to come from a system the Tax
 * Authority approved for that year (circular 2026-000058), Formy is not on
 * the list, and its signature is not a certified one. So neither this
 * service's examples nor the product's copy propose a Form 101 batch; see
 * docs/seo/form-101-employer-boundaries.mdx.
 *
 * Keeping both on the shipped paths is the whole point. The moment a batch
 * gets its own submission pipeline it acquires its own bugs, and the people on
 * the receiving end are the ones who discover them.
 */
class BulkSendService
{
    private ?BulkSendPreflight $lastPreflight = null;

    public static function make(): self
    {
        return new self();
    }

    /**
     * What this batch will cost, before committing to any of it.
     *
     * A 200-person send that dies at recipient 140 because the quota ran out
     * leaves 140 people legally committed to a document the other 60 can never
     * receive — strictly worse than refusing to start, and impossible to
     * unwind.
     *
     * @return array{mode:string,recipients:int,per_recipient:int,total:int,remaining:int|null,fits:bool,reserves_quota:bool,has_signing_flow:bool,can_send:bool,blockers:array<int,string>,can_add_recipient_step:bool,invite_cap_remaining:int|null,invite_slots_per_recipient:int,recipients_before_pause:int|null,will_pause:bool}
     */
    public function estimate(Form $form, int $recipientCount, string $mode = BulkSend::MODE_SIGN): array
    {
        $mode = in_array($mode, BulkSend::MODES, true) ? $mode : BulkSend::MODE_SIGN;
        $isFill = $mode === BulkSend::MODE_FILL;

        $perRecipient = $this->documentCostPerRecipient($form);
        $total = $perRecipient * $recipientCount;

        $workspace = $form->workspace;
        // The period allowance, so an annual subscriber sees the pooled figure
        // they actually have rather than one month of it.
        $limit = $workspace ? PlanPolicy::signedSubmissionsAllowance($workspace) : null;

        $remaining = null;

        if ($limit !== null && $workspace) {
            $remaining = max(0, $limit - PlanPolicy::signedSubmissionsUsed($workspace));
        }

        $hasSigningFlow = (bool) $form->signing_flow_enabled && $form->signingSteps()->exists();
        $fits = $remaining === null || $total <= $remaining;
        $blockers = $this->blockersFor($form, $mode, $recipientCount);

        // Nothing to do with quota. This is the flat hourly ceiling on
        // outbound invitations, and a list longer than what is left of it will
        // go out in more than one sitting. Forecast rather than blocked: the
        // batch is legitimate, it simply cannot all leave at once, and the
        // owner would rather be told that before pressing send than discover
        // it from a progress bar that stopped.
        $inviteCapRemaining = WorkspaceInviteCap::make()->remaining($form->workspace_id);
        $inviteCapRemaining = $inviteCapRemaining === PHP_INT_MAX ? null : $inviteCapRemaining;

        // One recipient does not cost one invitation. A fill recipient does,
        // but a sign recipient costs one per participant in the first group —
        // send it to a list where each copy needs a countersignature and the
        // allowance goes twice as fast. Forecasting one apiece would promise
        // the owner the whole list goes out and then stop at half of it.
        $slotsPerRecipient = $isFill ? 1 : max(1, $this->invitationSlotsPerRecipient($form));

        $recipientsBeforePause = $inviteCapRemaining === null
            ? null
            : intdiv($inviteCapRemaining, $slotsPerRecipient);

        return [
            'mode' => $mode,
            'recipients' => $recipientCount,
            'per_recipient' => $perRecipient,
            'total' => $total,
            'remaining' => $remaining,
            // Reported here because the client cannot work it out: the forms
            // *list* payload is trimmed to id/title, so a screen that only has
            // the list has no way to know whether a form routes anywhere.
            //
            // Not inferable from the cost either — an approval-only chain is
            // also zero — so it has to be its own field.
            'has_signing_flow' => $hasSigningFlow,
            // A sign batch commits every signature the moment it is dispatched,
            // so its cost is reserved up front. A fill batch commits nothing:
            // the quota is consumed one submission at a time, by the ordinary
            // public path, if and when each person actually responds. Charging
            // it twice — once at dispatch and again on submit — would bill a
            // workspace for answers it never received.
            'reserves_quota' => ! $isFill,
            // An unmetered plan always fits. So does a batch that costs
            // nothing — an approval-only chain — even at zero remaining,
            // because it consumes no signature quota. A fill batch always
            // "fits" at this point because it reserves nothing; the number is
            // still shown, as a forecast.
            'fits' => $isFill ? true : $fits,
            'forecast_exceeds_quota' => $isFill && ! $fits,
            'blockers' => $blockers,
            'can_send' => $blockers === [],
            'invite_cap_remaining' => $inviteCapRemaining,
            'invite_slots_per_recipient' => $slotsPerRecipient,
            // What the owner is shown, and the only one of the three that is
            // in the unit they think in: people, not invitations.
            'recipients_before_pause' => $recipientsBeforePause,
            'will_pause' => $recipientsBeforePause !== null && $recipientCount > $recipientsBeforePause,
            // Whether the one-click fix applies: a form with no chain at all
            // can be given a single "the recipient signs" step without the
            // owner learning what a signing round is.
            'can_add_recipient_step' => $mode === BulkSend::MODE_SIGN && ! $hasSigningFlow,
        ];
    }

    /**
     * Why this batch cannot go out, in machine-readable form.
     *
     * Returned rather than thrown because every one of these is a thing the
     * owner can fix on the screen they are already looking at, and an
     * exception would replace a fixable state with an error.
     *
     * @return array<int,string>
     */
    public function blockersFor(Form $form, string $mode, int $recipientCount): array
    {
        $blockers = [];

        if ($recipientCount < 1) {
            $blockers[] = 'no_recipients';
        }

        if ($mode === BulkSend::MODE_FILL) {
            // A fill invite is a link to the public form. If the form is not
            // publicly answerable the link opens on a closed page, and the
            // batch reports a clean delivery of something nobody can use.
            if ($form->visibility !== 'public') {
                $blockers[] = 'form_not_public';
            }

            if ($form->is_closed) {
                $blockers[] = 'form_closed';
            }

            return $blockers;
        }

        // Sign mode delivers a finished document, so somebody has to be asked
        // to sign it. Without a routed step the batch creates submissions
        // nobody is invited to act on and reports complete success — the exact
        // silent no-op this check exists to prevent.
        if (! ((bool) $form->signing_flow_enabled && $form->signingSteps()->exists())) {
            $blockers[] = 'no_recipient_step';
        }

        return $blockers;
    }

    /**
     * Give a form the one step a sign batch needs, without making the owner
     * build a routing chain.
     *
     * This is the whole answer to "why do I need a signature round just to
     * send a form to a list". They do not: they need the document to be
     * addressed to somebody, and a batch already knows who each copy is for.
     * One step, addressed to the recipient, expresses exactly that.
     *
     * Idempotent, and it never touches a chain the owner built themselves —
     * overwriting a real approval chain with a single step would silently
     * remove the managers from a document that legally required them.
     */
    public function ensureRecipientStep(User $actor, Form $form, int $expectedRevision): Form
    {
        return app(FormDefinitionOperations::class)->locked($actor, $form, $expectedRevision, function (Form $form) {
            PlanPolicy::assertCanUseBulkSend($form->workspace);
            if (!$form->signingSteps()->exists()) {
                $form->signingSteps()->create([
                    'routing_order' => 1,
                    'action' => FormSigningStep::ACTION_SIGN,
                    'assignment_mode' => FormSigningStep::ASSIGNMENT_RECIPIENT,
                    'delivery_channel' => FormSigningStep::CHANNEL_EMAIL,
                    'can_request_changes' => false,
                ]);
                $form->markRelatedDefinitionChanged();
            }
            $form->forceFill(['signing_flow_enabled' => true])->save();

            return $form->fresh();
        });
    }

    /**
     * Mirrors SigningFlowService::meteredDocumentCount for a batch: each
     * recipient receives their own document, so each costs one unit — however
     * many people that document is then routed to. A batch whose chain asks
     * nobody to sign, and whose form collects no signature, costs nothing, so
     * an approval-only chain sent to 200 people still consumes no quota.
     */
    public function documentCostPerRecipient(Form $form): int
    {
        $respondentSigns = collect($form->properties ?? [])
            ->contains(fn ($block) => ($block['type'] ?? null) === 'signature');

        if ($respondentSigns) {
            return 1;
        }

        // Counted in memory when the caller has already loaded the steps.
        // Pricing a whole workspace's forms for the bulk-send picker would
        // otherwise be one count query per form, which is the difference
        // between one round trip and two hundred.
        $hasSigningStep = $form->relationLoaded('signingSteps')
            ? $form->signingSteps->contains('action', FormSigningStep::ACTION_SIGN)
            : $form->signingSteps()->where('action', FormSigningStep::ACTION_SIGN)->exists();

        return $hasSigningStep ? 1 : 0;
    }

    /**
     * How many invitation emails one sign recipient costs.
     *
     * Not the same as the plan cost. The plan meters the *document* — routing
     * one copy to three managers costs one unit — but the hourly outbound cap
     * meters mail, and three managers are three emails.
     *
     * Mirrors what `SigningFlowService::initiate()` will actually send on the
     * first pass: everything up to and including the earliest stage the chain
     * has to wait at. Later stages are not counted because they are not mailed
     * now — they are mailed when the chain advances, in some later hour.
     *
     * An upper bound, not an exact count. An optional step ("שלב רשות") may be
     * skipped for a given document, and when it is the chain does not wait at
     * its stage — it carries on to the next one in the same pass. So only a
     * required step is trusted to hold the chain, and every stage up to the
     * first one that has a required step is counted, skipped or not.
     */
    public function invitationSlotsPerRecipient(Form $form): int
    {
        $steps = $form->relationLoaded('signingSteps')
            ? $form->signingSteps
            : $form->signingSteps()->get();

        if ($steps->isEmpty()) {
            return 0;
        }

        // A `cc` is told and never asked for anything, so it never becomes the
        // stage the chain waits at — but it is still an email, so it still
        // counts once it falls at or before that stage.
        $blocking = $steps
            ->reject(fn ($step) => $step->action === FormSigningStep::ACTION_CC || $step->isOptional())
            ->map(fn ($step) => (int) $step->routing_order);

        // Nothing blocks: the chain completes on the spot and every copy
        // recipient is mailed at once.
        if ($blocking->isEmpty()) {
            return $steps->count();
        }

        $firstOrder = $blocking->min();

        return $steps->filter(fn ($step) => (int) $step->routing_order <= $firstOrder)->count();
    }

    /**
     * Turn a list of recipients into a batch, without sending anything.
     *
     * The list goes through the row check first ({@see BulkSendPreflight}) —
     * the same check the review step showed, run again here because what the
     * client sends is never trusted. A document the check rejects because of
     * the sheet is kept as "not sent", with its reason and source rows, and is
     * neither dispatched nor counted against the quota. One the *form* gets
     * wrong is kept pending and fails at dispatch, as it always has.
     *
     * With grouping on, each group of rows is one document addressed to each
     * of its rows in turn, in row order. Signer one is mirrored into the row's
     * own email, name and phone, so everything that reads a batch row the way
     * it was read before still finds a person there.
     *
     * @param iterable<Contact|array<string,mixed>> $recipients
     * @param array{enabled?:mixed,column_label?:mixed} $grouping
     * @param string|null $deliveryChannel how the batch will be delivered, when the caller already knows (a texted fill batch keeps rows whose email is only a label)
     */
    public function prepare(
        Form $form,
        iterable $recipients,
        ?string $name,
        User $actor,
        int $expectedFormRevision,
        string $mode = BulkSend::MODE_SIGN,
        array $grouping = [],
        ?string $deliveryChannel = null,
    ): BulkSend {
        $mode = in_array($mode, BulkSend::MODES, true) ? $mode : BulkSend::MODE_SIGN;
        // Read once, here: a generator handed in would be empty by the time a
        // retried lock ran the callback a second time.
        $recipients = iterator_to_array($recipients, false);

        return app(FormDefinitionOperations::class)->locked(
            $actor,
            $form,
            $expectedFormRevision,
            function (Form $form) use ($actor, $recipients, $name, $mode, $grouping, $deliveryChannel) {
                Gate::forUser($actor)->authorize('update', $form->workspace);
                PlanPolicy::assertCanUseBulkSend($form->workspace);

                // Under the lock, against the form as it is now: the steps the
                // documents are planned against are the ones they send with.
                $preflight = BulkSendPreflight::run($form, $recipients, $mode, $grouping, $deliveryChannel);
                $this->lastPreflight = $preflight;

                $grouped = $preflight->groupingEnabled();
                $bulk = BulkSend::create([
                    'workspace_id' => $form->workspace_id,
                    'form_id' => $form->id,
                    // A grouped batch pins its revision in a column only code
                    // that understands grouping reads, so older code refuses
                    // it rather than misaddress it.
                    'form_revision' => $grouped ? null : $form->definition_revision,
                    'grouped_form_revision' => $grouped ? $form->definition_revision : null,
                    'created_by' => $actor->id,
                    'name' => $name,
                    'mode' => $mode,
                    'status' => BulkSend::STATUS_DRAFT,
                    'group_by_label' => $grouped
                        ? ($preflight->groupLabel() ?? '')
                        : null,
                ]);

                $rows = [];
                $dispatched = 0;

                foreach ($preflight->documents() as $document) {
                    // A sheet row repeating an earlier row's address cannot be
                    // stored beside it, and is reported in the response instead.
                    if (($document['stored'] ?? true) === false) {
                        continue;
                    }

                    $dispatches = BulkSendPreflight::dispatches($document);
                    $dispatched += $dispatches ? 1 : 0;
                    $rows[] = $this->recipientRow($bulk, $document, $dispatches);
                }

                // In chunks: one statement binding five thousand rows of
                // fourteen columns passes the database's parameter limit.
                foreach (array_chunk($rows, 500) as $chunk) {
                    BulkSendRecipient::insert($chunk);
                }

                $bulk->forceFill([
                    // Every document of the batch, the ones the check kept back
                    // included: the history lists them as "not sent".
                    'total_recipients' => count($rows),
                    // Stored under its original column name: `signature_cost`
                    // predates the meter becoming per-document, and renaming a
                    // column on a shipped table buys nothing a comment cannot.
                    //
                    // A fill batch reserves nothing, so recording a cost against
                    // it would show a commitment that was never made. Neither
                    // does a document that is never sent.
                    'signature_cost' => $mode === BulkSend::MODE_FILL
                        ? 0
                        : $this->documentCostPerRecipient($form) * $dispatched,
                ])->save();

                return $bulk->fresh();
            }
        );
    }

    /**
     * The row check of the last batch this instance prepared, so a caller can
     * report what was kept back without checking the list a second time.
     */
    public function lastPreflight(): ?BulkSendPreflight
    {
        return $this->lastPreflight;
    }

    /**
     * One stored batch row: one document.
     *
     * Inserted in bulk, which skips model events, so the deduplication key the
     * model would set is set here — grouped documents by their group, others
     * by address, and rows kept back without a usable address by their place
     * in the batch, so two of them never collide.
     *
     * @param array<string,mixed> $document
     * @return array<string,mixed>
     */
    private function recipientRow(BulkSend $bulk, array $document, bool $dispatches): array
    {
        $signers = array_map(fn (array $signer) => [
            'email' => $signer['email'] ?? null,
            'name' => $signer['name'] ?? null,
            'phone' => $signer['phone'] ?? null,
            'row' => $signer['row'] ?? null,
        ], $document['signers'] ?? []);
        $first = $signers[0] ?? null;
        $grouped = $document['group_key'] !== null;

        $email = (string) ($grouped ? ($first['email'] ?? '') : ($document['email'] ?? ''));
        $name = $grouped ? ($first['name'] ?? null) : $document['name'];
        $phone = $grouped ? ($first['phone'] ?? null) : $document['phone'];

        // A row kept back is keyed by its place in the batch: it may have no
        // usable address at all, and must never collide with one that has.
        $dedupe = match (true) {
            $grouped => 'g:'.$document['group_key'],
            $dispatches => BulkSendRecipient::dedupeKeyFor($email),
            default => 'x:'.$document['ordinal'],
        };

        $error = $dispatches ? null : $document['error'];
        $prefill = $document['prefill'] ?? [];

        return [
            'bulk_send_id' => $bulk->id,
            'contact_id' => $document['contact_id'] ?? null,
            'email' => mb_substr($email, 0, 255),
            'name' => $name === null ? null : mb_substr((string) $name, 0, 255),
            'phone' => $phone,
            'prefill_data' => $prefill === [] ? null : json_encode($prefill, JSON_UNESCAPED_UNICODE),
            'group_key' => $grouped ? $document['group'] : null,
            'signers' => $grouped ? json_encode($signers, JSON_UNESCAPED_UNICODE) : null,
            'source_rows' => ($document['rows'] ?? []) === [] ? null : json_encode(array_values($document['rows'])),
            'dedupe_key' => mb_substr($dedupe, 0, 300),
            'status' => $error === null ? BulkSendRecipient::STATUS_PENDING : BulkSendRecipient::STATUS_SKIPPED,
            'error' => $error === null ? null : mb_substr(BulkSendPreflight::message($error['code'], $error['params'] ?? []), 0, 500),
            'error_code' => $error['code'] ?? null,
            'created_at' => now(),
            'updated_at' => now(),
        ];
    }

    /**
     * Park a prepared batch until a stated moment.
     *
     * Deliberately does *not* reserve quota. The entitlement that matters is
     * the one held when the documents actually leave, which `dispatch()`
     * asserts — reserving here would charge a plan for work that a
     * cancellation, a downgrade or a deleted form may mean never happens, and
     * would double-charge when `dispatch()` asserted again on release.
     *
     * @throws \InvalidArgumentException when the moment is in the past
     */
    public function schedule(BulkSend $bulk, \DateTimeInterface $at): BulkSend
    {
        $when = Carbon::parse($at)->utc();

        if ($when->isPast()) {
            throw new \InvalidArgumentException('A batch cannot be scheduled in the past.');
        }

        // Re-scheduling a batch that is already going out would leave a row
        // reading "scheduled" while its recipients are mid-send, and the
        // release command would then send it a second time.
        abort_if($bulk->isInFlight(), 409, trans('messages.bulk_send.already_sending'));
        abort_if($bulk->status === BulkSend::STATUS_COMPLETED, 409, trans('messages.bulk_send.already_sent'));

        $bulk->forceFill([
            'status' => BulkSend::STATUS_SCHEDULED,
            'scheduled_at' => $when,
            'failure_reason' => null,
        ])->save();

        return $bulk->fresh();
    }

    /**
     * Return a scheduled batch to draft, leaving its recipients untouched.
     *
     * The recipients are the expensive part of a batch to rebuild, so
     * cancelling a schedule must never be a destructive act — the owner
     * changed their mind about *when*, not about *who*.
     */
    public function cancelSchedule(BulkSend $bulk): BulkSend
    {
        abort_unless($bulk->isScheduled(), 409, trans('messages.bulk_send.not_scheduled'));

        $bulk->forceFill([
            'status' => BulkSend::STATUS_DRAFT,
            'scheduled_at' => null,
        ])->save();

        return $bulk->fresh();
    }

    /**
     * Send the batch.
     *
     * For a sign batch, quota is asserted once, before the first recipient is
     * touched, for the recipients still outstanding. Checking per recipient
     * would pass 140 times and then fail, which is precisely the outcome this
     * method exists to make impossible.
     *
     * A fill batch asserts nothing: it is handing out links, and a link that
     * is never used costs nothing. Its quota is spent by the ordinary public
     * path as people actually respond.
     *
     * @throws PlanLimitException when the outstanding work does not fit
     */
    public function releaseScheduled(BulkSend $bulk): BulkSend
    {
        abort_unless($bulk->isScheduled(), 409, trans('messages.bulk_send.not_scheduled'));
        $actor = User::whereKey($bulk->created_by)->firstOrFail();

        return $this->dispatch($actor, $bulk);
    }

    public function dispatch(User $actor, BulkSend $bulk): BulkSend
    {
        $this->assertAdmitted($actor, $bulk);
        $form = $bulk->form;
        $workspace = $bulk->workspace;
        $expectedFormRevision = FormRevision::parse($bulk->admittedFormRevision());

        $pending = $bulk->recipients()
            ->where('status', BulkSendRecipient::STATUS_PENDING)
            ->count();

        if ($pending === 0) {
            // Nothing outstanding is not a failure, but it must not sit in
            // draft looking like unfinished work either.
            $bulk->forceFill([
                'status' => BulkSend::STATUS_COMPLETED,
                'finished_at' => now(),
            ])->save();

            return $bulk;
        }

        if (! $bulk->isFill()) {
            // Charged for what is actually left, not for the whole batch.
            // Retrying a batch that already delivered 140 of 200 must not
            // demand quota for the 140 again — that would make a partly-failed
            // batch impossible to finish on precisely the plans where it
            // matters.
            $outstandingCost = $this->documentCostPerRecipient($form) * $pending;

            if ($outstandingCost > 0) {
                // Throws PlanLimitException, rendered as the same upgrade
                // prompt an individual signed submission produces.
                PlanPolicy::assertCanSubmitSigned($workspace, $outstandingCost);
            }
        }

        // Re-checked at the last possible moment, and here rather than in the
        // controller so every route in — first send, `send_now`, a retry —
        // passes through it. The estimate the owner acted on was fetched
        // before they pressed send and describes a form somebody else may have
        // closed or unpublished since; without this the only thing standing
        // between a batch and 200 links to a page nobody can open is a
        // debounced client-side computed.
        $blockers = $this->blockersFor($form, $bulk->mode, $pending);

        if ($blockers !== []) {
            abort(422, trans('messages.bulk_send.blocked.' . $blockers[0]));
        }

        // Claimed atomically. `isInFlight()` in the controller reads the status
        // and this writes it, so two requests arriving together both pass the
        // guard and both stream the same pending rows — every recipient gets
        // the document twice. A send runs synchronously inside the request, so
        // a gateway timeout followed by the owner pressing send again is the
        // ordinary way to produce exactly that.
        //
        // The staleness escape has to be repeated here rather than left to
        // `isInFlight()`: a process killed outright leaves the row reading
        // "sending" with no PHP left to correct it, and a claim that refused
        // every such row would brick the batch permanently instead of
        // double-sending it.
        $staleBefore = now()->subMinutes((int) config('bulk_send.stale_after_minutes', 30));

        $claimed = BulkSend::whereKey($bulk->id)
            ->where(function ($query) use ($staleBefore) {
                $query->where('status', '!=', BulkSend::STATUS_SENDING)
                    ->orWhereNull('started_at')
                    ->orWhere('started_at', '<=', $staleBefore);
            })
            ->update([
                'status' => BulkSend::STATUS_SENDING,
                'started_at' => now(),
                'failure_reason' => null,
                'updated_at' => now(),
            ]);

        abort_if($claimed === 0, 409, trans('messages.bulk_send.already_sending'));

        $bulk->refresh();

        $sent = 0;
        $failed = 0;
        $paused = false;
        $cap = WorkspaceInviteCap::make();

        try {
            foreach ($bulk->recipients()->where('status', BulkSendRecipient::STATUS_PENDING)->cursor() as $recipient) {
                // A fill invitation is mailed by `deliverInvite`, which draws
                // on no other counter, so the claim has to happen here. A sign
                // invitation is mailed by `SigningNotifier`, which already
                // claims one slot per participant against this same allowance
                // — claiming here as well would charge a sign recipient twice
                // and pause a two-hundred-name batch at a hundred.
                if ($bulk->isFill() && ! $cap->attempt($bulk->workspace_id)) {
                    Log::warning('bulk_send.invite_cap_reached', [
                        'bulk_send_id' => $bulk->id,
                        'workspace_id' => $bulk->workspace_id,
                        'sent_this_attempt' => $sent,
                    ]);

                    $paused = true;

                    break;
                }

                try {
                    $bulk->isFill()
                        ? $this->inviteOne($actor, $bulk, $form, $recipient)
                        : $this->sendOne($actor, $form, $recipient, $expectedFormRevision);
                    $sent++;
                } catch (BulkInviteCapReachedException $e) {
                    // Not this recipient's fault and not fixable by looking at
                    // them, so the row stays pending rather than joining the
                    // list of failures the owner is asked to investigate.
                    Log::warning('bulk_send.invite_cap_reached', [
                        'bulk_send_id' => $bulk->id,
                        'workspace_id' => $bulk->workspace_id,
                        'sent_this_attempt' => $sent,
                    ]);

                    $paused = true;

                    break;
                } catch (\Throwable $e) {
                    // One bad recipient must not abort the batch. The rest are
                    // legitimate, and the owner can retry the failures once
                    // they can see which they were.
                    Log::warning('bulk_send.recipient_failed', [
                        'bulk_send_id' => $bulk->id,
                        'recipient_id' => $recipient->id,
                        'error' => $e->getMessage(),
                    ]);

                    $recipient->forceFill([
                        'status' => BulkSendRecipient::STATUS_FAILED,
                        'error' => mb_substr($e->getMessage(), 0, 500),
                    ])->save();

                    $failed++;
                }
            }
        } catch (\Throwable $e) {
            // Something outside a single recipient went wrong — the database
            // went away, the request timed out. Without this the batch would
            // be left reading "sending" forever, and `isInFlight()` would
            // refuse every retry: a permanently bricked batch, with no way
            // back short of editing the row by hand.
            Log::error('bulk_send.aborted', [
                'bulk_send_id' => $bulk->id,
                'sent' => $sent,
                'error' => $e->getMessage(),
            ]);

            // Not added to what the batch already recorded: a resend resets
            // every failed row back to pending before it starts, so the rows
            // that failed last time are either sent by now or counted again in
            // `$failed`. Adding the old total on top would report the same
            // person as two failures.
            $bulk->forceFill([
                'status' => BulkSend::STATUS_FAILED,
                'sent_count' => $bulk->sent_count + $sent,
                'failed_count' => $failed,
                'finished_at' => now(),
                'failure_reason' => mb_substr($e->getMessage(), 0, 500),
            ])->save();

            throw $e;
        }

        // `sent_count` accumulates and `failed_count` does not, and the
        // difference is not an oversight: a delivered document stays delivered
        // across every later attempt, while a resend puts each failed row back
        // to pending before it starts, so the failures are recounted from
        // scratch every time. Adding them up would keep reporting people who
        // have since received the thing.
        //
        // A paused batch is not finished and must not say it is. Its unsent
        // recipients are still pending, so pressing send again once the hour
        // rolls over resumes it from exactly here, and `finished_at` stays
        // null so nothing downstream treats it as a closed batch.
        $bulk->forceFill([
            'status' => $paused ? BulkSend::STATUS_PAUSED : BulkSend::STATUS_COMPLETED,
            'sent_count' => $bulk->sent_count + $sent,
            'failed_count' => $failed,
            'finished_at' => $paused ? null : now(),
            'failure_reason' => $paused ? BulkSend::PAUSE_INVITE_CAP : null,
        ])->save();

        // A sign batch commits a signed document per recipient it reached, so
        // the account may have just crossed a balance alert. A fill batch
        // consumes nothing until each person responds, through the public path.
        if (! $bulk->isFill() && $sent > 0) {
            CheckSignatureQuotaThresholds::queueFor((int) $bulk->workspace_id);
        }

        return $bulk;
    }

    /**
     * Chase the people who have not come back.
     *
     * Fill batches only: a sign batch's outstanding signers are chased by the
     * signing chain's own reminder cadence, and a second, batch-level chaser
     * would mail them twice about the same document.
     *
     * @return int how many were reminded
     */
    public function remind(BulkSend $bulk): int
    {
        if (! $bulk->isFill()) {
            return 0;
        }

        $form = $bulk->form;

        if (! $form) {
            return 0;
        }

        $minInterval = (int) config('bulk_send.reminder_min_interval_hours', 24);
        $cutoff = now()->subHours(max(0, $minInterval));

        $reminded = 0;
        $cap = WorkspaceInviteCap::make();

        $outstanding = $bulk->recipients()
            ->whereIn('status', BulkSendRecipient::OUTSTANDING_STATUSES)
            ->whereNotNull('invite_token_hash')
            ->where(function ($query) use ($cutoff) {
                $query->whereNull('last_reminded_at')
                    ->orWhere('last_reminded_at', '<=', $cutoff);
            })
            ->cursor();

        foreach ($outstanding as $recipient) {
            // A reminder is outbound mail like any other, and chasing is
            // exactly the volume worth capping: it is the one action an owner
            // can repeat against the same list indefinitely. Stopping short
            // costs nothing, because whoever is not reminded this hour is
            // still outstanding and still eligible next time.
            if (! $cap->attempt($bulk->workspace_id)) {
                Log::warning('bulk_send.reminder_cap_reached', [
                    'bulk_send_id' => $bulk->id,
                    'workspace_id' => $bulk->workspace_id,
                    'reminded' => $reminded,
                ]);

                break;
            }

            $claimHeld = false;
            $previousRemindedAt = $recipient->last_reminded_at;

            try {
                // Claimed before the mail, with the interval re-checked in the
                // WHERE. Two concurrent chases both see `last_reminded_at IS
                // NULL` and both mail the whole list otherwise, each re-mint
                // revoking the other's link — so the 24-hour floor that is the
                // only thing protecting the recipient from being nagged holds
                // only as long as nobody double-clicks.
                $claimed = BulkSendRecipient::whereKey($recipient->id)
                    ->where(function ($query) use ($cutoff) {
                        $query->whereNull('last_reminded_at')
                            ->orWhere('last_reminded_at', '<=', $cutoff);
                    })
                    ->update([
                        'last_reminded_at' => now(),
                        'reminder_count' => DB::raw('reminder_count + 1'),
                        'updated_at' => now(),
                    ]);

                if ($claimed === 0) {
                    continue;
                }

                $claimHeld = true;

                // Deliberately a fresh token. The original was minted when the
                // batch went out and may be days from expiry; a reminder whose
                // link dies before the deadline it is reminding them about is
                // worse than no reminder. Re-minting also revokes the old one,
                // because only the newest hash is stored.
                $this->deliverInvite($bulk, $form, $recipient, isReminder: true);

                $claimHeld = false;
                $reminded++;
            } catch (\Throwable $e) {
                Log::warning('bulk_send.reminder_failed', [
                    'bulk_send_id' => $bulk->id,
                    'recipient_id' => $recipient->id,
                    'error' => $e->getMessage(),
                ]);

                // Claiming first is what stops a double-chase, but leaving the
                // claim standing after a failed send would silence this person
                // for a day on the strength of a reminder that never left. The
                // claim is released instead, so they are eligible again
                // immediately — and no mail went out to make that a nag,
                // because `deliverInvite` queues the mail last.
                // Decrement is unguarded because it only ever undoes the
                // increment above, so the count cannot go negative.
                if ($claimHeld) {
                    BulkSendRecipient::whereKey($recipient->id)->update([
                        'last_reminded_at' => $previousRemindedAt,
                        'reminder_count' => DB::raw('reminder_count - 1'),
                        'updated_at' => now(),
                    ]);
                }
            }
        }

        return $reminded;
    }

    /**
     * One recipient of a sign batch: a submission carrying their details, then
     * the ordinary signing chain on top of it.
     */
    public function assertAdmitted(User $actor, BulkSend $bulk): void
    {
        $form = $bulk->form;
        abort_unless($form && $bulk->workspace, 404);
        Gate::forUser($actor)->authorize('update', $bulk->workspace);
        if ($bulk->admittedFormRevision() === null) {
            throw new FormRevisionException('form_revision_required', 428);
        }
        app(FormDefinitionOperations::class)->locked(
            $actor,
            $form,
            FormRevision::parse($bulk->admittedFormRevision()),
            function (Form $form) use ($actor, $bulk): void {
                abort_unless((int) $form->workspace_id === (int) $bulk->workspace_id && !$form->trashed(), 404);
                Gate::forUser($actor)->authorize('update', $form->workspace);
                PlanPolicy::assertCanUseBulkSend($form->workspace);
                // Bulk is not a protected pilot entry point. Checked at the
                // batch's pinned revision; a later edit fails the revision
                // guard in sendOne instead of downgrading the signature.
                if (app(\App\Services\Evidence\Admission\ProfileAdmission::class)->evaluate($form)?->profile === 'protected') {
                    abort(422, trans('evidence.errors.protected_entry_point_inactive'));
                }
            },
        );
    }

    private function sendOne(User $actor, Form $form, BulkSendRecipient $recipient, int $expectedFormRevision): void
    {
        app(FormDefinitionOperations::class)->locked(
            $actor,
            $form,
            $expectedFormRevision,
            function (Form $form) use ($actor, $recipient): void {
                Gate::forUser($actor)->authorize('update', $form->workspace);
                PlanPolicy::assertCanUseBulkSend($form->workspace);
                $submission = $form->submissions()->create([
                    // Prefilled so a step assigned `from_field` resolves to this
                    // recipient through the shipped path rather than a
                    // bulk-specific branch.
                    'data' => $this->prefillFor($form, $recipient),
                    'status' => FormSubmission::STATUS_COMPLETED,
                ]);

                // The recipient's address is handed over explicitly rather than
                // hidden in the answers, so a step in `recipient` mode can address
                // this copy without the owner having wired an email question to it.
                // The addressing carries each signer's own name and number, built
                // from the same signer list as the answers above.
                $document = $this->documentFor($form, $recipient);
                $due = SigningFlowService::make()->initiate(
                    $submission,
                    $form,
                    $document['recipient_email'],
                    $document['addressing'],
                );

                // `initiate()` returns nothing in exactly three cases, and every
                // one of them is a failure here: the submission is already
                // routing, the chain is empty, or a step resolves to nobody. It
                // logs and refuses the flow rather than throwing, so silence looks
                // identical to success — and reporting success is precisely the
                // bug this feature was built to stop telling. Recording "sent" for
                // a document that never left is worse than recording a failure,
                // because only one of the two gets chased.
                if ($due === []) {
                    throw new \RuntimeException(trans('messages.bulk_send.routes_nowhere'));
                }

                // Checked before any of the group is claimed, not after. Half an
                // invited group is a document some of its approvers know about and
                // the rest never hear of, and no retry can repair it because the
                // ones already told keep their links. Refusing the whole recipient
                // while the hour is short leaves them pending and intact.
                if (WorkspaceInviteCap::make()->remaining($form->workspace_id) < count($due)) {
                    throw new BulkInviteCapReachedException();
                }

                // `inviteGroup` returns how many it told, not whether it told
                // everyone. A parallel first group where one invitation lands and
                // the other does not counts as 1 — non-zero, and so silently
                // "sent" — while a required approver was never contacted. That is
                // the same lie as before, moved from the batch to the group.
                if (SigningNotifier::make()->inviteGroup($due, $form) !== count($due)) {
                    throw new \RuntimeException(trans('messages.bulk_send.invite_not_delivered'));
                }

                $recipient->forceFill([
                    'form_submission_id' => $submission->id,
                    'status' => BulkSendRecipient::STATUS_SENT,
                    'sent_at' => now(),
                ])->save();
            }
        );
    }

    /**
     * One recipient of a fill batch: a personal link to the ordinary public
     * form, and nothing else.
     *
     * No submission is created. Creating an empty one up front would put a
     * blank row in the owner's responses for every person invited, break every
     * count on the dashboard, and fire the form's integrations for answers
     * nobody has given yet.
     */
    private function inviteOne(User $actor, BulkSend $bulk, Form $form, BulkSendRecipient $recipient): void
    {
        app(FormDefinitionOperations::class)->locked(
            $actor,
            $form,
            FormRevision::parse($bulk->admittedFormRevision()),
            function (Form $form) use ($actor, $bulk, $recipient): void {
                Gate::forUser($actor)->authorize('update', $form->workspace);
                PlanPolicy::assertCanUseBulkSend($form->workspace);
                $this->deliverInvite($bulk, $form, $recipient, isReminder: false);
                $recipient->forceFill([
                    'status' => BulkSendRecipient::STATUS_SENT,
                    'sent_at' => now(),
                ])->save();
            },
        );
    }

    /**
     * Mint a fresh invite and mail it.
     *
     * Shared by the first send and every reminder so the two cannot drift —
     * the same reason SigningNotifier exists as its own object.
     */
    private function deliverInvite(
        BulkSend $bulk,
        Form $form,
        BulkSendRecipient $recipient,
        bool $isReminder,
    ): void {
        $minted = BulkInviteTokenSigner::fromConfig()->mint($recipient->id, $bulk->id);

        // Stored before the mail goes out. The other order leaves a recipient
        // holding a link the database cannot recognise if the write fails.
        $recipient->forceFill(['invite_token_hash' => $minted['hash']])->save();

        $owner = $bulk->creator;
        $context = (array) ($bulk->origin_context ?? []);
        $fillUrl = $this->fillUrl($form, $recipient, $minted['token']);
        // A send an integration started on a business's behalf speaks as that
        // business — the store the customer just bought from — not as
        // whichever Formy account set the integration up.
        $senderName = filled($context['store_name'] ?? null) ? (string) $context['store_name'] : $owner?->name;
        $senderEmail = filter_var($context['store_email'] ?? null, FILTER_VALIDATE_EMAIL) ? (string) $context['store_email'] : $owner?->email;

        Mail::to($recipient->email)->queue((new BulkFillInvitationMail(
            recipient: $recipient,
            form: $form,
            fillUrl: $fillUrl,
            senderName: $senderName,
            senderEmail: $senderEmail,
            isReminder: $isReminder,
            orderNumber: filled($context['order_number'] ?? null) ? (string) $context['order_number'] : null,
        ))->afterCommit());

        if (! $isReminder && $bulk->delivery_channel === BulkSend::DELIVERY_SMS && filled($recipient->phone)) {
            $this->textInvite($bulk, $form, $recipient, $fillUrl, $senderName);
        }
    }

    /**
     * The SMS leg of a fill invite, on top of the email that always goes.
     *
     * Consent, quota and the hourly limit are the dispatcher's own checks; a
     * refusal is recorded on the recipient and the email still stands, so a
     * failed text never becomes a failed invitation.
     */
    private function textInvite(BulkSend $bulk, Form $form, BulkSendRecipient $recipient, string $fillUrl, ?string $senderName): void
    {
        $phone = PhoneNumber::parse($recipient->phone);

        if (! $phone instanceof PhoneNumber || ! $phone->supportsChannel(OutboundMessage::CHANNEL_SMS)) {
            $recipient->forceFill(['phone_delivery' => ['accepted' => false, 'reason' => 'invalid_phone']])->save();

            return;
        }

        $context = (array) ($bulk->origin_context ?? []);
        // A text message has no markup to keep an English form title or a
        // store name from scrambling the Hebrew around it, so each value is
        // isolated: first-strong for names, left-to-right for the number.
        $isolate = fn (string $value): string => $value === '' ? '' : "\u{2068}".$value."\u{2069}";
        $body = trans(filled($context['order_number'] ?? null) ? 'messages.bulk_send.sms.fill_invitation_order' : 'messages.bulk_send.sms.fill_invitation', [
            'sender' => $isolate((string) ($senderName ?: config('app.name'))),
            'form' => $isolate((string) $form->title),
            'order' => BidiIsolate::ltr((string) ($context['order_number'] ?? '')),
            'url' => $fillUrl,
        ]);

        try {
            $result = MessageDispatcher::make()->send(new OutboundMessage(
                to: $phone,
                channel: OutboundMessage::CHANNEL_SMS,
                body: $body,
                context: ['bulk_send_id' => $bulk->id, 'recipient_id' => $recipient->id],
                purpose: OutboundMessage::PURPOSE_INVITATION,
            ), (int) $bulk->workspace_id);

            $recipient->forceFill(['phone_delivery' => [
                'accepted' => (bool) $result->accepted,
                'status' => $result->status,
                'to' => $phone->masked(),
            ]])->save();
        } catch (\Throwable $exception) {
            report($exception);
            $recipient->forceFill(['phone_delivery' => ['accepted' => false, 'reason' => 'delivery_exception']])->save();
        }
    }

    /**
     * The link this recipient opens, carrying whatever was set for them.
     *
     * A fill batch has no submission to prefill — the recipient answers the
     * ordinary public form — so their values ride on the URL, through the same
     * query-parameter mechanism a hand-built prefill link uses. Without this,
     * per-recipient values worked for a batch that is signed and silently did
     * nothing for a batch that is filled in.
     */
    private function fillUrl(Form $form, BulkSendRecipient $recipient, string $token): string
    {
        $pairs = ['invite=' . rawurlencode($token)];

        foreach ((array) ($recipient->prefill_data ?? []) as $fieldId => $value) {
            // Built by hand rather than through `http_build_query`, which
            // appends its own indices to an already `[]`-suffixed key and emits
            // `f[][0]=a`. The client reads repeated values with
            // `params.getAll('f[]')`, so that shape reaches the form as two junk
            // keys and an empty multi-select.
            foreach (is_array($value) ? $value : [$value] as $item) {
                $key = is_array($value) ? $fieldId . '[]' : $fieldId;
                $pairs[] = rawurlencode($key) . '=' . rawurlencode((string) $item);
            }
        }

        return front_url('/forms/' . $form->slug . '?' . implode('&', $pairs));
    }

    /**
     * Everything this recipient's copy of the form opens with: the values the
     * sender set for them, plus the addresses the signing chain routes on.
     *
     * @return array<string,mixed>
     */
    private function prefillFor(Form $form, BulkSendRecipient $recipient): array
    {
        return $this->documentFor($form, $recipient)['data'];
    }

    /**
     * The document this recipient row opens: its answers and who each step
     * goes to.
     *
     * Routing is applied after the sender's values and therefore wins. These
     * fields decide who is asked to sign, so a per-recipient value pointing one
     * of them at a different address would redirect a signature, not pre-fill
     * a form. Phone fields are assigned unconditionally, and cleared when the
     * signer has no number: an earlier version only wrote when a phone was
     * present, which left a sender-supplied value standing whenever the column
     * was absent from their spreadsheet or the number failed to parse — and a
     * step delivering over SMS or WhatsApp reads exactly this field to decide
     * where to send the signing link.
     *
     * A grouped row carries its whole signing order in `signers`; any other row
     * is one person, exactly as before.
     *
     * @return array{data:array<string,mixed>,addressing:array<int,array{name?:string,phone?:?string}>,recipient_email:?string,missing_required:list<int>,missing_optional:list<int>,extra:int}
     */
    private function documentFor(Form $form, BulkSendRecipient $recipient): array
    {
        // The values this recipient's copy opens with — their package, their
        // price — before anything the batch itself needs to set.
        $prefill = (array) ($recipient->prefill_data ?? []);
        $builder = BulkSendDocumentBuilder::for($form);

        if (filled($recipient->group_key) && is_array($recipient->signers) && $recipient->signers !== []) {
            return $builder->grouped($prefill, array_map(
                fn ($signer) => [
                    'email' => is_array($signer) ? ($signer['email'] ?? null) : null,
                    'name' => is_array($signer) ? ($signer['name'] ?? null) : null,
                    'phone' => is_array($signer) ? ($signer['phone'] ?? null) : null,
                ],
                array_values($recipient->signers),
            ));
        }

        return $builder->ungrouped($prefill, $recipient->email, $recipient->phone, $recipient->name);
    }
}
