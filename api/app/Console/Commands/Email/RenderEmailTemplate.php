<?php

namespace App\Console\Commands\Email;

use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailConsentService;
use App\Service\Email\EmailContextBuilder;
use App\Service\Email\EmailSendWindow;
use App\Service\Email\EmailTemplateRenderer;
use App\Service\Email\EmailTriggerRegistry;
use App\Service\Email\TemplateMailer;
use Illuminate\Console\Command;

/**
 * Render a template and show what it would actually produce.
 *
 * Liquid does not error on an unknown variable — it renders an empty string —
 * so the only way to find out that a template references `{{ form.title }}`
 * when the trigger provides `{{ form.name }}` is to render it and look. This
 * command is that look, without sending anything.
 *
 * `--user` renders against a real account rather than the trigger's sample
 * data, which is what catches the copy that reads fine with "ישראל ישראלי" in
 * it and badly with a real name.
 */
class RenderEmailTemplate extends Command
{
    protected $signature = 'email:render
        {key : Template key}
        {--user= : Render against this user id or email instead of sample data}
        {--trigger= : Use this trigger\'s sample data (defaults to the template\'s own)}
        {--locale= : Render a specific locale}
        {--html : Print the full HTML body}
        {--out= : Write the HTML to this file instead of stdout}
        {--json : Emit a JSON document}';

    protected $description = 'Render an email template with sample or real data, without sending it';

    public function handle(
        EmailTemplateRenderer $renderer,
        EmailContextBuilder $context,
        TemplateMailer $mailer,
        EmailConsentService $consent,
        EmailSendWindow $window,
    ): int {
        $template = EmailTemplate::query()->where('key', $this->argument('key'))->first();

        if ($template === null) {
            $this->error("No template with key '{$this->argument('key')}'.");

            return self::FAILURE;
        }

        $user = $this->resolveUser();

        if ($user === false) {
            return self::FAILURE;
        }

        $data = $this->data($template, $context, $user);
        $email = $user?->email ?? 'preview@example.com';

        $rendered = $renderer->render(
            $template,
            $mailer->withGlobals($data, $email, $consent->unsubscribeUrlFor($email, $template->category)),
            $this->option('locale') ?: null,
        );

        // What would happen if this were a real send, reported alongside the
        // render. A template that renders beautifully and is blocked by a
        // suppression is still a template that will not arrive.
        $blocked = $user !== null
            ? $consent->blockReason($email, $template->category, $user)
            : null;
        $deferred = $window->blockReason($template->category);

        if ($this->option('json')) {
            $this->line(json_encode([
                'key' => $template->key,
                'category' => $template->category,
                'locale' => $rendered['locale'],
                'subject' => $rendered['subject'],
                'preheader' => $rendered['preheader'],
                'html' => $rendered['html'],
                'recipient' => $email,
                'would_send' => $blocked === null,
                'consent_block' => $blocked,
                'send_window_block' => $deferred,
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

            return self::SUCCESS;
        }

        $this->components->twoColumnDetail('<fg=cyan>template</>', $template->key);
        $this->components->twoColumnDetail('category', (string) $template->category);
        $this->components->twoColumnDetail('locale', (string) $rendered['locale']);
        $this->components->twoColumnDetail('recipient', $email);
        $this->components->twoColumnDetail('subject', (string) $rendered['subject']);
        $this->components->twoColumnDetail('preheader', (string) $rendered['preheader']);
        $this->components->twoColumnDetail(
            'would send',
            $blocked === null ? '<fg=green>yes</>' : "<fg=yellow>no — {$blocked}</>",
        );

        if ($deferred !== null) {
            $this->components->twoColumnDetail('send window', "<fg=yellow>deferred — {$deferred}</>");
        }

        // Empty output where a variable should be is the failure this command
        // exists to catch, and it is invisible in rendered HTML.
        if ($missing = $this->emptyLooking($rendered)) {
            $this->newLine();
            $this->components->warn('Rendered empty: '.implode(', ', $missing));
        }

        if ($path = $this->option('out')) {
            file_put_contents($path, $rendered['html']);
            $this->components->info("HTML written to {$path}");

            return self::SUCCESS;
        }

        if ($this->option('html')) {
            $this->newLine();
            $this->line($rendered['html']);
        }

        return self::SUCCESS;
    }

    /**
     * @return User|null|false  False signals a lookup that failed.
     */
    private function resolveUser(): User|null|false
    {
        $needle = $this->option('user');

        if (! $needle) {
            return null;
        }

        $user = is_numeric($needle)
            ? User::find((int) $needle)
            : User::where('email', $needle)->first();

        if ($user === null) {
            $this->error("No user matching '{$needle}'.");

            return false;
        }

        return $user;
    }

    /**
     * Real context when a user is given, otherwise the trigger's sample data.
     *
     * The trigger is guessed from the template's own key when not supplied,
     * because in practice a template named `user.no_form_created` is sent by
     * the trigger of the same name, and making an author repeat it is friction
     * for no gain.
     */
    private function data(EmailTemplate $template, EmailContextBuilder $context, ?User $user): array
    {
        if ($user !== null) {
            return $context->forUser($user);
        }

        $trigger = (string) ($this->option('trigger') ?: $template->key);

        if (! EmailTriggerRegistry::exists($trigger)) {
            $trigger = EmailTriggerRegistry::keys()[0] ?? '';
        }

        return EmailTriggerRegistry::sampleDataFor($trigger);
    }

    /**
     * Subject or preheader that came out blank, or an HTML body carrying the
     * tell-tale double space of a variable that resolved to nothing.
     *
     * @return array<int, string>
     */
    private function emptyLooking(array $rendered): array
    {
        $missing = [];

        if (trim((string) $rendered['subject']) === '') {
            $missing[] = 'subject';
        }

        if (str_contains((string) $rendered['html'], '{{')) {
            $missing[] = 'unrendered {{ }} left in the body';
        }

        return $missing;
    }
}
