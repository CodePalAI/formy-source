<?php

namespace App\Mail;

use App\Models\User;
use App\Service\Plans\PlanPolicy;
use App\Service\Storage\StorageSize;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

/**
 * "Someone just tried to send your form with a file or a signature, and the
 * workspace had no room to store it."
 *
 * The respondent is refused in neutral words and nobody else used to hear
 * about it. The publisher variant goes to the form's creator when they are
 * not the account owner: the same news, no billing button, and a request to
 * tell the account owner, whose plan is the only one that adds room.
 */
class StorageBlockedMail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public const AUDIENCE_OWNER = 'owner';

    public const AUDIENCE_PUBLISHER = 'publisher';

    public function __construct(
        // The recipient: the quota owner, or the form's creator for the
        // publisher variant.
        public User $owner,
        public string $formTitle,
        public string $workspaceName,
        public int $usedBytes,
        public int $limitBytes,
        public ?string $targetTier,
        // The target plan's storage; null when it has no limit or is unknown.
        public ?int $targetStorageBytes,
        // The upgrade, plan change or contact link for the owner; the form's
        // page for the publisher.
        public string $upgradeUrl,
        // The signature-form trial, when it would take the files: see
        // PlanTrialService::reofferForStorage().
        public ?array $trialOffer = null,
        // checkout, change, contact or pricing (SignedAllowance::upgradeLink()).
        public string $linkKind = 'pricing',
        public string $audience = self::AUDIENCE_OWNER,
    ) {
    }

    /**
     * Resolved under the mail's own locale, not the respondent's request.
     */
    public function planLabel(): ?string
    {
        return $this->targetTier !== null ? PlanPolicy::tierLabel($this->targetTier) : null;
    }

    public function build()
    {
        return $this
            ->markdown('mail.billing.storage-blocked', [
                'name' => $this->owner->name,
                // Any member names a form and a co-admin names the workspace:
                // escaped, so neither can put a link in the owner's email. Under
                // their own keys, since a public property of the same name
                // would replace them in the view.
                'escapedFormTitle' => SalesDigestMail::md($this->formTitle),
                'escapedWorkspaceName' => SalesDigestMail::md($this->workspaceName),
                'used' => StorageSize::label($this->usedBytes),
                'limit' => StorageSize::label($this->limitBytes),
                'planLabel' => $this->planLabel(),
                'planStorage' => $this->targetStorageBytes !== null ? StorageSize::label($this->targetStorageBytes) : null,
                'upgradeUrl' => $this->upgradeUrl,
                'contactSales' => $this->linkKind === 'contact',
                'publisher' => $this->audience === self::AUDIENCE_PUBLISHER,
                'trial' => $this->trialOffer !== null ? [
                    'plan' => PlanPolicy::tierLabel($this->trialOffer['tier']),
                    'days' => $this->trialOffer['days'],
                    'storage' => $this->trialOffer['storage_bytes'] !== null
                        ? StorageSize::label((int) $this->trialOffer['storage_bytes'])
                        : null,
                    'url' => $this->trialOffer['url'],
                ] : null,
            ])
            ->subject(trans('messages.mail.subject.storage_blocked', ['form' => $this->formTitle]));
    }
}
