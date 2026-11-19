<?php

namespace App\Service\Fireberry\Returns;

use App\Models\Fireberry\FireberryCredential;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Fireberry\FireberryReturn;
use App\Models\Fireberry\FireberryTemplate;
use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerConnection;
use App\Models\Partners\PartnerEvent;
use App\Service\Fireberry\Connector\FireberryApiException;
use App\Service\Fireberry\Connector\FireberryClient;
use App\Service\Partners\Connections\PartnerConnections;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\RateLimiter;
use Throwable;

/**
 * Writing what came back to the Fireberry card, and recording how it went.
 *
 * Two ways in, one set of rules:
 *  - in the background, with the organization's token (FireberryWriteBackJob);
 *  - in the browser, by a Formy component open on that card, which writes
 *    through Fireberry's SDK as the signed-in user and reports here. The
 *    SDK cannot add a timeline note, so the note for those is added here,
 *    over REST, where the organization's token may write.
 *
 * Empty card fields are filled; a field with a different value is a
 * conflict that waits for a person; nothing is overwritten silently. Every
 * step records its own outcome, so a retry never writes twice.
 */
final class FireberryWriteBack
{
    /**
     * The organization's token writes only what someone who manages Formy
     * there sent. A sender's request waits for a person to open the card,
     * whose own Fireberry permissions then apply.
     */
    public static function sentByManager(?FillLink $link): bool
    {
        $id = $link?->sent_by_fireberry_identity_id;
        $identity = $id ? FireberryIdentity::query()->find($id) : null;

        return $identity !== null
            && $identity->status === FireberryIdentity::STATUS_ACTIVE
            && $identity->canManage();
    }

    /**
     * Background write-back with the organization's token.
     *
     * `$holdClaim` extends the caller's claim on the return and says whether
     * it still held it. It is asked right before the document and right
     * before the note: a run slow enough to lose its claim (a long PDF
     * render, Fireberry calls up to their timeouts) stops there, writing
     * neither, so a component that took the return over never sees them
     * twice.
     *
     * @param  (callable(): bool)|null  $holdClaim
     */
    public function applyBackground(FireberryReturn $return, FireberryClient $client, ?callable $holdClaim = null): void
    {
        $return->forceFill(['mode' => FireberryReturn::MODE_BACKGROUND, 'attempts' => $return->attempts + 1])->save();
        $targets = (array) $return->targets;
        $accountOfRecord = null;

        foreach ($targets as $index => $target) {
            $pending = array_filter((array) ($target['fields'] ?? []), fn ($f) => ($f['action'] ?? 'pending') === 'pending');
            if ($pending === []) {
                continue;
            }

            // The customer's card behind a deal is written only if it is the
            // one the deal points to now, whatever the send said it was.
            if (($target['target'] ?? 'self') === 'account') {
                $accountOfRecord ??= strtolower((string) (($client->readRecord((int) $return->object_type, (string) $return->record_id, ['accountid']) ?? [])['accountid'] ?? ''));
                if ($accountOfRecord === '' || $accountOfRecord !== strtolower((string) $target['record_id'])) {
                    foreach ($targets[$index]['fields'] as $f => $field) {
                        if (($field['action'] ?? 'pending') === 'pending') {
                            $targets[$index]['fields'][$f]['action'] = 'failed';
                            $targets[$index]['fields'][$f]['error'] = 'account_mismatch';
                        }
                    }
                    continue;
                }
            }

            $current = $client->readRecord((int) $target['object_type'], (string) $target['record_id'], array_column($pending, 'fb_field'));
            if ($current === null) {
                foreach ($targets[$index]['fields'] as $f => $field) {
                    if (($field['action'] ?? 'pending') === 'pending') {
                        $targets[$index]['fields'][$f]['action'] = 'failed';
                        $targets[$index]['fields'][$f]['error'] = 'record_not_found';
                    }
                }
                continue;
            }

            $updates = [];
            foreach ($targets[$index]['fields'] as $f => $field) {
                if (($field['action'] ?? 'pending') !== 'pending') {
                    continue;
                }
                $old = $current[$field['fb_field']] ?? null;
                $action = DiffEngine::decide((string) $field['fb_type'], $old, $field['value']);
                $targets[$index]['fields'][$f]['old'] = is_scalar($old) ? (string) $old : null;
                $targets[$index]['fields'][$f]['action'] = $action;
                if ($action === DiffEngine::FILLED) {
                    $updates[$field['fb_field']] = $field['value'];
                }
            }

            if ($updates !== []) {
                try {
                    $client->updateRecord((int) $target['object_type'], (string) $target['record_id'], $updates);
                } catch (FireberryApiException $exception) {
                    if ($exception->retryable() || $exception->kind === FireberryApiException::UNAUTHORIZED) {
                        throw $exception;
                    }
                    foreach ($targets[$index]['fields'] as $f => $field) {
                        if (isset($updates[$field['fb_field']]) && ($field['action'] ?? null) === DiffEngine::FILLED) {
                            $targets[$index]['fields'][$f]['action'] = 'failed';
                            $targets[$index]['fields'][$f]['error'] = $exception->kind;
                        }
                    }
                }
            }
        }

        $return->forceFill(['targets' => $targets])->save();

        if ($holdClaim !== null && ! $holdClaim()) {
            return;
        }
        $this->attachFile($return, $client);

        if ($holdClaim !== null && ! $holdClaim()) {
            return;
        }
        $this->createNote($return, $client);

        $this->finish($return);
    }

    /**
     * The browser wrote to the card and reports what happened.
     *
     * The note is not the browser's to write: Fireberry's SDK refuses to
     * create one (checked in the live CRM, 2026-10-29). It is added here
     * instead ({@see noteForComponent()}). The browser only says `skipped`
     * when its development guard refused the card; `created` from an older
     * build that wrote the note itself is kept.
     *
     * @param list<array{target:string, fb_field:string, action:string, old?:?string}> $fields
     */
    public function recordInApp(FireberryReturn $return, array $fields, ?array $file, ?array $note): void
    {
        $targets = (array) $return->targets;
        $reported = collect($fields)->filter(fn ($f) => is_array($f) && isset($f['target'], $f['fb_field'], $f['action']))
            ->keyBy(fn ($f) => $f['target'] . ':' . $f['fb_field']);

        foreach ($targets as $index => $target) {
            foreach ((array) ($target['fields'] ?? []) as $f => $field) {
                $report = $reported->get(($target['target'] ?? 'self') . ':' . $field['fb_field']);
                if ($report === null || ($field['action'] ?? 'pending') !== 'pending') {
                    continue;
                }
                if (in_array($report['action'], [DiffEngine::FILLED, DiffEngine::SAME, DiffEngine::CONFLICT, 'failed'], true)) {
                    $targets[$index]['fields'][$f]['action'] = $report['action'];
                    $targets[$index]['fields'][$f]['old'] = isset($report['old']) && is_scalar($report['old']) ? mb_substr((string) $report['old'], 0, 500) : null;
                }
            }
        }

        $updates = ['targets' => $targets, 'mode' => FireberryReturn::MODE_IN_APP];

        if (is_array($file) && in_array($file['status'] ?? null, ['attached', 'skipped', 'failed'], true) && $return->file_status === 'pending') {
            $updates['file_status'] = $file['status'];
            $updates['fb_file_id'] = isset($file['id']) ? mb_substr((string) $file['id'], 0, 64) : null;
        }
        if (is_array($note) && in_array($note['status'] ?? null, ['created', 'skipped'], true) && $return->note_status === 'pending') {
            $updates['note_status'] = $note['status'];
            $updates['fb_note_id'] = isset($note['id']) ? mb_substr((string) $note['id'], 0, 64) : null;
        }

        $claim = $return->claim_token_hash;
        $return->forceFill($updates)->save();

        $this->noteForComponent($return, $claim);

        // Let go of this component's own claim only: whoever took the return
        // over meanwhile keeps theirs.
        FireberryReturn::query()->whereKey($return->id)->where('claim_token_hash', $claim)
            ->update(['claim_token_hash' => null, 'claim_expires_at' => null]);
        $this->finish($return);
    }

    /**
     * A person decided a conflict: `update` writes the new value (with the
     * token here, or in the browser which then reports `applied`), `keep`
     * leaves the card as it is.
     *
     * @param list<array{target:string, fb_field:string, decision:string, applied?:bool}> $decisions
     */
    public function decide(FireberryReturn $return, array $decisions, string $decidedBy, ?FireberryClient $client = null): void
    {
        $targets = (array) $return->targets;

        foreach ($decisions as $decision) {
            if (! is_array($decision) || ! in_array($decision['decision'] ?? null, ['update', 'keep'], true)) {
                continue;
            }

            foreach ($targets as $index => $target) {
                if (($target['target'] ?? 'self') !== ($decision['target'] ?? null)) {
                    continue;
                }
                foreach ((array) ($target['fields'] ?? []) as $f => $field) {
                    if ($field['fb_field'] !== ($decision['fb_field'] ?? null) || ($field['action'] ?? null) !== DiffEngine::CONFLICT
                        || ! empty($field['decision'])) {
                        continue;
                    }

                    if ($decision['decision'] === 'update' && empty($decision['applied'])) {
                        if ($client === null) {
                            continue;
                        }
                        $client->updateRecord((int) $target['object_type'], (string) $target['record_id'], [$field['fb_field'] => $field['value']]);
                    }

                    $targets[$index]['fields'][$f]['decision'] = $decision['decision'];
                    $targets[$index]['fields'][$f]['decided_by'] = mb_substr($decidedBy, 0, 120);
                    $targets[$index]['fields'][$f]['decided_at'] = now()->toIso8601String();
                }
            }
        }

        $return->forceFill(['targets' => $targets])->save();
        $this->finish($return);
    }

    private function attachFile(FireberryReturn $return, FireberryClient $client): void
    {
        if ($return->file_status !== 'pending') {
            return;
        }

        $link = FillLink::query()->with('form', 'submission')->find($return->fill_link_id);
        $template = FireberryTemplate::query()->find((int) (($link?->external_ref ?? [])['template_id'] ?? 0));

        if ($link?->submission === null || $link->form === null) {
            $return->forceFill(['file_status' => 'skipped'])->save();

            return;
        }

        $bytes = ReturnDocument::bytes($link->form, $link->submission);
        if ($bytes === null) {
            return; // Retried with the next attempt.
        }

        $uploaded = $client->uploadFile(
            (int) $return->object_type,
            (string) $return->record_id,
            ReturnDocument::filename((string) ($template?->starter_key ?? 'form'), $link->submission),
            $bytes,
        );

        $return->forceFill([
            'file_status' => 'attached',
            'fb_file_id' => mb_substr((string) ($uploaded['data']['id'] ?? $uploaded['id'] ?? ''), 0, 64) ?: null,
        ])->save();
    }

    /**
     * The note for answers a component wrote, over REST with the
     * organization's token — only where that token may write anyway (what
     * a manager sent, {@see sentByManager()}). Without such a token there is
     * no note (`skipped`), and the panel claims none; a call that fails is
     * `failed`, and the panel says so.
     *
     * Written only while the component's claim still holds the return: a
     * component slow enough to lose it (a long PDF upload first) leaves the
     * note pending for whoever took the return over, so it is added once.
     */
    private function noteForComponent(FireberryReturn $return, ?string $claim): void
    {
        if ($return->note_status !== 'pending') {
            return;
        }

        $connection = $return->connection;
        $client = $connection instanceof PartnerConnection && self::sentByManager($return->fillLink()->first())
            ? FireberryClient::forConnection($connection)
            : null;

        if ($client === null) {
            $return->forceFill(['note_status' => 'skipped'])->save();

            return;
        }

        $held = FireberryReturn::query()->whereKey($return->id)->where('claim_token_hash', $claim)->update([
            'claim_expires_at' => now()->addSeconds(max(60, (int) config('fireberry.timeout_seconds', 15) + 30)),
        ]) === 1;
        if (! $held) {
            return;
        }

        // The same per-organization budget the background job spends.
        if (! RateLimiter::attempt('fireberry-api:' . $connection->id, max(4, (int) config('fireberry.writeback.calls_per_minute', 40)), fn () => true, 60)) {
            $return->forceFill(['note_status' => 'failed', 'last_error' => FireberryApiException::RATE_LIMITED])->save();

            return;
        }

        try {
            $this->createNote($return, $client);
            FireberryCredential::query()->where('partner_connection_id', $connection->id)->update(['last_used_at' => now()]);
        } catch (FireberryApiException $exception) {
            if ($exception->kind === FireberryApiException::UNAUTHORIZED) {
                $this->credentialFailed($connection, 'unauthorized');
            }
            $return->forceFill(['note_status' => 'failed', 'last_error' => $exception->kind])->save();

            return;
        } catch (Throwable $exception) {
            // The answers are already on the card and in Formy: settle the
            // return rather than leave it claimed.
            report($exception);
            $return->forceFill(['note_status' => 'failed', 'last_error' => 'note_error'])->save();

            return;
        }

        if ($return->note_status === 'pending') {
            $return->forceFill(['note_status' => 'skipped'])->save();
        }
    }

    private function createNote(FireberryReturn $return, FireberryClient $client): void
    {
        if ($return->note_status !== 'pending') {
            return;
        }

        $link = FillLink::query()->with('form')->find($return->fill_link_id);
        if ($link === null) {
            return;
        }

        $created = $client->createNote((int) $return->object_type, (string) $return->record_id, ReturnNote::html($link, $return));
        $id = $created['data']['Record']['noteid'] ?? $created['data']['noteid'] ?? null;

        $return->forceFill(['note_status' => 'created', 'fb_note_id' => is_string($id) ? mb_substr($id, 0, 64) : null])->save();
    }

    /** Settle the overall status and the funnel's "value created" moment. */
    public function finish(FireberryReturn $return): void
    {
        $fields = collect((array) $return->targets)->flatMap(fn ($t) => (array) ($t['fields'] ?? []));
        $openConflict = $fields->contains(fn ($f) => ($f['action'] ?? null) === DiffEngine::CONFLICT && empty($f['decision']));
        $pending = $fields->contains(fn ($f) => ($f['action'] ?? 'pending') === 'pending');
        $failed = $fields->contains(fn ($f) => ($f['action'] ?? null) === 'failed');

        $status = match (true) {
            $pending => $return->status,
            $openConflict => FireberryReturn::STATUS_NEEDS_APPROVAL,
            $failed || $return->file_status === 'failed' || $return->note_status === 'failed' => FireberryReturn::STATUS_PARTIALLY_APPLIED,
            default => FireberryReturn::STATUS_APPLIED,
        };

        $wrote = $fields->contains(fn ($f) => in_array($f['action'] ?? null, [DiffEngine::FILLED, DiffEngine::SAME], true)
            || ($f['decision'] ?? null) === 'update') || $return->file_status === 'attached';

        DB::transaction(function () use ($return, $status, $pending, $wrote) {
            $return->forceFill([
                'status' => $status,
                'applied_at' => ! $pending && $return->applied_at === null ? now() : $return->applied_at,
            ])->save();

            $connection = $return->connection;
            if ($connection instanceof PartnerConnection && $wrote) {
                $connections = PartnerConnections::make();
                if ($connections->markFirst($connection, 'first_write_back_at')) {
                    $connections->event(PartnerConnection::PARTNER_FIREBERRY, $connection, null, PartnerEvent::EVENT_VALUE_CREATED);
                }
                $connections->recordSync($connection);
            }
        });

        Log::info('fireberry.write_back', ['return_id' => $return->id, 'status' => $status, 'mode' => $return->mode]);
    }

    /** The organization's token stopped working: say so once, stop using it. */
    public function credentialFailed(PartnerConnection $connection, string $code): void
    {
        FireberryCredential::query()->where('partner_connection_id', $connection->id)->update([
            'status' => FireberryCredential::STATUS_INVALID,
            'last_error_at' => now(),
            'last_error_code' => $code,
        ]);
        PartnerConnections::make()->recordError($connection, 'token_' . $code);
        PartnerConnections::make()->tokenDisconnected($connection);
    }
}
