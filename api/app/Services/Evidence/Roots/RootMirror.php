<?php

namespace App\Services\Evidence\Roots;

use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Trust\PinnedTrust;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

class RootMirror
{
    public function __construct(private PinnedTrust $trust)
    {
    }

    public function latest(): ?array
    {
        $disk = Storage::disk($this->disk());
        if (! $disk->exists('evidence/roots/latest.json')) {
            return null;
        }

        $data = json_decode($disk->get('evidence/roots/latest.json'), true);

        return is_array($data) && isset($data['date'], $data['root']) ? $data : null;
    }

    public function get(string $date): ?array
    {
        $path = $this->path($date);
        $disk = Storage::disk($this->disk());
        if (! $disk->exists($path)) {
            return null;
        }

        return ['date' => $date, 'root' => $disk->get($path)];
    }

    public function store(string $date, string $jws): array
    {
        $this->verify($date, $jws);
        $disk = Storage::disk($this->disk());
        $disk->put($this->path($date), $jws);
        $disk->put('evidence/roots/latest.json', CanonicalJson::encode(['date' => $date, 'root' => $jws]));

        return ['date' => $date, 'root' => $jws];
    }

    private function verify(string $date, string $jws): void
    {
        $verified = $this->trust->verify($jws, 'formy-evidence-root+jws');
        $payload = is_object($verified->payload) && method_exists($verified->payload, 'toArray')
            ? $verified->payload->toArray()
            : $verified->payload;
        if (! is_array($payload) || ($payload['date'] ?? null) !== $date) {
            throw new RuntimeException('Root date mismatch.');
        }
    }

    private function path(string $date): string
    {
        return 'evidence/roots/' . $date . '.jws';
    }

    private function disk(): string
    {
        return (string) config('evidence.storage_disk', 'local');
    }
}
