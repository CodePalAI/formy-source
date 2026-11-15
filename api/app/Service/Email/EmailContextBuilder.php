<?php

namespace App\Service\Email;

use App\Integrations\Handlers\EmailIntegration;
use App\Models\Billing\Subscription;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailSuppression;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\User;
use App\Notifications\VerifyEmail;
use App\Service\BillingHelper;
use LogicException;

/**
 * Turns a real entity into the variables a trigger promised.
 *
 * {@see EmailTriggerRegistry} declares that `form.no_responses` provides
 * `form.title` and `user.first_name`. This is the code that makes that true.
 * They are separate classes because the declaration drives the editor and the
 * validator — which run with no entity in hand — while this runs at send time
 * with the real thing.
 *
 * Everything here is defensive about missing relations. A form whose creator
 * was deleted, a subscription with no user: these exist in the data, and an
 * email pipeline that throws on them turns one bad row into a stalled queue.
 */
class EmailContextBuilder
{
    public const REASON_ACTIVATION_FORM_UNAVAILABLE = 'activation_form_unavailable';
    public const REASON_VERIFICATION_RECIPIENT_INELIGIBLE = 'verification_recipient_ineligible';

    /**
     * @return array Nested, shaped exactly like the registry's sample data.
     */
    public function forUser(?User $user): array
    {
        if ($user === null) {
            return [];
        }

        $formsCount = $user->forms()->count();

        return [
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                // Formy has one `name` field, and "שלום תומר" reads better than
                // "שלום תומר גל". Falls back to the whole thing so a
                // single-word or empty name never renders as a blank greeting.
                'first_name' => $this->firstName($user->name),
                'email' => $user->email,
                'created_at' => $user->created_at?->toDateString(),
                'email_verified' => $user->email_verified_at !== null,
                // Read at delivery, not enrolment. A welcome held overnight
                // reaches somebody who may have built a form and wired up its
                // notification since signing up; the template uses these to
                // stop asking them to do what they already did.
                'forms_count' => $formsCount,
                'has_forms' => $formsCount > 0,
                'has_email_notification' => $formsCount > 0 && $this->hasEmailNotification($user),
            ],
        ];
    }

    /**
     * Whether any of this person's forms emails a fixed address on each
     * response — the "connect an email notification" step the welcome suggests.
     *
     * A notification addressed only through a field mention goes to whoever
     * filled the form in, not to the owner, so it does not count.
     */
    private function hasEmailNotification(User $user): bool
    {
        return FormIntegration::query()
            ->where('integration_id', 'email')
            ->where('status', FormIntegration::STATUS_ACTIVE)
            ->whereIn('form_id', $user->forms()->select('forms.id'))
            ->get(['id', 'data'])
            ->contains(fn (FormIntegration $integration) => EmailIntegration::plainRecipientTokens(
                (string) ($integration->data?->send_to ?? ''),
            )->isNotEmpty());
    }

    public function forForm(?Form $form): array
    {
        if ($form === null) {
            return [];
        }

        $data = [
            'form' => [
                'id' => $form->id,
                'title' => $form->title,
                'slug' => $form->slug,
                'url' => $form->share_url,
                // The management page, which is where somebody who clicks
                // "your form" from an email expects to land.
                'edit_url' => front_url('/forms/'.$form->slug.'/show'),
                // Two links that go where their names say. A nudge about a form
                // nobody has answered is asking for one of two actions — change
                // the form, or share it — and sending both to the overview page
                // makes the reader hunt for the thing the email just told them
                // to do.
                'editor_url' => front_url('/forms/'.$form->slug.'/edit'),
                'share_url' => front_url('/forms/'.$form->slug.'/show/share'),
                // `url` is the public fill page, so it opens a blank copy of
                // the form. "View responses" has to land here instead.
                'submissions_url' => front_url('/forms/'.$form->slug.'/show/submissions'),
                'integrations_url' => front_url('/forms/'.$form->slug.'/show/integrations'),
                'whatsapp_share_url' => $this->whatsappShareUrl($form),
                'submissions_count' => $form->submissions()
                    ->where('status', FormSubmission::STATUS_COMPLETED)->count(),
                'created_at' => $form->created_at?->toDateString(),
            ],
        ];

        if ($form->workspace) {
            $data['workspace'] = [
                'name' => $form->workspace->name,
                'url' => front_url('/home'),
            ];
        }

        return $data;
    }

    public function forSubscription(?Subscription $subscription): array
    {
        if ($subscription === null) {
            return [];
        }

        return [
            'subscription' => [
                'id' => $subscription->id,
                // The plan's own display name ("Lite"), which is what the
                // pricing page and the receipts call it. The catalog key this
                // used to emit read as a typo inside Hebrew copy ("תוכנית lite").
                'plan' => $this->planName(BillingHelper::planFamilyForSubscription($subscription)),
                'status' => $subscription->status,
                // DD/MM/YYYY, which is how a date is read in Israel. The ISO
                // form this used to emit reads as a foreign string in Hebrew
                // copy, and `Y-m-d` is ambiguous with the US order besides.
                'valid_until' => $subscription->ends_at?->format('d/m/Y'),
                // Points at our own redirect rather than a Paddle-hosted URL:
                // those expire, and a dunning email is read days later. The
                // page mints a fresh portal session on arrival, opened on the
                // payment-method page rather than the portal overview.
                'update_url' => \App\Service\Billing\PaymentMethodUpdateLink::url(),
            ],
        ];
    }

    private function planName(?string $family): ?string
    {
        if ($family === null) {
            return null;
        }

        $name = config("plans.tiers.{$family}.name");

        return is_string($name) && $name !== '' ? $name : $family;
    }

    /**
     * Build the whole context for a trigger from whatever subject it carries.
     *
     * The extra payload wins over the derived values, so a sweep that has
     * already computed something expensive — a real submissions count, a
     * formatted amount — does not have it silently overwritten by a cheaper
     * approximation.
     */
    public function build(mixed $subject, array $payload = []): array
    {
        $context = match (true) {
            $subject instanceof User => $this->forUser($subject),
            $subject instanceof Form => array_merge(
                $this->forForm($subject),
                $this->forUser($subject->creator),
            ),
            $subject instanceof Subscription => array_merge(
                $this->forSubscription($subject),
                $this->forUser($subject->user),
            ),
            default => [],
        };

        if ($subject instanceof User && isset($payload['form']['id'])) {
            $form = $subject->forms()->find($payload['form']['id']);
            unset($payload['form']);
            $context = array_replace_recursive($context, $this->forForm($form));
        }

        return array_replace_recursive($context, $payload);
    }

    /**
     * Sensitive links are minted only for delivery, never stored in a run.
     * Entity fields are refreshed while transaction amounts and stage payloads
     * remain the facts captured by the producer.
     */
    public function forDelivery(EmailAutomationRun $run): array
    {
        $subject = $run->subject?->fresh();
        $payload = $run->context ?? [];
        unset($payload['verification_url']);
        $context = array_replace_recursive($payload, $this->build($subject));

        if ($run->automation?->trigger_event === 'user.activated') {
            $formId = data_get($payload, 'form.id');
            $form = $subject instanceof User && (string) $subject->id === (string) $run->user_id
                ? $subject->forms()->when($formId !== null, fn ($query) => $query->whereKey($formId))
                    ->oldest('created_at')->oldest('id')->first()
                : null;

            if ($form === null) {
                throw new LogicException(self::REASON_ACTIVATION_FORM_UNAVAILABLE);
            }

            unset($context['form'], $context['workspace']);
            $context = array_replace_recursive($context, $this->forForm($form));
        }

        if ($run->automation?->trigger_event === 'user.email_unverified') {
            $user = $run->user?->fresh();
            $recipientEmail = EmailSuppression::normalize($run->email);

            if (! $subject instanceof User || ! $user instanceof User || ! $subject->is($user)
                || $user->hasVerifiedEmail() || $recipientEmail === ''
                || $recipientEmail !== EmailSuppression::normalize($user->email)) {
                throw new LogicException(self::REASON_VERIFICATION_RECIPIENT_INELIGIBLE);
            }

            $context = array_replace_recursive($context, $this->forVerificationSend($user));
        }

        return $context;
    }

    /**
     * User context carrying a live verification link.
     *
     * Separate from {@see forDelivery()} because a manual send has no run to
     * check the recipient against, but needs the same two guarantees: the link
     * is minted only when the address is genuinely unverified, and it comes
     * from the signed-link helper rather than the code issuer — a reminder must
     * not rotate a pending code or reset its resend cooldown and failed-attempt
     * counters.
     */
    public function forVerificationSend(User $user): array
    {
        if ($user->hasVerifiedEmail() || EmailSuppression::normalize($user->email) === '') {
            throw new LogicException(self::REASON_VERIFICATION_RECIPIENT_INELIGIBLE);
        }

        return array_replace_recursive($this->forUser($user), [
            'verification_url' => (new VerifyEmail())->toMail($user)->actionUrl,
        ]);
    }

    /**
     * The address a trigger's mail goes to, or null when there is nobody to
     * write to — a form whose creator was deleted, for instance.
     */
    public function recipientFor(mixed $subject): ?User
    {
        return match (true) {
            $subject instanceof User => $subject,
            $subject instanceof Form => $subject->creator,
            $subject instanceof Subscription => $subject->user,
            default => null,
        };
    }

    /**
     * A WhatsApp "choose a chat" link with the form's public link pre-written,
     * so the owner's next step is picking who to send it to.
     */
    private function whatsappShareUrl(Form $form): string
    {
        $title = trim((string) $form->title);
        $message = ($title === '' ? 'אשמח אם תמלאו את הטופס' : 'אשמח אם תמלאו את הטופס "'.$title.'"')
            .': '.$form->share_url;

        return 'https://wa.me/?text='.rawurlencode($message);
    }

    private function firstName(?string $name): string
    {
        $name = trim((string) $name);

        if ($name === '') {
            return '';
        }

        return preg_split('/\s+/u', $name, 2)[0];
    }
}
