<?php

namespace App\Service\Review;

use App\Models\Review\ReviewDocument;
use App\Models\Review\ReviewFinding;

/**
 * A review document as the screen reads it (docs/features/proposal-review.mdx):
 * the queue row, and the full answer with its findings, checklist and a
 * short-lived link to the PDF. Never an ID number in clear, never a card
 * number, never a storage path.
 */
class ReviewPresenter
{
    public function __construct(private ReviewStorage $storage)
    {
    }

    /** @return array<string, mixed> */
    public function item(ReviewDocument $document): array
    {
        $pages = array_map(fn (array $page) => [
            'index' => (int) $page['index'],
            'width' => (float) ($page['width'] ?? 595.2),
            'height' => (float) ($page['height'] ?? 842),
            'thumb_url' => ($page['thumb'] ?? false) ? $this->storage->url($this->storage->thumbPath($document, (int) $page['index']), 30) : null,
        ], (array) ($document->pages ?? []));

        // Per page, how many open findings of each tier touch it (a finding with
        // several places counts once on each of its pages).
        $findingsByPage = [];
        foreach ($document->relationLoaded('findings') ? $document->findings : [] as $finding) {
            if ($finding->status !== ReviewFinding::STATUS_OPEN || $finding->page === null) {
                continue;
            }
            $touched = array_unique(array_merge([$finding->page], array_map(static fn ($l) => (int) ($l['page'] ?? 0), (array) ($finding->locations ?? []))));
            foreach (array_filter($touched) as $page) {
                $findingsByPage[$page][$finding->severity] = ($findingsByPage[$page][$finding->severity] ?? 0) + 1;
            }
        }

        return [
            'id' => $document->id,
            'status' => $document->status,
            'stage' => $document->stage,
            'progress' => $this->progress($document),
            'file' => ['name' => $document->filename, 'size' => (int) $document->size, 'pages' => $document->page_count],
            'form' => $document->form,
            'people' => $this->people($document),
            'agent' => $document->agent,
            'verdict' => $document->verdict,
            'verdict_he' => $document->verdict === null ? null : ReviewSummarizer::verdictSentence(
                $document->verdict,
                (int) ($document->counts['blocking'] ?? 0),
                (int) ($document->counts['review'] ?? 0),
                (int) ($document->counts['note'] ?? 0),
            ),
            'counts' => $document->counts,
            'pages' => $pages,
            'page_marks' => $findingsByPage,
            'error' => $document->status === ReviewDocument::STATUS_FAILED ? [
                'code' => $document->error_code,
                'message_he' => $document->error_message_he,
            ] : null,
            'version' => (int) $document->version,
            'previous_id' => $document->previous_id,
            'created_at' => $document->created_at?->toIso8601String(),
            'finished_at' => $document->finished_at?->toIso8601String(),
            'expires_at' => $document->expires_at?->toIso8601String(),
        ];
    }

    /** @return array<string, mixed> */
    public function detail(ReviewDocument $document): array
    {
        $document->loadMissing(['findings', 'previous:id,version']);
        $item = $this->item($document);
        $usage = (array) ($document->usage ?? []);

        return $item + [
            'file_url' => $this->storage->url($document->storage_path, 15),
            'summary_he' => $document->summary_he,
            'agent_message_he' => $document->agent_message_he,
            'agent_message_edited' => $document->agent_message_edited_at !== null,
            'findings' => $document->findings->map(fn (ReviewFinding $finding) => $this->finding($finding))->values()->all(),
            'checks' => array_values((array) ($document->checks ?? [])),
            'comparison' => $document->comparison,
            'generic' => ($document->form['rulebook'] ?? 'generic') === 'generic',
            'scanned' => (bool) ($usage['scanned'] ?? false),
            'partial' => (bool) ($document->progress['partial'] ?? false),
            'model' => $usage['model'] ?? null,
            'seconds' => $usage['seconds'] ?? null,
        ];
    }

    /** @return array<string, mixed> */
    public function finding(ReviewFinding $finding): array
    {
        return [
            'id' => $finding->id,
            'number' => $finding->number,
            'rule_id' => $finding->rule_id,
            'severity' => $finding->severity,
            'category' => $finding->category,
            'title_he' => $finding->title_he,
            'detail_he' => $finding->detail_he,
            'fix_he' => $finding->fix_he,
            'owner' => $finding->owner,
            'person_he' => $finding->person_he,
            'section_he' => $finding->section_he,
            'page' => $finding->page,
            'bbox' => $finding->bbox,
            'locations' => $finding->locations ?? [],
            'related' => $finding->related ?? [],
            'verified' => (bool) $finding->verified,
            'observed_he' => $finding->verification['observed'] ?? null,
            'confidence' => $finding->confidence,
            'source' => $finding->source,
            'status' => $finding->status,
            'dismissed_reason' => $finding->dismissed_reason,
            'dismissed_at' => $finding->dismissed_at?->toIso8601String(),
            'seen' => $finding->seen_at !== null,
        ];
    }

    /** @return array<string, mixed> */
    private function progress(ReviewDocument $document): array
    {
        $progress = (array) ($document->progress ?? []);

        return [
            'pages_total' => $progress['pages_total'] ?? $document->page_count,
            'pages_done' => (int) ($progress['pages_done'] ?? 0),
            'pages_read' => array_values((array) ($progress['pages_read'] ?? [])),
            'leads' => $document->status === ReviewDocument::STATUS_DONE ? [] : array_values((array) ($progress['leads'] ?? [])),
            'verifying' => $progress['verifying'] ?? null,
            'carrier_hint' => $progress['carrier_hint'] ?? null,
            'scanned' => (bool) ($progress['scanned'] ?? false),
            'message_he' => $progress['message_he'] ?? null,
            'at' => $progress['at'] ?? null,
        ];
    }

    /** @return list<array<string, mixed>> */
    private function people(ReviewDocument $document): array
    {
        return array_values(array_map(static fn (array $person) => array_intersect_key($person, array_flip([
            'role', 'index', 'role_he', 'name', 'id_masked', 'id_status', 'birth_date', 'age', 'insured', 'adult', 'must_sign', 'provisional',
        ])), (array) ($document->people ?? [])));
    }
}
