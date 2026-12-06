<?php

namespace App\Service\Review;

use App\Models\Review\ReviewDocument;
use App\Models\Review\ReviewFinding;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;

/**
 * Writes a review's progress as it happens and its answer when it is done.
 *
 * Progress is what the screen shows while the job runs — never invented:
 * the pages drawn (and their thumbnails), the form once it is named, each
 * page as its reading finishes with the leads it raised, how many findings
 * are being verified. Nothing written here contains page text beyond names,
 * and ID numbers only ever as a mask and a keyed hash.
 */
class ReviewPersister
{
    private const STAGE_MESSAGES = [
        'reading' => 'קורא את הקובץ…',
        'identifying' => 'מזהה את הטופס…',
        'checking' => 'קורא את העמודים…',
        'reasoning' => 'מצליב בין העמודים…',
        'verifying' => 'מאמת ממצאים בהגדלה…',
        'summarizing' => 'מסכם…',
    ];

    public function __construct(private ReviewStorage $storage)
    {
    }

    public function started(ReviewDocument $document): void
    {
        $document->forceFill([
            'status' => ReviewDocument::STATUS_PROCESSING,
            'stage' => 'reading',
            'started_at' => now(),
            'error_code' => null,
            'error_message_he' => null,
            'progress' => ['pages_total' => null, 'pages_done' => 0, 'pages_read' => [], 'leads' => [], 'message_he' => self::STAGE_MESSAGES['reading'], 'at' => now()->toIso8601String()],
        ])->save();
    }

    /**
     * The pipeline's progress callback for one document.
     *
     * @return callable(string, array<string, mixed>): void
     */
    public function progressFor(ReviewDocument $document): callable
    {
        return function (string $event, array $payload) use ($document): void {
            try {
                $this->apply($document, $event, $payload);
            } catch (Throwable $exception) {
                // Progress is a courtesy; the answer is what matters.
                report($exception);
            }
        };
    }

    private function apply(ReviewDocument $document, string $event, array $payload): void
    {
        $progress = (array) ($document->progress ?? []);
        $progress['at'] = now()->toIso8601String();
        $changes = [];

        switch ($event) {
            case 'stage':
                $stage = (string) $payload['stage'];
                $changes['stage'] = $stage;
                $progress['message_he'] = self::STAGE_MESSAGES[$stage] ?? ($progress['message_he'] ?? null);
                if ($stage === 'verifying') {
                    $count = (int) ($payload['verifying'] ?? 0);
                    $progress['verifying'] = $count;
                    $progress['message_he'] = $count > 0 ? "מאמת {$count} ממצאים בהגדלה ומצליב בין העמודים…" : 'מצליב בין העמודים…';
                }
                break;
            case 'prepared':
                $pages = [];
                foreach ((array) $payload['pages'] as $page) {
                    $number = (int) $page['index'];
                    $thumb = $payload['thumbs'][$number] ?? null;
                    if (is_string($thumb) && $thumb !== '') {
                        $this->storage->put($this->storage->thumbPath($document, $number), $thumb);
                    }
                    $pages[] = $page + ['thumb' => is_string($thumb) && $thumb !== ''];
                }
                $changes['pages'] = $pages;
                $changes['page_count'] = (int) $payload['page_count'];
                $progress['pages_total'] = (int) $payload['page_count'];
                $progress['scanned'] = (bool) ($payload['scanned'] ?? false);
                if (($payload['carrier'] ?? null) !== null) {
                    $progress['carrier_hint'] = $payload['carrier'];
                }
                $progress['message_he'] = sprintf('נקראו %d עמודים — מזהה את הטופס…', (int) $payload['page_count']);
                break;
            case 'identified':
                $identify = (array) $payload['identify'];
                $carrierKey = ReviewFingerprint::carrierKeyFor($identify['carrier_he'] ?? null);
                $changes['form'] = array_filter([
                    'carrier_key' => $carrierKey,
                    'carrier_he' => self::carrierHe($carrierKey, $identify['carrier_he'] ?? null),
                    'product_he' => $identify['product_he'] ?? null,
                    'form_code' => $identify['form_code'] ?? null,
                    'version' => $identify['version'] ?? null,
                    'confidence' => isset($identify['confidence']) ? round((float) $identify['confidence'], 2) : null,
                    'provisional' => true,
                ], static fn ($value) => $value !== null);
                $changes['people'] = array_values(array_map(static fn (array $person) => [
                    'role_he' => (string) ($person['role'] ?? ''),
                    'name' => (string) ($person['name'] ?? ''),
                    'provisional' => true,
                ] + ReviewPeople::role((string) ($person['role'] ?? '')), array_slice((array) ($identify['people'] ?? []), 0, 8)));
                $changes['agent'] = ['name' => $identify['agent_name'] ?? null, 'number' => $identify['agent_number'] ?? null];
                break;
            case 'page_read':
                $progress['pages_done'] = (int) $payload['pages_done'];
                $read = array_values(array_unique(array_merge((array) ($progress['pages_read'] ?? []), [(int) $payload['page']])));
                sort($read);
                $progress['pages_read'] = $read;
                $progress['leads'] = array_values(array_merge((array) ($progress['leads'] ?? []), array_slice((array) $payload['leads'], 0, 40)));
                $total = (int) ($progress['pages_total'] ?? 0);
                $progress['message_he'] = $total > 0 ? "נקראו {$progress['pages_done']} מתוך {$total} עמודים…" : 'קורא את העמודים…';
                break;
            default:
                return;
        }

        $document->forceFill($changes + ['progress' => $progress])->save();
    }

    /**
     * The answer: findings replace any earlier ones, the document carries the
     * verdict, the texts, the checklist and what it cost.
     *
     * @param  array<string, mixed>  $result  ReviewPipeline::run()
     */
    public function finished(ReviewDocument $document, array $result): void
    {
        DB::transaction(function () use ($document, $result): void {
            ReviewFinding::query()->where('document_id', $document->id)->delete();
            $keys = [];
            foreach ((array) $result['findings'] as $finding) {
                $row = ReviewFinding::query()->create([
                    'document_id' => $document->id,
                    'workspace_id' => $document->workspace_id,
                    'number' => $finding['number'],
                    'rule_id' => Str::limit((string) $finding['rule_id'], 60, ''),
                    'severity' => $finding['severity'],
                    'category' => $finding['category'],
                    'title_he' => Str::limit((string) $finding['title_he'], 490, '…'),
                    'detail_he' => $finding['detail_he'] ?: null,
                    'fix_he' => $finding['fix_he'] ?: null,
                    'owner' => in_array($finding['owner'], ReviewFinding::OWNERS, true) ? $finding['owner'] : 'agent',
                    'person_he' => $finding['person_he'],
                    'section_he' => $finding['section_he'],
                    'page' => $finding['page'],
                    'bbox' => $finding['bbox'],
                    'locations' => $finding['locations'] ?? null,
                    'related' => $finding['related'] ?: null,
                    'verified' => $finding['verified'],
                    'verification' => $finding['verification'],
                    'confidence' => $finding['confidence'],
                    'source' => $finding['source'],
                    'status' => ReviewFinding::STATUS_OPEN,
                ]);
                $keys[$finding['key']] = $row->id;
            }

            $checks = array_map(static function (array $check) use ($keys): array {
                $check['finding_ids'] = array_values(array_filter(array_map(static fn ($key) => $keys[$key] ?? null, (array) $check['finding_ids'])));

                return $check;
            }, (array) $result['checks']);

            $people = array_map(static fn (array $person) => array_diff_key($person, ['id_hash' => 1]), (array) $result['people']);
            $progress = (array) ($document->progress ?? []);
            $progress['message_he'] = $result['verdict_he'];
            $progress['partial'] = (bool) ($result['partial'] ?? false);
            $progress['at'] = now()->toIso8601String();

            $document->forceFill([
                'status' => ReviewDocument::STATUS_DONE,
                'stage' => 'done',
                'progress' => $progress,
                'page_count' => (int) $result['page_count'],
                'pages' => array_map(fn (array $page) => $page + ['thumb' => $this->storage->exists($this->storage->thumbPath($document, (int) $page['index']))], (array) $result['pages']),
                'form' => $result['form'],
                'people' => $people,
                'agent' => $result['agent'],
                'verdict' => $result['verdict'],
                'counts' => $result['counts'],
                'summary_he' => $result['summary_he'],
                'agent_message_he' => $result['agent_message_he'],
                'agent_message_edited_at' => null,
                'checks' => $checks,
                'usage' => $result['usage'] + ['overlay' => $result['overlay'] ?? null, 'scanned' => $result['scanned'] ?? false],
                'search_terms' => $this->searchTerms($document, $result),
                'finished_at' => now(),
            ])->save();

            if ($document->previous_id !== null) {
                $this->compare($document->fresh());
            }
        });
    }

    public function failed(ReviewDocument $document, string $code, string $messageHe): void
    {
        $progress = (array) ($document->progress ?? []);
        $progress['message_he'] = $messageHe;
        $progress['at'] = now()->toIso8601String();
        $document->forceFill([
            'status' => ReviewDocument::STATUS_FAILED,
            'error_code' => Str::limit($code, 60, ''),
            'error_message_he' => Str::limit($messageHe, 990, '…'),
            'progress' => $progress,
            'finished_at' => now(),
            'verdict' => null,
        ])->save();
    }

    /**
     * After a corrected version is checked: which of the previous version's
     * findings are gone (resolved), which remain, which are new. Matched by
     * page and place (or, failing that, by rule and person on the same page).
     */
    public function compare(ReviewDocument $document): void
    {
        $previous = ReviewDocument::query()->with('findings')->find($document->previous_id);
        if ($previous === null) {
            return;
        }
        $current = $document->findings()->get();
        $open = $previous->findings->where('status', ReviewFinding::STATUS_OPEN)->values();
        $pairs = [];
        $matched = [];
        // Same place first; then, for what is left, the same rule about the same person on the same page.
        $passes = [
            static fn (ReviewFinding $old, ReviewFinding $new) => $new->bbox !== null && $old->bbox !== null && ReviewAssembler::iou($new->bbox, $old->bbox) > 0.15,
            static fn (ReviewFinding $old, ReviewFinding $new) => $new->rule_id === $old->rule_id && $new->category === $old->category && ($new->person_he ?? '') === ($old->person_he ?? ''),
        ];
        foreach ($passes as $same) {
            foreach ($open as $old) {
                if (isset($pairs[$old->id])) {
                    continue;
                }
                $match = $current->first(fn (ReviewFinding $new) => ! isset($matched[$new->id]) && $new->page === $old->page && $same($old, $new));
                if ($match !== null) {
                    $matched[$match->id] = true;
                    $pairs[$old->id] = $match;
                }
            }
        }
        $remaining = [];
        $resolved = [];
        foreach ($open as $old) {
            if (isset($pairs[$old->id])) {
                $remaining[] = ['previous_id' => $old->id, 'id' => $pairs[$old->id]->id, 'number' => $pairs[$old->id]->number];
            } else {
                $resolved[] = ['previous_id' => $old->id, 'number' => $old->number, 'title_he' => $old->title_he, 'page' => $old->page, 'bbox' => $old->bbox, 'severity' => $old->severity];
            }
        }
        $new = $current->reject(fn (ReviewFinding $f) => isset($matched[$f->id]))->pluck('id')->values()->all();

        $document->forceFill(['comparison' => [
            'previous_id' => $previous->id,
            'previous_version' => $previous->version,
            'previous_total' => count($remaining) + count($resolved),
            'resolved' => $resolved,
            'remaining' => $remaining,
            'new' => $new,
        ]])->save();
    }

    private function searchTerms(ReviewDocument $document, array $result): string
    {
        $terms = [$document->filename];
        foreach ((array) ($result['people_index'] ?? []) as $person) {
            if (($person['name'] ?? '') !== '') {
                $terms[] = $person['name'];
            }
            if (($person['id_hash'] ?? null) !== null) {
                $terms[] = 'id:' . $person['id_hash'];
            }
        }
        $terms[] = (string) ($result['agent']['name'] ?? '');
        $terms[] = (string) ($result['agent']['number'] ?? '');
        $terms[] = (string) ($result['form']['carrier_he'] ?? '');
        $terms[] = (string) ($result['form']['product_he'] ?? '');

        return mb_substr(implode(' | ', array_filter($terms)), 0, 4000);
    }

    private static function carrierHe(?string $key, ?string $read): ?string
    {
        foreach ((array) config('review.carriers', []) as $carrier) {
            if ($carrier['key'] === $key) {
                return $carrier['he'];
            }
        }

        return $read;
    }
}
