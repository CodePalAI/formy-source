<?php

namespace Tests\Helpers;

use Closure;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class DriveDeliveryFake
{
    public array $files = [];
    public array $folders = [];
    public array $uploads = [];
    public array $generated = [];
    public bool $persistUploads = true;
    public ?Closure $onUpload = null;
    public ?Closure $onRead = null;
    public ?Closure $onGenerate = null;
    public ?Closure $onFolder = null;

    public function install(): self
    {
        Http::preventStrayRequests();
        Http::fake(function (Request $request) {
            $path = parse_url($request->url(), PHP_URL_PATH);
            if ($path === '/drive/v3/files/generateIds' && $request->method() === 'GET') {
                $id = 'generated-' . (count($this->generated) + 1);
                $this->generated[] = $id;

                return $this->onGenerate ? ($this->onGenerate)($id) : Http::response(['ids' => [$id]]);
            }
            if ($path === '/upload/drive/v3/files' && $request->method() === 'POST') {
                return $this->upload($request);
            }
            if (str_starts_with($path, '/drive/v3/files/') && $request->method() === 'GET') {
                $id = rawurldecode(substr($path, strlen('/drive/v3/files/')));
                if (isset($this->folders[$id])) {
                    return Http::response($this->folders[$id]);
                }
                if ($this->onRead && ($override = ($this->onRead)($id)) !== null) {
                    return $override;
                }

                return isset($this->files[$id]) ? Http::response($this->files[$id]) : Http::response([], 404);
            }
            if ($path === '/drive/v3/files' && $request->method() === 'GET') {
                $q = $request['q'];
                foreach ($this->folders as $folder) {
                    $name = str_replace(['\\', "'"], ['\\\\', "\\'"], $folder['name']);
                    if (str_contains($q, "name = '{$name}'") && str_contains($q, "'{$folder['parents'][0]}' in parents")) {
                        return Http::response(['files' => [['id' => $folder['id']]]]);
                    }
                }

                return Http::response(['files' => []]);
            }
            if ($path === '/drive/v3/files' && $request->method() === 'POST') {
                $id = 'folder-' . (count($this->folders) + 1);
                $this->folders[$id] = $request->data() + ['id' => $id, 'trashed' => false];
                if ($this->onFolder) {
                    ($this->onFolder)($id);
                }

                return Http::response(['id' => $id]);
            }

            throw new RuntimeException('Unexpected request in synthetic Drive test.');
        });

        return $this;
    }

    private function upload(Request $request): mixed
    {
        $metadata = [];
        $body = '';
        $mime = 'application/octet-stream';
        foreach ($request->data() as $part) {
            if ($part['name'] === 'metadata') {
                $metadata = json_decode($part['contents'], true);
            } elseif ($part['name'] === 'file') {
                $body = is_resource($part['contents']) ? stream_get_contents($part['contents']) : (string) $part['contents'];
                $mime = $part['headers']['Content-Type'] ?? $mime;
            }
        }
        $id = $metadata['id'] ?? 'legacy-' . (count($this->uploads) + 1);
        $existed = isset($this->files[$id]);
        $this->uploads[] = ['metadata' => $metadata, 'body' => $body, 'id' => $id];
        if ($this->persistUploads && !$existed) {
            $this->files[$id] = [
                'id' => $id,
                'parents' => $metadata['parents'],
                'mimeType' => $mime,
                'appProperties' => $metadata['appProperties'] ?? [],
                'trashed' => false,
                'md5Checksum' => md5($body),
                'size' => (string) strlen($body),
                'webViewLink' => 'https://drive.google.com/file/d/' . $id . '/view',
            ];
        }
        if ($this->onUpload && ($override = ($this->onUpload)($id, $metadata, $body)) !== null) {
            return $override;
        }

        return $existed ? Http::response([], 409) : Http::response([
            'id' => $id,
            'webViewLink' => 'https://drive.google.com/file/d/' . $id . '/view',
        ]);
    }
}
