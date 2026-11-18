<?php

namespace App\Service\AI\Usage;

use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\Form;
use App\Service\AI\AiCompletionAcceptance;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Plans\PlanPolicy;
use Throwable;

/**
 * Who and what a stretch of AI calls is for: the operation, the completion,
 * the account and workspace, and the plan the account was on.
 *
 * Resolved once, when a job starts, and carried by {@see AiUsageMeter} to every
 * call the job makes - a document read in ten parallel parts is ten calls and
 * one attribution. Never throws: an attribution that cannot be resolved in
 * full still records the call, with the parts it could not find left empty.
 */
final class AiUsageAttribution
{
    /**
     * A document read as part of an archive import. Counted apart from a
     * single document read: an import is hundreds of reads at once, and a
     * different cost question.
     */
    public const OPERATION_DOCUMENT_IMPORT = 'form_document_import';

    public const OPERATION_PROVIDER_PROBE = 'provider_probe';
    public const OPERATION_SPAM_CHECK_FORM = 'spam_check_form';
    public const OPERATION_SPAM_CHECK_EMAIL = 'spam_check_email';
    public const OPERATION_TEMPLATE_METADATA = 'template_metadata';
    public const OPERATION_STUDIO = 'studio';

    /**
     * The proposal review's calls. Each is named by its stage under this one
     * operation - `proposal_review.read`, `proposal_review.reason` and so on -
     * so the report gives the review's cost as a whole and step by step.
     */
    public const OPERATION_PROPOSAL_REVIEW = 'proposal_review';

    /**
     * Employee onboarding's smart filing and contract reading, named by step
     * (`employee_onboarding.file_page`, `employee_onboarding.contract`).
     */
    public const OPERATION_EMPLOYEE_ONBOARDING = 'employee_onboarding';

    public const OPERATION_UNATTRIBUTED = 'unattributed';

    /** The plan a guest conversion is recorded under: none, paid from the guest budget. */
    public const PLAN_TIER_GUEST = 'guest';

    /**
     * Pages, slices and stretches of text sent to the model by this stretch of
     * calls. Set once the reading plan is known, so the first rows of a job may
     * not carry it; the report reads it per completion.
     */
    public ?int $documentUnits = null;

    /**
     * @param  int|null  $enterpriseContractId  the contract whose pool the work draws on. The cost
     *                                          report finds a contract's rows by its workspaces.
     * @param  string|null  $ledgerKey  the contract charge this work rides on; a document read
     *                                  tops it up once its pages are counted
     */
    public function __construct(
        public readonly string $operation,
        public readonly ?int $completionId = null,
        public readonly ?int $userId = null,
        public readonly ?int $workspaceId = null,
        public readonly ?string $planTier = null,
        public readonly bool $isGuest = false,
        public readonly ?int $enterpriseContractId = null,
        public readonly ?string $ledgerKey = null,
    ) {
    }

    public static function forCompletion(AiFormCompletion $completion): self
    {
        $context = is_array($completion->context) ? $completion->context : [];
        $operation = (string) $completion->type;

        if ($operation === AiFormCompletion::TYPE_FORM_DOCUMENT && is_array($context['import'] ?? null)) {
            $operation = self::OPERATION_DOCUMENT_IMPORT;
        }

        // A guest has no account, workspace or contract: the guest budget pays.
        if ((bool) $completion->guest) {
            return new self(
                operation: $operation,
                completionId: $completion->id,
                planTier: self::PLAN_TIER_GUEST,
                isGuest: true,
            );
        }

        $charge = self::contractCharge($completion);
        $workspaceId = self::workspaceId($completion, $context) ?? $charge?->workspace_id;

        return new self(
            operation: $operation,
            completionId: $completion->id,
            userId: $completion->user_id,
            workspaceId: $workspaceId,
            planTier: self::planTier($completion),
            enterpriseContractId: $charge?->enterprise_contract_id ?? self::contractId($workspaceId),
            ledgerKey: $charge?->idempotency_key,
        );
    }

    /**
     * Studio's model calls, which no completion owns: a chat turn, a change
     * request's plan, a template description, a generated form.
     */
    public static function forStudio(?int $userId, ?int $workspaceId, ?string $ledgerKey = null): self
    {
        $planTier = null;

        try {
            $workspace = $workspaceId === null ? null : \App\Models\Workspace::query()->find($workspaceId);
            $planTier = $workspace === null ? null : PlanPolicy::tierForWorkspace($workspace);
        } catch (Throwable) {
            // Recorded without the tier.
        }

        return new self(
            operation: self::OPERATION_STUDIO,
            userId: $userId,
            workspaceId: $workspaceId,
            planTier: $planTier,
            enterpriseContractId: self::contractId($workspaceId),
            ledgerKey: $ledgerKey,
        );
    }

    private static function contractCharge(AiFormCompletion $completion): ?EnterpriseUsageLedgerEntry
    {
        try {
            return EnterpriseUsageLedgerEntry::query()
                ->where('idempotency_key', AiCompletionAcceptance::ledgerKey($completion->id))
                ->first();
        } catch (Throwable) {
            return null;
        }
    }

    private static function contractId(?int $workspaceId): ?int
    {
        if ($workspaceId === null) {
            return null;
        }

        try {
            return app(EnterpriseContracts::class)->contractForWorkspace($workspaceId)?->id;
        } catch (Throwable) {
            return null;
        }
    }

    /**
     * The operation a call belongs to when no job claimed it, read from what
     * made it: the prompt class, or the name a caller gave its completer.
     */
    public static function operationForPurpose(?string $purpose): string
    {
        if ($purpose === null || $purpose === '') {
            return self::OPERATION_UNATTRIBUTED;
        }

        return match (true) {
            $purpose === self::OPERATION_PROVIDER_PROBE => self::OPERATION_PROVIDER_PROBE,
            $purpose === self::OPERATION_STUDIO,
            str_starts_with($purpose, 'App\\Service\\AI\\Prompts\\Studio\\') => self::OPERATION_STUDIO,
            $purpose === self::OPERATION_PROPOSAL_REVIEW,
            str_starts_with($purpose, self::OPERATION_PROPOSAL_REVIEW . '.') => self::OPERATION_PROPOSAL_REVIEW,
            str_ends_with($purpose, '\\CheckSpamFormPrompt') => self::OPERATION_SPAM_CHECK_FORM,
            str_ends_with($purpose, '\\CheckSpamEmailIntegrationPrompt') => self::OPERATION_SPAM_CHECK_EMAIL,
            str_ends_with($purpose, '\\GenerateTemplateMetadataPrompt') => self::OPERATION_TEMPLATE_METADATA,
            default => self::OPERATION_UNATTRIBUTED,
        };
    }

    /** The step a call was: the prompt's class name, or the caller's own label. */
    public static function stepFor(?string $purpose): ?string
    {
        if ($purpose === null || $purpose === '') {
            return null;
        }

        $step = str_contains($purpose, '\\') ? substr($purpose, (int) strrpos($purpose, '\\') + 1) : $purpose;

        return mb_substr($step, 0, 96);
    }

    private static function workspaceId(AiFormCompletion $completion, array $context): ?int
    {
        try {
            if ($completion->form_id !== null) {
                $workspaceId = Form::query()->whereKey($completion->form_id)->value('workspace_id');

                if ($workspaceId !== null) {
                    return (int) $workspaceId;
                }
            }
        } catch (Throwable) {
            // Fall through to what the request itself said.
        }

        foreach ([$context['workspace_id'] ?? null, $context['import']['workspace_id'] ?? null] as $candidate) {
            if (is_int($candidate) || (is_string($candidate) && ctype_digit($candidate))) {
                return (int) $candidate;
            }
        }

        return null;
    }

    /**
     * The tier the account was on when the work ran. AI is metered per
     * account, so this is the account's tier rather than a workspace's.
     */
    private static function planTier(AiFormCompletion $completion): ?string
    {
        if ($completion->user_id === null) {
            return null;
        }

        try {
            $user = $completion->user;

            return $user !== null ? PlanPolicy::tierForUser($user) : null;
        } catch (Throwable) {
            return null;
        }
    }
}
