<?php

namespace App\Service\AI;

use App\Models\Forms\AI\AiFormCompletion;
use App\Models\User;
use App\Service\AI\DocumentText\DocumentTextExtractors;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\UploadSecurityService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Staging for the files an author attaches to an AI request.
 *
 * The flow this replaces asked the model to read an upload, turned its answer
 * into a sentence, and then asked the model again to build a form from that
 * sentence. Two paid calls, and the second one worked from a paraphrase: a
 * table's column headings, a checkbox grid, the order of a page - everything
 * the page showed but the sentence did not say - was gone before the generator
 * ever saw it. Attachments now travel with the prompt into a single call, so
 * the model that builds the form is the model that read the page.
 *
 * Staged rather than uploaded with the prompt because the two have different
 * tempos. Picking a 12MB scan on a phone takes twenty seconds; writing the
 * sentence that goes with it takes two. Uploading on pick means the wait
 * happens while the author is still typing, and the generate button is
 * instant - rather than the author pressing generate and then watching an
 * upload they thought had already happened.
 *
 * Nothing here is charged. An upload is not an AI call, and metering it would
 * mean an author who attached the wrong file paid for noticing.
 */
class AiAttachmentStore
{
    public function __construct(private UploadSecurityService $uploadSecurity)
    {
    }

    /**
     * Take an uploaded file into staging and describe what was taken.
     *
     * The original filename is preserved as the stored file's own name rather
     * than recorded beside it. It is the only thing the author recognises the
     * file by - "the one called חוזה-שכירות.pdf" - and a sidecar that can be
     * lost, or a name echoed back by the client and trusted, are both worse
     * than reading it off the path.
     */
    public function store(UploadedFile $file, User $user): AiAttachment
    {
        // Sniffed rather than trusted. The validation rules read the extension,
        // and the mime type is what decides whether this file reaches the model
        // as a page image, as a PDF, or as extracted text.
        $inspection = $this->uploadSecurity->inspectUploadedFile($file, allowAiDocumentText: true);
        $mimeType = DocumentTextExtractors::canonicalMimeForFile($file->getPathname(), $file->getClientOriginalName())
            ?? $inspection->mimeType;

        $id = (string) Str::uuid();
        $name = self::safeName($file->getClientOriginalName());
        $directory = FileUploadPathService::getAiAttachmentPath($user->id, $id);

        $file->storeAs($directory, $name);

        return new AiAttachment(
            id: $id,
            name: $name,
            mimeType: $mimeType,
            size: (int) $file->getSize(),
            path: $directory . '/' . $name,
        );
    }

    /**
     * Resolve ids the client named back into staged files.
     *
     * Ids that name nothing are dropped rather than thrown. By the time a job
     * runs, an attachment may have been cleaned up, and failing a whole
     * generation over a missing 40KB logo would refuse the request the author
     * actually made. The count is what the caller checks when it matters -
     * {@see AiAttachmentRules} refuses at validation time, while there is still
     * somebody on the other end to tell.
     *
     * @param  array<int, string>  $ids
     * @return list<AiAttachment>
     */
    public function resolve(array $ids, User $user): array
    {
        $resolved = [];

        // De-duplicated here rather than only in the request, because this is
        // the one line every caller passes through. A repeated id is the same
        // file base64-encoded into the request twice: it costs the provider
        // twice, it counts once against a tier cap that was checked on the
        // unique list, and ten copies of a 15MB scan is 200MB of string in a
        // worker that had no reason to expect it.
        foreach (array_unique(array_map('strval', $ids)) as $id) {
            $attachment = $this->find($id, $user);

            if ($attachment !== null) {
                $resolved[] = $attachment;
            }
        }

        return $resolved;
    }

    /**
     * One staged file, or null when this account has no such attachment.
     *
     * Ownership is the path: the id is looked for underneath the caller's own
     * account and nowhere else, so another account's id is simply absent rather
     * than forbidden.
     */
    public function find(string $id, User $user): ?AiAttachment
    {
        if (! self::isAttachmentId($id)) {
            return null;
        }

        $directory = FileUploadPathService::getAiAttachmentPath($user->id, $id);
        $files = Storage::files($directory);

        if ($files === []) {
            return null;
        }

        $path = $files[0];
        $name = basename($path);

        // Re-sniffed at use rather than carried from upload. The value decides
        // how the file is handed to the model, and reading it from the bytes on
        // disk each time means a staged file cannot be described as one thing
        // and sent as another.
        $contents = Storage::get($path);
        $inspection = $this->uploadSecurity->inspectContents($contents, $name, allowAiDocumentText: true);
        $mimeType = DocumentTextExtractors::canonicalMimeForContents($contents, $name)
            ?? $inspection->mimeType;

        return new AiAttachment(
            id: $id,
            name: $name,
            mimeType: $mimeType,
            size: (int) Storage::size($path),
            path: $path,
        );
    }

    /**
     * What the named files weigh, without reading a byte of them.
     *
     * Size is the only thing the request-time ceiling check wants, and
     * {@see self::resolve()} would answer it by pulling every file down in full
     * to re-sniff a mime type nobody is about to use. With ten files allowed
     * that is up to 40MB fetched from object storage before the job is even
     * queued, and then fetched again by the caller that actually needs the
     * bytes. The metadata lookup answers the same question for nothing.
     *
     * De-duplicated exactly as `resolve()` is, so the total checked here is the
     * total that will be sent.
     *
     * @param  array<int, string>  $ids
     */
    public function totalSize(array $ids, User $user): int
    {
        $total = 0;

        foreach (array_unique(array_map('strval', $ids)) as $id) {
            if (! self::isAttachmentId($id)) {
                continue;
            }

            foreach (Storage::files(FileUploadPathService::getAiAttachmentPath($user->id, $id)) as $path) {
                $total += (int) Storage::size($path);
            }
        }

        return $total;
    }

    /**
     * Put a failed request's files back where the author staged them.
     *
     * A failure that produced no form has not used the files up, whatever
     * caused it, and asking the author to find and attach them again is the
     * worst part of a failure they did not cause. Moved back under their
     * original ids, they are the same attachments a retry names. Marked on
     * the completion so the client knows it may keep them.
     */
    public function returnToStaging(AiFormCompletion $completion): void
    {
        $context = $completion->context ?? [];
        $items = is_array($context['attachments'] ?? null) ? $context['attachments'] : [];
        if ($items === [] || $completion->user_id === null) {
            return;
        }

        $returned = [];
        foreach ($items as $item) {
            $attachment = is_array($item) ? AiAttachment::fromArray($item) : null;
            if ($attachment === null || ! self::isAttachmentId($attachment->id)) {
                continue;
            }

            $staged = FileUploadPathService::getAiAttachmentPath($completion->user_id, $attachment->id)
                . '/' . self::safeName($attachment->name);
            try {
                if ($attachment->path !== $staged && Storage::exists($attachment->path) && ! Storage::exists($staged)) {
                    if (Storage::move($attachment->path, $staged) === false) {
                        throw new \RuntimeException('Storage move returned false.');
                    }
                }
                if (! Storage::exists($staged)) {
                    continue;
                }
                $returned[] = (new AiAttachment(
                    id: $attachment->id,
                    name: self::safeName($attachment->name),
                    mimeType: $attachment->mimeType,
                    size: $attachment->size,
                    path: $staged,
                ))->toArray();
            } catch (\Throwable $e) {
                Log::warning('AI attachment could not be returned to staging after a failure', [
                    'completion_id' => $completion->id,
                    'attachment_id' => $attachment->id,
                    'exception' => $e,
                ]);
            }
        }

        $context['attachments'] = $returned;
        $context['attachments_returned'] = count($returned) === count($items);
        $completion->forceFill(['context' => $context, 'attachments_expire_at' => null])->save();
    }

    /**
     * Delete staged files once they have been read.
     *
     * Called by the job that used them once it has answered, for the same
     * reason the single-document read deletes its upload: it is somebody's
     * signed paperwork, and holding it any longer buys us nothing. A request
     * that failed hands its files back instead ({@see returnToStaging()}).
     *
     * @param  array<int, AiAttachment>  $attachments
     */
    public function forget(array $attachments): void
    {
        foreach ($attachments as $attachment) {
            if (! $attachment instanceof AiAttachment) {
                continue;
            }

            Storage::deleteDirectory(dirname($attachment->path));
        }
    }

    /**
     * Move staged request attachments into the completion-scoped retention area.
     *
     * Retention is best-effort: the model request should still run when a move
     * fails, so failures keep the staged path and are only logged.
     *
     * @param  array<int, AiAttachment>  $attachments
     * @return list<AiAttachment>
     */
    public function retain(array $attachments, AiFormCompletion $completion): array
    {
        if (! self::retentionEnabled()) {
            return array_values($attachments);
        }

        if ($attachments === []) {
            return [];
        }

        $retained = [];
        $expiresAt = now()->addDays(self::retentionDays());
        $hasRetainedFile = false;

        foreach ($attachments as $attachment) {
            if (! $attachment instanceof AiAttachment) {
                continue;
            }

            $next = $this->retainAttachment($attachment, $completion);
            $retained[] = $next;
            $hasRetainedFile = $hasRetainedFile || self::isRetainedPath($next->path);
        }

        $context = $completion->context ?? [];
        $context['attachments'] = array_map(static fn (AiAttachment $attachment) => $attachment->toArray(), $retained);
        unset($context['attachments_purged_at']);

        $completion->forceFill([
            'context' => $context,
            'attachments_expire_at' => $hasRetainedFile ? $expiresAt : null,
        ])->save();

        return $retained;
    }

    /**
     * Retain the single-document upload used by document reads/imports.
     */
    public function retainDocument(AiFormCompletion $completion): ?string
    {
        if (! self::retentionEnabled()) {
            return ($completion->context ?? [])['file_path'] ?? null;
        }

        $context = $completion->context ?? [];
        $path = (string) ($context['file_path'] ?? '');
        if ($path === '') {
            return null;
        }

        $name = self::safeName((string) ($context['file_name'] ?? basename($path) ?: 'document'));
        $retainedPath = FileUploadPathService::getRetainedAiAttachmentPath($completion->id, 'document', $name);

        if (self::isRetainedPath($path)) {
            $retainedPath = $path;
        } elseif (Storage::exists($path)) {
            try {
                if (Storage::move($path, $retainedPath) === false) {
                    throw new \RuntimeException('Storage move returned false.');
                }
            } catch (\Throwable $e) {
                Log::warning('AI document retention failed; continuing from staged upload', [
                    'completion_id' => $completion->id,
                    'exception' => $e,
                ]);
                $retainedPath = $path;
            }
        }

        $context['file_path'] = $retainedPath;
        $context['file_name'] = $name;
        unset($context['attachments_purged_at']);

        $completion->forceFill([
            'context' => $context,
            'attachments_expire_at' => self::isRetainedPath($retainedPath) ? now()->addDays(self::retentionDays()) : null,
        ])->save();

        return $retainedPath;
    }

    public static function retentionDays(): int
    {
        return max(0, (int) config('services.openai.attachment_retention_days', 30));
    }

    public static function retentionEnabled(): bool
    {
        return self::retentionDays() > 0;
    }

    public static function isRetainedPath(string $path): bool
    {
        return str_starts_with($path, 'ai-attachments/');
    }

    private function retainAttachment(AiAttachment $attachment, AiFormCompletion $completion): AiAttachment
    {
        $name = self::safeName($attachment->name);
        $retainedPath = FileUploadPathService::getRetainedAiAttachmentPath($completion->id, $attachment->id, $name);

        if (self::isRetainedPath($attachment->path)) {
            return $attachment;
        }

        try {
            // No makeDirectory first: S3 has no directories, and the empty
            // trailing-slash object it would write is refused by the bucket,
            // which made every retention fail. A local move creates the
            // directory itself.
            if (! Storage::exists($retainedPath)) {
                if (Storage::move($attachment->path, $retainedPath) === false) {
                    throw new \RuntimeException('Storage move returned false.');
                }
            }

            if (str_starts_with($attachment->path, 'tmp/ai/')) {
                Storage::deleteDirectory(dirname($attachment->path));
            }

            return new AiAttachment(
                id: $attachment->id,
                name: $name,
                mimeType: $attachment->mimeType,
                size: $attachment->size,
                path: $retainedPath,
            );
        } catch (\Throwable $e) {
            Log::warning('AI attachment retention failed; continuing from staged upload', [
                'completion_id' => $completion->id,
                'attachment_id' => $attachment->id,
                'exception' => $e,
            ]);

            return $attachment;
        }
    }

    /**
     * Delete every staged attachment last touched before `$before`.
     *
     * Most staged files are claimed by a generation and deleted by the job
     * that read them. The ones that are not — an author who attached three
     * scans, thought better of it and closed the tab, a browser that finished
     * an upload after its row had been removed — have nothing left that knows
     * they exist. Without this they accumulate on disk forever, and they are
     * exactly the kind of file people should not be storing forever: payslips,
     * contracts, ID photographs.
     *
     * @return int how many were removed
     */
    public function prune(int $before): int
    {
        // Derived from the public path builder rather than restated, so a
        // change to where staging lives moves this with it. Any id works; only
        // the parent is wanted.
        $root = dirname(FileUploadPathService::getAiAttachmentPath(1));
        $disk = Storage::disk(config('filesystems.default'));
        $removed = 0;

        foreach ($disk->directories($root) as $userDirectory) {
            foreach ($disk->directories($userDirectory) as $attachmentDirectory) {
                $files = $disk->files($attachmentDirectory);

                // An empty directory is a half-finished write or a previous
                // partial delete. Either way nothing is in it to keep.
                $lastTouched = 0;
                foreach ($files as $file) {
                    $lastTouched = max($lastTouched, $disk->lastModified($file));
                }

                if ($files !== [] && $lastTouched >= $before) {
                    continue;
                }

                if (! $disk->deleteDirectory($attachmentDirectory)) {
                    throw new \RuntimeException('AI staging attachment deletion failed.');
                }
                $removed++;
            }

            // Leaves no per-account directory behind once its last attachment
            // has gone, so the listing above stays proportional to what is
            // actually staged rather than to everyone who ever attached a file.
            if ($disk->directories($userDirectory) === [] && $disk->files($userDirectory) === []) {
                $disk->deleteDirectory($userDirectory);
            }
        }

        return $removed;
    }

    /**
     * Whether a string could name an attachment at all.
     *
     * Checked before the value reaches a path so a traversal attempt is refused
     * by shape rather than by `FileUploadPathService`'s exception, which is a
     * 500 rather than a "no such attachment".
     */
    public static function isAttachmentId(string $id): bool
    {
        return (bool) preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $id);
    }

    /**
     * A filename safe to write, that the author still recognises.
     *
     * Hebrew, spaces and parentheses survive - they are most of what real
     * documents are called here. Separators, control characters and leading
     * dots do not, and the whole thing is bounded so a pathological name cannot
     * exceed the filesystem's own limit.
     *
     * "Control characters" means the whole `\p{C}` category, not only ASCII:
     * Flysystem refuses any path containing one (`CorruptedPathDetected`), and
     * the invisible bidi marks a phone can wrap around a shared Hebrew
     * filename - U+200E, then U+2068 ... U+2069 - are in it. Stripping only
     * `\x00-\x1F` let such a name through to `storeAs()`, which threw, and the
     * author's upload failed with a 500 (FORMY-PHP-4P).
     */
    public static function safeName(?string $original): string
    {
        $name = trim((string) $original);
        $name = str_replace(['/', '\\', "\0"], '-', $name);
        $name = preg_replace('/\p{C}+/u', '', $name) ?? '';
        $name = ltrim($name, '.');
        $name = trim($name);

        if ($name === '') {
            return 'document';
        }

        if (mb_strlen($name) <= 120) {
            return $name;
        }

        $extension = pathinfo($name, PATHINFO_EXTENSION);
        $stem = mb_substr(pathinfo($name, PATHINFO_FILENAME), 0, 110);

        return $extension === '' ? $stem : $stem . '.' . $extension;
    }
}
