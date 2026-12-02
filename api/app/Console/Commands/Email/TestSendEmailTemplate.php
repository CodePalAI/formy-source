<?php

namespace App\Console\Commands\Email;

use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailContextBuilder;
use App\Service\Email\EmailTriggerRegistry;
use App\Service\Email\TemplateMailer;
use Illuminate\Console\Command;

/**
 * Send one real email to one chosen address.
 *
 * Deliberately separate from `email:render`: rendering is free and safe, and
 * sending is neither, so they should not be the same command with a flag. The
 * things this catches that a render cannot are the ones that only exist in
 * transit — a subject that a client truncates, a layout that Outlook breaks,
 * an image the CDN does not serve.
 *
 * There is deliberately no `--force`. Consent has no bypass anywhere else in
 * this system, and a flag that mails somebody who unsubscribed would be the
 * one exception that makes the guarantee untrue. Somebody who wants to see a
 * template they have opted out of wants `email:render --html`, which needs no
 * recipient at all.
 */
class TestSendEmailTemplate extends Command
{
    protected $signature = 'email:test-send
        {key : Template key}
        {--to= : Recipient address (defaults to the --user account)}
        {--user= : Build context from this user id or email}
        {--locale= : Send a specific locale}';

    protected $description = 'Send a single email from a template to a chosen address';

    public function handle(TemplateMailer $mailer, EmailContextBuilder $context): int
    {
        $template = EmailTemplate::query()->where('key', $this->argument('key'))->first();

        if ($template === null) {
            $this->error("No template with key '{$this->argument('key')}'.");

            return self::FAILURE;
        }

        $user = null;

        if ($needle = $this->option('user')) {
            $user = is_numeric($needle)
                ? User::find((int) $needle)
                : User::where('email', $needle)->first();

            if ($user === null) {
                $this->error("No user matching '{$needle}'.");

                return self::FAILURE;
            }
        }

        $to = (string) ($this->option('to') ?: $user?->email ?: '');

        if ($to === '' || ! filter_var($to, FILTER_VALIDATE_EMAIL)) {
            $this->error('Pass a valid --to address, or a --user whose account has one.');

            return self::FAILURE;
        }

        $data = $user !== null
            ? $context->forUser($user)
            : EmailTriggerRegistry::sampleDataFor(
                EmailTriggerRegistry::exists($template->key)
                    ? $template->key
                    : (EmailTriggerRegistry::keys()[0] ?? '')
            );

        $category = $template->category;

        $sent = $mailer->send(
            $template,
            $to,
            $data,
            $user,
            $this->option('locale') ?: null,
            '[TEST] ',
            // Same reasoning as a broadcast seed send: this is the tool for
            // diagnosing a paused system, so the pause must not disable it.
            bypassDeliverabilityGuard: true,
            // A diagnostic somebody typed is requested, by the only person it
            // concerns. Left to default it would be judged proactive and, once
            // the transport gate is enforcing, cancelled — turning the tool for
            // diagnosing email into one more thing that silently does nothing.
            initiation: \App\Models\Email\EmailMessage::INITIATION_REQUESTED,
        );

        if (! $sent) {
            // Naming the fix matters: the alternative is a developer
            // concluding the template is broken when consent worked exactly
            // as designed.
            $this->components->error(
                "Not sent: {$to} is suppressed or unsubscribed for '{$category}'."
            );
            $this->line('Use a different --to, clear the suppression at <fg=cyan>/admin/emails/suppressions</>,');
            $this->line("or preview without sending: <fg=cyan>php artisan email:render {$template->key} --html</>");

            return self::FAILURE;
        }

        $this->components->info("Sent '{$template->key}' to {$to}.");
        $this->components->twoColumnDetail('category', (string) $category);
        $this->components->twoColumnDetail('context', $user !== null ? "user #{$user->id}" : 'sample data');
        $this->line('Find it in the ledger: <fg=cyan>/admin/emails</> filtered to '.$to);

        return self::SUCCESS;
    }
}
