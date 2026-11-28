<?php

namespace App\Service\AI\Guest;

use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\AI\AiGuestSession;
use App\Service\AI\AiAttachment;
use App\Service\AI\AiAttachmentStore;
use App\Service\AI\AiFailure;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Service\Plans\PlanPolicy;
use Illuminate\Contracts\Bus\Dispatcher;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Throwable;

/**
 * Accepts one guest conversion: a document becomes a form without an account.
 *
 * Checked cheapest first, so a request that will be refused costs as little as
 * possible to refuse: the off switch and the day's budget, the backlog, the
 * file itself (type and pages, read locally), the guest's daily limits, and
 * only then the CAPTCHA, which is a call to Google. The daily limits and the
 * day's conversions are claimed together; every later failure gives both back.
 *
 * What is kept: the upload, under `tmp/ai-guest/`, until the job has read it -
 * never in the 30-day support window authors' files go to; the completion,
 * with no account and a hashed IP; and the capability row. The token itself is
 * returned once and stored only as a hash.
 */
final class GuestAiConversions
{
    public const STAGING = 'tmp/ai-guest';

    public function __construct(
        private Dispatcher $dispatcher,
        private GuestAiSwitch $switch,
        private GuestAiBudget $budget,
        private GuestAiLimits $limits,
        private GuestAiDocument $document,
        private GuestCaptcha $captcha,
    ) {
    }

    /**
     * @return array{token: string, session: AiGuestSession, completion: AiFormCompletion}
     *
     * @throws GuestAiRefusal
     */
    public function accept(UploadedFile $file, string $ip, ?string $deviceId, mixed $captchaToken, string $consentVersion): array
    {
        if ($this->switch->isPaused()) {
            throw GuestAiRefusal::paused();
        }

        if (AiFailure::providerUnavailable()) {
            throw GuestAiRefusal::unavailable();
        }

        if ($this->budget->exhausted()) {
            $this->budget->alertOnce();

            throw GuestAiRefusal::budget();
        }

        if ($this->budget->pending() >= max(1, (int) config('formy.guest_ai.max_pending', 10))) {
            throw GuestAiRefusal::busy();
        }

        $document = $this->document->inspect($file);
        $ipKey = GuestAiIdentity::ipKey($ip);
        $deviceKey = GuestAiIdentity::deviceKey($deviceId);

        if (($full = $this->limits->refusal($deviceKey, $ipKey)) !== null) {
            throw GuestAiRefusal::limit($full, $this->limits->perDevice());
        }

        if (! $this->captcha->verify($captchaToken)) {
            throw GuestAiRefusal::captcha();
        }

        $day = $this->budget->day();

        if (($full = $this->limits->claim($deviceKey, $ipKey, $day)) !== null) {
            throw GuestAiRefusal::limit($full, $this->limits->perDevice());
        }

        $release = function () use ($deviceKey, $ipKey, $day): void {
            $this->limits->refund($deviceKey, $ipKey, $day);
            $this->budget->releaseConversion($day);
            $this->budget->forgetVerdict();
        };

        if (! $this->budget->claimConversion()) {
            $this->limits->refund($deviceKey, $ipKey, $day);
            $this->budget->forgetVerdict();
            $this->budget->alertOnce();

            throw GuestAiRefusal::budget();
        }

        if (! $this->budget->hasRoomForOne()) {
            $release();
            $this->budget->alertOnce();

            throw GuestAiRefusal::budget();
        }

        $id = (string) Str::uuid();
        $name = AiAttachmentStore::safeName($file->getClientOriginalName());
        $directory = self::STAGING . '/' . $id;

        try {
            $file->storeAs($directory, $name);
        } catch (Throwable $exception) {
            $release();

            throw $exception;
        }

        $attachment = new AiAttachment(
            id: $id,
            name: $name,
            mimeType: $document['mime'],
            size: (int) $file->getSize(),
            path: $directory . '/' . $name,
        );
        $capability = GuestAiCapabilities::issue();
        $now = now();

        try {
            [$completion, $session] = DB::transaction(function () use ($attachment, $ipKey, $deviceKey, $capability, $consentVersion, $day, $now, $document) {
                $completion = AiFormCompletion::create([
                    'type' => AiFormCompletion::TYPE_FORM,
                    'guest' => true,
                    'user_id' => null,
                    'form_prompt' => '',
                    'ip' => $ipKey,
                    'generation_params' => self::generationParams(),
                    'context' => [
                        'attachments' => [$attachment->toArray()],
                        'document_units' => $document['units'],
                    ],
                ]);

                $session = AiGuestSession::create([
                    'ai_form_completion_id' => $completion->id,
                    'token_hash' => $capability['hash'],
                    'device_hash' => $deviceKey,
                    'ip_hash' => $ipKey,
                    'consent_version' => mb_substr($consentVersion, 0, 32),
                    'charged_on' => $day,
                    'expires_at' => $now->copy()->addMinutes(max(1, (int) config('formy.guest_ai.preview_minutes', 30))),
                    'claimable_until' => $now->copy()->addMinutes(max(1, (int) config('formy.guest_ai.claim_minutes', 60))),
                ]);

                return [$completion, $session];
            });
        } catch (Throwable $exception) {
            Storage::deleteDirectory($directory);
            $release();

            throw $exception;
        }

        try {
            $this->dispatcher->dispatch($completion->generationJob());
        } catch (Throwable $exception) {
            Storage::deleteDirectory($directory);
            $completion->update([
                'status' => AiFormCompletion::STATUS_FAILED,
                'error' => trans('messages.ai_form.failed'),
            ]);
            $release();

            throw $exception;
        }

        // Counts and the type only: no address, no file name.
        Log::info('Guest AI conversion accepted', [
            'completion_id' => $completion->id,
            'mime_type' => $document['mime'],
            'document_units' => $document['units'],
            'with_device' => $deviceKey !== null,
        ]);

        return ['token' => $capability['token'], 'session' => $session, 'completion' => $completion];
    }

    /**
     * Give a guest's daily limits back for a conversion that failed on our
     * side. The day's count and its spend stay: the provider may have been
     * paid. Idempotent per completion.
     */
    public function refundFailed(AiFormCompletion $completion): void
    {
        $session = $completion->guestSession;

        if ($session === null || ! Cache::add('guest-ai:refunded:' . $completion->id, true, now()->addDays(2))) {
            return;
        }

        $this->limits->refund($session->device_hash, $session->ip_hash, $session->charged_on->toDateString());
    }

    /**
     * What a guest's form is built to: the free tier, the plan it lands on
     * when they sign up and claim it. Decided here, never by the request.
     *
     * @return array<string, mixed>
     */
    public static function generationParams(): array
    {
        $params = [
            GeneratedFormCapabilities::PARAM_KEY => GeneratedFormCapabilities::forTier(PlanPolicy::TIER_FREE),
        ];

        $limit = PlanPolicy::limit(PlanPolicy::TIER_FREE, 'fields_per_form');

        if ($limit !== null) {
            $params['field_limit'] = (int) $limit;
        }

        return $params;
    }
}
