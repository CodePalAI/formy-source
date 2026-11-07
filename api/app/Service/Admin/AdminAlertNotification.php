<?php

namespace App\Service\Admin;

use App\Mail\AdminAlertMail;
use App\Models\AdminAlert;
use App\Models\AdminAlertDelivery;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpPrivateExecutionFailure;
use App\Service\Mcp\Observability\McpPrivateQueueDispatch;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

final class AdminAlertNotification
{
    public function assertConfigured(): void
    {
        $this->recipients();
        app(AdminAlertMailManager::class)->assertConfigured();
    }

    public function enqueue(AdminAlert $alert): void
    {
        $hash = hash('sha256', 'admin-alert-v1:'.$alert->id.':'.$alert->severity);
        $delivery = AdminAlertDelivery::query()->where('intent_hash', $hash)->first();
        if ($delivery === null) {
            $delivery = AdminAlertDelivery::unguarded(fn () => AdminAlertDelivery::query()->createOrFirst(
                ['intent_hash' => $hash],
                [
                    'id' => (string) Str::uuid(), 'alert_id' => $alert->id, 'state' => 'pending',
                    'expires_at' => now()->addDays(7), 'retain_until' => now()->addDays(30),
                ],
            ));
        }
        $id = $delivery->id;
        DB::afterCommit(static function () use ($id): void {
            app(McpPrivateExecution::class)->run(static function () use ($id): void {
                app(self::class)->dispatch($id);
            });
        });
    }

    public function dispatch(string $id): void
    {
        $dispatch = DB::transaction(static function () use ($id): bool {
            $delivery = AdminAlertDelivery::query()->lockForUpdate()->findOrFail($id);
            if ($delivery->state !== 'pending' || $delivery->dispatches >= 3 || $delivery->erased_at !== null
                || $delivery->expires_at->lte(now())
                || ($delivery->last_dispatched_at !== null && $delivery->last_dispatched_at->gt(now()->subMinute()))) {
                return false;
            }
            $delivery->forceFill([
                'dispatches' => $delivery->dispatches + 1, 'last_dispatched_at' => now(),
            ])->save();

            return true;
        });
        if (! $dispatch) {
            return;
        }
        try {
            app(McpPrivateQueueDispatch::class)->dispatchAdminAlert($id);
        } catch (McpPrivateExecutionFailure $failure) {
            // The intent is already committed; maintenance may re-enqueue it,
            // but only the separate atomic attempt gate can authorize a send.
            Log::channel('exceptions')->error($failure->event->message, ['mcp' => $failure->event]);
        }
    }

    public function send(string $id): void
    {
        $delivery = AdminAlertDelivery::query()->findOrFail($id);
        if ($delivery->state !== 'pending' || $delivery->attempted_at !== null) {
            $this->recover($id);

            return;
        }
        if ($delivery->erased_at !== null || $delivery->expires_at->lte(now()) || $delivery->alert_id === null) {
            $this->failUnattempted($id, 'target_unavailable');

            return;
        }
        try {
            $alert = AdminAlert::findOrFail($delivery->alert_id);
            $recipients = $this->recipients();
            $manager = app(AdminAlertMailManager::class);
            $mailer = $manager->mailer();
            $mail = (new AdminAlertMail($alert))->to($recipients);
            if (strlen($mail->renderForNativeDelivery($mailer)) > 262144) {
                throw new RuntimeException('The native alert body exceeds its limit.');
            }
        } catch (Throwable $exception) {
            AdminAlertDelivery::query()->whereKey($id)->whereNull('attempted_at')->where('state', 'pending')
                ->update(['failure_code' => 'before_attempt', 'updated_at' => now()]);
            throw $exception;
        }
        $claimed = DB::transaction(static function () use ($id): bool {
            $current = AdminAlertDelivery::query()->lockForUpdate()->findOrFail($id);
            if ($current->state !== 'pending' || $current->attempted_at !== null || $current->erased_at !== null
                || $current->expires_at->lte(now()) || $current->alert_id === null
                || ! AdminAlert::whereKey($current->alert_id)->exists()) {
                return false;
            }
            $current->forceFill(['state' => 'sending', 'attempted_at' => now(), 'failure_code' => null])->save();

            return true;
        });
        if (! $claimed) {
            return;
        }
        try {
            $sent = $mailer->sendNow($mail);
        } catch (Throwable $exception) {
            $this->finish($id, 'uncertain', 'transport_unknown');
            throw $exception;
        }
        if ($sent === null) {
            $this->finish($id, 'failed', 'send_refused');
            throw new RuntimeException('The native alert send was refused.');
        }
        $this->finish($id, 'accepted');
    }

    public function maintain(int $limit): array
    {
        if ($limit < 1 || $limit > 1000) {
            throw new RuntimeException('The native alert maintenance limit is invalid.');
        }
        $ids = AdminAlertDelivery::query()->whereNull('erased_at')->where(function ($query): void {
            $query->where(fn ($pending) => $pending->where('state', 'pending')
                ->where(fn ($due) => $due->where('expires_at', '<=', now())
                    ->orWhere(fn ($retry) => $retry->where('dispatches', '<', 3)
                        ->where(fn ($time) => $time->whereNull('last_dispatched_at')->orWhere('last_dispatched_at', '<=', now()->subMinute())))))
                ->orWhere(fn ($sending) => $sending->where('state', 'sending')->where('attempted_at', '<=', now()->subMinutes(2)))
                ->orWhere('retain_until', '<=', now());
        })->orderBy('created_at')->limit($limit)->pluck('id');
        $counts = ['examined' => $ids->count(), 'uncertain' => 0, 'erased' => 0];
        foreach ($ids as $id) {
            $dispatch = DB::transaction(function () use ($id, &$counts): bool {
                $delivery = AdminAlertDelivery::query()->lockForUpdate()->findOrFail($id);
                $this->recover($id);
                $delivery->refresh();
                $counts['uncertain'] += $delivery->state === 'uncertain' ? 1 : 0;
                if ($delivery->retain_until->lte(now())) {
                    $delivery->forceFill([
                        'alert_id' => null, 'erased_at' => now(),
                        'state' => $delivery->state === 'pending' ? 'failed' : $delivery->state,
                        'failure_code' => $delivery->state === 'pending' ? 'expired' : $delivery->failure_code,
                    ])->save();
                    $counts['erased']++;

                    return false;
                }
                if ($delivery->state === 'pending' && $delivery->expires_at->lte(now())) {
                    $this->failUnattempted($id, 'expired');

                    return false;
                }

                return $delivery->state === 'pending';
            });
            if ($dispatch) {
                $this->dispatch($id);
            }
        }

        return $counts;
    }

    private function recipients(): array
    {
        $configured = config('formy.moderation.recipient');
        if ($configured !== null && ! is_string($configured)) {
            throw new NativeAlertConfigurationException();
        }
        $recipients = is_string($configured) && trim($configured) !== ''
            ? explode(',', $configured) : config('opnform.admin_emails', []);
        if (! is_array($recipients) || ! array_is_list($recipients) || $recipients === [] || count($recipients) > 50) {
            throw new NativeAlertConfigurationException();
        }
        $result = [];
        foreach ($recipients as $recipient) {
            if (! is_string($recipient) || strlen($recipient) > 320 || ! filter_var(trim($recipient), FILTER_VALIDATE_EMAIL)) {
                throw new NativeAlertConfigurationException();
            }
            $result[] = trim($recipient);
        }

        return array_values(array_unique($result));
    }

    private function recover(string $id): void
    {
        AdminAlertDelivery::query()->whereKey($id)->where('state', 'sending')
            ->where('attempted_at', '<=', now()->subMinutes(2))->update([
                'state' => 'uncertain', 'failure_code' => 'abandoned_attempt', 'completed_at' => now(), 'updated_at' => now(),
            ]);
    }

    private function finish(string $id, string $state, ?string $code = null): void
    {
        AdminAlertDelivery::query()->whereKey($id)->whereIn('state', ['sending', 'uncertain'])->update([
            'state' => $state, 'failure_code' => $code, 'completed_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function failUnattempted(string $id, string $code): void
    {
        AdminAlertDelivery::query()->whereKey($id)->where('state', 'pending')->whereNull('attempted_at')->update([
            'state' => 'failed', 'failure_code' => $code, 'completed_at' => now(), 'updated_at' => now(),
        ]);
        Log::warning('Native operator notification was not attempted.');
    }
}
