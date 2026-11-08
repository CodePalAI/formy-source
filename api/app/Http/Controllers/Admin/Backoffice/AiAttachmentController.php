<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\Admin\AdminAuditLogger;
use App\Service\AI\AiAttachmentStore;
use App\Service\Storage\ContentDispositionBuilder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Symfony\Component\HttpFoundation\HeaderUtils;

class AiAttachmentController extends Controller
{
    private const LINK_TTL_SECONDS = 300;

    public function __construct()
    {
        $this->middleware(['auth:api', 'admin'])->only('link');
        $this->middleware('signed.public')->only('show');
    }

    public function link(AiFormCompletion $completion, string $attachment)
    {
        $file = $this->attachment($completion, $attachment);

        if (! $this->isAvailable($completion, $file)) {
            return $this->error(['message' => 'Attachment not found.'], 404);
        }

        AdminAuditLogger::log(
            'ai_attachment.accessed',
            targetType: $completion,
            targetId: $completion->id,
            summary: 'AI attachment access link created',
            meta: [
                'completion_id' => $completion->id,
                'form_id' => $completion->form_id,
                'attachment_id' => $attachment,
                'name' => $file['name'],
                'mime_type' => $file['mime_type'],
            ],
        );

        $issuedAt = now();
        $expiresAt = $issuedAt->copy()->addSeconds(self::LINK_TTL_SECONDS)
            ->min($completion->attachments_expire_at);

        return $this->success([
            'url' => URL::temporaryPublicSignedRoute(
                'ai-attachments.download',
                $expiresAt,
                [$completion->id, $attachment],
            ),
            'expires_in' => (int) $issuedAt->diffInSeconds($expiresAt),
            'name' => $file['name'],
            'mime_type' => $file['mime_type'],
        ]);
    }

    public function show(Request $request, AiFormCompletion $completion, string $attachment)
    {
        $file = $this->attachment($completion, $attachment);

        if (! $this->isAvailable($completion, $file)) {
            return $this->error(['message' => 'Attachment not found.'], 404);
        }

        $mimeType = $this->safeDisplayMime((string) $file['mime_type']);
        $name = (string) $file['name'];
        $path = (string) $file['path'];

        if (config('filesystems.default') !== 's3') {
            return response()->download(
                Storage::path($path),
                $name,
                [
                    'Content-Type' => 'application/octet-stream',
                    'X-Content-Type-Options' => 'nosniff',
                    'Content-Disposition' => ContentDispositionBuilder::attachment($name),
                ],
            );
        }

        $disposition = $this->mayDisplayInline($mimeType)
            ? HeaderUtils::makeDisposition(HeaderUtils::DISPOSITION_INLINE, $name, 'download')
            : ContentDispositionBuilder::attachment($name);

        return redirect(Storage::temporaryUrl(
            $path,
            now()->setTimestamp($request->integer('expires'))
                ->min($completion->attachments_expire_at),
            [
                'ResponseContentDisposition' => $disposition,
                'ResponseContentType' => $this->mayDisplayInline($mimeType) ? $mimeType : 'application/octet-stream',
            ],
        ));
    }

    /**
     * @return array{name: string, mime_type: string, path: string}|null
     */
    private function attachment(AiFormCompletion $completion, string $attachmentId): ?array
    {
        $context = $completion->context ?? [];

        if ($completion->type === AiFormCompletion::TYPE_FORM_DOCUMENT && $attachmentId === 'document') {
            return [
                'name' => (string) ($context['file_name'] ?? 'document'),
                'mime_type' => (string) ($context['mime_type'] ?? 'application/octet-stream'),
                'path' => (string) ($context['file_path'] ?? ''),
            ];
        }

        foreach (is_array($context['attachments'] ?? null) ? $context['attachments'] : [] as $attachment) {
            if (! is_array($attachment) || (string) ($attachment['id'] ?? '') !== $attachmentId) {
                continue;
            }

            return [
                'name' => (string) ($attachment['name'] ?? 'document'),
                'mime_type' => (string) ($attachment['mime_type'] ?? 'application/octet-stream'),
                'path' => (string) ($attachment['path'] ?? ''),
            ];
        }

        return null;
    }

    private function isAvailable(AiFormCompletion $completion, ?array $file): bool
    {
        if ($file === null || ($file['path'] ?? '') === '') {
            return false;
        }

        $context = $completion->context ?? [];

        return $completion->attachments_expire_at !== null
            && $completion->attachments_expire_at->isFuture()
            && ! isset($context['attachments_purged_at'])
            && AiAttachmentStore::isRetainedPath((string) $file['path'])
            && Storage::exists((string) $file['path']);
    }

    private function mayDisplayInline(string $mimeType): bool
    {
        return in_array($mimeType, [
            'application/pdf',
            'image/png',
            'image/jpeg',
            'image/webp',
            'image/gif',
        ], true);
    }

    private function safeDisplayMime(string $mimeType): string
    {
        return $mimeType !== '' ? $mimeType : 'application/octet-stream';
    }
}
