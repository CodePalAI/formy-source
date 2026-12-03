<?php

namespace App\Console\Commands\Email;

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailAudienceResolver;
use App\Service\Email\EmailConditionRegistry;
use App\Service\Email\EmailConsentService;
use App\Service\Email\EmailSendWindow;
use App\Service\Email\EmailTriggerRegistry;
use Illuminate\Console\Command;

/**
 * Everything an author needs to write a template, an automation or a segment,
 * printed from the code that enforces it.
 *
 * This is the command an agent runs first. The alternative is reading five PHP
 * files to find out which variables `form.no_responses` exposes, and the
 * failure mode of guessing is a template that renders `{{ form.name }}` as an
 * empty string in somebody's inbox — Liquid does not error on an unknown
 * variable, so nothing else would catch it.
 *
 * `--json` exists because the point is machine consumption. The table output
 * is for humans skimming; the JSON is the contract.
 */
class DescribeEmailCatalog extends Command
{
    protected $signature = 'email:catalog
        {section=all : One of triggers, conditions, filters, categories, templates, all}
        {--trigger= : Show the full variable list for a single trigger}
        {--json : Emit JSON instead of tables}';

    protected $description = 'Describe the email trigger, condition, audience-filter and template catalogues';

    public function handle(
        EmailAudienceResolver $audience,
        EmailConsentService $consent,
        EmailSendWindow $window,
    ): int {
        $section = (string) $this->argument('section');

        if ($key = $this->option('trigger')) {
            return $this->describeTrigger((string) $key);
        }

        $sections = [
            'triggers' => fn () => $this->triggers(),
            'conditions' => fn () => $this->conditions(),
            'filters' => fn () => $this->filters($audience),
            'categories' => fn () => $this->categories($consent, $window),
            'templates' => fn () => $this->templates(),
        ];

        if ($section !== 'all' && ! isset($sections[$section])) {
            $this->error("Unknown section '{$section}'. Try: ".implode(', ', array_keys($sections)).', all.');

            return self::FAILURE;
        }

        $wanted = $section === 'all' ? $sections : [$section => $sections[$section]];
        $payload = [];

        foreach ($wanted as $name => $resolve) {
            $payload[$name] = $resolve();
        }

        if ($this->option('json')) {
            $this->line($this->encode($section === 'all' ? $payload : $payload[$section]));

            return self::SUCCESS;
        }

        foreach ($payload as $name => $rows) {
            $this->components->twoColumnDetail("<fg=cyan>{$name}</>", (string) count($rows));

            if ($rows === []) {
                $this->line('  (none)');

                continue;
            }

            $this->table(array_keys(reset($rows)), array_map(
                fn (array $row) => array_map(fn ($value) => is_array($value)
                    ? implode(', ', array_map('strval', $value))
                    : (string) $value, $row),
                $rows,
            ));
        }

        return self::SUCCESS;
    }

    /**
     * One trigger in full, including every variable a template may reference.
     *
     * Separate from the list because the variable table is the thing an author
     * actually needs and it is far too wide to repeat for thirteen triggers.
     */
    private function describeTrigger(string $key): int
    {
        $trigger = EmailTriggerRegistry::find($key);

        if ($trigger === null) {
            $this->error("Unknown trigger '{$key}'.");
            $this->line('Known triggers: '.implode(', ', EmailTriggerRegistry::keys()));

            return self::FAILURE;
        }

        $variables = [];

        foreach (EmailTriggerRegistry::variablesFor($key) as $name => $meta) {
            $variables[] = [
                'variable' => '{{ '.$name.' }}',
                'label' => $meta['label'] ?? '',
                'sample' => is_array($meta['sample'] ?? null)
                    ? json_encode($meta['sample'], JSON_UNESCAPED_UNICODE)
                    : (string) ($meta['sample'] ?? ''),
            ];
        }

        if ($this->option('json')) {
            $this->line($this->encode([
                'key' => $key,
                'label' => $trigger['label'] ?? '',
                'description' => $trigger['description'] ?? '',
                'category' => $trigger['category'] ?? '',
                'subject' => $trigger['subject'] ?? '',
                'roots' => EmailTriggerRegistry::rootsFor($key),
                'variables' => EmailTriggerRegistry::variablesFor($key),
                'sample_data' => EmailTriggerRegistry::sampleDataFor($key),
            ]));

            return self::SUCCESS;
        }

        $this->components->twoColumnDetail('<fg=cyan>trigger</>', $key);
        $this->components->twoColumnDetail('label', (string) ($trigger['label'] ?? ''));
        $this->components->twoColumnDetail('description', (string) ($trigger['description'] ?? ''));
        $this->components->twoColumnDetail('category', (string) ($trigger['category'] ?? ''));
        $this->components->twoColumnDetail('roots', implode(', ', EmailTriggerRegistry::rootsFor($key)));
        $this->newLine();
        $this->table(['variable', 'label', 'sample'], array_map('array_values', $variables));

        return self::SUCCESS;
    }

    private function triggers(): array
    {
        return array_map(fn (string $key) => [
            'key' => $key,
            'category' => EmailTriggerRegistry::find($key)['category'] ?? '',
            'subject' => EmailTriggerRegistry::find($key)['subject'] ?? '',
            'variables' => count(EmailTriggerRegistry::variablesFor($key)),
            'label' => EmailTriggerRegistry::find($key)['label'] ?? '',
        ], EmailTriggerRegistry::keys());
    }

    private function conditions(): array
    {
        return array_map(fn (string $key) => [
            'key' => $key,
            'label' => EmailConditionRegistry::all()[$key]['label'] ?? '',
            'description' => EmailConditionRegistry::all()[$key]['description'] ?? '',
        ], EmailConditionRegistry::keys());
    }

    private function filters(EmailAudienceResolver $audience): array
    {
        $rows = [];

        foreach ($audience->catalog() as $key => $spec) {
            $rows[] = [
                'key' => $key,
                'type' => $spec['type'],
                'label' => $spec['label'],
                'options' => $spec['options'] ?? ($spec['unit'] ?? ''),
            ];
        }

        return $rows;
    }

    /**
     * Categories matter more than they look: the category decides whether a
     * person may decline the mail, and whether the send waits for quiet hours
     * and Shabbat to pass. Both are read from the services that enforce them,
     * so this table cannot drift from behaviour.
     */
    private function categories(EmailConsentService $consent, EmailSendWindow $window): array
    {
        return array_map(fn (string $category) => [
            'category' => $category,
            'can_opt_out' => $consent->isOptional($category) ? 'yes' : 'no',
            'obeys_send_window' => $window->applies($category) ? 'yes' : 'no',
        ], EmailMessage::CATEGORIES);
    }

    private function templates(): array
    {
        return EmailTemplate::query()
            ->orderBy('key')
            ->get(['key', 'name', 'category', 'status'])
            ->map(fn (EmailTemplate $template) => [
                'key' => $template->key,
                'category' => $template->category,
                'status' => $template->status,
                'name' => $template->name,
            ])
            ->all();
    }

    private function encode(mixed $value): string
    {
        return json_encode($value, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
}
