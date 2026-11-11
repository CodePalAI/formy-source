<?php

namespace App\Console\Commands\Email;

use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailSegment;
use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailAudienceResolver;
use App\Service\Email\EmailBroadcastDispatcher;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;

/**
 * The campaign surface for something that has no browser.
 *
 * Templates and automations already have import/export/dry-run commands, so an
 * agent can build and verify a journey end to end. Broadcasts had nothing: the
 * only way to send one was to click through the panel, which put the highest-
 * volume, least-reversible action in the product out of reach of the same
 * automation that can safely do everything else.
 *
 * The shape is deliberately the same as the other agent commands — a `--json`
 * document on every subcommand, machine-readable failures, and nothing sent
 * without an explicit confirmation.
 */
class ManageEmailBroadcasts extends Command
{
    protected $signature = 'email:broadcasts
        {action : list|show|preview|create|send|pause|stop}
        {target? : Broadcast uuid, or a .json file for create}
        {--json : Emit a JSON document}
        {--confirm : Required by send: acknowledges that real email goes out}
        {--limit=25 : Sample size for preview}';

    protected $description = 'Inspect, build and send email broadcasts from the command line';

    public function handle(EmailAudienceResolver $audience, EmailBroadcastDispatcher $dispatcher): int
    {
        return match ((string) $this->argument('action')) {
            'list' => $this->list(),
            'show' => $this->show($audience),
            'preview' => $this->preview($audience),
            'create' => $this->create($audience),
            'send' => $this->send($dispatcher, $audience),
            'pause' => $this->transition($dispatcher, 'pause'),
            'stop' => $this->transition($dispatcher, 'stop'),
            default => $this->unknownAction(),
        };
    }

    private function unknownAction(): int
    {
        $this->error('Unknown action. Use one of: list, show, preview, create, send, pause, stop.');

        return self::FAILURE;
    }

    private function list(): int
    {
        $rows = EmailBroadcast::query()
            ->orderByDesc('id')
            ->limit(100)
            ->get()
            ->map(fn (EmailBroadcast $b) => [
                'uuid' => $b->uuid,
                'name' => $b->name,
                'status' => $b->status,
                'template_key' => $b->template_key,
                'total_recipients' => (int) $b->total_recipients,
                'sent_count' => (int) $b->sent_count,
                'failed_count' => (int) $b->failed_count,
                'skipped_count' => (int) $b->skipped_count,
                'scheduled_at' => $b->scheduled_at?->toIso8601String(),
                'completed_at' => $b->completed_at?->toIso8601String(),
            ])
            ->all();

        return $this->emit(['broadcasts' => $rows], function () use ($rows) {
            if ($rows === []) {
                $this->info('No broadcasts yet.');

                return;
            }

            $this->table(
                ['UUID', 'Name', 'Status', 'Template', 'Sent / Total'],
                array_map(fn (array $r) => [
                    $r['uuid'],
                    $r['name'],
                    $r['status'],
                    $r['template_key'],
                    $r['sent_count'].' / '.$r['total_recipients'],
                ], $rows)
            );
        });
    }

    private function show(EmailAudienceResolver $audience): int
    {
        $broadcast = $this->find();

        if ($broadcast === null) {
            return self::FAILURE;
        }

        $payload = [
            'uuid' => $broadcast->uuid,
            'name' => $broadcast->name,
            'description' => $broadcast->description,
            'status' => $broadcast->status,
            'template_key' => $broadcast->template_key,
            'segment' => $broadcast->segment?->only(['uuid', 'name']),
            'audience_filter' => $broadcast->audience(),
            'audience_count' => $audience->count($broadcast->audience()),
            'throttle_per_minute' => (int) $broadcast->throttle_per_minute,
            'total_recipients' => (int) $broadcast->total_recipients,
            'sent_count' => (int) $broadcast->sent_count,
            'failed_count' => (int) $broadcast->failed_count,
            'skipped_count' => (int) $broadcast->skipped_count,
            'stopped_reason' => $broadcast->stopped_reason,
            'started_at' => $broadcast->started_at?->toIso8601String(),
            'completed_at' => $broadcast->completed_at?->toIso8601String(),
            'blockers' => $this->blockers($broadcast, $audience),
        ];

        return $this->emit($payload, function () use ($payload) {
            foreach ($payload as $key => $value) {
                if (is_array($value)) {
                    $value = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                }

                $this->line(str_pad($key, 22).': '.($value ?? '—'));
            }
        });
    }

    /**
     * Resolve an audience without creating anything.
     *
     * The question an agent has to be able to answer before it commits to a
     * campaign — "who exactly does this reach" — was only answerable by saving
     * a draft and looking at the screen.
     */
    private function preview(EmailAudienceResolver $audience): int
    {
        $target = (string) $this->argument('target');
        $filter = $this->filterFor($target, $audience);

        if ($filter === null) {
            return self::FAILURE;
        }

        $payload = [
            'filter' => $filter,
            'count' => $audience->count($filter),
            'sample' => $audience->sample($filter, max(1, (int) $this->option('limit'))),
        ];

        return $this->emit($payload, function () use ($payload) {
            $this->info($payload['count'].' recipient(s).');

            foreach ($payload['sample'] as $row) {
                $this->line('  '.($row['email'] ?? '?').'  '.($row['name'] ?? ''));
            }
        });
    }

    private function create(EmailAudienceResolver $audience): int
    {
        $path = (string) $this->argument('target');

        if ($path === '' || ! File::exists($path)) {
            $this->error('Pass a path to a .json file describing the broadcast.');
            $this->line('Shape: {"name":…, "template_key":…, "segment_key":…|"audience_filter":{…}, "throttle_per_minute":…, "context":{…}}');

            return self::FAILURE;
        }

        $document = json_decode((string) File::get($path), true);

        if (! is_array($document)) {
            $this->error('Not valid JSON: '.$path);

            return self::FAILURE;
        }

        $errors = $this->validateDocument($document, $audience);

        if ($errors !== []) {
            return $this->emit(['ok' => false, 'errors' => $errors], function () use ($errors) {
                foreach ($errors as $error) {
                    $this->error('  '.$error);
                }
            }, self::FAILURE);
        }

        $segment = isset($document['segment_key'])
            ? EmailSegment::query()->where('key', $document['segment_key'])->first()
            : null;

        $broadcast = EmailBroadcast::create([
            'name' => $document['name'],
            'description' => $document['description'] ?? null,
            'template_key' => $document['template_key'],
            'email_segment_id' => $segment?->id,
            'audience_filter' => $segment === null ? ($document['audience_filter'] ?? []) : null,
            'status' => EmailBroadcast::STATUS_DRAFT,
            'throttle_per_minute' => (int) ($document['throttle_per_minute']
                ?? config('email.broadcasts.default_throttle_per_minute', 60)),
            'context' => $document['context'] ?? null,
        ]);

        // Created as a draft on purpose. An agent that can create and send in
        // one step can send by accident, and a broadcast is the one action here
        // with no undo once it leaves the building.
        return $this->emit([
            'ok' => true,
            'uuid' => $broadcast->uuid,
            'status' => $broadcast->status,
            'audience_count' => $audience->count($broadcast->audience()),
        ], function () use ($broadcast) {
            $this->info('Created draft '.$broadcast->uuid.'.');
            $this->line('Review it, then: php artisan email:broadcasts send '.$broadcast->uuid.' --confirm');
        });
    }

    private function send(EmailBroadcastDispatcher $dispatcher, EmailAudienceResolver $audience): int
    {
        $broadcast = $this->find();

        if ($broadcast === null) {
            return self::FAILURE;
        }

        $blockers = $this->blockers($broadcast, $audience);

        if ($blockers !== []) {
            return $this->emit(['ok' => false, 'errors' => $blockers], function () use ($blockers) {
                foreach ($blockers as $blocker) {
                    $this->error('  '.$blocker);
                }
            }, self::FAILURE);
        }

        if (! $this->option('confirm')) {
            $count = $audience->count($broadcast->audience());

            return $this->emit([
                'ok' => false,
                'errors' => ['confirmation required'],
                'would_send_to' => $count,
            ], function () use ($count, $broadcast) {
                $this->warn('This would email '.$count.' recipient(s). Re-run with --confirm.');
                $this->line('  php artisan email:broadcasts send '.$broadcast->uuid.' --confirm');
            }, self::FAILURE);
        }

        $dispatcher->start($broadcast);
        $broadcast->refresh();

        return $this->emit([
            'ok' => true,
            'uuid' => $broadcast->uuid,
            'status' => $broadcast->status,
            'total_recipients' => (int) $broadcast->total_recipients,
            'sent_count' => (int) $broadcast->sent_count,
        ], function () use ($broadcast) {
            $this->info('Sending: '.$broadcast->sent_count.' / '.$broadcast->total_recipients.'.');
        });
    }

    private function transition(EmailBroadcastDispatcher $dispatcher, string $action): int
    {
        $broadcast = $this->find();

        if ($broadcast === null) {
            return self::FAILURE;
        }

        $action === 'pause'
            ? $dispatcher->pause($broadcast)
            : $dispatcher->stop($broadcast, 'stopped from the command line');

        $broadcast->refresh();

        return $this->emit([
            'ok' => true,
            'uuid' => $broadcast->uuid,
            'status' => $broadcast->status,
        ], fn () => $this->info($broadcast->name.' is now '.$broadcast->status.'.'));
    }

    /**
     * Everything that would make a send fail or misfire, named at once.
     *
     * @return array<int, string>
     */
    private function blockers(EmailBroadcast $broadcast, EmailAudienceResolver $audience): array
    {
        $errors = [];
        $template = $broadcast->template();

        if ($template === null) {
            $errors[] = 'template "'.$broadcast->template_key.'" does not exist';
        } elseif ($template->status !== EmailTemplate::STATUS_ACTIVE) {
            $errors[] = 'template "'.$broadcast->template_key.'" is '.$template->status.', not active';
        }

        $filter = $broadcast->audience();

        if ($filter === [] || $audience->count($filter) < 1) {
            $errors[] = 'the audience resolves to nobody';
        }

        if (! in_array($broadcast->status, [
            EmailBroadcast::STATUS_DRAFT,
            EmailBroadcast::STATUS_SCHEDULED,
            EmailBroadcast::STATUS_PAUSED,
        ], true)) {
            $errors[] = 'a broadcast that is '.$broadcast->status.' cannot be started';
        }

        return $errors;
    }

    /**
     * @return array<int, string>
     */
    private function validateDocument(array $document, EmailAudienceResolver $audience): array
    {
        $errors = [];

        if (! is_string($document['name'] ?? null) || trim($document['name']) === '') {
            $errors[] = 'missing "name"';
        }

        $templateKey = $document['template_key'] ?? null;

        if (! is_string($templateKey) || $templateKey === '') {
            $errors[] = 'missing "template_key"';
        } elseif (! EmailTemplate::query()->where('key', $templateKey)->exists()) {
            $errors[] = 'no template with key "'.$templateKey.'"';
        }

        $segmentKey = $document['segment_key'] ?? null;

        if ($segmentKey !== null && ! EmailSegment::query()->where('key', $segmentKey)->exists()) {
            $errors[] = 'no segment with key "'.$segmentKey.'"';
        }

        if ($segmentKey === null && ($document['audience_filter'] ?? []) === []) {
            $errors[] = 'give either "segment_key" or a non-empty "audience_filter"';
        }

        if ($unknown = $audience->unknownKeys((array) ($document['audience_filter'] ?? []))) {
            $errors[] = 'unknown audience filters: '.implode(', ', $unknown);
        }

        return $errors;
    }

    private function filterFor(string $target, EmailAudienceResolver $audience): ?array
    {
        if ($target === '') {
            $this->error('Pass a broadcast uuid, a segment key, or a .json file holding an audience filter.');

            return null;
        }

        if (Str::isUuid($target) && ($broadcast = EmailBroadcast::query()->where('uuid', $target)->first())) {
            return $broadcast->audience();
        }

        if ($segment = EmailSegment::query()->where('key', $target)->first()) {
            return (array) ($segment->filter ?? []);
        }

        if (File::exists($target)) {
            $document = json_decode((string) File::get($target), true);
            $filter = is_array($document)
                ? (array) ($document['audience_filter'] ?? $document)
                : [];

            if ($unknown = $audience->unknownKeys($filter)) {
                $this->error('Unknown audience filters: '.implode(', ', $unknown));

                return null;
            }

            return $filter;
        }

        $this->error('Nothing matched "'.$target.'".');

        return null;
    }

    private function find(): ?EmailBroadcast
    {
        $uuid = (string) $this->argument('target');
        $broadcast = Str::isUuid($uuid)
            ? EmailBroadcast::query()->where('uuid', $uuid)->first()
            : null;

        if ($broadcast === null) {
            $this->error('No broadcast with uuid "'.$uuid.'".');
        }

        return $broadcast;
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function emit(array $payload, callable $human, int $exit = self::SUCCESS): int
    {
        if ($this->option('json')) {
            $this->line((string) json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

            return $exit;
        }

        $human();

        return $exit;
    }
}
