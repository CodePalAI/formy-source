<?php

namespace App\Providers;

use App\Events\Billing\SubscriptionCreated;
use App\Events\Billing\SubscriptionUpdated;
use App\Events\Forms\FormSubmitted;
use App\Events\Models\FormSubmissionDeleting;
use App\Events\Models\FormSubmissionSaved;
use App\Events\Models\FormSubmissionUpdating;
use App\Events\Forms\FormSaved;
use App\Events\Evidence\EvidenceOperationalAlert;
use App\Events\Evidence\EvidenceRequestCancelled;
use App\Events\Evidence\EvidenceRequestCompleted;
use App\Events\Evidence\EvidenceRequestNeedsAttention;
use App\Events\Models\FormCreated;
use App\Events\Models\UserCreated;
use App\Events\Models\FormIntegrationCreated;
use App\Events\Models\FormIntegrationSaved;
use App\Events\Models\FormIntegrationsEventCreated;
use App\Listeners\Billing\HandleSubscriptionCreated;
use App\Listeners\Evidence\CountEvidenceCompletion;
use App\Listeners\Evidence\IgnoreEvidenceCancellation;
use App\Listeners\Evidence\SendOperationalAlert;
use App\Listeners\Evidence\SendRequestAttentionAlert;
use App\Listeners\Billing\RemoveWorkspaceGuestsIfNeeded;
use App\Listeners\Forms\FormIntegrationCreatedHandler;
use App\Listeners\Forms\FormIntegrationsEventListener;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Listeners\Forms\DeleteFormSubmissionFiles;
use App\Listeners\Forms\FormSpamCheckListener;
use App\Listeners\Integration\FormIntegrationSpamCheckListener;
use App\Listeners\Marketing\RecordFirstFormConversion;
use App\Listeners\Marketing\RecordPurchaseConversion;
use App\Listeners\Email\AnnounceUserRegistered;
use App\Listeners\Email\AnnounceFormLifecycle;
use App\Listeners\Marketing\RecordRegistrationConversion;
use Illuminate\Auth\Events\Registered;
use Illuminate\Auth\Listeners\SendEmailVerificationNotification;
use Illuminate\Foundation\Support\Providers\EventServiceProvider as ServiceProvider;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Mail\Events\MessageSent;
use Illuminate\Notifications\Events\NotificationSent;
use Illuminate\Queue\Events\JobQueued;

class EventServiceProvider extends ServiceProvider
{
    /**
     * The event listener mappings for the application.
     *
     * @var array
     */
    protected $listen = [
        EvidenceRequestNeedsAttention::class => [
            SendRequestAttentionAlert::class,
        ],
        EvidenceOperationalAlert::class => [
            SendOperationalAlert::class,
        ],
        EvidenceRequestCompleted::class => [
            CountEvidenceCompletion::class,
        ],
        EvidenceRequestCancelled::class => [
            IgnoreEvidenceCancellation::class,
        ],
        Registered::class => [
            SendEmailVerificationNotification::class,
        ],
        // The message ledger. Registered ahead of everything else that touches
        // mail so the row exists — and the id header is stamped — before any
        // other listener can inspect or cancel the message.
        MessageSending::class => [
            \App\Listeners\Email\StampOutgoingEmail::class,
            // Second, and deliberately so: the row above must already exist for
            // a blocked send to be visible in the log rather than vanish.
            // Returning false here cancels the send, so this is the last word.
            \App\Listeners\Email\EnforceEmailConsent::class,
            // Last, because consent is the stronger claim: somebody who
            // unsubscribed should be recorded as suppressed rather than as
            // over-budget. This one catches proactive mail from every send path
            // that never consulted the contact policy — which, before it
            // existed, was every send path except the automation engine.
            \App\Listeners\Email\EnforceContactPolicy::class,
        ],
        MessageSent::class => [
            \App\Listeners\Email\RecordOutgoingEmailSent::class,
        ],
        NotificationSent::class => [
            \App\Listeners\Auth\RecordEmailVerificationSent::class,
        ],
        \Illuminate\Auth\Events\Verified::class => [
            \App\Listeners\Email\AnnounceUserVerified::class,
        ],
        UserCreated::class => [
            AnnounceUserRegistered::class,
            RecordRegistrationConversion::class,
        ],
        // The WhatsApp welcome for an account's first mobile number. The event
        // is dispatched after the write commits; the listener only writes the
        // queue row, and formy:whatsapp:send-welcomes sends it when due.
        \App\Events\Auth\UserPhoneAdded::class => [
            \App\Listeners\Messaging\QueueWhatsappWelcome::class,
        ],
        FormCreated::class => [
            RecordFirstFormConversion::class,
            [AnnounceFormLifecycle::class, 'created'],
        ],
        \Laravel\Paddle\Events\TransactionCompleted::class => [
            RecordPurchaseConversion::class,
        ],
        FormSaved::class => [
            FormSpamCheckListener::class,
            \App\Listeners\Email\AnnounceFormPublished::class,
            \App\Listeners\Billing\StartPlanTrialOnSignatureForm::class,
        ],
        FormSubmitted::class => [
            [AnnounceFormLifecycle::class, 'submitted'],
            NotifyFormSubmission::class,
            // Separate from NotifyFormSubmission on purpose: that listener
            // re-runs every integration from scratch on retry, which is fine
            // for notifications and unacceptable for a fiscal document.
            \App\Listeners\Forms\IssueMorningDocuments::class,
            \App\Listeners\Forms\InvalidateFormSubmissionCache::class,
            \App\Listeners\Signature\ApplySignatureSealListener::class,
            // Last: a balance alert is the least urgent thing a response does.
            \App\Listeners\Billing\QueueSignatureQuotaCheck::class,
            \App\Listeners\Billing\QueueStorageQuotaCheck::class,
        ],
        FormSubmissionDeleting::class => [
            DeleteFormSubmissionFiles::class,
        ],
        // A response held for its payment: only what the stored response
        // itself changes. Everything that announces it waits for
        // FormSubmitted, which SubmissionCompletion sends once it is paid.
        \App\Events\Payments\SubmissionAwaitingPayment::class => [
            \App\Listeners\Forms\InvalidateFormSubmissionCache::class,
            \App\Listeners\Billing\QueueSignatureQuotaCheck::class,
            \App\Listeners\Billing\QueueStorageQuotaCheck::class,
        ],
        FormSubmissionSaved::class => [
            \App\Listeners\Forms\TrackFormSubmissionFiles::class,
        ],
        FormSubmissionUpdating::class => [
            \App\Listeners\Forms\TrackOriginalFormSubmissionFiles::class,
        ],
        FormIntegrationCreated::class => [
            FormIntegrationCreatedHandler::class,
        ],
        FormIntegrationSaved::class => [
            FormIntegrationSpamCheckListener::class,
        ],
        FormIntegrationsEventCreated::class => [
            FormIntegrationsEventListener::class,
        ],
        SubscriptionCreated::class => [
            HandleSubscriptionCreated::class,
        ],
        SubscriptionUpdated::class => [
            RemoveWorkspaceGuestsIfNeeded::class
        ],
        // Document Studio's power switch: work queued for a docs engine wakes one.
        JobQueued::class => [
            \App\Listeners\Studio\WakeStudioForQueuedJob::class,
        ],
    ];

    /**
     * Register any events for your application.
     *
     * @return void
     */
    public function boot()
    {
        //
    }
}
