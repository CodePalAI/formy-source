<?php

/*
| The owner's response email links back to that one response in Formy, where
| the whole form and its PDF live. Only the form's own people get the link: a
| respondent's copy, or an address outside the workspace, never does.
*/

use App\Events\Forms\FormSubmitted;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Notifications\Forms\FormEmailNotification;
use App\Service\Forms\DefaultOwnerNotification;
use App\Service\Forms\EmailFieldSubmissionCopyService;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\Storage;

function responseLinkFixture(object $test, array $formOverrides = []): array
{
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace, $formOverrides);
    $form->load('workspace', 'creator');

    $integration = app(DefaultOwnerNotification::class)->attach($form, $user)
        ?? FormIntegration::where('form_id', $form->id)->where('integration_id', 'email')->firstOrFail();
    $submission = $form->submissions()->create([
        'form_id' => $form->id,
        'data' => [],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    return [$user, $form, json_decode(json_encode($integration->data)), $submission];
}

function renderResponseEmail($form, object $integrationData, FormSubmission $submission, string $recipient): string
{
    $notifiable = (new AnonymousNotifiable())->route('mail', $recipient);
    $event = new FormSubmitted($form, ['submission_id' => $submission->id]);

    return html_entity_decode((string) (new FormEmailNotification($event, $integrationData))->toMail($notifiable)->render());
}

function responseLink($form, FormSubmission $submission): string
{
    return front_url('/forms/'.$form->slug.'/show/submissions?view='.$submission->id);
}

beforeEach(function () {
    config(['pdf.enabled' => true]);
});

it('gives the owner one button that opens this response in Formy', function () {
    [$user, $form, $data, $submission] = responseLinkFixture($this);

    $html = renderResponseEmail($form, $data, $submission, $user->email);

    expect($html)->toContain('href="'.responseLink($form, $submission).'"')
        ->and($html)->toContain(trans('messages.mail.view_response_pdf_button'))
        ->and(substr_count($html, 'class="button button-'))->toBe(1)
        // The default body now points at the full response and its PDF.
        ->and($html)->toContain(trans('messages.default_owner_notification.content', ['title' => $form->title]));
});

it('matches the owner address without regard to case', function () {
    [$user, $form, $data, $submission] = responseLinkFixture($this);

    $html = renderResponseEmail($form, $data, $submission, strtoupper($user->email));

    expect($html)->toContain(responseLink($form, $submission));
});

it('never links a respondent copy to the dashboard, even when a member filled the form', function () {
    [$user, $form, $data, $submission] = responseLinkFixture($this);
    $data->purpose = EmailFieldSubmissionCopyService::PURPOSE;

    $html = renderResponseEmail($form, $data, $submission, $user->email);

    expect($html)->not->toContain('/show/submissions')
        ->and($html)->not->toContain(trans('messages.mail.view_response_pdf_button'))
        ->and($html)->not->toContain(trans('messages.mail.view_response_button'));
});

it('leaves the link out for an address outside the workspace', function () {
    [, $form, $data, $submission] = responseLinkFixture($this);

    $html = renderResponseEmail($form, $data, $submission, 'accountant@example.com');

    expect($html)->not->toContain('/show/submissions')
        ->and($html)->not->toContain(trans('messages.mail.view_response_pdf_button'));
});

it('uses the app host rather than the form custom domain', function () {
    [$user, $form, $data, $submission] = responseLinkFixture($this);
    $form->forceFill(['custom_domain' => 'forms.example.com']);

    $html = renderResponseEmail($form, $data, $submission, $user->email);

    expect($html)->toContain(responseLink($form, $submission))
        ->and($html)->not->toContain('forms.example.com/forms/');
});

it('does not promise a PDF where this installation cannot make one', function () {
    config(['pdf.enabled' => false]);
    [$user, $form, $data, $submission] = responseLinkFixture($this);

    $html = renderResponseEmail($form, $data, $submission, $user->email);

    expect($html)->toContain(trans('messages.mail.view_response_button'))
        ->and($html)->not->toContain(trans('messages.mail.view_response_pdf_button'));
});

it('keeps the button beside an attached PDF, without promising the PDF again', function () {
    Storage::fake('local');
    config(['pdf.disk' => 'local', 'pdf.email_attachment_max_bytes' => 5 * 1024 * 1024]);
    [$user, $form, $data, $submission] = responseLinkFixture($this, [
        'pdf_settings' => ['enabled' => true, 'attach_to_owner_email' => true],
    ]);
    Storage::disk('local')->put('pdfs/response.pdf', "%PDF-1.4\ncanned\n%%EOF");
    $submission->forceFill(['pdf_path' => 'pdfs/response.pdf'])->save();

    $html = renderResponseEmail($form, $data, $submission, $user->email);

    expect($html)->toContain(trans('messages.mail.pdf_attached_note'))
        ->and($html)->toContain(responseLink($form, $submission))
        ->and($html)->toContain(trans('messages.mail.view_response_button'))
        ->and(substr_count($html, 'class="button button-'))->toBe(1);
});

it('lets the too-large PDF download lead and keeps Formy as the lasting way to it', function () {
    Storage::fake('local');
    config(['pdf.disk' => 'local', 'pdf.email_attachment_max_bytes' => 8]);
    [$user, $form, $data, $submission] = responseLinkFixture($this, [
        'pdf_settings' => ['enabled' => true, 'attach_to_owner_email' => true],
    ]);
    Storage::disk('local')->put('pdfs/response.pdf', "%PDF-1.4\ncanned\n%%EOF");
    $submission->forceFill(['pdf_path' => 'pdfs/response.pdf'])->save();

    $html = renderResponseEmail($form, $data, $submission, $user->email);

    expect($html)->toContain(trans('messages.mail.pdf_download_button'))
        ->and($html)->not->toContain(trans('messages.mail.view_response_pdf_button'))
        ->and($html)->not->toContain(trans('messages.mail.view_response_button'))
        ->and($html)->toContain(responseLink($form, $submission))
        ->and($html)->toContain('<a href="'.responseLink($form, $submission).'" style=')
        ->and(substr_count($html, 'class="button button-'))->toBe(1);
});
