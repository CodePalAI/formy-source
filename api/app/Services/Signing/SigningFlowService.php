<?php

declare(strict_types=1);

namespace App\Services\Signing;

use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\User;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Forms\FormBrand;
use App\Service\Forms\FormLogicConditionChecker;
use App\Service\Forms\FormRevision;
use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\RepeaterSnapshot;
use App\Service\Forms\Submissions\SubmissionTargetLock;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Observability\FailOpenReporter;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use App\Service\Plans\PlanPolicy;
use App\Services\Messaging\PhoneNumber;
use App\Services\Signature\SignatureEvidenceIntegrity;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Log;

/**
 * Owns the lifecycle of a multi-signer round-trip.
 *
 * Two rules shape everything here.
 *
 * **Initiation may refuse; advancement may not.** A flow is only ever created
 * when the plan, the flag and the form configuration all allow it, and that is
 * checked once, at {@see initiate()}. Once people have legal obligations in
 * flight, no entitlement change may strand them — so {@see advance()} never
 * consults the plan or the flag. Turning the feature off stops new flows and
 * lets existing ones finish, which is the only rollback that does not leave
 * managers holding a half-signed document.
 *
 * **A public respondent is not the customer.** Initiation runs inside
 * {@see \App\Jobs\Form\StoreFormSubmissionJob}, on the public submission path.
 * Anything that would refuse a flow must degrade to "no flow", never to a
 * failed submission or an upgrade prompt shown to a stranger. The owner is
 * told; the respondent's answers are saved exactly as they are today.
 */
class SigningFlowService
{
    public function __construct(
        private readonly ParticipantTokenSigner $tokenSigner,
    ) {
    }

    public static function make(): self
    {
        return new self(ParticipantTokenSigner::fromConfig());
    }

    /**
     * Should this submission start a signing flow?
     *
     * Deliberately boolean. Every reason to decline here is a reason to save
     * the submission normally and move on.
     *
     * @param array<string,mixed>|null $submissionData the answers as stored,
     *                                                 needed only to evaluate
     *                                                 the owner's start rule
     */
    public function shouldInitiate(Form $form, bool $isPartial, ?array $submissionData = null): bool
    {
        // A save-and-resume draft is not a document. Starting a legal
        // round-trip from one would email managers a half-filled form and
        // then silently replace it when the respondent came back.
        if ($isPartial) {
            return false;
        }

        if (! $form->signing_flow_enabled) {
            return false;
        }

        $workspace = $form->workspace;
        if (! $workspace || ! PlanPolicy::canUseSigningFlows($workspace)) {
            return false;
        }

        if (! $this->startConditionsMet($form, $submissionData ?? [])) {
            return false;
        }

        return $form->signingSteps()->where('routing_order', '>=', 1)->exists();
    }

    /**
     * The owner's rule for when a response is worth routing at all.
     *
     * Not every response to a form needs a manager: a leave request over ten
     * days needs signing off, the rest do not, and routing all of them buries
     * the ones that matter and bills for signatures nobody asked for.
     *
     * A form with no rule routes everything, exactly as before. A rule the
     * author started but never finished is treated the same way — refusing to
     * route on a half-written condition would silently strand every response
     * the moment somebody clicked into the builder.
     *
     * @param array<string,mixed> $submissionData
     */
    public function startConditionsMet(Form $form, array $submissionData): bool
    {
        $conditions = ($form->signing_flow_settings ?? [])['start_conditions'] ?? null;

        if (! is_array($conditions) || ! FormLogicConditionChecker::hasCompleteConditions($conditions)) {
            return true;
        }

        try {
            $met = FormLogicConditionChecker::conditionsMetWithForm($conditions, $submissionData, $form);
        } catch (\Throwable $exception) {
            // This runs inside the transaction that stores the response, on
            // the public submission path. A rule the checker cannot read must
            // never cost somebody their answers, so a broken one is treated
            // the same as no rule at all: the document routes rather than the
            // respondent getting a 500. The owner still needs telling, because
            // the document just routed against the conditions they configured.
            FailOpenReporter::report(
                $exception,
                'signing.flow.start_conditions',
                'Signing start conditions were unreadable; the document routed as if no conditions were set.',
                ['form_id' => $form->id]
            );

            return true;
        }

        if (! $met) {
            Log::info('signing.flow.start_condition_not_met', [
                'form_id' => $form->id,
            ]);
        }

        return $met;
    }

    /**
     * Create the participant set for a freshly stored submission.
     *
     * Must be called inside the same transaction that wrote the submission, so
     * a document and the people bound to it are never observable apart. The
     * invitations are dispatched by the caller *after* commit — emailing a
     * signing link for a row that a rollback then removes is unrecoverable,
     * because the recipient has already seen it.
     *
     * @param ?string $recipientEmail who this particular copy of the document
     *                                was addressed to, when the caller knows.
     *                                Only a bulk send does: it holds one row
     *                                per person and can say which one this is.
     *                                Feeds {@see FormSigningStep::ASSIGNMENT_RECIPIENT}
     *                                steps, and nothing else — every other
     *                                assignment mode resolves exactly as it
     *                                does on the public path.
     * @param array<int,array{name?:?string,phone?:?string}> $addressing
     *                                per-step names and phone numbers, keyed by
     *                                step id. Trusted input: only an internal
     *                                caller that holds the signer list — a bulk
     *                                send — may pass it, never a public
     *                                submission path. It cannot change where a
     *                                step is routed, only how its person is
     *                                greeted and which number they are texted
     *                                on. See {@see planSteps()}.
     *
     * @return array<int,FormSubmissionParticipant> the participants now due,
     *                                              in the order they were created
     */
    public function initiate(
        FormSubmission $submission,
        Form $form,
        ?string $recipientEmail = null,
        array $addressing = [],
    ): array {
        SigningDocumentPolicy::assertSupported($form);

        // A submission that is already out for signature must not be sent out
        // again. Re-running initiation would mint a second set of links for the
        // same people and reset the chain, so whichever link a manager happened
        // to click would decide which version of the document got signed.
        if ($submission->routing_status !== null) {
            return [];
        }

        $meta = $submission->meta ?? [];

        // A corrected revision is sent around the same people again. Nobody
        // re-supplies the addressee or the signer list at that point, so the
        // first initiation's copy is what keeps a bulk-sent document from
        // being re-routed to whoever the answers happen to name.
        $stored = is_array($meta['signing_addressing'] ?? null) ? $meta['signing_addressing'] : null;
        if ($recipientEmail === null && $addressing === [] && $stored !== null) {
            $recipientEmail = is_string($stored['recipient_email'] ?? null) ? $stored['recipient_email'] : null;
            $addressing = is_array($stored['steps'] ?? null) ? $stored['steps'] : [];
        }

        $plan = self::planSteps(
            $form->signingSteps()->where('routing_order', '>=', 1)->get(),
            (array) ($submission->data ?? []),
            $recipientEmail,
            $addressing,
        );

        $refusal = self::planRefusal($plan);
        if ($refusal !== null) {
            // A step nobody can be sent to cannot be silently dropped —
            // that is the failure everyone reports about this category of
            // feature: the owner believes a document went for approval
            // and it simply did not. Refuse the whole flow and say so.
            // Only an optional step left blank on purpose is skipped; a
            // typo in it still refuses, so a mistyped address can never
            // quietly drop the person it was meant for.
            if ($refusal['reason'] === self::REFUSAL_UNRESOLVABLE) {
                Log::warning('signing.flow.initiation_skipped', [
                    'form_id' => $form->id,
                    'submission_id' => $submission->id,
                    'signing_step_id' => $refusal['entry']['step_id'],
                    'reason' => 'unresolvable_recipient',
                    'error_code' => $refusal['entry']['error_code'],
                ]);
            } elseif ($refusal['reason'] === self::REFUSAL_EVERY_SIGNER_SKIPPED) {
                Log::warning('signing.flow.initiation_skipped', [
                    'form_id' => $form->id,
                    'submission_id' => $submission->id,
                    'reason' => 'every_signer_skipped',
                ]);
            }

            return [];
        }

        $resolved = array_values(array_filter($plan, fn (array $entry) => $entry['status'] === self::PLAN_WILL_SEND));
        $skipped = array_values(array_filter($plan, fn (array $entry) => $entry['status'] === self::PLAN_SKIPPED));

        $snapshot = $submission->data ?? [];
        $contentHash = FormSubmission::computeDocumentHash($snapshot);
        $labels = self::snapshotFieldLabels($form, $snapshot);

        $revision = (string) $submission->revision;
        $skippedRecord = array_map(fn (array $entry) => [
            'step_id' => $entry['step_id'],
            'routing_order' => $entry['routing_order'],
            'label' => $entry['label'],
            'action' => $entry['action'],
            'field_id' => $entry['field_id'],
            'reason' => $entry['reason'],
            'skipped_at' => now()->toIso8601String(),
        ], $skipped);

        if ($skippedRecord !== []) {
            $meta['signing_skipped_steps'][$revision] = $skippedRecord;
        } elseif (isset($meta['signing_skipped_steps'][$revision])) {
            unset($meta['signing_skipped_steps'][$revision]);
        }

        if ($addressing !== [] || $recipientEmail !== null) {
            $meta['signing_addressing'] = [
                'recipient_email' => $recipientEmail,
                'steps' => self::storableAddressing($addressing),
            ];
        }

        if (!array_key_exists($revision, $meta['signing_form_snapshots'] ?? [])) {
            $snapshotForm = clone $form;
            $evidence = $meta['signature_evidence'] ?? [];
            if ($submission->revision === 0 && is_array($evidence['form_snapshot'] ?? null)
                && SignatureEvidenceIntegrity::verify($submission, $evidence) === 'verified') {
                $snapshotForm->document_template = null;
                // The signed snapshot already wears the brand the signer saw.
                FormBrand::freeze($snapshotForm->forceFill($evidence['form_snapshot']));
            } else {
                if ($submission->revision === 0 && $submission->is_signed) {
                    $snapshotForm->document_template = null;
                }
                // Historical responses can carry group wording from before the
                // current form edit. Bind that wording into the authenticated
                // display snapshot rather than reading mutable meta at view time.
                $snapshotForm->properties = array_map(function (array $property) use ($meta) {
                    $id = (string) ($property['id'] ?? '');
                    $group = RepeaterSnapshot::groupIn($meta, $id);
                    if (!RepeaterSchema::isRepeater($property) || $group === null) {
                        return $property;
                    }

                    $property['name'] = RepeaterSnapshot::nameFor($meta, $id, $property);
                    $property['repeater']['fields'] = RepeaterSnapshot::fieldsFor($meta, $id, $property);
                    $property['repeater']['removed_fields'] = [];
                    foreach (['entry_label', 'total_field', 'total_label'] as $key) {
                        if (array_key_exists($key, $group)) {
                            $property['repeater'][$key] = $group[$key];
                        }
                    }

                    return $property;
                }, $form->properties ?? []);
            }
            $meta['signing_form_snapshots'][$revision] =
                SignatureEvidenceIntegrity::sealFormSnapshot($submission, $snapshotForm, $skippedRecord);
        }
        if ($meta !== ($submission->meta ?? [])) {
            $submission->meta = $meta;
        }

        $created = [];
        foreach ($resolved as $entry) {
            $created[] = $this->createParticipant(
                $submission,
                $entry['step'],
                $entry['email'],
                $snapshot,
                $contentHash,
                $labels,
                $entry,
            );
        }

        foreach ($skippedRecord as $skip) {
            Log::info('signing.flow.step_skipped', [
                'form_id' => $form->id,
                'submission_id' => $submission->id,
                'signing_step_id' => $skip['step_id'],
                'routing_order' => $skip['routing_order'],
                'revision' => $submission->revision,
                'reason' => $skip['reason'],
            ]);
        }

        // The first stage that somebody actually has to act on. A stage made
        // only of copy recipients has nobody to press a button, so parking the
        // chain there would stall it forever while looking exactly like a
        // manager who has not got round to it.
        $firstOrder = $this->firstBlockingOrder($created);

        if ($firstOrder === null) {
            $submission->forceFill([
                'routing_status' => FormSubmission::ROUTING_COMPLETED,
                'current_routing_order' => null,
                'routing_started_at' => now(),
                'routing_completed_at' => now(),
                'form_structure_hash' => self::formStructureHash($form),
            ])->save();

            Log::info('signing.flow.initiated_already_complete', [
                'submission_id' => $submission->id,
                'participants' => count($created),
            ]);

            return array_values($created);
        }

        $submission->forceFill([
            'routing_status' => FormSubmission::ROUTING_IN_PROGRESS,
            'current_routing_order' => $firstOrder,
            'routing_started_at' => now(),
            'form_structure_hash' => self::formStructureHash($form),
        ])->save();

        Log::info('signing.flow.initiated', [
            'form_id' => $form->id,
            'submission_id' => $submission->id,
            'participants' => count($created),
            'first_routing_order' => $firstOrder,
        ]);

        // Copy recipients at earlier stages still get their copy, even though
        // the chain did not stop for them.
        return array_values(array_filter(
            $created,
            fn (FormSubmissionParticipant $p) => $p->routing_order <= $firstOrder,
        ));
    }

    /**
     * The earliest stage that the chain must actually wait at.
     *
     * @param array<int,FormSubmissionParticipant> $participants
     */
    private function firstBlockingOrder(array $participants): ?int
    {
        $orders = array_map(
            fn (FormSubmissionParticipant $p) => $p->routing_order,
            array_filter($participants, fn (FormSubmissionParticipant $p) => $p->blocksAdvancement())
        );

        return $orders === [] ? null : min($orders);
    }

    /**
     * What a single submission of this form costs the plan meter: **one unit
     * for the document, or zero if nothing about it is signed at all.**
     *
     * The unit is the document, not the signature. Routing the same document to
     * three managers costs exactly what routing it to one costs, because that
     * is how every Israeli competitor meters (2SIGN and easy2sign both count
     * "document sends" regardless of signer count) and how
     * `docs/competitive/pricing-proposal-2026-08.md` §4 specifies this ladder:
     * "Primary meter stays signed documents… matches every Israeli rival's
     * mental model, and is what the customer is actually buying."
     *
     * Chain *length* is still a paid axis — it is gated up front by
     * `max_signing_steps` (3/5/10/∞), which is a visible pre-purchase limit
     * rather than a meter the buyer only discovers by hitting it.
     *
     * Because the whole document is reserved by this single unit, a round-trip
     * can never die half-way with managers already legally committed: if the
     * door let it in, the chain can always finish.
     *
     * @param bool $respondentSigned Whether the submitted answers carry the
     *                               respondent's own signature. A form can
     *                               route to signing managers without asking
     *                               the respondent to sign anything; that
     *                               document still costs its one unit, and
     *                               returning zero would let it bypass the
     *                               quota entirely.
     */
    public static function meteredDocumentCount(Form $form, bool $respondentSigned = true, ?array $submissionData = null): int
    {
        // The respondent's own signature already makes this a signed document.
        // Nothing the chain adds can make it cost more than the one unit.
        if ($respondentSigned) {
            return 1;
        }

        // From here the only way this costs anything is a chain that will
        // actually route somebody a signature request.
        if (! $form->signing_flow_enabled) {
            return 0;
        }

        // Must agree with shouldInitiate(). If the workspace has lost the
        // entitlement no chain will start, so charging the door for one would
        // demand headroom for a document that is never produced — and the
        // owner cannot clear the flag themselves, because saving the step list
        // runs through the same gate that is refusing them.
        $workspace = $form->workspace;

        if ($workspace && ! app(PlanPolicy::class)->canUseSigningFlows($workspace)) {
            return 0;
        }

        // Likewise for the owner's start rule. A response it excludes never
        // routes, so reserving its chain would refuse responses the rule was
        // written specifically to let through cheaply — the exact opposite of
        // what an owner adds a condition for.
        if ($submissionData !== null && ! self::make()->startConditionsMet($form, $submissionData)) {
            return 0;
        }

        // One metered step is enough, and ten are no more: a document routed
        // for signature is a document. A chain of nothing but approvals and
        // copies still costs zero, because nobody is asked to sign. An
        // optional step these answers leave blank is skipped at initiation,
        // so it asks nobody to sign either.
        return $form->signingSteps()
            ->where('routing_order', '>=', 1)
            ->get()
            ->contains(fn (FormSigningStep $step) => $step->isMetered()
                && ! ($submissionData !== null && self::skipsFor($step, $submissionData))) ? 1 : 0;
    }

    /**
     * Whether these answers leave an optional step without a signer.
     *
     * Blank means nothing was typed — no answer, an empty string, or only
     * whitespace and invisible direction marks. Anything else, including a
     * mistyped address, is an answer, and the step is not skipped.
     */
    public static function skipsFor(FormSigningStep $step, array $data): bool
    {
        return $step->isOptional() && self::isBlankAnswer($data[$step->assigned_field_id] ?? null);
    }

    public static function isBlankAnswer(mixed $value): bool
    {
        if ($value === null || $value === []) {
            return true;
        }

        return is_string($value) && preg_match('/^[\s\p{Z}\p{Cf}]*$/u', $value) === 1;
    }

    /**
     * Who every step of this form would be sent to, for these answers.
     *
     * The one place routing is decided. {@see initiate()} builds its chain
     * from this, and the bulk-send row check previews from it, so what an
     * owner is shown before sending can never drift from what is sent.
     *
     * @param array<int,array{name?:?string,phone?:?string}> $addressing see {@see initiate()}
     * @return list<array<string,mixed>> see {@see planSteps()}
     */
    public function planRecipients(Form $form, array $data, ?string $recipientEmail = null, array $addressing = []): array
    {
        return self::planSteps(
            $form->signingSteps()->where('routing_order', '>=', 1)->get(),
            $data,
            $recipientEmail,
            $addressing,
        );
    }

    /**
     * Resolve each step to a person, without touching the database.
     *
     * Steps come back ordered by stage, then by id, each with a status:
     * `will_send` (an address resolved), `skipped` (an optional step whose
     * field was left blank) or `error` (`blank_field`, `invalid_email` or
     * `no_recipient` — any one of which refuses the whole flow). A phone that
     * cannot be used is only a warning: email is always held, so the step
     * falls back to it rather than failing.
     *
     * Addressing overrides a step's display name and phone, never its email.
     * When an override carries a `phone` key, that value is the step's whole
     * phone story — null means "no phone", not "use the step's default" — so a
     * signer list can never text somebody else's number.
     *
     * @param iterable<FormSigningStep> $steps
     * @param array<int,array{name?:?string,phone?:?string}> $addressing
     * @return list<array{
     *     step:FormSigningStep, step_id:int, routing_order:int, label:?string,
     *     action:string, mode:string, field_id:?string, is_optional:bool,
     *     email:?string, name:?string, phone:?string, sms_phone:?string,
     *     channel:string, status:string, error_code:?string, reason:?string,
     *     warnings:list<string>, shared_email:?int
     * }>
     */
    public static function planSteps(iterable $steps, array $data, ?string $recipientEmail = null, array $addressing = []): array
    {
        $ordered = collect($steps)
            ->filter(fn (FormSigningStep $step) => (int) $step->routing_order >= 1)
            ->sort(fn (FormSigningStep $a, FormSigningStep $b) => [(int) $a->routing_order, (int) $a->id]
                <=> [(int) $b->routing_order, (int) $b->id])
            ->values();

        $plan = [];
        foreach ($ordered as $step) {
            $override = is_array($addressing[$step->id] ?? null) ? $addressing[$step->id] : [];
            $fromField = $step->assignment_mode === FormSigningStep::ASSIGNMENT_FROM_FIELD;
            $entry = [
                'step' => $step,
                'step_id' => (int) $step->id,
                'routing_order' => (int) $step->routing_order,
                'label' => $step->label,
                'action' => (string) $step->action,
                'mode' => (string) $step->assignment_mode,
                'field_id' => $fromField ? $step->assigned_field_id : null,
                'is_optional' => $step->isOptional(),
                'email' => null,
                'name' => self::overrideName($override) ?? $step->assigned_name,
                'phone' => null,
                'sms_phone' => null,
                'channel' => FormSigningStep::CHANNEL_EMAIL,
                'status' => self::PLAN_WILL_SEND,
                'error_code' => null,
                'reason' => null,
                'warnings' => [],
                'shared_email' => null,
            ];

            $raw = match ($step->assignment_mode) {
                FormSigningStep::ASSIGNMENT_FROM_FIELD => $data[$step->assigned_field_id] ?? null,
                // Addressed to whoever this copy was sent to. The caller knows on
                // a bulk send; on the public path nobody told us, so the only
                // honest reading of "the recipient" is the person who filled the
                // form in — found the same way the rest of the product finds a
                // respondent's address, from their own email answer.
                FormSigningStep::ASSIGNMENT_RECIPIENT => $recipientEmail ?? self::respondentEmailIn($data),
                default => $step->assigned_email,
            };

            if (self::isBlankAnswer($raw)) {
                if ($entry['is_optional']) {
                    $entry['status'] = self::PLAN_SKIPPED;
                    $entry['reason'] = 'optional_field_empty';
                } else {
                    $entry['status'] = self::PLAN_ERROR;
                    $entry['error_code'] = $fromField ? 'blank_field' : 'no_recipient';
                }
                $plan[] = $entry;

                continue;
            }

            $email = is_string($raw) ? strtolower(trim($raw)) : null;
            if ($email === null || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
                $entry['status'] = self::PLAN_ERROR;
                $entry['error_code'] = 'invalid_email';
                $plan[] = $entry;

                continue;
            }
            $entry['email'] = $email;

            [$entry['phone'], $entry['sms_phone'], $warning] = self::planPhone($step, $data, $override);
            if ($warning !== null) {
                $entry['warnings'][] = $warning;
            }
            $entry['channel'] = $entry['phone'] !== null
                ? (string) $step->delivery_channel
                : FormSigningStep::CHANNEL_EMAIL;

            $plan[] = $entry;
        }

        // Several people asked to act from one mailbox. Each still gets their
        // own link, but a code sent to that mailbox cannot tell them apart, so
        // they are flagged here and asked to say who they are when they sign.
        $counts = [];
        foreach ($plan as $entry) {
            if (self::sharesMailbox($entry)) {
                $counts[$entry['email']] = ($counts[$entry['email']] ?? 0) + 1;
            }
        }
        foreach ($plan as $index => $entry) {
            if (self::sharesMailbox($entry) && $counts[$entry['email']] >= 2) {
                $plan[$index]['shared_email'] = $counts[$entry['email']];
            }
        }

        return $plan;
    }

    public const PLAN_WILL_SEND = 'will_send';
    public const PLAN_SKIPPED = 'skipped';
    public const PLAN_ERROR = 'error';

    /** A step whose person cannot be addressed; the entry carries the error code. */
    public const REFUSAL_UNRESOLVABLE = 'unresolvable_recipient';

    /** Nobody is left to send to at all. */
    public const REFUSAL_NOBODY = 'nobody_to_send_to';

    /** Every signer or approver was optional and left blank; only copies remain. */
    public const REFUSAL_EVERY_SIGNER_SKIPPED = 'every_signer_skipped';

    /**
     * Why a plan from {@see planSteps()} would not start a round, or null when
     * it would.
     *
     * {@see initiate()} and the bulk-send row check both ask this one question
     * of the same plan, so a row the check passes is a row that sends, and a
     * row it rejects is one that would have been refused anyway.
     *
     * @param list<array<string,mixed>> $plan
     *
     * @return array{reason:string,entry:?array<string,mixed>}|null
     */
    public static function planRefusal(array $plan): ?array
    {
        foreach ($plan as $entry) {
            if ($entry['status'] === self::PLAN_ERROR) {
                return ['reason' => self::REFUSAL_UNRESOLVABLE, 'entry' => $entry];
            }
        }

        $resolved = array_filter($plan, fn (array $entry) => $entry['status'] === self::PLAN_WILL_SEND);
        if ($resolved === []) {
            return ['reason' => self::REFUSAL_NOBODY, 'entry' => null];
        }

        $skipped = array_filter($plan, fn (array $entry) => $entry['status'] === self::PLAN_SKIPPED);
        $actionable = array_filter($resolved, fn (array $entry) => $entry['action'] !== FormSigningStep::ACTION_CC);
        if ($skipped !== [] && $actionable === []) {
            return ['reason' => self::REFUSAL_EVERY_SIGNER_SKIPPED, 'entry' => null];
        }

        return null;
    }

    private static function sharesMailbox(array $entry): bool
    {
        return $entry['status'] === self::PLAN_WILL_SEND
            && $entry['action'] !== FormSigningStep::ACTION_CC
            && $entry['email'] !== null;
    }

    private static function overrideName(array $override): ?string
    {
        $name = $override['name'] ?? null;
        if (! is_string($name)) {
            return null;
        }
        $name = trim(preg_replace('/\s+/u', ' ', $name) ?? '');

        return $name === '' ? null : mb_substr($name, 0, 120);
    }

    /**
     * The addressing a later revision needs, reduced to what it can use.
     *
     * @param array<int|string,mixed> $addressing
     * @return array<int,array{name?:?string,phone?:?string}>
     */
    private static function storableAddressing(array $addressing): array
    {
        $stored = [];
        foreach ($addressing as $stepId => $override) {
            if (! is_array($override) || ! is_numeric($stepId)) {
                continue;
            }
            $entry = [];
            if (($name = self::overrideName($override)) !== null) {
                $entry['name'] = $name;
            }
            if (array_key_exists('phone', $override)) {
                $entry['phone'] = is_string($override['phone']) || is_numeric($override['phone'])
                    ? mb_substr((string) $override['phone'], 0, 32)
                    : null;
            }
            if ($entry !== []) {
                $stored[(int) $stepId] = $entry;
            }
        }

        return $stored;
    }

    /**
     * Which phone a step messages, which phone could carry a private code, and
     * why a number was not usable.
     *
     * A missing or unusable number is *not* fatal. Email is always held, so an
     * unreachable phone degrades to mail rather than refusing to start a chain
     * — the recipient still gets the document, just not over their preferred
     * pipe.
     *
     * @return array{0:?string,1:?string,2:?string} delivery phone, SMS-capable phone, warning
     */
    private static function planPhone(FormSigningStep $step, array $data, array $override): array
    {
        $hasOverride = array_key_exists('phone', $override);
        if ($hasOverride) {
            $raw = $override['phone'];
        } elseif ($step->usesPhone()) {
            $raw = $step->assigned_phone_field_id
                ? ($data[$step->assigned_phone_field_id] ?? null)
                : $step->assigned_phone;
        } else {
            return [null, null, null];
        }

        $phone = (is_string($raw) || is_numeric($raw)) && ! self::isBlankAnswer((string) $raw)
            ? PhoneNumber::parse((string) $raw)
            : null;
        $smsPhone = $phone?->supportsChannel(FormSigningStep::CHANNEL_SMS) === true ? $phone->e164 : null;

        if (! $step->usesPhone()) {
            return [null, $smsPhone, null];
        }

        if (! is_string($raw) && ! is_numeric($raw) || self::isBlankAnswer((string) $raw)) {
            return [null, null, 'phone_missing_for_sms'];
        }

        // Channel-aware on purpose. A landline is a fine WhatsApp destination
        // but no SMS will ever arrive, and dropping it here means the chain
        // falls back to email instead of reporting a delivery that never was.
        return $phone?->supportsChannel($step->delivery_channel) === true
            ? [$phone->e164, $smsPhone, null]
            : [null, $smsPhone, 'phone_unparseable'];
    }

    /**
     * Pin the form's structure at the moment the flow started.
     *
     * Downstream signers render from the snapshot plus this structure, never
     * from live properties. Without it, an owner editing the form mid-flight
     * would silently change the document later signers see relative to the one
     * earlier signers approved.
     */
    public static function formStructureHash(Form $form): string
    {
        return FormSubmission::computeDocumentHash(['properties' => $form->properties ?? []]);
    }

    /**
     * The respondent's own address, taken from the first answer that is one.
     *
     * Deliberately structural rather than configured: a step in
     * {@see FormSigningStep::ASSIGNMENT_RECIPIENT} mode exists precisely so the
     * owner did not have to nominate a field, and asking them to nominate one
     * after all would defeat it.
     */
    public static function respondentEmailIn(array $data): ?string
    {
        foreach ($data as $value) {
            if (is_string($value) && filter_var(trim($value), FILTER_VALIDATE_EMAIL) !== false) {
                return trim($value);
            }
        }

        return null;
    }

    /**
     * The question wording, pinned in the order the respondent answered it.
     *
     * Stored with the participant rather than read live at display time: a
     * signer is entitled to see the questions as they were worded when they
     * were asked, and an owner renaming a field afterwards must not silently
     * relabel somebody else's signed record.
     *
     * @param array<int,string> $includeFieldIds Definitions needed even for unanswered fields.
     * @return array<int,array{id:string,label:string,type:?string}>
     */
    public static function snapshotFieldLabels(Form $form, array $snapshot, array $includeFieldIds = []): array
    {
        $labels = [];
        $seen = [];

        foreach ((array) ($form->properties ?? []) as $block) {
            $id = $block['id'] ?? null;

            if (! is_string($id) || (! array_key_exists($id, $snapshot) && ! in_array($id, $includeFieldIds, true))) {
                continue;
            }

            $labels[] = [
                'id' => $id,
                'label' => (string) ($block['name'] ?? $id),
                'type' => self::displayType($block),
            ];
            $seen[$id] = true;
        }

        // Anything answered that the form no longer describes still belongs in
        // the record; it is shown under its own key rather than dropped.
        foreach (array_keys($snapshot) as $id) {
            if (! isset($seen[$id])) {
                $labels[] = ['id' => (string) $id, 'label' => (string) $id, 'type' => null];
            }
        }

        return $labels;
    }

    /**
     * How a block's answer has to be *rendered*, which is not always its type.
     *
     * A url block with uploads switched on stores a filename exactly like a
     * files block does, so anything that renders it as a URL prints a storage
     * path at the signer instead of an openable attachment.
     *
     * @param array<string,mixed> $block
     */
    public static function displayType(array $block): ?string
    {
        $type = isset($block['type']) ? (string) $block['type'] : null;

        if ($type === 'url' && ! empty($block['file_upload'])) {
            return 'files';
        }

        return $type;
    }

    /**
     * @param array<string,mixed> $plan the step's {@see planSteps()} entry
     */
    private function createParticipant(
        FormSubmission $submission,
        FormSigningStep $step,
        string $email,
        array $snapshot,
        string $contentHash,
        array $labels = [],
        array $plan = [],
    ): FormSubmissionParticipant {
        $isCopyOnly = $step->action === FormSigningStep::ACTION_CC;

        $meta = [
            'can_request_changes' => (bool) $step->can_request_changes,
            'requires_identity_verification' => (bool) $step->require_identity_verification,
            'requires_form_snapshot' => true,
            'snapshot_fields' => $labels,
        ];

        // Snapshotted with the step's other rules, so editing the step
        // mid-round never changes what an invited signer is asked for.
        $stampMode = $step->stampMode();
        if ($stampMode !== \App\Services\Signature\SignatureStamps::MODE_OFF) {
            $meta['stamp_mode'] = $stampMode;
        }

        // Several people asked to act from one mailbox. A code sent there
        // cannot say which of them opened it, so each is asked to state who
        // they are before deciding, and — where we hold their own mobile
        // number — the code is texted to them instead.
        if (! $isCopyOnly && is_int($plan['shared_email'] ?? null)) {
            $meta['shared_email'] = $plan['shared_email'];
            if ($step->require_identity_verification && is_string($plan['sms_phone'] ?? null)) {
                $meta['otp_phone'] = $plan['sms_phone'];
            }
        }

        return $submission->participants()->create([
            'form_signing_step_id' => $step->id,
            'revision' => $submission->revision ?? 0,
            'routing_order' => $step->routing_order,
            'action' => $step->action,
            // A copy recipient is finished the moment they are created. They
            // are never asked for anything, so leaving them open would both
            // stall the chain at their stage and serve them a page with a
            // Decline button that can kill a document they were only cc'd on.
            'status' => $isCopyOnly
                ? FormSubmissionParticipant::STATUS_COMPLETED
                : FormSubmissionParticipant::STATUS_PENDING,
            'completed_at' => $isCopyOnly ? now() : null,
            'email' => $email,
            'name' => array_key_exists('name', $plan) ? $plan['name'] : $step->assigned_name,
            'label' => $step->label,
            'locale' => $step->assigned_locale,
            // Snapshotted like every other rule the participant carries: the
            // form can be edited mid-chain, and a channel or number changing
            // underneath someone already in flight would redirect a message
            // that is partway to them.
            'delivery_channel' => in_array($step->delivery_channel, FormSigningStep::CHANNELS, true)
                ? $step->delivery_channel
                : FormSigningStep::CHANNEL_EMAIL,
            'phone' => $plan['phone'] ?? null,
            'snapshot' => $snapshot,
            'content_hash' => $contentHash,
            // Snapshotted from the step so the rule cannot change under
            // somebody halfway through deciding, and so the server can enforce
            // what the client was told.
            'meta' => $meta,
        ]);

        // No token is minted here. A link's clock starts when its holder is
        // actually invited — minting the whole chain up front would hand the
        // last signer a link that had been quietly expiring while everyone
        // ahead of them took their time, and the reminder sweep would retire
        // them before they were ever asked.
    }

    /**
     * Mint (or re-mint) a participant's signing link, returning the raw token.
     *
     * The raw token exists only on the in-memory object, so a participant
     * loaded later — for instance the second manager, fetched from the
     * database once the first one signs — has no link to send. They need one
     * minted at the moment they are invited.
     *
     * That timing is also the correct one on its own merits: the expiry clock
     * should start when someone is actually asked to act. Minting the whole
     * chain up front would hand the last signer a link that had been quietly
     * expiring while everyone ahead of them took their time.
     */
    public function issueTokenFor(FormSubmissionParticipant $participant): ?string
    {
        if ($raw = $participant->rawSigningToken()) {
            return $raw;
        }

        // A copy recipient is terminal from birth — the chain never waits for
        // them — but they still need a link, because being sent the document
        // is the entire content of their step. What actually disqualifies
        // someone is having answered, or having been declined, expired or
        // superseded out of the chain.
        if ($participant->decision !== null || in_array($participant->status, [
            FormSubmissionParticipant::STATUS_DECLINED,
            FormSubmissionParticipant::STATUS_EXPIRED,
            FormSubmissionParticipant::STATUS_BOUNCED,
            FormSubmissionParticipant::STATUS_SUPERSEDED,
        ], true)) {
            return null;
        }

        $ttlHours = $participant->step?->expires_after_hours;

        $minted = $this->tokenSigner->mint(
            participantId: (int) $participant->id,
            submissionId: (int) $participant->form_submission_id,
            revision: (int) $participant->revision,
            ttlSeconds: $ttlHours ? $ttlHours * 3600 : null,
            // The application's clock, not the process clock, so the token's
            // expiry and the column that mirrors it can never disagree.
            now: now()->timestamp,
        );

        if (!$participant->forceFill([
            'access_token_hash' => $minted['hash'],
            'token_expires_at' => now()->setTimestamp($minted['expires_at']),
        ])->save()) {
            throw new \RuntimeException('Signing token save was cancelled.');
        }

        $participant->setRawSigningToken($minted['token']);

        return $minted['token'];
    }

    /**
     * Move the flow on if — and only if — every participant at the current
     * order has finished positively.
     *
     * The row lock is load-bearing. Two approvers in the same parallel group
     * clicking at the same instant would otherwise each observe "I am the
     * last one", and both would advance, skipping a step entirely. Nobody
     * notices until an unsigned contract is treated as executed.
     *
     * @return array{advanced:bool,completed:bool,due:array<int,FormSubmissionParticipant>}
     */
    public function advance(int $submissionId): array
    {
        return DB::transaction(function () use ($submissionId) {
            $submission = SubmissionTargetLock::forId($submissionId);

            $idle = ['advanced' => false, 'completed' => false, 'due' => []];

            // Cancelled or expired while this request was in flight.
            if (! $submission || $submission->routing_status !== FormSubmission::ROUTING_IN_PROGRESS) {
                return $idle;
            }

            $current = $submission->participants()
                ->where('revision', $submission->revision)
                ->where('routing_order', $submission->current_routing_order)
                ->get();

            if ($current->isEmpty()) {
                return $idle;
            }

            foreach ($current as $participant) {
                if ($participant->blocksAdvancement()) {
                    return $idle;
                }
            }

            // Walk forward past any stage nobody has to act on. A stage made
            // only of copy recipients has no button to press, so stopping
            // there would strand the chain permanently — and because advance()
            // is only ever called by a participant's decision, nothing would
            // come along later to unstick it.
            $due = [];
            $nextOrder = $submission->current_routing_order;

            while (true) {
                $nextOrder = $submission->participants()
                    ->where('revision', $submission->revision)
                    ->where('routing_order', '>', $nextOrder)
                    ->min('routing_order');

                if ($nextOrder === null) {
                    $submission->forceFill([
                        'routing_status' => FormSubmission::ROUTING_COMPLETED,
                        'routing_completed_at' => now(),
                        'current_routing_order' => null,
                    ])->save();

                    Log::info('signing.flow.completed', ['submission_id' => $submission->id]);

                    return ['advanced' => true, 'completed' => true, 'due' => $due];
                }

                $group = $submission->participants()
                    ->where('revision', $submission->revision)
                    ->where('routing_order', (int) $nextOrder)
                    ->get();

                // Copy recipients still get their copy; the chain just does not
                // wait for them.
                $due = array_merge($due, $group->all());

                if ($group->contains(fn (FormSubmissionParticipant $p) => $p->blocksAdvancement())) {
                    break;
                }
            }

            $submission->forceFill(['current_routing_order' => (int) $nextOrder])->save();

            Log::info('signing.flow.advanced', [
                'submission_id' => $submission->id,
                'routing_order' => (int) $nextOrder,
            ]);

            return [
                'advanced' => true,
                'completed' => false,
                'due' => $due,
            ];
        });
    }

    /**
     * Stop a flow and kill every outstanding link immediately.
     *
     * Nulling the token hashes is what makes this take effect now rather than
     * whenever the tokens would have lapsed. Someone mid-way through signing a
     * cancelled document must be stopped, not merely discouraged.
     */
    public function cancel(FormSubmission $submission, string $reason = FormSubmission::ROUTING_CANCELLED): bool
    {
        if (!in_array($reason, [FormSubmission::ROUTING_CANCELLED, FormSubmission::ROUTING_DECLINED, FormSubmission::ROUTING_EXPIRED], true)) {
            throw new \InvalidArgumentException('Unknown signing cancellation state.');
        }
        return DB::transaction(function () use ($submission, $reason) {
            $locked = SubmissionTargetLock::forId($submission->id);
            if (! $locked || ! $this->cancelLocked($locked, $submission, $reason)) {
                return false;
            }

            Log::info('signing.flow.cancelled', [
                'submission_id' => $locked->id,
                'reason' => $reason,
            ]);

            return true;
        });
    }

    /** DB-only owner mutation; the application boundary owns quota comparison and post-release diagnostics. */
    public function cancelOwnerUnderQuota(
        User $actor,
        Form $form,
        FormSubmission $submission,
        NativeEntitlementScope $scope,
    ): bool {
        $active = app(NativeEntitlementRoots::class)->active(new EntitlementReadSet(
            EntitlementProfile::SubmissionQuota,
            [$form->workspace_id],
            [$form->id => $form->workspace_id],
        ));
        if ($active !== $scope) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $scope->assertQuotaWorkspaces($form->workspace_id, []);
        $currentActor = app(UserAuthorizationLock::class)->acquire($actor->id);
        $actor->setRawAttributes($currentActor->getAttributes(), true);
        $actor->setRelations($currentActor->getRelations());
        $lockedForm = Form::whereKey($form->id)->where('workspace_id', $form->workspace_id)->firstOrFail();
        $lockedForm->setRelation('workspace', $scope->workspace($form->workspace_id));
        Gate::forUser($actor)->authorize('update', $lockedForm);
        FormRevision::check($lockedForm, $form->definition_revision);
        $locked = $lockedForm->submissions()->whereKey($submission->id)->lockForUpdate()->firstOrFail();
        $locked->setRelation('form', $lockedForm);
        Gate::forUser($actor)->authorize('update', $locked);
        SubmissionRevision::check($locked, $submission->submission_revision);

        return DB::transaction(fn () => $this->cancelLocked($locked, $submission, FormSubmission::ROUTING_CANCELLED));
    }

    private function cancelLocked(FormSubmission $locked, FormSubmission $submission, string $reason): bool
    {
        // Paused chains must remain cancellable after somebody asks for corrections.
        if ($locked->revision !== $submission->revision || ! in_array($locked->routing_status, [
            FormSubmission::ROUTING_IN_PROGRESS,
            FormSubmission::ROUTING_CHANGES_REQUESTED,
        ], true)) {
            return false;
        }
        $locked->participants()
            ->where('revision', $locked->revision)
            ->whereNotNull('access_token_hash')
            ->update(['access_token_hash' => null]);

        // Release only signatures that were reserved but never collected, including corrections.
        $locked->participants()
            ->where('revision', $locked->revision)
            ->where(fn ($query) => $query
                ->whereNull('decision')
                ->orWhere('decision', FormSubmissionParticipant::DECISION_CHANGES_REQUESTED))
            ->whereNotIn('status', FormSubmissionParticipant::QUOTA_RELEASING_STATUSES)
            ->where('action', '!=', FormSigningStep::ACTION_CC)
            ->update([
                'status' => FormSubmissionParticipant::STATUS_EXPIRED,
                'token_expires_at' => null,
            ]);
        $locked->forceFill([
            'routing_status' => $reason,
            'current_routing_order' => null,
            'routing_completed_at' => now(),
        ])->save();

        return true;
    }

    /**
     * Pause the chain because someone wants the document corrected.
     *
     * Different from cancelling in the one way that matters: the chain is not
     * dead, it is waiting on the owner. Every outstanding link is still
     * revoked, because the document those people were shown is about to
     * change and a link to superseded text is worse than no link at all — it
     * collects a real signature on the wrong version.
     */
    public function requestChanges(FormSubmission $submission, FormSubmissionParticipant $requestedBy): bool
    {
        return DB::transaction(function () use ($submission, $requestedBy) {
            $locked = SubmissionTargetLock::forId($submission->id);

            if (! $locked || $locked->routing_status !== FormSubmission::ROUTING_IN_PROGRESS
                || $locked->revision !== $submission->revision
                || $requestedBy->form_submission_id !== $locked->id
                || $requestedBy->revision !== $locked->revision) {
                return false;
            }

            $locked->participants()
                ->where('revision', $locked->revision)
                ->whereNotNull('access_token_hash')
                ->where('id', '!=', $requestedBy->id)
                ->update(['access_token_hash' => null]);

            $locked->forceFill([
                'routing_status' => FormSubmission::ROUTING_CHANGES_REQUESTED,
                'current_routing_order' => null,
            ])->save();

            Log::info('signing.flow.changes_requested', [
                'submission_id' => $locked->id,
                'requested_by' => $requestedBy->id,
                'revision' => $locked->revision,
            ]);

            return true;
        });
    }

    /**
     * Re-derive which undecided people share a mailbox, after an address changed.
     *
     * Counted across everyone still in this revision's chain who is asked to
     * act — a copy recipient decides nothing, so sharing their address with a
     * signer proves nothing about either of them.
     */
    public function refreshSharedEmailFlags(FormSubmission $submission): void
    {
        $participants = $submission->participants()
            ->where('revision', $submission->revision ?? 0)
            ->where('status', '!=', FormSubmissionParticipant::STATUS_SUPERSEDED)
            ->where('action', '!=', FormSigningStep::ACTION_CC)
            ->get();

        $normalise = fn (FormSubmissionParticipant $p) => strtolower(trim((string) $p->email));
        $counts = $participants->countBy($normalise);

        foreach ($participants as $participant) {
            if ($participant->decision !== null) {
                continue;
            }

            $meta = $participant->meta ?? [];
            $next = $meta;
            $count = (int) ($counts[$normalise($participant)] ?? 0);
            if ($count >= 2) {
                $next['shared_email'] = $count;
            } else {
                unset($next['shared_email'], $next['otp_phone'], $next['otp_channel_fallback']);
            }

            if ($next !== $meta) {
                $participant->forceFill(['meta' => $next])->save();
            }
        }
    }

    /**
     * Send a corrected document back around the chain.
     *
     * A new revision rather than a reset. Everyone who already acted did so on
     * text that no longer exists, so their decisions cannot carry over — but
     * they must not be erased either, because the fact that a manager approved
     * an earlier version is part of the document's history. The old rows are
     * marked superseded and a fresh set is created at the new revision.
     *
     * @return array<int,FormSubmissionParticipant> participants now due
     */
    public function resumeAfterChanges(FormSubmission $submission): array
    {
        return DB::transaction(function () use ($submission) {
            $locked = SubmissionTargetLock::forId($submission->id);

            if (! $locked || $locked->revision !== $submission->revision
                || $locked->routing_status !== FormSubmission::ROUTING_CHANGES_REQUESTED) {
                return [];
            }

            $form = $locked->form;

            if (! $form) {
                return [];
            }

            // An uncapped send-back loop is an email amplification vector: two
            // parties bouncing a document at each other generate a fresh round
            // of invitations every cycle, all from our domain.
            if ($locked->revision >= (int) config('signing.max_revision_cycles', 3)) {
                Log::warning('signing.flow.revision_cap_reached', [
                    'submission_id' => $locked->id,
                    'revision' => $locked->revision,
                ]);

                return [];
            }

            $locked->participants()
                ->where('revision', $locked->revision)
                ->update([
                    'status' => FormSubmissionParticipant::STATUS_SUPERSEDED,
                    'access_token_hash' => null,
                ]);

            $locked->forceFill([
                'revision' => $locked->revision + 1,
                'routing_status' => null,
                'current_routing_order' => null,
                'routing_started_at' => null,
                'routing_completed_at' => null,
            ])->save();

            $due = $this->initiate($locked->fresh(), $form);

            if ($due === []) {
                // initiate() returns empty rather than throwing when a step has
                // no resolvable recipient. Committing here would leave the
                // document with no routing status and every participant marked
                // superseded — which reads everywhere as an ordinary unrouted
                // submission, silently erasing the record of who approved the
                // previous revision.
                throw new SigningFlowNotResumableException();
            }

            return $due;
        });
    }
}
