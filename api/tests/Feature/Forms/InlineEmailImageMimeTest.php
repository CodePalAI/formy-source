<?php

use App\Events\Forms\FormSubmitted;
use App\Notifications\Forms\FormEmailNotification;
use App\Service\Storage\FileUploadPathService;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\Mime\Email;

/**
 * The rendering tests prove the body points at `cid:...`. These prove the other
 * half: that a matching MIME part is actually on the wire. A `cid:` reference
 * with no part behind it is a broken-image icon, which is worse than the link
 * it replaced.
 */
function embedPng(): string
{
    return base64_decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    );
}

/**
 * Runs the message through the same `withSymfonyMessage` callbacks the mail
 * channel invokes at send time, and hands back the real Symfony message.
 */
function buildSymfonyEmail($test, $form, $integrationData, array $data): Email
{
    $notifiable = new AnonymousNotifiable();
    $notifiable->route('mail', $form->creator->email);

    $mailMessage = (new FormEmailNotification(new FormSubmitted($form, $data), $integrationData, 'mail'))
        ->toMail($notifiable);

    $email = new Email();

    foreach ($mailMessage->callbacks as $callback) {
        $callback($email);
    }

    return $email;
}

function makeImageForm($test)
{
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);

    $form = $test->createForm($user, $workspace, [
        'properties' => [[
            'id' => 'attachment',
            'name' => 'Attachment',
            'type' => 'files',
            'required' => false,
        ]],
    ]);

    $form->load('workspace', 'creator');

    return $form;
}

beforeEach(function () {
    Storage::fake();
});

it('puts a real image part on the message for every cid the body references', function () {
    $form = makeImageForm($this);
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, 'photo.png'), embedPng());

    $integrationData = $this->createFormIntegration('email', $form->id, [
        'send_to' => $form->creator->email,
        'sender_name' => 'Formy',
        'subject' => 'New form submission',
        'email_content' => 'New submission',
        'include_submission_data' => true,
        'embed_uploaded_images' => true,
    ]);

    $email = buildSymfonyEmail($this, $form, $integrationData, ['attachment' => ['photo.png']]);

    $parts = $email->getAttachments();

    expect($parts)->toHaveCount(1);

    $part = $parts[0];

    expect($part->getBody())->toBe(embedPng())
        ->and($part->getMediaType() . '/' . $part->getMediaSubtype())->toBe('image/png');

    // `inline`, not `attachment` — otherwise the client lists it as a download
    // beside the message instead of drawing it where the body asks.
    expect($part->asDebugString())->toContain('inline');
});

it('names the part with the same content id the body uses', function () {
    $form = makeImageForm($this);
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, 'photo.png'), embedPng());

    $integrationData = $this->createFormIntegration('email', $form->id, [
        'send_to' => $form->creator->email,
        'sender_name' => 'Formy',
        'subject' => 'New form submission',
        'email_content' => 'New submission',
        'include_submission_data' => true,
        'embed_uploaded_images' => true,
    ]);

    $notifiable = new AnonymousNotifiable();
    $notifiable->route('mail', $form->creator->email);

    $mailMessage = (new FormEmailNotification(
        new FormSubmitted($form, ['attachment' => ['photo.png']]),
        $integrationData,
        'mail'
    ))->toMail($notifiable);

    $html = $mailMessage->render();

    preg_match('/cid:(formy-[0-9a-f]{32})/', $html, $matches);
    expect($matches)->not->toBeEmpty();

    $email = new Email();
    foreach ($mailMessage->callbacks as $callback) {
        $callback($email);
    }

    // The whole mechanism hinges on these two strings agreeing.
    expect($email->getAttachments()[0]->getFilename())->toBe($matches[1]);
});

it('adds no parts when the integration did not opt in', function () {
    $form = makeImageForm($this);
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, 'photo.png'), embedPng());

    $integrationData = $this->createFormIntegration('email', $form->id, [
        'send_to' => $form->creator->email,
        'sender_name' => 'Formy',
        'subject' => 'New form submission',
        'email_content' => 'New submission',
        'include_submission_data' => true,
    ]);

    $email = buildSymfonyEmail($this, $form, $integrationData, ['attachment' => ['photo.png']]);

    expect($email->getAttachments())->toBeEmpty();
});

it('still applies the custom headers when images are inlined', function () {
    $form = makeImageForm($this);
    Storage::put(FileUploadPathService::getFileUploadPath($form->id, 'photo.png'), embedPng());

    $integrationData = $this->createFormIntegration('email', $form->id, [
        'send_to' => $form->creator->email,
        'sender_name' => 'Formy',
        'subject' => 'New form submission',
        'email_content' => 'New submission',
        'include_submission_data' => true,
        'embed_uploaded_images' => true,
    ]);

    $email = buildSymfonyEmail($this, $form, $integrationData, ['attachment' => ['photo.png']]);

    // Laravel keeps these callbacks in a list, so adding one must not displace
    // the header callback that was registered before it.
    expect($email->getHeaders()->toArray())->not->toBeEmpty();
});

it('embeds one part when the same upload answers two questions', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'first', 'name' => 'First', 'type' => 'files', 'required' => false],
            ['id' => 'second', 'name' => 'Second', 'type' => 'files', 'required' => false],
        ],
    ]);
    $form->load('workspace', 'creator');

    Storage::put(FileUploadPathService::getFileUploadPath($form->id, 'shared.png'), embedPng());

    $integrationData = $this->createFormIntegration('email', $form->id, [
        'send_to' => $user->email,
        'sender_name' => 'Formy',
        'subject' => 'New form submission',
        'email_content' => 'New submission',
        'include_submission_data' => true,
        'embed_uploaded_images' => true,
    ]);

    $email = buildSymfonyEmail($this, $form, $integrationData, [
        'first' => ['shared.png'],
        'second' => ['shared.png'],
    ]);

    // Paying twice for identical bytes would eat a budget that exists to keep
    // the message deliverable.
    expect($email->getAttachments())->toHaveCount(1);
});
