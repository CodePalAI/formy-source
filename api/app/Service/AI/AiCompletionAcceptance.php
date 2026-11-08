<?php

namespace App\Service\AI;

use App\Exceptions\AiUnavailableException;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\Plans\PlanPolicy;
use Illuminate\Contracts\Bus\Dispatcher;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/**
 * Atomically accepts one metered AI request and hands it to the queue.
 */
final class AiCompletionAcceptance
{
    /**
     * How long an editor chat on a blank form stays one conversation for its
     * weight: a follow-up within it costs 1, a turn after it starts anew.
     */
    public const CHAT_CONVERSATION_HOURS = 24;

    private EnterpriseAiQuota $enterpriseAi;

    public function __construct(
        private Dispatcher $dispatcher,
        ?EnterpriseAiQuota $enterpriseAi = null,
    ) {
        $this->enterpriseAi = $enterpriseAi ?? app(EnterpriseAiQuota::class);
    }

    /**
     * The ledger key a completion's contract charge is filed under.
     */
    public static function ledgerKey(int|string $completionId): string
    {
        return 'ai_completion:' . $completionId;
    }

    /**
     * @param  array<string, mixed>  $attributes
     * @param  Workspace|null  $workspace  the workspace the request works in, when the
     *                                     caller resolved it; otherwise read from the attributes
     */
    public function accept(User $user, array $attributes, ?Workspace $workspace = null): AiFormCompletion
    {
        // Known to be failing every request: say so now, before the charge,
        // the queue and the wait, instead of after them.
        if (AiFailure::providerUnavailable()) {
            throw new AiUnavailableException();
        }

        $chargedAt = now()->toImmutable();
        $workspace ??= AiWorkspaceContext::fromAttributes($user, $attributes);

        try {
            $completion = $this->persist($user, $attributes, $workspace);
        } catch (UniqueConstraintViolationException) {
            // Two requests naming the same document read reached the unique
            // index together. The read pays for one generation, so the loser
            // is charged like any other rather than refused: the author asked
            // for the work twice and is getting it twice.
            unset($attributes['source_completion_id']);

            $completion = $this->persist($user, $attributes, $workspace);
        }

        try {
            $this->dispatcher->dispatch($completion->generationJob());
        } catch (\Throwable $exception) {
            DB::transaction(function () use ($completion, $user, $chargedAt): void {
                // Read before the update below, which clears the very column
                // `wasCharged()` reads and would otherwise flip the answer
                // between the two uses.
                $wasCharged = $completion->wasCharged();

                // Keep the row as a terminal audit record. A queue transport can
                // accept a job and still lose the acknowledgement; deleting the
                // row here would make that ambiguous job fail on deserialization.
                $completion->update([
                    'status' => AiFormCompletion::STATUS_FAILED,
                    'error' => trans('messages.ai_form.failed'),
                    // Releasing the claim when there is nothing to refund keeps
                    // the read spendable, so the author's retry still rides on
                    // it. Same reasoning as `RefundsFailedAiGeneration`.
                    ...($wasCharged ? [] : ['source_completion_id' => null]),
                ]);

                if ($wasCharged) {
                    self::refundCharge($completion, $user, $chargedAt, AiFormCompletion::REFUND_REASON_FAILURE);
                }
            });

            throw $exception;
        }

        return $completion;
    }

    /**
     * Claim the allowance and persist the completion together.
     *
     * A generation carrying a `source_completion_id` is not charged: it is the
     * second half of an import whose first half - reading the document - was
     * already metered. It is still feature-gated, because riding on a paid read
     * is not the same as being entitled to AI at all.
     *
     * @param  array<string, mixed>  $attributes
     */
    private function persist(User $user, array $attributes, ?Workspace $workspace): AiFormCompletion
    {
        return DB::transaction(function () use ($user, $attributes, $workspace): AiFormCompletion {
            $contract = $this->enterpriseAi->contractFor($workspace);

            if ($contract !== null) {
                // The organisation's pooled quota, not the member's own
                // allowance. Charged after the insert because the key is the
                // completion's id; a refusal rolls the insert back with it.
                PlanPolicy::assertCanUseAiGeneration($user, $workspace);
                $completion = AiFormCompletion::create($attributes);

                if ($completion->wasCharged()) {
                    [$operation, $units] = $this->contractOperation($contract, $completion, $workspace, $user);
                    $this->enterpriseAi->chargeContract(
                        $contract,
                        $workspace,
                        $user,
                        $operation,
                        $units,
                        self::ledgerKey($completion->id),
                        ['source_type' => 'ai_completion', 'source_id' => $completion->id],
                    );
                }

                return $completion;
            }

            // Claim first inside the same transaction as persistence. This keeps
            // concurrent requests bounded without charging for an insert that
            // later rolls back.
            if (($attributes['source_completion_id'] ?? null) !== null) {
                PlanPolicy::assertCanUseAiGeneration($user);
            } else {
                PlanPolicy::assertCanGenerateAi($user);
            }

            return AiFormCompletion::create($attributes);
        });
    }

    /**
     * What an editor AI request costs under an enterprise contract.
     *
     * A form generated from a description is a new form (3); with documents
     * attached it is a document conversion (5, topped up per page once the
     * pages are counted). The first message of a chat that starts from an
     * empty form is a new form too; every other chat message, field
     * generation or formula is 1. Reading a document is a conversion.
     *
     * @return array{0: string, 1: int}
     */
    private function contractOperation(
        \App\Models\Enterprise\EnterpriseContract $contract,
        AiFormCompletion $completion,
        ?Workspace $workspace,
        User $user,
    ): array {
        $context = is_array($completion->context) ? $completion->context : [];

        $operation = match ($completion->type) {
            AiFormCompletion::TYPE_FORM => ! empty($context['attachments'])
                ? EnterpriseAiQuota::OP_DOCUMENT
                : EnterpriseAiQuota::OP_FORM_GENERATE,
            AiFormCompletion::TYPE_FORM_DOCUMENT => EnterpriseAiQuota::OP_DOCUMENT,
            AiFormCompletion::TYPE_FIELDS => EnterpriseAiQuota::OP_FORM_FIELDS,
            AiFormCompletion::TYPE_FORMULA => EnterpriseAiQuota::OP_FORM_FORMULA,
            AiFormCompletion::TYPE_FORM_CHAT => $this->startsNewForm($contract, $completion, $context, $workspace, $user)
                ? EnterpriseAiQuota::OP_FORM_CHAT_FIRST
                : EnterpriseAiQuota::OP_FORM_CHAT,
            default => EnterpriseAiQuota::OP_FORM_CHAT,
        };

        $units = $operation === EnterpriseAiQuota::OP_DOCUMENT
            ? $contract->weight('document_base')
            : $contract->weight($operation);

        return [$operation, $units];
    }

    /**
     * A chat turn that builds a form from nothing: no saved form, no questions
     * on the canvas yet, and no conversation going.
     *
     * The earlier turns arrive from the client as the request's history, so
     * they are believed only when the server charged a turn they could be: a
     * chat turn on a form that was not saved either, by the same author in
     * the same workspace, charged and not given back, within the last
     * `CHAT_CONVERSATION_HOURS`. A chat about a saved form is a different
     * conversation. A history with nothing behind it starts a new form. That
     * covers a first turn that was refunded because it failed or changed
     * nothing, and a request that only claims earlier turns.
     *
     * @param  array<string, mixed>  $context
     */
    private function startsNewForm(
        \App\Models\Enterprise\EnterpriseContract $contract,
        AiFormCompletion $completion,
        array $context,
        ?Workspace $workspace,
        User $user,
    ): bool {
        if ($completion->form_id !== null) {
            return false;
        }

        $form = is_array($context['form'] ?? null) ? $context['form'] : [];
        if (! empty($form['properties'])) {
            return false;
        }

        if (empty($context['history'])) {
            return true;
        }

        $turns = $this->enterpriseAi->chatTurnsSince(
            $contract,
            $workspace,
            $user,
            now()->subHours(self::CHAT_CONVERSATION_HOURS),
        );

        return $turns === [] || ! AiFormCompletion::query()
            ->whereKey($turns)
            ->whereNull('form_id')
            ->exists();
    }

    /**
     * Give back what a completion was charged: the contract's pooled quota when
     * that is where the charge went, the author's monthly allowance otherwise.
     */
    public static function refundCharge(AiFormCompletion $completion, ?User $user, ?\DateTimeInterface $chargedAt, string $reason): void
    {
        $quota = app(EnterpriseAiQuota::class);
        $key = self::ledgerKey($completion->id);

        if ($quota->charged($key)) {
            $quota->refund($key, $reason);

            return;
        }

        PlanPolicy::refundAiGeneration($user, $chargedAt);
    }
}
