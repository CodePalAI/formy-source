<?php

namespace App\Http\Requests\Concerns;

use App\Service\AI\AiAttachmentStore;
use App\Service\AI\AiAttachmentTypes;
use App\Service\Plans\PlanPolicy;
use Illuminate\Validation\ValidationException;

/**
 * The rules that decide whether a request may carry the files it names.
 *
 * Shared between generation and the editor chat so the two cannot drift: an
 * author who attached three scans on the create screen and is then refused the
 * same three in the chat has found a bug, not a boundary.
 *
 * Note what is validated and what is not. The *ids* are checked here, at a
 * moment when somebody is still waiting for an answer and can be told
 * something useful. Whether each id still resolves to a file is settled later,
 * inside the job, where the answer can only be a log line — see
 * {@see AiAttachmentStore::resolve()}.
 */
trait ValidatesAiAttachments
{
    /**
     * @return array<string, mixed>
     */
    protected function attachmentRules(): array
    {
        return [
            'attachment_ids' => 'nullable|array|max:' . AiAttachmentTypes::MAX_FILES_CEILING,
            'attachment_ids.*' => 'string|uuid',
        ];
    }

    /**
     * @return list<string>
     */
    public function attachmentIds(): array
    {
        $ids = $this->input('attachment_ids', []);

        if (! is_array($ids)) {
            return [];
        }

        // De-duplicated because a repeated id is a repeated file: the same scan
        // would be encoded twice into one request, counted once against the
        // tier cap and charged twice by the provider.
        return array_values(array_unique(array_filter(
            array_map(static fn ($id) => is_string($id) ? $id : null, $ids),
            static fn (?string $id) => $id !== null && AiAttachmentStore::isAttachmentId($id),
        )));
    }

    /**
     * Refuse more files than this tier may send, with a plan the author could
     * actually move to.
     */
    protected function assertAttachmentsWithinPlan(): void
    {
        $user = $this->user();

        if (! $user) {
            return;
        }

        $ids = $this->attachmentIds();

        PlanPolicy::assertAiAttachmentCount(
            $user,
            count($ids),
            method_exists($this, 'aiWorkspace') ? $this->aiWorkspace() : null,
        );

        $this->assertAttachmentsWithinTotalSize($ids, $user);
    }

    /**
     * Refuse a set of files too large to send together.
     *
     * The per-file ceiling is 15MB and a request may name ten, so the two caps
     * on their own permit 150MB in one completion - three times what the
     * provider accepts, and enough to exhaust the worker building the string
     * before it ever gets there. The browser already refuses this, which is
     * exactly why it cannot be the only place it is refused.
     *
     * Stated in the size the files were staged at, because that is what will be
     * sent; base64 inflates it by a third on the way out, which the 40MB
     * ceiling already allows for.
     *
     * @param  list<string>  $ids
     */
    protected function assertAttachmentsWithinTotalSize(array $ids, $user): void
    {
        if ($ids === []) {
            return;
        }

        $total = app(AiAttachmentStore::class)->totalSize($ids, $user);

        if ($total <= AiAttachmentTypes::MAX_TOTAL_KILOBYTES * 1024) {
            return;
        }

        throw ValidationException::withMessages([
            'attachment_ids' => trans('validation.ai_attachments_total_too_large', [
                'size' => (int) round(AiAttachmentTypes::MAX_TOTAL_KILOBYTES / 1024),
            ]),
        ]);
    }
}
