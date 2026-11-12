<?php

use App\Events\Forms\FormSubmitted;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Models\Forms\FormSubmission;
use Illuminate\Events\CallQueuedListener;
use Illuminate\Support\Facades\Queue;

/**
 * The listener releases itself back onto the queue while it waits for the
 * submission PDF, which forced $tries well above Horizon's `tries => 1`.
 * That budget is shared with genuine retries, and handle() re-runs *every*
 * integration from scratch with no idempotency — so a job that overruns the
 * worker timeout mid-delivery would email the customer all over again.
 */
it('fails a timed-out notification instead of re-sending every integration', function () {
    $listener = new NotifyFormSubmission();

    expect($listener->failOnTimeout)->toBeTrue(
        'a timed-out notification job must fail outright: retrying it re-runs every integration and re-emails the customer'
    );
});

it('propagates failOnTimeout onto the queued listener job', function () {
    Queue::fake();

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    FormSubmitted::dispatch($form, ['submission_id' => $submission->id]);

    Queue::assertPushed(
        CallQueuedListener::class,
        fn (CallQueuedListener $job) => $job->class === NotifyFormSubmission::class
            && $job->failOnTimeout === true
    );
});
