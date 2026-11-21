<?php

declare(strict_types=1);

/*
| Formy PDF feature — the signed report actually reaching the recipient.
|
| The PDF is produced by a queued job while the email is produced by a
| separate queued listener on the same event, so "the artifact renders"
| and "the artifact is attached to the email that goes out" are two
| different claims. These tests assert the second one, by driving the
| real `FormSubmitted` pipeline and inspecting the message that the mail
| transport actually received.
*/

use App\Events\Forms\FormSubmitted;
use App\Models\Forms\FormSubmission;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    config([
        'pdf.enabled' => true,
        'pdf.driver' => 'null',
        'pdf.disk' => 'local',
        'pdf.filename' => 'render.pdf',
        // Run listeners and jobs inline so the test observes the real
        // ordering of the pipeline rather than a faked queue.
        'queue.default' => 'sync',
        // The array transport keeps the fully rendered Symfony message,
        // which is the only way to see attachments as sent.
        'mail.default' => 'array',
    ]);
    Storage::fake('local');

    $mock = Mockery::mock(SubmissionPdfRenderer::class);
    $mock->shouldReceive('renderSubmission')->andReturn("%PDF-1.4\ncanned\n%%EOF");
    app()->instance(SubmissionPdfRenderer::class, $mock);
});

/**
 * The array transport stores `SentMessage` wrappers; the assertions need
 * the underlying `Email` to reach recipients and attachments.
 *
 * @return array<int, \Symfony\Component\Mime\Email>
 */
function sentMessages(): array
{
    return Mail::mailer('array')->getSymfonyTransport()->messages()
        ->map(fn ($sent) => $sent->getOriginalMessage())
        ->filter(fn ($message) => $message instanceof \Symfony\Component\Mime\Email)
        ->values()
        ->all();
}

function pdfAttachmentNames(\Symfony\Component\Mime\Email $email): array
{
    $names = [];
    foreach ($email->getAttachments() as $attachment) {
        $headers = $attachment->getPreparedHeaders();
        $name = $headers->getHeaderParameter('Content-Disposition', 'filename');
        if ($name !== null && str_ends_with(strtolower($name), '.pdf')) {
            $names[] = $name;
        }
    }

    return $names;
}

function makeSignedReportForm(object $test): array
{
    $user = $test->actingAsTierUser('basic');
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'customer_email',
                'name' => 'Customer Email',
                'type' => 'email',
                'required' => true,
            ],
        ],
        'pdf_settings' => [
            'enabled' => true,
            'attach_to_respondent_email' => true,
        ],
    ]);

    $test->postJson(route('open.forms.integrations.create', $form), [
        'integration_id' => 'email',
        'status' => 'active',
        'data' => [
            'send_to' => '<span mention="true" mention-field-id="customer_email" mention-fallback=""></span>',
            'sender_name' => 'Arbel Systems',
            'subject' => 'Service report',
            'email_content' => 'Your signed service report is attached.',
            'include_submission_data' => true,
        ],
    ])->assertSuccessful();

    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => ['customer_email' => 'customer@example.com'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    $form->load('workspace', 'creator');

    return [$form, $submission];
}

it('attaches the rendered PDF to the email sent to the customer', function () {
    [$form, $submission] = makeSignedReportForm($this);

    FormSubmitted::dispatch($form, [
        'customer_email' => 'customer@example.com',
        'submission_id' => $submission->id,
    ]);

    $messages = sentMessages();
    expect($messages)->not->toBeEmpty();

    $email = collect($messages)->first(
        fn ($message) => collect($message->getTo())->contains(
            fn ($address) => $address->getAddress() === 'customer@example.com'
        )
    );

    expect($email)->not->toBeNull('no email was addressed to the customer');
    expect(pdfAttachmentNames($email))->not->toBeEmpty(
        'the customer received the notification without the signed PDF attached'
    );
});

/**
 * A queued listener, as a worker would run it: `$job` present, so the
 * listener can release itself back onto the queue.
 */
function queuedNotifyListener(int $attempts): array
{
    $job = Mockery::mock(\Illuminate\Contracts\Queue\Job::class);
    $job->shouldReceive('attempts')->andReturn($attempts);
    $job->shouldReceive('release')->byDefault();

    $listener = new \App\Listeners\Forms\NotifyFormSubmission();
    $listener->setJob($job);

    return [$listener, $job];
}

/**
 * The decisive case. Production runs QUEUE_CONNECTION=redis, so the
 * notification listener and the PDF render are independent queue entries
 * and a worker reaches the notification while `pdf_path` is still empty.
 * The first test passes only because the sync connection happens to run
 * the render first, which is an artifact of the harness rather than how
 * the product behaves.
 */
it('waits instead of emailing the customer a report with no PDF', function () {
    [$form, $submission] = makeSignedReportForm($this);

    $event = new FormSubmitted($form, [
        'customer_email' => 'customer@example.com',
        'submission_id' => $submission->id,
    ]);

    expect($submission->fresh()->pdf_path)->toBeNull();

    [$listener, $job] = queuedNotifyListener(1);
    $job->shouldReceive('release')->once();

    $listener->handle($event);

    // Creating the integration sends its own confirmation email to the
    // owner, so scope this to the recipient under test.
    $customerEmail = collect(sentMessages())->first(
        fn ($message) => collect($message->getTo())->contains(
            fn ($address) => $address->getAddress() === 'customer@example.com'
        )
    );

    expect($customerEmail)->toBeNull('the email went out before the PDF existed');
});

it('delivers with the attachment once the renderer has written the PDF', function () {
    [$form, $submission] = makeSignedReportForm($this);

    // The render job completing between two attempts.
    Storage::disk('local')->put('pdfs/report.pdf', "%PDF-1.4\ncanned\n%%EOF");
    $submission->pdf_path = 'pdfs/report.pdf';
    $submission->save();

    $event = new FormSubmitted($form, [
        'customer_email' => 'customer@example.com',
        'submission_id' => $submission->id,
    ]);

    [$listener, $job] = queuedNotifyListener(2);
    $job->shouldReceive('release')->never();

    $listener->handle($event);

    $email = collect(sentMessages())->first(
        fn ($message) => collect($message->getTo())->contains(
            fn ($address) => $address->getAddress() === 'customer@example.com'
        )
    );

    expect($email)->not->toBeNull('no email was addressed to the customer');
    expect(pdfAttachmentNames($email))->not->toBeEmpty(
        'the customer received the notification without the signed PDF attached'
    );
});

/**
 * The waiting must be bounded. If the renderer never succeeds the
 * notification still has to go out, because a missing attachment is a
 * degraded report while a missing email is a lost job.
 */
it('gives up waiting and still delivers the email when the PDF never renders', function () {
    [$form, $submission] = makeSignedReportForm($this);

    $event = new FormSubmitted($form, [
        'customer_email' => 'customer@example.com',
        'submission_id' => $submission->id,
    ]);

    expect($submission->fresh()->pdf_path)->toBeNull();

    // Past the wait budget.
    [$listener, $job] = queuedNotifyListener(50);
    $job->shouldReceive('release')->never();

    $listener->handle($event);

    $email = collect(sentMessages())->first(
        fn ($message) => collect($message->getTo())->contains(
            fn ($address) => $address->getAddress() === 'customer@example.com'
        )
    );

    expect($email)->not->toBeNull('the notification was lost because the PDF never rendered');
    expect(pdfAttachmentNames($email))->toBeEmpty();
});

/**
 * Forms that render a PDF only for the thank-you page download have no
 * integration waiting on the artifact, so they must not be delayed.
 */
it('does not wait when no integration channel needs the PDF', function () {
    [$form, $submission] = makeSignedReportForm($this);
    $form->pdf_settings = ['enabled' => true, 'show_on_thank_you' => true];
    $form->save();
    $form->load('workspace', 'creator');

    $event = new FormSubmitted($form, [
        'customer_email' => 'customer@example.com',
        'submission_id' => $submission->id,
    ]);

    [$listener, $job] = queuedNotifyListener(1);
    $job->shouldReceive('release')->never();

    $listener->handle($event);

    expect(sentMessages())->not->toBeEmpty();
});

it('replaces the inline answer dump with a short note once the PDF is attached', function () {
    [$form, $submission] = makeSignedReportForm($this);

    FormSubmitted::dispatch($form, [
        'customer_email' => 'customer@example.com',
        'submission_id' => $submission->id,
    ]);

    $email = collect(sentMessages())->first(
        fn ($message) => collect($message->getTo())->contains(
            fn ($address) => $address->getAddress() === 'customer@example.com'
        )
    );

    expect($email)->not->toBeNull();
    expect(pdfAttachmentNames($email))->not->toBeEmpty();

    $body = $email->getHtmlBody();

    expect($body)->toContain(trans('messages.mail.pdf_attached_note', [], 'he'));
    // The whole point: the answers live in the PDF now, not in the body.
    expect($body)->not->toContain('Customer Email');
});

it('still lists the answers inline when no PDF is attached', function () {
    [$form, $submission] = makeSignedReportForm($this);

    $form->pdf_settings = ['enabled' => false];
    $form->save();
    $form->refresh()->load('workspace', 'creator');

    FormSubmitted::dispatch($form, [
        'customer_email' => 'customer@example.com',
        'submission_id' => $submission->id,
    ]);

    $email = collect(sentMessages())->first(
        fn ($message) => collect($message->getTo())->contains(
            fn ($address) => $address->getAddress() === 'customer@example.com'
        )
    );

    expect($email)->not->toBeNull();
    expect(pdfAttachmentNames($email))->toBeEmpty();

    $body = $email->getHtmlBody();

    expect($body)->toContain('Customer Email');
    expect($body)->not->toContain(trans('messages.mail.pdf_attached_note', [], 'he'));
});

/*
| An oversized attachment used to fail the entire notification: SES rejects
| any message over 10MB, the exception was swallowed, and every recipient
| silently got nothing. Delivery must now degrade instead of disappearing.
*/
it('delivers the email with a download link instead of an oversized attachment', function () {
    [$form, $submission] = makeSignedReportForm($this);

    // Smaller than the canned PDF the mocked renderer writes, so the guard
    // trips without having to materialise megabytes in the test.
    config(['pdf.email_attachment_max_bytes' => 8]);

    FormSubmitted::dispatch($form, [
        'customer_email' => 'customer@example.com',
        'submission_id' => $submission->id,
    ]);

    $email = collect(sentMessages())->first(
        fn ($message) => collect($message->getTo())->contains(
            fn ($address) => $address->getAddress() === 'customer@example.com'
        )
    );

    // The email itself must still arrive — that is the whole regression.
    expect($email)->not->toBeNull();
    expect(pdfAttachmentNames($email))->toBeEmpty();

    $body = $email->getHtmlBody();

    expect($body)->toContain(trans('messages.mail.pdf_too_large_title', [], 'he'));
    expect($body)->toContain(trans('messages.mail.pdf_download_button', [], 'he'));
    // A signed link to the public download route, usable without logging in.
    expect($body)->toContain('signature=');
    expect($body)->toContain('/pdf');
    // And the answers survive: the recipient must never end up with neither
    // the attachment nor the submission data.
    expect($body)->toContain('Customer Email');
    expect($body)->not->toContain(trans('messages.mail.pdf_attached_note', [], 'he'));
});

it('tells the recipient how long the fallback download link stays valid', function () {
    [$form, $submission] = makeSignedReportForm($this);

    config([
        'pdf.email_attachment_max_bytes' => 8,
        'pdf.download_url_ttl_seconds' => 7 * 24 * 60 * 60,
    ]);

    FormSubmitted::dispatch($form, [
        'customer_email' => 'customer@example.com',
        'submission_id' => $submission->id,
    ]);

    $email = collect(sentMessages())->first(
        fn ($message) => collect($message->getTo())->contains(
            fn ($address) => $address->getAddress() === 'customer@example.com'
        )
    );

    expect($email)->not->toBeNull();
    expect($email->getHtmlBody())->toContain(
        trans_choice('messages.mail.pdf_link_validity_days', 7, ['count' => 7], 'he')
    );
});

it('keeps attaching the PDF when it fits inside the size budget', function () {
    [$form, $submission] = makeSignedReportForm($this);

    config(['pdf.email_attachment_max_bytes' => 5 * 1024 * 1024]);

    FormSubmitted::dispatch($form, [
        'customer_email' => 'customer@example.com',
        'submission_id' => $submission->id,
    ]);

    $email = collect(sentMessages())->first(
        fn ($message) => collect($message->getTo())->contains(
            fn ($address) => $address->getAddress() === 'customer@example.com'
        )
    );

    expect($email)->not->toBeNull();
    expect(pdfAttachmentNames($email))->not->toBeEmpty();
    expect($email->getHtmlBody())->not->toContain(trans('messages.mail.pdf_too_large_title', [], 'he'));
});

it('falls back to a subject naming the form when the integration sets none', function () {
    // `EmailIntegration` validates `subject` as required, so this shape only
    // arrives from legacy rows or programmatic sends - it still must not go
    // out with a blank or generic subject.
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'title' => 'דוח שירות',
        'properties' => [
            ['id' => 'customer_email', 'name' => 'Customer Email', 'type' => 'email', 'required' => true],
        ],
    ]);
    $form->load('workspace', 'creator');

    $event = new FormSubmitted($form, ['customer_email' => 'customer@example.com']);
    $notification = new \App\Notifications\Forms\FormEmailNotification($event, (object) [
        'send_to' => 'customer@example.com',
        'sender_name' => 'Arbel Systems',
        'email_content' => 'hello',
        'include_submission_data' => true,
    ]);

    $notifiable = new \Illuminate\Notifications\AnonymousNotifiable();
    $notifiable->route('mail', 'customer@example.com');

    expect($notification->toMail($notifiable)->subject)->toBe(
        // `toMail()` called directly renders in the active app locale; the
        // locale swap happens in the notification channel, not here.
        trans('messages.notifications.new_submission_subject', ['form' => 'דוח שירות'])
    );

    // A managed submission copy is the one message actually addressed to the
    // respondent, so only it may be worded as "here is your copy".
    $copyNotification = new \App\Notifications\Forms\FormEmailNotification($event, (object) [
        'send_to' => 'customer@example.com',
        'sender_name' => 'Arbel Systems',
        'email_content' => 'hello',
        'include_submission_data' => true,
        'purpose' => \App\Service\Forms\EmailFieldSubmissionCopyService::PURPOSE,
    ]);

    expect($copyNotification->toMail($notifiable)->subject)->toBe(
        trans('messages.notifications.submission_copy', ['form' => 'דוח שירות'])
    );
});

it('attaches the PDF per integration rather than to every email on the form', function () {
    [$form, $submission] = makeSignedReportForm($this);
    $form->pdf_settings = [
        'enabled' => true,
        'attach_to_owner_email' => false,
        'attach_to_respondent_email' => true,
    ];
    $form->save();
    $form->load('workspace', 'creator');

    Storage::disk('local')->put('pdfs/report.pdf', "%PDF-1.4\ncanned\n%%EOF");
    $submission->forceFill(['pdf_path' => 'pdfs/report.pdf'])->save();

    $event = new FormSubmitted($form, [
        'customer_email' => 'customer@example.com',
        'submission_id' => $submission->id,
    ]);

    $notifiable = new \Illuminate\Notifications\AnonymousNotifiable();
    $notifiable->route('mail', 'owner@example.com');

    $ownerNotification = new \App\Notifications\Forms\FormEmailNotification($event, (object) [
        'send_to' => 'owner@example.com',
        'sender_name' => 'Arbel Systems',
        'subject' => 'New submission',
        'email_content' => 'hello',
        'include_submission_data' => true,
        'attach_pdf' => false,
    ]);
    expect($ownerNotification->toMail($notifiable)->rawAttachments)->toBeEmpty();

    $respondentNotification = new \App\Notifications\Forms\FormEmailNotification($event, (object) [
        'send_to' => 'customer@example.com',
        'sender_name' => 'Arbel Systems',
        'subject' => 'Your copy',
        'email_content' => 'hello',
        'include_submission_data' => true,
        'attach_pdf' => true,
        'purpose' => \App\Service\Forms\EmailFieldSubmissionCopyService::PURPOSE,
    ]);
    expect($respondentNotification->toMail($notifiable)->rawAttachments)->not->toBeEmpty();
});

it('honours a JSON round-tripped attach_pdf flag that came back as a scalar', function () {
    [$form, $submission] = makeSignedReportForm($this);
    // The form-wide toggles are both off: only `data.attach_pdf` can decide.
    $form->pdf_settings = [
        'enabled' => true,
        'attach_to_owner_email' => false,
        'attach_to_respondent_email' => false,
    ];
    $form->save();
    $form->load('workspace', 'creator');

    Storage::disk('local')->put('pdfs/report.pdf', "%PDF-1.4\ncanned\n%%EOF");
    $submission->forceFill(['pdf_path' => 'pdfs/report.pdf'])->save();

    $event = new FormSubmitted($form, [
        'customer_email' => 'customer@example.com',
        'submission_id' => $submission->id,
    ]);

    $notifiable = new \Illuminate\Notifications\AnonymousNotifiable();
    $notifiable->route('mail', 'customer@example.com');

    $base = [
        'send_to' => 'customer@example.com',
        'sender_name' => 'Arbel Systems',
        'subject' => 'Your copy',
        'email_content' => 'hello',
        'include_submission_data' => true,
        'purpose' => \App\Service\Forms\EmailFieldSubmissionCopyService::PURPOSE,
    ];

    // `data` is a JSON column validated with a loose `boolean` rule, so the
    // flag can come back as 1 / "1" / "true" rather than a real bool.
    foreach ([true, 1, '1', 'true'] as $truthy) {
        $notification = new \App\Notifications\Forms\FormEmailNotification(
            $event,
            (object) array_merge($base, ['attach_pdf' => $truthy])
        );
        expect($notification->toMail($notifiable)->rawAttachments)
            ->not->toBeEmpty(var_export($truthy, true) . ' should attach the PDF');
    }

    foreach ([false, 0, '0', 'false'] as $falsy) {
        $notification = new \App\Notifications\Forms\FormEmailNotification(
            $event,
            (object) array_merge($base, ['attach_pdf' => $falsy])
        );
        expect($notification->toMail($notifiable)->rawAttachments)
            ->toBeEmpty(var_export($falsy, true) . ' should not attach the PDF');
    }

    // An unparseable value must fall back to the form-wide toggles (both off).
    $garbage = new \App\Notifications\Forms\FormEmailNotification(
        $event,
        (object) array_merge($base, ['attach_pdf' => 'maybe'])
    );
    expect($garbage->toMail($notifiable)->rawAttachments)->toBeEmpty();
});
