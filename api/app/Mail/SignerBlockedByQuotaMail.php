<?php

namespace App\Mail;

use App\Models\User;
use App\Service\Plans\PlanPolicy;
use Carbon\CarbonInterface;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

/**
 * "Someone just tried to sign your form and could not."
 *
 * The respondent is refused with a neutral "unavailable" page and the owner
 * used to hear nothing until the next morning's quota digest, once a month.
 * That refusal is the one moment an account is provably losing documents to
 * the plan, so the owner is told while it still matters.
 *
 * The publisher variant goes to the form's creator when they are not the
 * account owner: the same news, no billing button, and a request to tell the
 * account owner, who is the only one whose upgrade raises the allowance.
 */
class SignerBlockedByQuotaMail extends OpenFormMail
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
        public int $allowance,
        public string $window,
        public ?string $targetTier,
        public ?int $planAllowance,
        // The upgrade, plan change or contact link for the owner; the form's
        // share page for the publisher.
        public string $upgradeUrl,
        // The signature-form trial, when the owner can still start it: see
        // PlanTrialService::reofferFor().
        public ?array $trialOffer = null,
        // checkout, change, contact or pricing (SignedAllowance::upgradeLink()).
        public string $linkKind = 'pricing',
        public string $audience = self::AUDIENCE_OWNER,
        // While the signature-form trial supplies the plan: when it ends, and
        // Free's monthly allowance after it.
        public ?CarbonInterface $trialEndsAt = null,
        public ?int $freeAllowance = null,
    ) {
    }

    /**
     * Labels are resolved here, under the mail's own locale, rather than by the
     * caller: the caller is a respondent's request in whatever language their
     * browser asked for.
     */
    public function planLabel(): ?string
    {
        return $this->targetTier !== null ? PlanPolicy::tierLabel($this->targetTier) : null;
    }

    public function build()
    {
        return $this
            ->markdown('mail.billing.signer-blocked', [
                'name' => $this->owner->name,
                // Any member names a form: escaped, so a title cannot put a
                // link in the owner's email. Under its own key, since the
                // public property of the same name would replace it in the
                // view. The subject is plain text and takes the title as is.
                'escapedFormTitle' => SalesDigestMail::md($this->formTitle),
                'allowance' => $this->allowance,
                'periodLabel' => trans('messages.mail.signature_quota.period.'.($this->trialEndsAt !== null ? 'trial' : $this->window)),
                'trialEndsOn' => $this->trialEndsAt?->copy()
                    ->setTimezone(config('email.send_window.timezone', 'Asia/Jerusalem'))
                    ->isoFormat('LL'),
                'freeAllowance' => $this->freeAllowance,
                'planLabel' => $this->planLabel(),
                'planAllowance' => $this->planAllowance,
                'upgradeUrl' => $this->upgradeUrl,
                'contactSales' => $this->linkKind === 'contact',
                'publisher' => $this->audience === self::AUDIENCE_PUBLISHER,
                'trial' => $this->trialOffer !== null ? [
                    'plan' => PlanPolicy::tierLabel($this->trialOffer['tier']),
                    'days' => $this->trialOffer['days'],
                    'count' => $this->trialOffer['allowance'],
                    'url' => $this->trialOffer['url'],
                ] : null,
            ])
            ->subject(trans('messages.mail.subject.signer_blocked', ['form' => $this->formTitle]));
    }
}
