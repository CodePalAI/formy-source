<?php

namespace App\Listeners\Forms;

use App\Events\Forms\FormSubmitted;
use App\Events\Payments\SubmissionAwaitingPayment;
use App\Service\Forms\FormSummaryService;
use App\Service\Payments\FormCapacity;

class InvalidateFormSubmissionCache
{
    public function __construct(
        private FormSummaryService $summaryService
    ) {
    }

    /**
     * Handle the event: a response was stored, or one held for its payment
     * was paid.
     */
    public function handle(FormSubmitted|SubmissionAwaitingPayment $event): void
    {
        // Clear the form's submission count cache for real-time accuracy
        $event->form->forget('submissions_count');
        // And the places a payment form's limit counts (FormCapacity).
        $event->form->forget(FormCapacity::CACHE_KEY);

        // Clear the form summary cache
        $this->summaryService->clearFormSummaryCache($event->form);
    }
}
