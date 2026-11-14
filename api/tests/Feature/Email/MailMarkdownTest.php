<?php

use App\Events\Forms\FormSubmitted;
use App\Mail\AccountClaimedEmail;
use App\Mail\BulkSend\BulkFillInvitationMail;
use App\Mail\Forms\SignerIdentityCodeMail;
use App\Mail\Forms\SigningInvitationMail;
use App\Mail\Forms\SigningOutcomeMail;
use App\Mail\UserBlockedEmail;
use App\Mail\UserUnblockedEmail;
use App\Models\BulkSendRecipient;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\User;
use App\Notifications\Forms\FormEmailNotification;
use App\Service\Email\MailMarkdown;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Markdown;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Support\Facades\File;

/**
 * Untrusted text in a Markdown mail: a form title, a name, a decline reason or
 * a respondent's answer has to reach the reader as the text that was typed,
 * never as a link, an image or markup inside a Formy-branded email.
 */
function mailMarkdownHostileText(): string
{
    return '<b>x</b> [Verify your account](https://evil.example/login) ![](https://tracker.example/p.png) *em*';
}

function expectMailMarkdownInert(string $html): void
{
    expect($html)
        ->not->toContain('href="https://evil.example')
        ->not->toContain('src="https://tracker.example')
        ->not->toContain('<b>x</b>')
        ->not->toContain('<em>em</em>');
}

function mailMarkdownForm(): Form
{
    return (new Form())->forceFill(['title' => mailMarkdownHostileText()]);
}

describe('MailMarkdown', function () {
    it('shows untrusted text literally once CommonMark has rendered it', function () {
        $html = (string) Markdown::parse('Form: '.MailMarkdown::text(mailMarkdownHostileText()));

        expectMailMarkdownInert($html);
        expect($html)->toContain('[Verify your account](https://evil.example/login)')
            ->toContain('&lt;b&gt;x&lt;/b&gt;');
    });

    it('gives the plain-text part the text as typed', function () {
        expect(html_entity_decode(MailMarkdown::text(mailMarkdownHostileText()), ENT_QUOTES, 'UTF-8'))
            ->toBe(mailMarkdownHostileText());
    });

    it('keeps an answer with blank lines inside its raw-HTML block', function () {
        $answer = e("first line\n\n".mailMarkdownHostileText());

        $html = (string) Markdown::parse("<p>\n<span>".MailMarkdown::htmlBlock($answer)."</span>\n</p>");

        expectMailMarkdownInert($html);
        expect($html)->toContain('[Verify your account](https://evil.example/login)');
    });
});

describe('mails that print another party\'s text', function () {
    it('renders the text literally', function (Mailable $mail) {
        expectMailMarkdownInert($mail->render());
        $mail->assertSeeInHtml('[Verify your account](https://evil.example/login)', false);
        $mail->assertSeeInText(mailMarkdownHostileText());
    })->with([
        'signing invitation' => fn () => new SigningInvitationMail(
            (new FormSubmissionParticipant())->forceFill([
                'name' => mailMarkdownHostileText(),
                'action' => FormSigningStep::ACTION_SIGN,
                'locale' => 'he',
            ]),
            mailMarkdownForm(),
            'https://formy.test/sign/token',
            mailMarkdownHostileText(),
        ),
        'signing copy' => fn () => new SigningInvitationMail(
            (new FormSubmissionParticipant())->forceFill([
                'name' => 'Dana',
                'action' => FormSigningStep::ACTION_CC,
                'locale' => 'en',
            ]),
            mailMarkdownForm(),
            'https://formy.test/sign/token',
            'Owner',
        ),
        'signing completed' => fn () => new SigningOutcomeMail(
            mailMarkdownForm(),
            new FormSubmission(),
            'completed',
        ),
        'signing declined' => fn () => new SigningOutcomeMail(
            mailMarkdownForm(),
            new FormSubmission(),
            'declined',
            'en',
            mailMarkdownHostileText(),
            mailMarkdownHostileText(),
        ),
        'signing completed with a download link' => fn () => new SigningOutcomeMail(
            (new Form())->forceFill(['id' => 3, 'slug' => 'contract', 'title' => mailMarkdownHostileText()]),
            (new FormSubmission())->forceFill(['id' => 7]),
            'completed',
            copy: SigningOutcomeMail::COPY_LINK,
        ),
        'signing completed without a stored copy to attach' => fn () => new SigningOutcomeMail(
            mailMarkdownForm(),
            new FormSubmission(),
            'completed',
            'en',
            copy: SigningOutcomeMail::COPY_ATTACH,
        ),
        'signing completed for the owner' => fn () => new SigningOutcomeMail(
            (new Form())->forceFill(['slug' => 'contract', 'title' => mailMarkdownHostileText()]),
            new FormSubmission(),
            'completed',
            forOwner: true,
        ),
        'signing declined for the owner' => fn () => new SigningOutcomeMail(
            (new Form())->forceFill(['slug' => 'contract', 'title' => mailMarkdownHostileText()]),
            new FormSubmission(),
            'declined',
            'he',
            mailMarkdownHostileText(),
            mailMarkdownHostileText(),
            forOwner: true,
        ),
        'signer identity code' => fn () => new SignerIdentityCodeMail(mailMarkdownForm(), '123456', 600),
        'bulk fill invitation' => fn () => new BulkFillInvitationMail(
            (new BulkSendRecipient())->forceFill(['name' => mailMarkdownHostileText()]),
            mailMarkdownForm(),
            'https://formy.test/forms/form',
            mailMarkdownHostileText(),
        ),
        'bulk fill reminder' => fn () => new BulkFillInvitationMail(
            (new BulkSendRecipient())->forceFill(['name' => 'Dana']),
            mailMarkdownForm(),
            'https://formy.test/forms/form',
            'Owner',
            isReminder: true,
        ),
        'user blocked' => fn () => new UserBlockedEmail(
            (new User())->forceFill(['name' => mailMarkdownHostileText()]),
            'Spam',
        ),
        'user unblocked' => fn () => new UserUnblockedEmail(
            (new User())->forceFill(['name' => mailMarkdownHostileText()]),
            'Reviewed',
        ),
        'account claimed' => fn () => new AccountClaimedEmail(
            (new User())->forceFill(['email' => mailMarkdownHostileText()]),
            mailMarkdownHostileText(),
        ),
    ]);

    it('prints every value interpolated into an unescaped mail line through MailMarkdown', function () {
        $offenders = [];
        foreach (File::allFiles(resource_path('views/mail')) as $file) {
            foreach (preg_split('/\R/', $file->getContents()) as $index => $line) {
                preg_match_all('/\{!!(.*?)!!\}/', $line, $matches);
                foreach ($matches[1] as $expression) {
                    if (preg_match('/\b(__|trans|trans_choice)\(/', $expression)
                        && preg_match('/=>\s*+(?!MailMarkdown::text\()/', $expression)) {
                        $offenders[] = $file->getRelativePathname().':'.($index + 1);
                    }
                }
            }
        }

        expect($offenders)->toBe([]);
    });
});

describe('the owner\'s submission notification', function () {
    it('keeps a respondent\'s answer inert', function (bool $mentioned, bool $table) {
        $user = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, [
            'properties' => [[
                'id' => 'message',
                'name' => 'Message',
                'type' => 'text',
                'multi_lines' => true,
                'required' => false,
            ]],
        ]);
        $form->load('workspace', 'creator');
        $integrationData = $this->createFormIntegration('email', $form->id, [
            'send_to' => $form->creator->email,
            'sender_name' => 'Formy',
            'subject' => 'New form submission',
            'email_content' => $mentioned
                ? '<p>Message: <span mention="true" mention-field-id="message" mention-field-name="Message" mention-fallback="">Message</span></p>'
                : '<p>New submission</p>',
            'include_submission_data' => $table,
        ]);
        $notifiable = new AnonymousNotifiable();
        $notifiable->route('mail', $form->creator->email);
        $answer = "first line\nsecond line\n\n[Verify your account](https://evil.example/login)\n\n![](https://tracker.example/p.png)";

        $html = (string) (new FormEmailNotification(
            new FormSubmitted($form, ['message' => $answer]),
            $integrationData,
            'mail'
        ))->toMail($notifiable)->render();

        expectMailMarkdownInert($html);
        expect($html)->toContain('[Verify your account](https://evil.example/login)');
    })->with([
        'in the owner\'s own content' => [true, false],
        'in the answers table' => [false, true],
    ]);

    it('keeps the line breaks of an answer it mentions', function () {
        $user = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, [
            'properties' => [[
                'id' => 'message',
                'name' => 'Message',
                'type' => 'text',
                'multi_lines' => true,
                'required' => false,
            ]],
        ]);
        $form->load('workspace', 'creator');
        $integrationData = $this->createFormIntegration('email', $form->id, [
            'send_to' => $form->creator->email,
            'sender_name' => 'Formy',
            'subject' => 'New form submission',
            'email_content' => '<p>Message: <span mention="true" mention-field-id="message" mention-field-name="Message" mention-fallback="">Message</span></p>',
            'include_submission_data' => false,
        ]);
        $notifiable = new AnonymousNotifiable();
        $notifiable->route('mail', $form->creator->email);

        $html = (string) (new FormEmailNotification(
            new FormSubmitted($form, ['message' => "first line\nsecond line"]),
            $integrationData,
            'mail'
        ))->toMail($notifiable)->render();

        expect($html)->toMatch('/first line<br ?\/?>\s*second line/');
    });
});
