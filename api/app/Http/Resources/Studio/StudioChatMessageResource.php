<?php

namespace App\Http\Resources\Studio;

use App\Models\Studio\StudioChatMessage;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioRun;
use App\Service\Studio\StudioQuerySentence;
use App\Service\Studio\StudioScope;
use App\Service\Studio\StudioStorage;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A chat message. An assistant message carries its turn's status and, once
 * done, the fields of its kind; the documents under an answer are looked up
 * when shown, so titles and thumbnail links are current.
 */
class StudioChatMessageResource extends JsonResource
{
    private bool $runDetail = false;

    /** @var array{0: bool, 1: array<string, mixed>|null} whether the request's selection is known, and it as `POST /chat`'s scope */
    private array $scope = [false, null];

    /** The run of a change message in full, as `POST /runs` returns it. */
    public function withRunDetail(): self
    {
        $this->runDetail = true;

        return $this;
    }

    /**
     * A person's message with the selection it was asked with, from the turn
     * that answered it ({@see \App\Service\Studio\StudioScope::asRequest()}).
     *
     * @param  array<string, mixed>  $turnPayload
     */
    public function withScopeOf(array $turnPayload): self
    {
        if (array_key_exists('selection', $turnPayload)) {
            $this->scope = [true, StudioScope::asRequest(is_array($turnPayload['selection']) ? $turnPayload['selection'] : null)];
        }

        return $this;
    }

    public function toArray(Request $request): array
    {
        /** @var StudioChatMessage $message */
        $message = $this->resource;

        if ($message->role === StudioChatMessage::ROLE_USER) {
            return [
                'id' => $message->id,
                'role' => 'user',
                'text' => $message->text,
                'created_at' => optional($message->created_at)->toIso8601String(),
                'author' => $message->relationLoaded('user') && $message->user ? ['id' => $message->user->id, 'name' => $message->user->name] : null,
            ] + ($this->scope[0] ? [
                // As it was asked, to ask again over the same forms (`POST /chat`'s scope): null is the whole library.
                'scope' => $this->scope[1],
            ] : []);
        }

        $payload = (array) ($message->payload ?? []);
        $data = [
            'id' => $message->id,
            'role' => 'assistant',
            'kind' => $message->kind,
            'status' => $message->status,
            'text_he' => $message->text,
            'error_he' => $message->error_he,
            'created_at' => optional($message->created_at)->toIso8601String(),
        ];

        if ($message->status !== 'done') {
            return $data;
        }

        return $data + match ($message->kind) {
            'question' => self::question($payload),
            'change' => [
                'run' => $this->run($message, $request),
                'assumptions_he' => array_values((array) ($payload['assumptions_he'] ?? [])),
            ],
            // What a form says, and the quotes it rests on: every quote was
            // found in the form; page and rects are null and [] where the
            // engine could not place it.
            'document' => [
                'answer_he' => $payload['answer_he'] ?? $message->text,
                'documents' => self::withThumbnails(array_values((array) ($payload['documents'] ?? []))),
                'document_ids' => array_values(array_column((array) ($payload['documents'] ?? []), 'id')),
                'quotes' => array_values((array) ($payload['quotes'] ?? [])),
                'dropped_quotes' => (int) ($payload['dropped_quotes'] ?? 0),
                'notes_he' => array_values((array) ($payload['notes_he'] ?? [])),
            ],
            'clarify' => [
                'question_he' => $payload['question_he'] ?? $message->text,
                'options' => array_values(array_map(static fn (array $option) => [
                    'label_he' => $option['label_he'] ?? '',
                    'patch' => $option['patch'] ?? null,
                    'count' => $option['count'] ?? null,
                    'document_ids' => array_values((array) ($option['document_ids'] ?? [])),
                ], (array) ($payload['options'] ?? []))),
            ],
            default => [
                'reason' => $payload['reason'] ?? 'other',
                'message_he' => $payload['message_he'] ?? $message->text,
                'parts' => array_values((array) ($payload['parts'] ?? [])),
                'alternatives' => array_values((array) ($payload['alternatives'] ?? [])),
            ],
        };
    }

    /**
     * A question's answer as the client reads it: from a finished turn, or
     * from a query run on its own.
     *
     * @param  array<string, mixed>  $answer
     * @return array<string, mixed>
     */
    public static function question(array $answer): array
    {
        return [
            'kind' => 'question',
            'answer_he' => $answer['answer_he'] ?? '',
            'interpretation_he' => $answer['interpretation_he'] ?? null,
            // The answer as one sentence in pieces, its phrases as chips: "251 טפסים מזכירים «X» ולא «Y»".
            'reading' => is_array($answer['query'] ?? null) ? StudioQuerySentence::tokens($answer['query'], (int) ($answer['count'] ?? 0)) : [],
            'query' => $answer['query'] ?? null,
            'count' => (int) ($answer['count'] ?? 0),
            'total' => (int) ($answer['total'] ?? 0),
            'document_ids' => array_values((array) ($answer['document_ids'] ?? [])),
            'documents' => self::documentsOf((array) ($answer['documents'] ?? [])),
            'variants' => $answer['variants'] ?? null,
            'docs_with_2plus' => $answer['docs_with_2plus'] ?? null,
            // "כמה טפסים יש בכל תיקייה?": each folder with its count and forms.
            'groups' => $answer['groups'] ?? null,
            'check' => $answer['check'] ?? null,
        ] + (isset($answer['by_language']) ? [
            // The forms counted by the language they say it in, each once: {he, ar, both}, adding up to `count`.
            'by_language' => ['he' => (int) ($answer['by_language']['he'] ?? 0), 'ar' => (int) ($answer['by_language']['ar'] ?? 0), 'both' => (int) ($answer['by_language']['both'] ?? 0)],
            'languages_he' => $answer['languages_he'] ?? null,
        ] : []) + (isset($answer['not_searched']) ? [
            // What the request named that the search left out (`studio:coverage-guard`): [{kind, text}] and the line that says it.
            'not_searched' => array_values(array_map(static fn (array $item) => ['kind' => (string) $item['kind'], 'text' => (string) $item['text']], (array) $answer['not_searched'])),
            'not_searched_he' => $answer['not_searched_he'] ?? null,
        ] : []);
    }

    /**
     * The forms an answer read, each with a thumbnail link signed now: a link
     * kept from when the answer was written would have expired.
     *
     * @param  list<array<string, mixed>>  $documents
     * @return list<array<string, mixed>>
     */
    private static function withThumbnails(array $documents): array
    {
        $versions = StudioDocument::query()
            ->whereIn('id', array_column($documents, 'id'))
            ->with('currentVersion:id,document_id,thumbnail_path')
            ->get(['id', 'current_version_id'])
            ->keyBy('id');
        $storage = app(StudioStorage::class);

        return array_map(static fn (array $document) => $document + [
            'thumbnail_url' => $storage->urlOrNull($versions->get($document['id'] ?? '')?->currentVersion?->thumbnail_path),
        ], $documents);
    }

    /**
     * @param  list<array{id: string, match_count: int, snippets: list<array<string, mixed>>}>  $entries
     * @return list<array<string, mixed>>
     */
    private static function documentsOf(array $entries): array
    {
        $ids = array_column($entries, 'id');
        $documents = StudioDocument::query()
            ->whereIn('id', $ids)
            ->with('currentVersion:id,document_id,thumbnail_path')
            ->get(['id', 'title', 'form_code', 'format', 'folder', 'original_filename', 'version_label', 'current_version_id'])
            ->keyBy('id');
        $storage = app(StudioStorage::class);
        $out = [];

        foreach ($entries as $entry) {
            $document = $documents->get($entry['id']);
            if ($document === null) {
                continue;
            }

            $out[] = [
                'id' => $document->id,
                'title' => $document->title,
                'form_code' => $document->form_code,
                'format' => $document->format,
                'folder' => $document->folder,
                'original_filename' => $document->original_filename,
                'version_label' => $document->version_label,
                'thumbnail_url' => $storage->urlOrNull($document->currentVersion?->thumbnail_path),
                'match_count' => (int) ($entry['match_count'] ?? 0),
                'snippets' => array_values((array) ($entry['snippets'] ?? [])),
            ] + (isset($entry['languages']) ? ['languages' => array_values((array) $entry['languages'])] : []);
        }

        return $out;
    }

    private function run(StudioChatMessage $message, Request $request): ?array
    {
        $run = $message->relationLoaded('run') ? $message->run : StudioRun::query()->find($message->run_id);
        if ($run === null) {
            return null;
        }

        $run->loadMissing('creator:id,name');
        $resource = new StudioRunResource($run);

        return ($this->runDetail ? $resource->withDetail() : $resource)->resolve($request);
    }
}
