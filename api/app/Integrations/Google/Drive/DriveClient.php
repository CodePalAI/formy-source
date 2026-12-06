<?php

namespace App\Integrations\Google\Drive;

use App\Integrations\Google\GoogleOAuthClient;
use App\Models\OAuthProvider;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\RequestException;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * Folder resolution and streamed uploads, including recoverable binary uploads.
 *
 * Spoken to over REST rather than through `google/apiclient-services`, which
 * this project prunes to Sheets alone (see the `google/apiclient-services`
 * block in composer.json). Pulling the Drive service back in would add a large
 * generated surface to every deploy to express three requests that are a few
 * lines each.
 *
 * The scope is `drive.file`, which Formy already holds for Sheets — so no
 * existing customer is asked to consent again, and the integration can only
 * ever see files it created itself. That is also why the destination is a
 * folder Formy makes rather than one the owner picks out of their Drive: with
 * this scope, their own folders are invisible to us. The same constraint the
 * spreadsheet picker lives under, for the same reason.
 */
class DriveClient
{
    private const FOLDER_MIME = 'application/vnd.google-apps.folder';

    /**
     * A resolved folder id is stable for as long as the folder exists, and a
     * form submitting under one path would otherwise pay a lookup per level per
     * submission.
     */
    /**
     * Long enough for a large attachment to finish streaming.
     */
    private const UPLOAD_TIMEOUT_SECONDS = 120;

    /**
     * A folder lookup is a small JSON call; with two retries the worst case is
     * comfortably inside the lock's lifetime.
     */
    private const FOLDER_TIMEOUT_SECONDS = 10;

    /**
     * Must exceed the worst case of the section it guards, or a slow Drive
     * expires the lock under the worker holding it and the duplicate folders
     * come straight back.
     */
    private const FOLDER_LOCK_SECONDS = 60;

    /**
     * Short on purpose. The cache answers before `findFolder()` runs, and
     * `findFolder()` is the only thing that refuses a folder in the bin — so an
     * owner tidying up a folder Formy made used to send every submission for
     * the rest of the hour into the bin with it, silently, which reads exactly
     * like "no folder appeared in my Drive".
     */
    private const FOLDER_CACHE_SECONDS = 120;

    public function __construct(private OAuthProvider $provider)
    {
    }

    /**
     * Walk the path, creating what is missing, and answer the innermost id.
     *
     * @param  list<string> $segments
     */
    public function resolveFolderPath(string $rootId, array $segments): string
    {
        $parentId = $rootId;

        foreach ($segments as $segment) {
            $parentId = $this->folderIn($parentId, $segment);
        }

        return $parentId;
    }

    /**
     * The named folder inside a parent, made if it is not there.
     */
    public function folderIn(string $parentId, string $name): string
    {
        $key = 'google-drive-folder-' . md5($this->provider->id . '|' . $parentId . '|' . $name);

        $cached = Cache::get($key);

        if (is_string($cached)) {
            return $cached;
        }

        // Integrations run from a queued listener, so several submissions for
        // one form are normally in flight together — and Drive is happy to hold
        // two folders with the same name in the same parent. Without this lock
        // each worker sees "not there", each makes one, and a term's invoices
        // end up split between two folders with identical names, which is the
        // one outcome this feature exists to prevent.
        $lock = Cache::lock($key . '-lock', self::FOLDER_LOCK_SECONDS);

        try {
            $lock->block(10);
        } catch (LockTimeoutException) {
            $id = $this->findFolder($parentId, $name);
            if ($id !== null) {
                Cache::put($key, $id, self::FOLDER_CACHE_SECONDS);

                return $id;
            }

            throw new ConnectionException('Drive folder resolution is still in progress.');
        }

        try {
            $cached = Cache::get($key);

            if (is_string($cached)) {
                return $cached;
            }

            return $this->resolveFolder($parentId, $name, $key);
        } finally {
            $lock->release();
        }
    }

    /**
     * Find or make, then remember. Callers hold the lock.
     */
    private function resolveFolder(string $parentId, string $name, string $key): string
    {
        $id = $this->findFolder($parentId, $name) ?? $this->createFolder($parentId, $name);

        Cache::put($key, $id, self::FOLDER_CACHE_SECONDS);

        return $id;
    }

    public function createFolder(string $parentId, string $name): string
    {
        $response = $this->request(self::FOLDER_TIMEOUT_SECONDS, retries: 1)
            ->withQueryParameters(['supportsAllDrives' => 'true'])
            ->post('https://www.googleapis.com/drive/v3/files', [
                'name' => $name,
                'mimeType' => self::FOLDER_MIME,
                'parents' => [$parentId],
            ])
            ->throw()
            ->json();

        return (string) $response['id'];
    }

    /**
     * Upload one file and answer where it landed.
     *
     * Streamed rather than read into a string: a submission can carry a video,
     * and this runs in a queue worker shared with every other integration.
     *
     * @param  resource|string $contents
     * @return array{id: string, link: string}
     */
    public function upload(
        string $folderId,
        string $name,
        mixed $contents,
        ?string $mimeType = null,
        ?string $fileId = null,
        array $appProperties = [],
    ): array {
        $metadata = [
            'name' => $name,
            'parents' => [$folderId],
        ];
        if ($fileId !== null) {
            if (!self::validId($fileId)) {
                throw new \InvalidArgumentException('Invalid pre-generated Drive file ID.');
            }
            $metadata['id'] = $fileId;
            $metadata['appProperties'] = $appProperties;
        }

        // `attach()` puts the request into multipart mode, after which a second
        // argument to `post()` becomes further *body parts* rather than query
        // parameters. `uploadType` has to reach the query string or the upload
        // endpoint rejects the call, so it is set on the URL explicitly.
        $response = $this->request(retries: 1)
            ->withQueryParameters([
                'uploadType' => 'multipart',
                'fields' => 'id,webViewLink',
                'supportsAllDrives' => 'true',
            ])
            ->attach('metadata', json_encode($metadata, JSON_THROW_ON_ERROR), 'metadata.json', ['Content-Type' => 'application/json'])
            ->attach('file', $contents, $name, $mimeType !== null && $mimeType !== ''
                ? ['Content-Type' => $mimeType]
                : [])
            ->post('https://www.googleapis.com/upload/drive/v3/files')
            ->throw()
            ->json();

        if (!is_array($response) || !is_string($response['id'] ?? null)
            || !self::validId($response['id'])
            || ($fileId !== null && $response['id'] !== $fileId)) {
            throw new \UnexpectedValueException('Google Drive returned an invalid upload acknowledgement.');
        }

        // webViewLink may target an editor, not just the Drive viewer. An
        // unfamiliar URL is not evidence that the acknowledged upload failed.
        // Only the subsequent identity-verified GET may provide a fallback.
        $link = $response['webViewLink'] ?? null;

        return [
            'id' => $response['id'],
            'link' => self::validFileLink($link, $response['id']) ? $link : '',
        ];
    }

    /** Persist this ID before sending any bytes. A retry must reuse it. */
    public function generateFileId(): string
    {
        $response = $this->request(self::FOLDER_TIMEOUT_SECONDS, retries: 1)
            ->get('https://www.googleapis.com/drive/v3/files/generateIds', [
                'count' => 1,
                'space' => 'drive',
                'type' => 'files',
            ])->throw()->json();

        $id = $response['ids'][0] ?? null;
        if (!is_string($id) || !self::validId($id)) {
            throw new \UnexpectedValueException('Google Drive returned an invalid generated file ID.');
        }

        return $id;
    }

    /** A 409 is not a receipt: inspect the object with the pinned account. */
    public function readFile(string $fileId): ?array
    {
        $response = $this->request(self::FOLDER_TIMEOUT_SECONDS, retries: 1)
            ->get('https://www.googleapis.com/drive/v3/files/' . rawurlencode($fileId), [
                'fields' => 'id,parents,trashed,mimeType,webViewLink,resourceKey,appProperties,md5Checksum,size',
                'supportsAllDrives' => 'true',
            ]);
        if ($response->status() === 404) {
            return null;
        }

        $file = $response->throw()->json();
        if (!is_array($file)) {
            throw new \UnexpectedValueException('Google Drive returned invalid file metadata.');
        }

        return $file;
    }

    public static function validId(mixed $id): bool
    {
        return is_string($id) && preg_match('/^[A-Za-z0-9_-]{1,200}$/D', $id) === 1;
    }

    public static function validFileLink(mixed $link, string $fileId): bool
    {
        if (!self::validId($fileId) || !is_string($link) || filter_var($link, FILTER_VALIDATE_URL) === false
            || preg_match('/[\x00-\x20\x7f]/', $link)) {
            return false;
        }
        $parts = parse_url($link);
        if (!is_array($parts) || ($parts['scheme'] ?? '') !== 'https'
            || !in_array($parts['host'] ?? '', ['drive.google.com', 'docs.google.com'], true)
            || isset($parts['user']) || isset($parts['pass'])
            || (isset($parts['port']) && $parts['port'] !== 443)) {
            return false;
        }
        $ids = [];
        foreach (explode('&', $parts['query'] ?? '') as $parameter) {
            [$key, $value] = explode('=', $parameter, 2) + [1 => ''];
            $key = urldecode($key);
            if ($key === 'id') {
                $ids[] = urldecode($value);
            } elseif (str_starts_with($key, 'id[')) {
                return false;
            }
        }
        if ($ids !== [] && $ids !== [$fileId]) {
            return false;
        }
        $path = $parts['path'] ?? '';
        if ($parts['host'] === 'drive.google.com') {
            return $path === '/file/d/' . $fileId . '/view'
                || ($path === '/open' && $ids === [$fileId]);
        }

        return in_array($path, [
            '/document/d/' . $fileId . '/edit',
            '/spreadsheets/d/' . $fileId . '/edit',
            '/presentation/d/' . $fileId . '/edit',
        ], true);
    }

    /** Use only after the file's identity and actual destination have been verified. */
    public static function fileLink(string $fileId, ?string $resourceKey = null): string
    {
        if (!self::validId($fileId)) {
            throw new \InvalidArgumentException('Invalid verified Drive file ID.');
        }

        return 'https://drive.google.com/file/d/' . $fileId . '/view'
            . ($resourceKey !== null && $resourceKey !== '' ? '?resourcekey=' . rawurlencode($resourceKey) : '');
    }

    public static function folderLink(string $folderId): string
    {
        return 'https://drive.google.com/drive/folders/' . rawurlencode($folderId);
    }

    /**
     * Is this id still a folder we can file into?
     *
     * Folders are otherwise found by name, which means an owner who renames or
     * moves one — ordinary Drive housekeeping — silently gets a second tree
     * built beside the first on the next submission. Holding the id survives
     * both. It has to be checked rather than trusted: a folder that was deleted
     * or binned would otherwise take every later upload into the bin with it.
     *
     * Every call here carries `supportsAllDrives`, without which Drive answers
     * 404 for anything living in a shared drive. Moving the folder into the
     * team's shared drive is the most ordinary housekeeping of the lot, and
     * without the parameter it reads here as "deleted" — which builds exactly
     * the second tree this exists to prevent, on an action the product tells
     * the owner is safe.
     */
    public function folderIsUsable(string $folderId): bool
    {
        $response = $this->request(self::FOLDER_TIMEOUT_SECONDS)
            ->get('https://www.googleapis.com/drive/v3/files/' . rawurlencode($folderId), [
                'fields' => 'id,mimeType,trashed',
                'supportsAllDrives' => 'true',
            ]);

        // Only a 404 means gone, and only because it is unambiguous. Drive
        // answers 403 for rate limiting as readily as for lost permission, and
        // reading a throttled minute as "that folder no longer exists" would
        // build the second tree this whole mechanism exists to prevent. Every
        // other status throws instead: a run that fails and retries is
        // recoverable, and a run that quietly files into a new folder is not.
        if ($response->status() === 404) {
            return false;
        }

        $file = $response->throw()->json();

        return ($file['mimeType'] ?? null) === self::FOLDER_MIME
            && ($file['trashed'] ?? false) !== true;
    }

    /**
     * Answers null when there is no such folder, so the caller can make it.
     */
    private function findFolder(string $parentId, string $name): ?string
    {
        $response = $this->request(self::FOLDER_TIMEOUT_SECONDS)
            ->get('https://www.googleapis.com/drive/v3/files', [
                'q' => sprintf(
                    "name = '%s' and '%s' in parents and mimeType = '%s' and trashed = false",
                    self::escape($name),
                    self::escape($parentId),
                    self::FOLDER_MIME
                ),
                'fields' => 'files(id)',
                'pageSize' => 1,
                'supportsAllDrives' => 'true',
                'includeItemsFromAllDrives' => 'true',
            ])
            ->throw()
            ->json();

        return isset($response['files'][0]['id'])
            ? (string) $response['files'][0]['id']
            : null;
    }

    /**
     * Drive's query language quotes a literal in single quotes and escapes a
     * backslash and an inner quote. A folder named "Ali's" is ordinary, and
     * skipping this turns it into a malformed query — or, worse, one that
     * matches something else.
     */
    private static function escape(string $value): string
    {
        return str_replace(['\\', "'"], ['\\\\', "\\'"], $value);
    }

    /**
     * @param int $timeout seconds. The default is sized for `upload()`, which
     *                     streams whatever a respondent attached. The folder
     *                     calls are small JSON round trips and are held inside
     *                     a lock, so they take a much shorter one — a lock that
     *                     can expire under its holder is not a lock.
     */
    /**
     * @param int $retries attempts, not re-tries. An upload takes exactly one:
     *                     Laravel builds the multipart body once, outside the
     *                     retry loop, so a second attempt re-sends a stream the
     *                     first already read to the end — declaring a length it
     *                     cannot deliver. Non-idempotent folder creates also
     *                     pass one attempt because Drive does not de-duplicate
     *                     same-name folders after a lost acknowledgement.
     */
    private function request(
        int $timeout = self::UPLOAD_TIMEOUT_SECONDS,
        int $retries = 3
    ): PendingRequest {
        return Http::withToken((new GoogleOAuthClient($this->provider))->getAccessTokenString())
            ->connectTimeout(5)
            ->timeout($timeout)
            ->retry($retries, 200, throw: false, when: self::worthRetrying(...));
    }

    /**
     * Only a wobble is worth repeating. A revoked token or a full Drive answers
     * the same way however many times it is asked, and retrying tripled the
     * wait before the owner was told. Non-idempotent creates and uploads opt
     * into a single attempt at their call sites.
     */
    private static function worthRetrying(\Throwable $exception): bool
    {
        if ($exception instanceof RequestException) {
            return $exception->response->status() === 429 || $exception->response->serverError();
        }

        return true;
    }
}
