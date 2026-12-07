<?php

namespace App\Jobs\Marketing;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class SendMetaConversion implements ShouldBeEncrypted, ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public $tries = 3;

    public $timeout = 15;

    public function __construct(public array $event)
    {
    }

    public function backoff(): array
    {
        return [10, 60];
    }

    public function handle(): void
    {
        $pixelId = trim((string) config('services.meta_conversions.pixel_id'));
        $accessToken = trim((string) config('services.meta_conversions.access_token'));
        if ($pixelId === '' || $accessToken === '') {
            return;
        }

        $version = trim((string) config('services.meta_conversions.api_version', 'v23.0'));
        $payload = ['data' => [$this->event]];
        $testEventCode = trim((string) config('services.meta_conversions.test_event_code'));
        if ($testEventCode !== '') {
            $payload['test_event_code'] = $testEventCode;
        }

        $response = Http::acceptJson()
            ->asJson()
            ->withToken($accessToken)
            ->timeout(10)
            ->retry(2, 200, throw: false)
            ->post("https://graph.facebook.com/{$version}/{$pixelId}/events", $payload);

        if ($response->failed()) {
            Log::warning('Meta Conversions API returned an error', [
                'event_name' => $this->event['event_name'] ?? null,
                'event_id' => $this->event['event_id'] ?? null,
                'status' => $response->status(),
            ]);
            $response->throw();
        }
    }
}
