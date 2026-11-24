<?php

namespace App\Mail;

use App\Models\User;
use App\Service\Plans\PlanPolicy;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;

/**
 * "A response arrived without the files your form asks for."
 */
class UploadsUnavailableMail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public function __construct(
        public User $owner,
        public string $formTitle,
        public string $fieldName,
        public ?string $targetTier,
        public ?int $fileSizeMb,
        public string $upgradeUrl,
    ) {
    }

    /** Resolved under the mail's own locale, not the respondent's request. */
    public function planLabel(): ?string
    {
        return $this->targetTier !== null ? PlanPolicy::tierLabel($this->targetTier) : null;
    }

    public function build()
    {
        return $this
            ->markdown('mail.billing.uploads-unavailable', [
                'name' => $this->owner->name,
                // Whoever edits the form names it and its questions: escaped,
                // so neither can put a link in the owner's email. Under their
                // own keys, since the public properties of the same names
                // would replace them in the view. The subject is plain text.
                'escapedFormTitle' => SalesDigestMail::md($this->formTitle),
                'escapedFieldName' => SalesDigestMail::md($this->fieldName),
                'planLabel' => $this->planLabel(),
                'fileSizeMb' => $this->fileSizeMb,
                'upgradeUrl' => $this->upgradeUrl,
            ])
            ->subject(trans('messages.mail.subject.uploads_unavailable', ['form' => $this->formTitle]));
    }
}
