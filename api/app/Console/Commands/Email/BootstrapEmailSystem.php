<?php

namespace App\Console\Commands\Email;

use App\Enums\SettingsKey;
use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailTemplate;
use App\Models\Setting;
use App\Service\Email\EmailDeliverabilityGuard;
use App\Service\Email\EmailTemplateValidator;
use DomainException;
use Illuminate\Console\Command;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;

class BootstrapEmailSystem extends Command
{
    protected $signature = 'email:bootstrap
        {--activate : Install and activate the shipped email system once}
        {--status : Print activation and runtime status as JSON without changing anything}';

    protected $description = 'Initialize the shipped email system without overwriting later admin decisions';

    public function handle(EmailTemplateValidator $validator, EmailDeliverabilityGuard $guard): int
    {
        if ($this->option('status')) {
            $this->line(json_encode([
                'activation' => Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION),
                'bootstrap_enabled' => (bool) config('email.bootstrap.enabled'),
                'sender_identity_configured' => $this->identityConfigured(),
                'engagement_tracking_configured' => filled(config('mail.mailers.ses-engagement.options.ConfigurationSetName')),
                'automations_enabled' => (bool) config('email.automations.enabled'),
                'broadcasts_enabled' => (bool) config('email.broadcasts.enabled'),
                'ledger_enabled' => (bool) config('email.ledger.enabled'),
                'consent_enabled' => (bool) config('email.consent.enabled'),
                'deliverability_guard_enabled' => (bool) config('email.deliverability.enabled'),
                'sending_paused' => $guard->isPaused(),
                'templates' => EmailTemplate::query()->where('is_system', true)->pluck('status', 'key'),
                'automations' => EmailAutomation::query()->where('is_system', true)->pluck('status', 'key'),
            ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));

            return self::SUCCESS;
        }

        if (! $this->option('activate')) {
            $this->error('Use --status to inspect, or --activate to authorize the one-time rollout.');

            return self::FAILURE;
        }

        try {
            Cache::lock('email:bootstrap', 120)->block(60, function () use ($validator, $guard) {
                // This record is in the database, not the cache cleared at boot.
                // A second replica or a later deploy must not reactivate a pause.
                if (Setting::get(SettingsKey::EMAIL_SYSTEM_ACTIVATION) !== null) {
                    $this->info('Email system already initialized; admin settings left unchanged.');

                    return;
                }

                $this->assertReady($guard);

                $result = DB::transaction(fn () => $this->activate($validator));
                Log::info('Email system initialized', $result);
                $this->info('Email system initialized. No historical events replayed or campaigns sent.');
            });
        } catch (DomainException | LockTimeoutException $e) {
            $this->error('Email activation failed: '.$e->getMessage());

            return self::FAILURE;
        }

        return self::SUCCESS;
    }

    private function identityConfigured(): bool
    {
        return trim((string) config('email.sender_identity.name', config('app.name'))) !== ''
            && trim((string) config('email.sender_identity.address')) !== ''
            && filter_var(config('email.sender_identity.contact'), FILTER_VALIDATE_EMAIL) !== false;
    }

    private function assertReady(EmailDeliverabilityGuard $guard): void
    {
        if (! $this->identityConfigured()) {
            throw new DomainException('Set FORMY_EMAIL_SENDER_NAME, FORMY_EMAIL_SENDER_ADDRESS and a monitored email in FORMY_EMAIL_SENDER_CONTACT first.');
        }

        foreach (['automations', 'broadcasts', 'ledger', 'consent', 'deliverability'] as $feature) {
            if (! config('email.'.$feature.'.enabled')) {
                throw new DomainException('Cannot activate while email.'.$feature.'.enabled is off.');
            }
        }

        $transport = config('mail.mailers.'.config('mail.default').'.transport');
        if (app()->isProduction() && in_array($transport, ['array', 'log', null], true)) {
            throw new DomainException('Production activation requires a real mail transport.');
        }

        if ($guard->evaluate()['state'] !== null) {
            throw new DomainException('Sending is paused by the deliverability guard. Resolve it before activation.');
        }
    }

    private function activate(EmailTemplateValidator $validator): array
    {
        $templateKeys = $this->shippedKeys('email-templates');
        $automationKeys = $this->shippedKeys('email-automations');

        foreach (['email:templates:import', 'email:automations:import'] as $command) {
            if ($this->call($command, ['--missing-only' => true]) !== self::SUCCESS) {
                throw new DomainException($command.' failed; all bootstrap changes rolled back.');
            }
        }

        $activatedTemplates = [];
        $activatedAutomations = [];
        $skipped = [];

        $templates = EmailTemplate::withTrashed()->whereIn('key', $templateKeys)->lockForUpdate()->get()->keyBy('key');

        foreach ($templates as $template) {
            if ($template->trashed() || $template->status === EmailTemplate::STATUS_ARCHIVED) {
                $skipped[$template->key] = 'archived_or_deleted';

                continue;
            }

            if (! $template->is_system) {
                throw new DomainException('Shipped template key belongs to a custom template: '.$template->key);
            }

            if ($errors = $validator->validate($template)) {
                throw new DomainException($template->key.' failed validation: '.implode('; ', array_merge(...array_values($errors))));
            }

            if (! $template->isActive()) {
                $template->forceFill([
                    'status' => EmailTemplate::STATUS_ACTIVE,
                    'validation_errors' => null,
                    'last_validated_at' => now(),
                ])->save();
                $activatedTemplates[] = $template->key;
            }
        }

        $closed = 0;
        $automations = EmailAutomation::withTrashed()->whereIn('key', $automationKeys)
            ->with('steps')->lockForUpdate()->get();

        foreach ($automations as $automation) {
            if ($automation->trashed() || $automation->isCustomized() || $automation->status === EmailAutomation::STATUS_PAUSED) {
                $skipped[$automation->key] = 'paused_customized_or_deleted';

                continue;
            }

            if (! $automation->is_system) {
                throw new DomainException('Shipped journey key belongs to a custom journey: '.$automation->key);
            }

            if ($automation->steps->isEmpty()) {
                throw new DomainException($automation->key.' has no steps.');
            }

            foreach ($automation->steps->where('type', EmailAutomationStep::TYPE_SEND) as $step) {
                $template = $templates[$step->template_key] ?? null;

                if ($template === null || ! $template->isActive() || $template->trashed()) {
                    $skipped[$automation->key] = 'template_unavailable:'.$step->template_key;

                    continue 2;
                }

                if ($template->trigger_key !== $automation->trigger_event) {
                    throw new DomainException($automation->key.' and '.$template->key.' have incompatible triggers.');
                }
            }

            if ($automation->sends()) {
                continue;
            }

            $closed += $automation->runs()->where('status', EmailAutomationRun::STATUS_ACTIVE)->update([
                'status' => EmailAutomationRun::STATUS_EXITED,
                'exit_reason' => 'activation_without_replay',
                'next_run_at' => null,
                'completed_at' => now(),
            ]);
            $automation->update(['status' => EmailAutomation::STATUS_ACTIVE]);
            $activatedAutomations[] = $automation->key;
        }

        $result = [
            'activated_at' => now()->toIso8601String(),
            'templates_activated' => $activatedTemplates,
            'automations_activated' => $activatedAutomations,
            'shadow_runs_closed' => $closed,
            'skipped' => $skipped,
        ];
        Setting::set(SettingsKey::EMAIL_SYSTEM_ACTIVATION, $result);

        foreach ($skipped as $key => $reason) {
            $this->warn($key.' left unchanged: '.$reason);
        }

        $this->line(count($activatedTemplates).' template(s) and '.count($activatedAutomations).' automation(s) activated.');

        return $result;
    }

    private function shippedKeys(string $directory): array
    {
        $files = collect(File::files(database_path($directory)))
            ->filter(fn ($file) => $file->getExtension() === 'json');

        if ($files->isEmpty()) {
            throw new DomainException('No shipped definitions in '.$directory.'.');
        }

        return $files->map(fn ($file) => $file->getBasename('.json'))->values()->all();
    }
}
