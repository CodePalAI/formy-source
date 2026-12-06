<?php

namespace App\Mail;

use App\Models\User;
use App\Service\Plans\PlanPolicy;
use App\Service\Storage\StorageSize;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

/**
 * "This workspace's storage is nearly full", or "it is full".
 *
 * The storage counterpart of {@see SignatureQuotaWarningMail}: it states the
 * numbers rather than only a percentage, says what respondents meet once it
 * is full and on which live forms, and names the plan that has room with a
 * button straight to it (checkout, a plan change for a paying subscriber,
 * or a conversation for Unlimited).
 */
class StorageQuotaWarningMail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public function __construct(
        public User $owner,
        public string $workspaceName,
        public int $usedBytes,
        public int $limitBytes,
        public int $threshold,
        public string $manageUrl,
        // The plan the button leads to. Null when no plan would add room, and
        // the button falls back to the price list.
        public ?string $targetTier = null,
        // checkout, change, contact or pricing (SignedAllowance::upgradeLink()).
        public string $linkKind = 'pricing',
        // The no-card trial, when it would add room: see
        // PlanTrialService::reofferForStorage().
        public ?array $trialOffer = null,
        // The target plan's storage, for the offer line.
        public ?int $targetStorageBytes = null,
        // Up to five of the workspace's live forms that store files or
        // signatures, Markdown already escaped, and how many more there are.
        public array $liveForms = [],
        public int $moreLiveForms = 0,
    ) {
    }

    public function exhausted(): bool
    {
        return $this->usedBytes >= $this->limitBytes;
    }

    public function build()
    {
        $exhausted = $this->exhausted();

        return $this
            ->markdown('mail.billing.storage-quota-warning', [
                'name' => $this->owner->name,
                // A co-admin names the workspace: escaped in the Markdown body
                // so it cannot put a link in the owner's email, under its own
                // key since the public property would replace it. The plain
                // text preheader takes $workspaceName as it is.
                'escapedWorkspaceName' => SalesDigestMail::md($this->workspaceName),
                'used' => StorageSize::label($this->usedBytes),
                'limit' => StorageSize::label($this->limitBytes),
                'remaining' => StorageSize::label(max(0, $this->limitBytes - $this->usedBytes)),
                'exhausted' => $exhausted,
                'manageUrl' => $this->manageUrl,
                'planLabel' => $this->targetTier !== null ? PlanPolicy::tierLabel($this->targetTier) : null,
                'planStorage' => $this->targetStorageBytes !== null ? StorageSize::label($this->targetStorageBytes) : null,
                'contactSales' => $this->linkKind === 'contact',
                'formTitles' => $this->liveForms,
                'moreForms' => $this->moreLiveForms,
                'trial' => $this->trialOffer !== null ? [
                    'plan' => PlanPolicy::tierLabel($this->trialOffer['tier']),
                    'days' => $this->trialOffer['days'],
                    'storage' => $this->trialOffer['storage_bytes'] !== null
                        ? StorageSize::label((int) $this->trialOffer['storage_bytes'])
                        : null,
                    'url' => $this->trialOffer['url'],
                ] : null,
            ])
            ->subject(trans(
                $exhausted
                    ? 'messages.mail.subject.storage_quota_exhausted'
                    : 'messages.mail.subject.storage_quota_warning',
                ['workspace' => $this->workspaceName],
            ));
    }
}
