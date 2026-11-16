<?php

namespace App\Mail;

use App\Models\Billing\ProGrantOffer;
use App\Models\User;
use App\Service\Plans\PlanPolicy;
use Illuminate\Bus\Queueable;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Carbon;

/**
 * Sent when a moderator offers the user a free paid plan. The user must accept
 * the offer (via the token link) before any access is activated, and must do so
 * before {@see $offerExpiresAt}.
 *
 * Everything the copy needs is derived from the offer itself rather than passed
 * as loose scalars, so the email can never advertise a different plan or a
 * different length than the row the accept link will actually redeem.
 */
class ProGrantOfferEmail extends OpenFormMail
{
    use Queueable;
    use SerializesModels;

    public User $user;

    public ProGrantOffer $offer;

    public string $acceptUrl;

    /** Customer-facing plan name, e.g. "פרו". */
    public string $planName;

    /** Customer-facing duration, e.g. "חודש" or "15 ימים". */
    public string $durationLabel;

    public Carbon $offerExpiresAt;

    /**
     * Whole days left to accept, from now. Derived rather than hardcoded so
     * the copy stays true if {@see ProGrantOffer::OFFER_VALID_DAYS} changes.
     */
    public int $deadlineDays;

    /**
     * The date access would end if the offer were accepted right now. Shown so
     * the promise is a date, not just a length the reader has to work out.
     */
    public Carbon $previewEndsAt;

    /** First name only — a full legal name in a greeting reads like a bill. */
    public string $greetingName;

    public function __construct(User $user, ProGrantOffer $offer, string $acceptUrl)
    {
        $this->user = $user;
        $this->offer = $offer;
        $this->acceptUrl = $acceptUrl;

        $duration = $offer->duration();

        $this->planName = PlanPolicy::tierLabel($offer->tier());
        $this->durationLabel = $duration->label();
        $this->offerExpiresAt = Carbon::parse($offer->offer_expires_at);
        $this->deadlineDays = max(1, (int) ceil(Carbon::now()->diffInDays($this->offerExpiresAt, false)));
        $this->previewEndsAt = Carbon::parse($duration->addTo(Carbon::now()));
        $this->greetingName = (string) (strtok(trim((string) $user->name), ' ') ?: '');
    }

    public function build()
    {
        return $this->subject(trans('messages.mail.subject.plan_grant_offer', [
            'plan' => $this->planName,
            'duration' => $this->durationLabel,
        ]))->markdown('mail.user.pro_grant_offer');
    }
}
