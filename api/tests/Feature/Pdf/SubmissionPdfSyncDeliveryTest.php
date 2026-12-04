<?php

use App\Events\Forms\FormSubmitted;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Models\Forms\FormSubmission;
use Illuminate\Events\CallQueuedListener;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

it('still delivers the notification on the sync connection when the PDF has not rendered', function () {
    config([
        'pdf.enabled' => true,
        'pdf.disk' => 'local',
        'queue.default' => 'sync',
        'mail.default' => 'array',
    ]);
    Storage::fake('local');

    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'customer_email', 'name' => 'Customer Email', 'type' => 'email', 'required' => true],
        ],
        'pdf_settings' => ['enabled' => true, 'attach_to_respondent_email' => true],
    ]);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => 'customer@example.com',
            'sender_name' => 'Arbel',
            'subject' => 'Service report',
            'email_content' => 'hello',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    // No PDF has been rendered: exactly the production race, where the
    // notification worker reaches the submission before the render job.
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => ['customer_email' => 'customer@example.com'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    expect($submission->pdf_path)->toBeEmpty('precondition: no PDF rendered');

    $form->load('workspace', 'creator');
    $event = new FormSubmitted($form, [
        'customer_email' => 'customer@example.com',
        'submission_id' => $submission->id,
    ]);

    // This is precisely how the framework runs a queued listener.
    Queue::connection('sync')->push(
        new CallQueuedListener(NotifyFormSubmission::class, 'handle', [$event])
    );

    // Be specific: the array transport also holds unrelated account mail.
    $toCustomer = collect(Mail::mailer('array')->getSymfonyTransport()->messages())
        ->filter(fn ($message) => str_contains($message->getOriginalMessage()->getTo()[0]?->getAddress() ?? '', 'customer@example.com'));

    expect($toCustomer)->toHaveCount(
        1,
        'the customer notification was silently dropped on the sync connection'
    );
});
