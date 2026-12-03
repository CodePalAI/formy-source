<?php

namespace App\Http\Resources;

use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Facades\Auth;

class UserResource extends JsonResource
{
    /**
     * Transform the resource into an array.
     *
     * @param  \Illuminate\Http\Request  $request
     * @return array|\Illuminate\Contracts\Support\Arrayable|\JsonSerializable
     */
    public function toArray($request)
    {
        $personalData = Auth::id() === $this->id ? [
            'is_pro' => $this->is_pro,
            'plan_tier' => $this->plan_tier,
            'is_subscribed' => $this->is_subscribed,
            'has_enterprise_subscription' => $this->has_enterprise_subscription,
            // A failed renewal Paddle is still retrying. The plan keeps working
            // meanwhile; the dashboard shows the payment-method banner.
            'has_past_due_subscription' => pricing_enabled() && $this->hasPastDueSubscription(),
            'admin' => $this->admin,
            'moderator' => $this->moderator,
            'template_editor' => $this->template_editor,
            'has_customer_id' => $this->has_customer_id,
            'has_forms' => $this->has_forms,
            'dashboard_tour_completed_at' => optional($this->dashboard_tour_completed_at)->toIso8601String(),
            'form_builder_tour_completed_at' => optional($this->form_builder_tour_completed_at)->toIso8601String(),
            'submissions_tour_completed_at' => optional($this->submissions_tour_completed_at)->toIso8601String(),
            'bulk_send_tour_completed_at' => optional($this->bulk_send_tour_completed_at)->toIso8601String(),
            'contacts_tour_completed_at' => optional($this->contacts_tour_completed_at)->toIso8601String(),
            // When this account was first greeted in the create-form wizard.
            // Null means it never has been, which is what makes the greeting
            // (and its one burst of confetti) a genuine once-per-account event
            // rather than something that replays on every device and refresh.
            'creation_welcome_seen_at' => optional($this->creation_welcome_seen_at)->toIso8601String(),
            // An OAuth sign-in claimed this unverified account and left other
            // people's access in place; the dashboard asks the owner to review
            // it until they say it is all theirs (ClaimReviewNotice).
            'claim_review_pending' => $this->claim_review_pending_at !== null,
            'active_license' => $this->licenses()->active()->first(),
            // The gift a moderator granted, so the app can celebrate it on the
            // user's next visit and show how long it still runs. Null for the
            // overwhelming majority of accounts, which hold no manual grant.
            'active_plan_grant' => $this->active_plan_grant,
            // The signature-form trial the owner can start, and the one that
            // ended recently. Null unless they apply; see PlanTrialService.
            'plan_trial_offer' => $this->plan_trial_offer,
            'plan_trial_ended' => $this->plan_trial_ended,
            // Whether a checkout would open with the first-time-buyer trial.
            // Always false until a trial price is configured.
            'checkout_trial_eligible' => app(\App\Service\Billing\PaddleTrialOffer::class)->eligible($this->resource),
            'two_factor_enabled' => $this->hasTwoFactorEnabled(),
            // False for accounts created through Google, which never had a
            // password to re-authenticate the change against. The settings
            // screen uses this to explain the situation instead of failing.
            'can_change_email' => $this->canChangeEmail(),
            // Whether the "how did you hear about us" question has been
            // answered — the answer itself stays hidden (it is backoffice
            // analytics), but the dashboard card needs to know to stop asking.
            'signup_source_recorded' => filled($this->hear_about_us),
            // The account mobile (E.164) and how it reads on screen, the
            // phone step's gate, and what the WhatsApp welcome will show —
            // null unless one will really be sent.
            'phone' => $this->phone,
            'phone_display' => \App\Service\Auth\AccountPhone::display($this->phone),
            'needs_phone' => $this->resource->needsPhone(),
            'whatsapp_welcome_preview' => app(\App\Services\Messaging\Welcome\WhatsappWelcome::class)->preview($this->resource),
        ] : [];

        // Only for an organisation's admin whose contract takes in the
        // workspaces they create: everyone else's payload is unchanged.
        if ($personalData !== [] && ($enterprise = $this->enterpriseContext()) !== null) {
            $personalData['enterprise'] = $enterprise;
        }

        return array_merge(parent::toArray($request), $personalData);
    }

    /** @return array{can_create_linked_workspaces: bool, customer_name: string}|null */
    private function enterpriseContext(): ?array
    {
        $customers = app(\App\Service\Enterprise\EnterpriseContracts::class)->autoLinkCustomersFor($this->resource);
        if ($customers === []) {
            return null;
        }

        return [
            'can_create_linked_workspaces' => true,
            'customer_name' => (string) $customers[0]['customer']->name,
        ];
    }
}
