<?php

namespace App\Service\Studio;

use App\Enums\SettingsKey;
use App\Exceptions\PlanLimitException;
use App\Jobs\Studio\RunStudioChatTurn;
use App\Models\Studio\StudioChatMessage;
use App\Models\Studio\StudioConversation;
use App\Models\Studio\StudioDocument;
use App\Models\Setting;
use App\Models\Studio\StudioRun;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\Prompts\Prompt;
use App\Service\AI\Prompts\Studio\StudioArabicLookupPrompt;
use App\Service\AI\Prompts\Studio\StudioCompileChangePrompt;
use App\Service\AI\Prompts\Studio\StudioUnderstandPrompt;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\OpenAi\ConcurrentRequests;
use App\Service\OpenAi\GptCompleter;
use App\Service\OpenAi\InvalidStructuredResponseException;
use Illuminate\Contracts\Cache\Lock;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use InvalidArgumentException;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Throwable;

/**
 * A studio chat turn, in the fixed two-call workflow of SPEC v2.1:
 *
 *   understand (model; no document text) → search (code) → a question is
 *   answered from a template, done → a change is compiled (model; reads the
 *   matched contexts and cites their ids) → validated (code; a targeted
 *   re-ask, then a clarify built by code) → a plan, ready to review.
 *
 * The turn is created at once and worked on by a job; its `steps` are saved
 * as they happen, in Hebrew written here, for the client polling it. Every
 * number, find string and document list is the code's. Each turn keeps its
 * trace: models, prompt hashes, raw answers, validator outcomes, tokens and
 * latency.
 */
class StudioChat
{
    private const HISTORY_VERBATIM = 6;

    private const SHOWN = 50;

    /** When the current turn's model calls have to be over. */
    private float $deadline = INF;

    /**
     * Whether this turn reads "not" by the narrow patterns (`studio:negation-rules`):
     * read once, at the turn's start, so the cache lookup, the guard and the cache
     * write all go by one value.
     */
    private bool $negationRules = false;

    private ?StudioNegationPatterns $negationPatterns = null;

    public function __construct(
        private StudioQuery $query,
        private StudioChecks $checks,
        private StudioRunService $runs,
        private StudioScope $scope,
        private StudioCompleterFactory $completers,
        private StudioCandidates $candidates,
        private StudioTextAnalyzer $analyzer,
        private StudioPlanAnnotator $annotator,
        private StudioDocumentQuestion $documents,
        private StudioFormResolver $forms,
        private StudioProfile $profile,
        private StudioArabicLookup $arabicLookup,
    ) {
    }

    /**
     * Take a message and queue its turn.
     *
     * @param  array{document_ids?: list<string>, filter?: array<string, mixed>}|null  $scope
     * @return array{conversation: StudioConversation, user_message: StudioChatMessage, turn: StudioChatMessage}
     */
    public function start(Workspace $workspace, User $user, string $text, ?string $conversationId, ?array $scope): array
    {
        // Refused before anything is kept: no conversation is left behind a question AI could not take.
        app(StudioAiUsage::class)->assertAvailable($workspace);
        // A selection that names its forms and holds none (all gone, or none of this workspace) is
        // refused, never read as the whole library, which only no selection at all means.
        $selection = $scope === null ? null : $this->scope->resolve($workspace, $scope['document_ids'] ?? null, $scope['filter'] ?? null);
        abort_if($selection !== null && $selection['total'] === 0, 422, trans('studio.chat.no_forms_selected'));

        $conversation = $conversationId === null
            ? StudioConversation::query()->create(['workspace_id' => $workspace->id, 'user_id' => $user->id, 'title_he' => Str::limit(trim($text), 80, '')])
            : StudioConversation::forWorkspace($workspace)->findOrFail($conversationId);

        $history = $this->history($conversation);
        $said = $this->said($conversation);

        // The question is charged with the turn that answers it, or neither is kept.
        try {
            [$userMessage, $turn] = $this->keep($conversation, $workspace, $user, $text, $history, $said, $selection);
        } catch (PlanLimitException $refused) {
            if ($conversationId === null) {
                $conversation->delete();
            }

            throw $refused;
        }

        $conversation->touch();

        StudioAudit::record(StudioAudit::CHAT_ASKED, $workspace->id, $user, $turn, [
            'surface' => 'library',
            'conversation_id' => $conversation->id,
            'turn_id' => $turn->id,
            'length' => mb_strlen(trim($text)),
        ]);

        RunStudioChatTurn::dispatch($turn->id);

        return ['conversation' => $conversation, 'user_message' => $userMessage, 'turn' => $turn->fresh()];
    }

    /**
     * The person's message and the turn that answers it, kept with the
     * question's charge in one transaction.
     *
     * @param  array<string, mixed>|null  $selection
     * @return array{0: StudioChatMessage, 1: StudioChatMessage}
     *
     * @throws PlanLimitException
     */
    private function keep(StudioConversation $conversation, Workspace $workspace, User $user, string $text, array $history, array $said, ?array $selection): array
    {
        return DB::transaction(function () use ($conversation, $workspace, $user, $text, $history, $said, $selection) {
            $userMessage = $conversation->messages()->create([
                'workspace_id' => $workspace->id,
                'user_id' => $user->id,
                'role' => StudioChatMessage::ROLE_USER,
                'text' => trim($text),
            ]);

            $turn = $conversation->messages()->create([
                'workspace_id' => $workspace->id,
                'user_id' => $user->id,
                'role' => StudioChatMessage::ROLE_ASSISTANT,
                'status' => 'queued',
                'text' => '',
                'steps' => [self::stepRow('understand', 'pending')],
                'payload' => [
                    'request' => trim($text),
                    // The person's message this turn answers: a reopened conversation gives it its selection.
                    'user_message_id' => $userMessage->id,
                    'history' => $history,
                    'said' => $said,
                    'selection' => $selection === null ? null : ['document_ids' => $selection['document_ids'], 'total' => $selection['total'], 'filter' => $selection['filter'] ?? null],
                ],
            ]);

            app(StudioAiUsage::class)->charge($workspace, $user, EnterpriseAiQuota::OP_STUDIO_CHAT, StudioAiUsage::chatKey($turn->id), [
                'source_type' => 'studio_chat_turn',
                'source_id' => $turn->id,
            ]);

            return [$userMessage, $turn];
        });
    }

    /** Work a queued turn through to its answer; never throws. */
    public function process(string $turnId): void
    {
        $turn = StudioChatMessage::query()->find($turnId);
        if ($turn === null || ! in_array($turn->status, ['queued', 'running'], true)) {
            return;
        }

        StudioAiUsage::within($turn->user_id, $turn->workspace_id, fn () => $this->work($turn));
    }

    private function work(StudioChatMessage $turn): void
    {
        $started = microtime(true);
        $this->deadline = $started + (float) config('studio.chat.budget_seconds', 240);
        $turn->forceFill(['status' => 'running'])->save();
        $trace = ['calls' => [], 'validation' => []];
        $usage = app(StudioAiUsage::class);
        $key = StudioAiUsage::chatKey($turn->id);

        try {
            $workspace = Workspace::query()->findOrFail($turn->workspace_id);
            // The vetting of the Arabic it is given, as switched when the turn began ({@see StudioEquivalents::pinned()}).
            [$kind, $text, $result] = StudioEquivalents::pinned(function () use ($workspace, $turn, &$trace) {
                return $this->pipeline($workspace, $turn, $trace);
            });
            $trace['latency_ms'] = (int) round((microtime(true) - $started) * 1000);

            if (StudioChatMessage::query()->whereKey($turn->id)->value('status') === 'cancelled') {
                // Stopped before the model was asked: nothing to pay for.
                if (! self::askedModel($trace)) {
                    $usage->refund($key, 'cancelled');
                }

                return;
            }

            // Answered by code alone (what it can do, a list taken out, a
            // request to fill in): free. A change it planned is charged.
            if (! self::askedModel($trace) && ($result['run_id'] ?? null) === null) {
                $usage->refund($key, 'no_model');
            }

            $turn->forceFill([
                'status' => 'done',
                'kind' => $kind,
                'text' => $text,
                'payload' => array_merge((array) $turn->payload, $result),
                'run_id' => $result['run_id'] ?? null,
                'trace' => $trace,
            ])->save();
            $turn->conversation?->forceFill(['last_kind' => $kind])->save();
        } catch (Throwable $exception) {
            Log::warning('Studio chat turn failed', ['turn_id' => $turn->id, 'error' => $exception->getMessage()]);
            $trace['error'] = ['class' => $exception::class, 'message' => Str::limit($exception->getMessage(), 2000)];
            $trace['latency_ms'] = (int) round((microtime(true) - $started) * 1000);

            $turn->forceFill([
                'status' => 'failed',
                'error_he' => $exception instanceof HttpException && $exception->getStatusCode() === 503
                    ? $exception->getMessage()
                    : self::he('failed'),
                'trace' => $trace,
            ])->save();
            // Our failure, not the person's question: given back.
            $usage->refund($key, 'failed');
        }
    }

    public function cancel(StudioChatMessage $turn): StudioChatMessage
    {
        if (in_array($turn->status, ['queued', 'running'], true)) {
            $queued = $turn->status === 'queued';
            $turn->forceFill(['status' => 'cancelled', 'error_he' => self::he('cancelled')])->save();
            // Not started: no model was asked. A running turn settles when it stops.
            if ($queued) {
                app(StudioAiUsage::class)->refund(StudioAiUsage::chatKey($turn->id), 'cancelled');
            }
        }

        return $turn->fresh();
    }

    /** Whether the turn reached the model at least once. */
    private static function askedModel(array $trace): bool
    {
        foreach ((array) ($trace['calls'] ?? []) as $call) {
            if (is_array($call) && ($call['error'] ?? null) !== 'no time left in the turn') {
                return true;
            }
        }

        return false;
    }

    /**
     * Run a question with no model: the chips a person edited, or a query
     * sent on its own.
     *
     * @param  array<string, mixed>  $dsl  a normalised DSL
     * @param  list<string>|null  $scope
     * @return array<string, mixed>  a question answer's fields
     */
    /**
     * An answer's sentence edited (POST /query): each phrase the person
     * changed or added there (`$phrases`) gets its Arabic as a first answer's
     * would - the profile's pair first, then what the library confirmed
     * before, then, with the Arabic lookup on, the forms' own Arabic read by
     * the model and kept only where they print it. A phrase given its Arabic
     * already is left as it is; one nothing gives stays Hebrew.
     *
     * The lookup is a model call on the person's behalf: never while the
     * workspace's AI is paused or its contract spent (the phrase then stays
     * Hebrew, as with the lookup off), and charged as one request when it is
     * made, given back when it fails.
     *
     * @param  array<string, mixed>  $dsl  normalized
     * @param  list<string>  $phrases
     * @param  list<string>|null  $scope
     * @return array<string, mixed>
     */
    public function withArabicFor(Workspace $workspace, array $dsl, array $phrases, ?array $scope, ?User $user = null): array
    {
        $key = static fn (string $phrase) => mb_strtolower(StudioTextAnalyzer::canonical($phrase));
        $wanted = array_flip(array_map($key, array_filter($phrases, 'is_string')));
        $terms = [];
        foreach (['all', 'any'] as $side) {
            foreach ((array) ($dsl[$side] ?? []) as $index => $condition) {
                $term = is_array($condition['not'] ?? null) ? $condition['not'] : $condition;
                $phrase = (string) ($term['phrase'] ?? '');
                $hasArabic = collect((array) ($term['equivalents'] ?? []))->contains(static fn ($equivalent) => ($equivalent['language'] ?? null) === 'ar');
                if (isset($wanted[$key($phrase)]) && ! $hasArabic && preg_match('/\p{Hebrew}/u', $phrase) === 1) {
                    $terms[] = [$side, $index, isset($condition['not']), $phrase, (string) ($term['morphology'] ?? StudioDsl::defaultMorphology($phrase))];
                }
            }
        }
        if ($terms === []) {
            return $dsl;
        }

        $found = [];
        foreach ($terms as [, , , $phrase]) {
            $arabic = array_values(array_filter(
                [...StudioEquivalents::fromProfile($workspace->id, $phrase), ...StudioEquivalents::remembered($workspace->id, $phrase, 'find')],
                static fn ($equivalent) => is_array($equivalent) && ($equivalent['language'] ?? null) === 'ar' && is_string($equivalent['phrase'] ?? null)
            ));
            if ($arabic !== []) {
                $found[$key($phrase)] = $arabic;
            }
        }
        $rest = array_values(array_filter($terms, static fn (array $term) => ! isset($found[$key($term[3])])));
        if ($rest !== [] && StudioArabicLookup::switchedOn() && $this->aiAvailable($workspace)) {
            $pairs = array_values(array_map(static fn (array $term) => ['find' => $term[3], 'replace' => '', 'morphology' => $term[4]], $rest));
            // The Arabic the query already says for its other terms, and what code knows for these: claims a looked-up name may not take.
            $known = [];
            foreach (['all', 'any'] as $side) {
                foreach ((array) ($dsl[$side] ?? []) as $condition) {
                    $term = is_array($condition['not'] ?? null) ? $condition['not'] : $condition;
                    foreach ((array) ($term['equivalents'] ?? []) as $equivalent) {
                        if (($equivalent['language'] ?? null) === 'ar' && is_string($equivalent['phrase'] ?? null) && is_string($term['phrase'] ?? null)) {
                            $known[] = ['of' => $term['phrase'], 'language' => 'ar', 'phrase' => $equivalent['phrase'], 'role' => 'find'];
                        }
                    }
                }
            }
            foreach ($terms as [, , , $phrase]) {
                foreach ($found[$key($phrase)] ?? [] as $equivalent) {
                    $known[] = ['of' => $phrase, 'language' => 'ar', 'phrase' => (string) $equivalent['phrase'], 'role' => 'find'];
                }
            }
            $trace = ['calls' => []];
            $usage = app(StudioAiUsage::class);
            $looked = StudioAiUsage::within($user?->id, $workspace->id, fn () => $this->arabicLookup->lookUp(
                $workspace->id,
                $pairs,
                $this->scopeTexts($workspace, $scope),
                $known,
                function (StudioArabicLookupPrompt $lookup) use ($workspace, $user, $usage, &$trace): array {
                    // Charged only when the model is asked; a failure of ours gives it back. A
                    // contract paused or spent since refuses it, and the phrase stays Hebrew.
                    $charge = $usage->charge($workspace, $user, EnterpriseAiQuota::OP_STUDIO_CHAT, StudioAiUsage::queryKey((string) Str::uuid()), ['source_type' => 'studio_query_lookup']);
                    try {
                        return $this->call($lookup, 'arabic_lookup', $trace);
                    } catch (Throwable $exception) {
                        if ($charge !== null) {
                            $usage->refund($charge->idempotency_key, 'studio_query_lookup_failed');
                        }

                        throw $exception;
                    }
                }
            ));
            foreach ($looked['equivalents'] as $equivalent) {
                if (($equivalent['role'] ?? 'find') === 'find') {
                    $found[$key((string) $equivalent['of'])][] = ['language' => 'ar', 'phrase' => (string) $equivalent['phrase']];
                }
            }
        }

        foreach ($terms as [$side, $index, $negated, $phrase]) {
            $arabic = $found[$key($phrase)] ?? [];
            if ($arabic === []) {
                continue;
            }
            $term = $negated ? $dsl[$side][$index]['not'] : $dsl[$side][$index];
            $term['equivalents'] = StudioDsl::equivalents([...(array) ($term['equivalents'] ?? []), ...$arabic], $phrase);
            if ($negated) {
                $dsl[$side][$index]['not'] = $term;
            } else {
                $dsl[$side][$index] = $term;
            }
        }

        return $dsl;
    }

    /** Whether the workspace's AI may be asked now: not paused, its contract not spent. */
    private function aiAvailable(Workspace $workspace): bool
    {
        try {
            app(StudioAiUsage::class)->assertAvailable($workspace);

            return true;
        } catch (PlanLimitException) {
            return false;
        }
    }

    public function answer(Workspace $workspace, array $dsl, ?array $scope): array
    {
        $dsl = $this->countEquivalents($workspace, $dsl, $scope);
        $result = $this->query->run($workspace->id, StudioDsl::toQuery($dsl), $scope, self::SHOWN);
        if (isset($dsl['sort'])) {
            return $this->byVersion($dsl, $result);
        }
        if (isset($dsl['group_by'])) {
            return $this->byFolder($dsl, $result);
        }
        $variants = $dsl['variants_of'] === null ? null : StudioDsl::variants($this->analyzer, $dsl['variants_of'], $this->textsOf($result['ids']));
        // About one form by its number: whether the library holds it at all,
        // and when that is all that is asked, what it is.
        $copies = count($dsl['filters']['form_codes'] ?? []) === 1
            ? $this->query->run($workspace->id, ['form_codes' => $dsl['filters']['form_codes']], $scope)['count']
            : null;
        [$facts, $form] = $copies > 0 && StudioQuerySentence::onlyForm($dsl) ? $this->formFacts($workspace, $dsl['filters']['form_codes'][0]) : [null, null];

        $check = null;
        if ($scope === null && $dsl['variants_of'] === null) {
            $check = StudioChecks::describe(StudioDsl::toQuery($dsl)) + [
                'label_he' => Str::limit(StudioQuerySentence::interpretation($dsl), 120, ''),
                'query' => $dsl,
            ];
        }

        return [
            'answer_he' => $facts ?? StudioQuerySentence::answer($dsl, $result['count'], $result['total'], $variants, $copies),
            'interpretation_he' => StudioQuerySentence::interpretation($dsl),
            'query' => $dsl,
            'count' => $result['count'],
            'total' => $result['total'],
            // One more than a run may take, so a change to "the ones you found" can tell.
            'document_ids' => array_slice($result['ids'], 0, (int) config('studio.runs.max_documents', 2000) + 1),
            'documents' => array_map(
                static fn (string $id) => ['id' => $id] + ($result['documents'][$id] ?? ['match_count' => 0, 'snippets' => []]),
                array_slice($result['ids'], 0, self::SHOWN),
            ),
            'variants' => $variants['variants'] ?? null,
            'docs_with_2plus' => $variants['docs_with_2plus'] ?? null,
            'check' => $check,
        ] + ($form === null ? [] : ['form' => $form])
            // Said in both of the library's languages: the forms by language, each once, adding up to
            // the count («142 טפסים: 120 בעברית · 18 בערבית · 4 בשתי השפות»).
            + (isset($result['by_language']) ? [
                'by_language' => $result['by_language'],
                'languages_he' => StudioQuerySentence::languages($result['by_language'], $dsl['languages'] ?? null),
                // The forms only the Arabic side found, for the eval's reviewed diff; not shown.
                'arabic_only_ids' => array_slice($result['arabic_only'] ?? [], 0, 300),
            ] : []);
    }

    /**
     * "מה זה טופס 972?": what the library knows of it, from its record —
     * its title, folder, pages, printed version date, language and whether
     * it is accessible — and its other versions. Never what it says: that
     * is a document answer, read from its text.
     */
    /**
     * @return array{0: ?string, 1: ?array<string, mixed>} the answer, and what it says of the form, as code read it
     */
    private function formFacts(Workspace $workspace, string $code): array
    {
        $resolved = $this->forms->resolve($workspace, [$code], null);
        $main = isset($resolved['documents'][0]) ? StudioDocument::query()->find($resolved['documents'][0]->id) : null;
        if ($main === null) {
            return [null, null];
        }
        $others = $resolved['others'][$main->id] ?? [];
        $folder = (string) $main->folder;
        $facts = array_values(array_filter([
            $folder === '' ? null : self::he('fact_folder', ['folder' => ($slash = mb_strrpos($folder, '/')) === false ? $folder : mb_substr($folder, $slash + 1)]),
            $main->page_count > 0 ? trans_choice('studio.chat.fact_pages', $main->page_count, ['count' => $main->page_count], 'he') : null,
            ($main->version_label ?? '') !== '' ? self::he('fact_version', ['label' => $main->version_label]) : null,
            $main->language !== null ? trans('studio.query.language_' . $main->language, [], 'he') : null,
            match (true) {
                $main->format !== StudioDocument::FORMAT_PDF => self::he('fact_word'),
                $main->tagged === null => null,
                default => self::he($main->tagged ? 'fact_pdf_tagged' : 'fact_pdf_untagged'),
            },
        ]));

        $text = self::he($facts === [] ? 'form_facts_none' : 'form_facts', [
            'form' => self::he('form_label', ['code' => $code]),
            'title' => $main->title,
            'facts' => implode(', ', $facts),
        ]);

        $form = [
            'id' => (string) $main->id,
            'form_code' => $main->form_code,
            'title' => $main->title,
            'version_label' => $main->version_label,
            'page_count' => (int) $main->page_count,
            'other_versions' => count($others),
        ];

        return [$others === [] ? $text : $text . ' ' . trans_choice('studio.chat.form_versions_more', count($others), [
            'count' => count($others),
            'kinds' => StudioDocumentQuestion::kinds($others),
        ], 'he'), $form];
    }

    /**
     * "מה הטופס הכי ישן?", "אילו טפסים עודכנו לאחרונה?": the forms by the
     * version date printed on them, each named with its date. "The oldest"
     * when several print that date is all of them (up to ten), not one.
     *
     * @param  array{count: int, total: int, ids: list<string>}  $result
     * @return array<string, mixed>
     */
    private function byVersion(array $dsl, array $result): array
    {
        $sorted = StudioQuerySentence::oneForm($dsl)
            ? StudioVersionOrder::sort($result['ids'], $dsl['sort']['order'])
            : StudioVersionOrder::top($result['ids'], $dsl['sort']);
        $rows = $sorted['rows'];
        $snippet = static function (string $label): array {
            $text = trans('studio.query.version_snippet', ['label' => $label], 'he');
            $end = StudioQuery::utf16Length($text);

            return ['text' => $text, 'highlights' => [[$end - StudioQuery::utf16Length($label), $end]]];
        };

        return [
            'answer_he' => StudioQuerySentence::byVersion($dsl, $rows, $sorted['tied'], $sorted['undated']),
            'interpretation_he' => StudioQuerySentence::interpretation($dsl),
            'query' => $dsl,
            'count' => count($rows),
            'total' => $result['total'],
            // The other numbers the answer says: forms sharing the first date, and forms with none.
            'tied' => $sorted['tied'],
            'undated' => $sorted['undated'],
            'document_ids' => array_column($rows, 'id'),
            // Each with what the answer says of it, as code read it off its record.
            'documents' => array_map(static fn (array $row) => [
                'id' => $row['id'],
                'form_code' => $row['form_code'],
                'title' => $row['title'],
                'version_label' => $row['version_label'],
                'match_count' => 0,
                'snippets' => [$snippet($row['version_label'])],
            ], $rows),
            'variants' => null,
            'docs_with_2plus' => null,
            'check' => null,
        ];
    }

    /**
     * "כמה טפסים יש בכל תיקייה?": every folder with its count, most first,
     * each with its forms so the map can light one.
     *
     * @param  array{count: int, total: int, ids: list<string>, documents: array<string, array<string, mixed>>}  $result
     * @return array<string, mixed>
     */
    private function byFolder(array $dsl, array $result): array
    {
        $folderOf = [];
        foreach (array_chunk($result['ids'], 1000) as $chunk) {
            foreach (StudioDocument::query()->whereIn('id', $chunk)->toBase()->get(['id', 'folder']) as $row) {
                $folderOf[(string) $row->id] = (string) ($row->folder ?? '');
            }
        }
        $folders = [];
        foreach ($result['ids'] as $id) {
            $folders[$folderOf[$id] ?? ''][] = $id;
        }

        // A folder is called by its own name ("אבטלה"), unless two share it.
        $leaf = static fn (string $folder) => ($slash = mb_strrpos($folder, '/')) === false ? $folder : mb_substr($folder, $slash + 1);
        $names = array_count_values(array_map($leaf, array_map('strval', array_keys($folders))));
        $groups = [];
        foreach ($folders as $folder => $ids) {
            $folder = (string) $folder;
            $groups[] = [
                'folder' => $folder === '' ? null : $folder,
                'label_he' => $folder === '' ? trans('studio.query.no_folder', [], 'he') : ($names[$leaf($folder)] > 1 ? $folder : $leaf($folder)),
                'count' => count($ids),
                'document_ids' => $ids,
            ];
        }
        usort($groups, static fn (array $a, array $b) => $b['count'] <=> $a['count'] ?: strcmp($a['label_he'], $b['label_he']));

        return [
            'answer_he' => StudioQuerySentence::byFolder($dsl, $groups, $result['count'], $result['total']),
            'interpretation_he' => StudioQuerySentence::interpretation($dsl),
            'query' => $dsl,
            'count' => $result['count'],
            'total' => $result['total'],
            'document_ids' => array_slice($result['ids'], 0, (int) config('studio.runs.max_documents', 2000) + 1),
            'documents' => array_map(
                static fn (string $id) => ['id' => $id] + ($result['documents'][$id] ?? ['match_count' => 0, 'snippets' => []]),
                array_slice($result['ids'], 0, self::SHOWN),
            ),
            'groups' => $groups,
            'folders' => count($groups),
            'variants' => null,
            'docs_with_2plus' => null,
            'check' => null,
        ];
    }

    /**
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function pipeline(Workspace $workspace, StudioChatMessage $turn, array &$trace): array
    {
        $this->negationRules = StudioNegationRules::on();
        $payload = (array) $turn->payload;
        // The choice an option of the bank-details question made ("— בלי פרטי הבנק"): taken off
        // the request and applied by code, so the change is built the same way every time.
        [$request, $bankFields] = self::bankChoice((string) $payload['request']);
        $selection = $payload['selection'] ?? null;
        // Everything the person wrote in this conversation, this message last:
        // a follow-up ("רק בתיקיית אבטלה") may reuse a number or new text they
        // gave a message earlier, and new text may come only from them.
        $said = implode("\n", [...array_filter((array) ($payload['said'] ?? []), 'is_string'), $request]);

        $this->step($turn, 'understand', 'active');
        // "מה אתה יודע לעשות?": answered by code, at once, with requests to try.
        if (preg_match(self::CAPABILITIES, $request) === 1) {
            $this->step($turn, 'understand', 'done');
            $trace['understood'] = ['intent' => 'clarify', 'capabilities' => true];

            return $this->capabilities($workspace);
        }
        // "תמלא לי את הטופס עבור ישראל ישראלי": not what the studio does, said
        // the same way every time, whichever form is named.
        if (preg_match(self::FILL_REQUEST, $request) === 1) {
            $this->step($turn, 'understand', 'done');
            $trace['understood'] = ['intent' => 'unsupported', 'fill' => true];

            return $this->fillUnsupported($request);
        }
        // "החליפו "סניף" ב"מרכז שירות"", where the forms also print the word in bank details
        // ("שם הסניף"): asked by code whether those are meant too, with the forms each answer
        // changes; the answer chosen builds the change by code (B-F06, C11).
        if (($routed = $this->bankFields($workspace, $turn, $request, $bankFields, $selection, $trace, $said)) !== null) {
            return $routed;
        }
        // "הסירו את האפשרות לשלוח בפקס מהוראות המשלוח" and its paraphrases: the
        // lists path DEMO3 takes, built by code, with no model call.
        if (($routed = $this->listRemoval($workspace, $turn, $request, $selection, $trace, $said)) !== null) {
            return $routed;
        }
        // The request as it is understood: its punctuation made one, so two
        // requests that differ only in their marks read as one.
        $asked = StudioRequestText::normalize($request);
        $history = (array) ($payload['history'] ?? []);
        $catalogue = $this->catalogue($workspace);
        // What was asked before it in this conversation, which a follow-up is kept with.
        $before = array_values(array_filter((array) ($payload['said'] ?? []), 'is_string'));
        $kept = $this->keptUnderstanding($workspace, $asked, $catalogue, $selection, $history !== [] ? $before : []);
        if ($kept !== null) {
            // The same question, asked again: understood as it was then, so answered the same.
            $this->step($turn, 'understand', 'done');
            $understood = self::withWholeFamilies(self::withAlternatives($kept['understood'], $asked, $trace), $asked);
            $trace['understood_from'] = 'kept';
            $trace['understood'] = $understood;

            return self::withCoverage($this->answerUnderstood($workspace, $turn, $understood, $request, $selection, $trace, $said), $trace);
        }
        try {
            $understood = $this->understand($workspace, $asked, $selection, $history, $trace, $said, $catalogue);
        } catch (StudioCutOffException $cutOff) {
            $this->step($turn, 'understand', 'done');

            // A follow-up ("בלי הטפסים בערבית") means nothing searched on its own: asked again, as it was.
            return $cutOff->stalled && $history !== []
                ? $this->retryAsWas('stalled_retry', $request, $trace)
                : $this->literal($workspace, $turn, $request, $selection, $trace, $cutOff->stalled);
        }
        $understood = $this->withOwnLogo($workspace, $understood, $asked, $selection, $history, $trace, $said, $catalogue);
        $this->step($turn, 'understand', 'done');
        $read = $understood;
        $understood = $this->repairInventedNegation($workspace, $turn, $understood, $said, $trace, $request);
        $understood = $this->repairNegation($workspace, $turn, $understood, $request, $selection, $trace);
        // A request scoped by the request bar (a folder, or forms chosen) carries that scope alone.
        $understood = $this->repairScope($workspace, $turn, $understood, $request, $selection['filter'] ?? null, $trace, $read, $selection === null ? $before : []);
        // A question the repairs left asking for nothing - all it searched was taken out (Q3,
        // October 22: 0 forms) - is answered as the person's own words, searched, or asked to be
        // put shortly when they cannot be; with no words of its own, as the library it is about.
        if (self::emptyQuestion($understood) && ! self::emptyQuestion($read)) {
            Log::info('Studio understand repaired: emptied', ['turn_id' => (string) $turn->id, 'workspace_id' => $workspace->id, 'repaired' => $trace['repaired'] ?? null]);
            $trace['understood'] = $understood;
            $trace['repaired']['emptied'] = true;
            if (self::ownWordsOf($request)[2] !== '') {
                return $this->literal($workspace, $turn, $request, $selection, $trace, cause: 'emptied');
            }
        }
        $understood = $this->groundEquivalents($workspace, self::withWholeFamilies(self::withAlternatives($understood, $asked, $trace), $asked), $selection, $trace);
        $trace['understood'] = $understood;
        $answered = self::withCoverage($this->answerUnderstood($workspace, $turn, $understood, $request, $selection, $trace, $said), $trace);
        // Kept for the day only as the model read it, and only when it found forms: a reading any
        // repair changed, one still asking for forms without what nobody said "not" about, or one
        // that found no form is understood again next time - a mistake costs one turn, never a day.
        // The "not" is looked for in the words the reading is kept under, never earlier in the
        // conversation: kept, it answers them alone.
        // A follow-up kept with what was asked before it is judged by those words too: a "not" one
        // of them said ("…ולא וואטסאפ?", then "רק בתיקיית כללי") is the conversation's, and so is the key.
        // Read by another model than the chat's (a hedge's or the once-more's, `studio:ai-calls`): it
        // answers this turn only, and the cache stays the chat model's.
        // A reading that left out something the request named is read again next time, never kept.
        $alone = $history === [] || self::wholeQuestion($understood, $asked);
        // With the "not" rules on, a "not" is kept only as the current message says it (C1).
        $negatesUnsaid = self::negatesUnsaid($understood, $alone ? $asked : $said) || ($this->negationRules && ! $this->everyNotPatterned($understood, $asked));
        if (($trace['repaired'] ?? []) === [] && ! $negatesUnsaid && ! self::readByAnother($trace)
            && $answered[0] === 'question' && (int) ($answered[2]['count'] ?? 0) > 0 && ! isset($trace['coverage'])) {
            $this->keepUnderstanding($workspace, $asked, $catalogue, $selection, $alone ? [] : $before, $understood);
        }

        return $answered;
    }

    /**
     * What an understood request becomes: a question's answer, a change's
     * plan, a question back, an answer about a form, or why it cannot be done.
     *
     * @param  array<string, mixed>  $understood
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function answerUnderstood(Workspace $workspace, StudioChatMessage $turn, array $understood, string $request, ?array $selection, array &$trace, string $said): array
    {
        return match ($understood['intent']) {
            'question' => $this->question($workspace, $turn, $understood, $selection),
            'change' => $this->change($workspace, $turn, $understood, $request, $selection, $trace, $said),
            'clarify' => preg_match(self::GENDER_REQUEST, $request) === 1
                ? $this->genderNote($workspace, $turn, $selection)
                : $this->clarify($workspace, $turn, $understood, $request, $selection),
            'document' => ! config('studio.chat.document_answers', true)
                ? $this->formsAsQuestion($workspace, $turn, $understood, $selection)
                : $this->documentAnswer($workspace, $turn, $understood, $request, $selection, $trace),
            default => $understood['unsupported']['reason'] === 'create_form' && preg_match(self::ONLINE_FORM, $request) === 1
                ? $this->onlineForm($workspace, $understood, $request, $selection)
                : ['unsupported', $understood['unsupported']['message_he'], $understood['unsupported']],
        };
    }

    /**
     * Notes in the trace what a question's answer said it left out.
     *
     * @param  array{0: string, 1: string, 2: array<string, mixed>}  $answered
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private static function withCoverage(array $answered, array &$trace): array
    {
        if (($answered[2]['not_searched'] ?? []) !== []) {
            $trace['coverage'] = ['not_searched' => $answered[2]['not_searched']];
        }

        return $answered;
    }

    /** Bumped when what code does to an understanding changes, so none kept from before is read. */
    private const KEPT_VERSION = 3;

    /** Whether the request was read by another model than the chat's: a hedge's or the once-more's, as set. */
    private static function readByAnother(array $trace): bool
    {
        $model = $trace['understood_by']['model'] ?? null;

        return is_string($model) && $model !== (string) config('studio.chat.model', Prompt::AUTHORING_MODEL);
    }

    /**
     * How a question was understood the last time it was asked, when it may
     * be answered the same way now: the same request, its punctuation made
     * one, of the same library (its folders, saved questions and languages)
     * and the same selection, the same day, by the same prompt and model.
     * Inside a conversation, a reading kept for the request asked alone is
     * read only when it is a whole question by itself ({@see wholeQuestion()});
     * any other is looked up with what was asked before it, so a follow-up
     * ("ובלי וואטסאפ?") never gets what it meant alone, nor what it meant
     * after other questions.
     *
     * @param  array<string, mixed>  $catalogue
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @param  list<string>  $before  what was asked before it in the conversation; none alone
     * @return array{understood: array<string, mixed>}|null
     */
    private function keptUnderstanding(Workspace $workspace, string $asked, array $catalogue, ?array $selection, array $before): ?array
    {
        $alone = $this->keptAt(self::keptKey($workspace, $asked, $catalogue, $selection, rules: $this->negationRules));
        if ($alone !== null && ($before === [] || self::wholeQuestion($alone['understood'], $asked))) {
            return $alone;
        }

        return $before === [] ? null : $this->keptAt(self::keptKey($workspace, $asked, $catalogue, $selection, $before, $this->negationRules));
    }

    /** @return array{understood: array<string, mixed>}|null */
    private function keptAt(?string $key): ?array
    {
        if ($key === null) {
            return null;
        }
        try {
            $kept = Cache::get($key);
        } catch (Throwable) {
            return null;
        }

        return is_array($kept) && is_array($kept['understood'] ?? null) && ($kept['understood']['intent'] ?? null) === 'question'
            ? ['understood' => $kept['understood']]
            : null;
    }

    /**
     * Keeps how a question was understood, for the next time it is asked
     * ({@see keptUnderstanding()}): alone, for a question asked alone or a
     * whole question asked inside a conversation; with what was asked
     * before it, for any other.
     *
     * @param  array<string, mixed>  $catalogue
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @param  list<string>  $before  what was asked before it in the conversation; none alone
     * @param  array<string, mixed>  $understood
     */
    private function keepUnderstanding(Workspace $workspace, string $asked, array $catalogue, ?array $selection, array $before, array $understood): void
    {
        $key = self::keptKey($workspace, $asked, $catalogue, $selection, $before === [] || self::wholeQuestion($understood, $asked) ? [] : $before, $this->negationRules);
        if ($key === null || ($understood['intent'] ?? null) !== 'question') {
            return;
        }
        try {
            Cache::put($key, ['understood' => $understood], now()->addMinutes((int) config('studio.chat.understanding_cache_minutes', 1440)));
        } catch (Throwable $exception) {
            Log::info('Studio understanding not kept', ['error' => $exception::class]);
        }
    }

    /**
     * @param  array<string, mixed>  $catalogue
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @param  bool  $rules  the turn reads "not" by the narrow patterns: its readings are kept apart
     */
    private static function keptKey(Workspace $workspace, string $asked, array $catalogue, ?array $selection, array $before = [], bool $rules = false): ?string
    {
        if (! config('studio.chat.understanding_cache', true) || (int) config('studio.chat.understanding_cache_minutes', 1440) <= 0 || $asked === '') {
            return null;
        }

        return 'studio:understood:' . self::KEPT_VERSION . ':' . ($rules ? 'negation-rules:on:' : '') . $workspace->id . ':' . hash('sha256', (string) json_encode([
            $asked,
            (string) config('studio.chat.model', Prompt::AUTHORING_MODEL),
            hash('sha256', StudioUnderstandPrompt::systemMessage(StudioOwnLogo::on())),
            now()->toDateString(),
            array_column((array) ($catalogue['folders'] ?? []), 'name'),
            array_column((array) ($catalogue['checks'] ?? []), 'label_he'),
            array_map(static fn (array $language) => $language['code'] . ':' . ((int) $language['documents'] > 0 ? 1 : 0), (array) ($catalogue['languages'] ?? [])),
            // The organisation's names in both languages: a profile given them understands anew.
            app(StudioProfile::class)->equivalents($workspace),
            $selection === null ? null : [
                (int) ($selection['total'] ?? 0),
                hash('sha256', implode(',', (array) ($selection['document_ids'] ?? []))),
                $selection['filter'] ?? null,
            ],
            // A follow-up's: what was asked before it, each with its punctuation made one.
            $before === [] ? null : hash('sha256', implode("\n", array_map(StudioRequestText::normalize(...), $before))),
        ], JSON_UNESCAPED_UNICODE));
    }

    /**
     * Whether a question asked inside a conversation is whole by itself, so
     * it is understood as it was asked alone: every term it searches for said
     * in it ({@see saysItself()}), something it asks forms to mention, no
     * filter, language or order (each of those the conversation can bring),
     * and not opening as a follow-up does ("ו…", "רק", "גם", "בלי", "מהם").
     *
     * @param  array<string, mixed>  $understood
     */
    private static function wholeQuestion(array $understood, string $asked): bool
    {
        $query = $understood['query'] ?? null;
        if (! is_array($query) || ! self::saysItself($understood, $asked) || preg_match(self::FOLLOW_UP, $asked) === 1) {
            return false;
        }
        $asks = collect((array) ($query['all'] ?? []))->contains(static fn ($condition) => is_array($condition) && ! isset($condition['not']))
            || (array) ($query['any'] ?? []) !== [] || ($query['variants_of'] ?? null) !== null;

        return $asks && ($query['languages'] ?? []) === [] && ! isset($query['sort']) && ! isset($query['group_by'])
            && ($query['filters'] ?? null) == StudioDsl::normalize([])['filters'];
    }

    /** A request that opens as a follow-up: "ובלי…", "וגם…", "ואילו מהם…", "רק…", "גם…", "בלי…", "מהם…", "and…". */
    private const FOLLOW_UP = '/^\s*(?:ו\p{Hebrew}|(?:רק|גם|בלי|ללא|מלבד|חוץ|אז|מהם|מתוכם|מביניהם|ומה)(?![\p{L}\p{N}])|(?:and|only|also|without|but)(?![\p{L}\p{N}])|و\p{Arabic})/iu';

    /**
     * Whether a request says by itself every term an understanding of it
     * searches for, with or without the letters a word carries: nothing in
     * it came from the conversation around it. One that searches for no
     * term (a folder, a filter) never does.
     *
     * @param  array<string, mixed>  $understood
     */
    private static function saysItself(array $understood, string $asked): bool
    {
        $query = (array) ($understood['query'] ?? []);
        $any = array_map(static fn (array $term) => (string) ($term['phrase'] ?? ''), (array) ($query['any'] ?? []));
        $words = self::contentWords($asked);
        $said = static function (string $term) use ($words): bool {
            $termWords = self::contentWords($term);
            [$exact, $within] = self::wordsSaid($term, $words);

            return $termWords !== [] && $exact + $within >= count($termWords);
        };
        // The ways forms say sending by fax, which code completes from the one the person said
        // (withWholeFamilies): said when one of them is, as the reading was before it was completed.
        $family = array_column(StudioWordings::byFaxTerms(), 'phrase');
        if ($words !== [] && array_diff($family, $any) === []) {
            if (! collect($family)->contains($said)) {
                return false;
            }
            $any = array_values(array_diff($any, $family));
        }
        $terms = [
            ...array_map(static fn (array $condition) => (string) (($condition['not'] ?? $condition)['phrase'] ?? ''), (array) ($query['all'] ?? [])),
            ...$any,
            ...array_map('strval', (array) ($query['variants_of'] ?? [])),
        ];
        if (($terms === [] && ($query['any'] ?? []) === []) || $words === []) {
            return false;
        }

        return collect($terms)->every($said);
    }

    /**
     * A "does not mention" the person never asked for, taken out: their
     * words, in this conversation, say no "not" anywhere outside the
     * wordings they quote ("לא", "בלי", "ללא", "אין", "למעט"…), yet the
     * understanding asks for forms that do not mention something. "עדיין
     * כתוב X" asks for X, never for X without its new name (Tomer's demo,
     * October 21: 248 forms, "…and not «הביטוח הלאומי»", instead of 532,
     * however the request was punctuated). A reading that is nothing but
     * "does not mention" asks for what the person named, where their words
     * name what it negates (the board, October 21: «תראה לי את הטפסים
     * שעדיין כתוב בהם המוסד לביטוח לאומי» read once as the 32 forms that do
     * not); where they do not ("אילו טפסים כבר עודכנו?"), it is the
     * reading itself, and stays.
     *
     * @param  array<string, mixed>  $understood
     * @return array<string, mixed>
     */
    private function repairInventedNegation(Workspace $workspace, StudioChatMessage $turn, array $understood, string $said, array &$trace, string $current = ''): array
    {
        if (self::saysNot($said)) {
            return $this->negationRules ? $this->flipCarried($workspace, $turn, $understood, $current, $trace) : $understood;
        }

        $dropped = [];
        $inverted = [];
        $kept = [];
        // With the "not" rules on, a "not" the current message proves (A1-A4) stays; off, none does.
        $proves = fn (array $term): ?string => $this->negationRules ? $this->negationPatterns()->keeps($current, $term) : null;
        $without = function (?array $dsl) use (&$dropped, &$inverted, &$kept, $said, $proves): ?array {
            if ($dsl === null) {
                return null;
            }
            $nots = array_values(array_filter((array) ($dsl['all'] ?? []), static fn (array $condition) => isset($condition['not'])));
            if ($nots === []) {
                return $dsl;
            }
            // Judged with every "not" taken out, whichever of them a keep proves.
            $repaired = StudioDsl::normalize(['all' => array_values(array_filter($dsl['all'], static fn (array $condition) => ! isset($condition['not'])))] + $dsl);
            if (! self::asksNothing($repaired)) {
                $stays = [];
                foreach ($nots as $condition) {
                    if (($pattern = $proves($condition['not'])) !== null) {
                        $stays[] = $condition;
                        $kept[] = ['pattern' => $pattern, 'term' => (string) $condition['not']['phrase'], 'before' => 'dropped', 'after' => 'does not mention'];
                    }
                }
                if ($stays === []) {
                    array_push($dropped, ...array_map(static fn (array $condition) => (string) $condition['not']['phrase'], $nots));

                    return $repaired;
                }
                $drop = array_values(array_filter($nots, static fn (array $condition) => ! in_array($condition, $stays, true)));
                array_push($dropped, ...array_map(static fn (array $condition) => (string) $condition['not']['phrase'], $drop));

                return $drop === [] ? $dsl : StudioDsl::normalize(['all' => array_values(array_filter($dsl['all'], static fn (array $condition) => ! in_array($condition, $drop, true)))] + $dsl);
            }

            // Nothing but "does not mention": what the person's own words name, they asked for.
            $all = [];
            foreach ($dsl['all'] as $condition) {
                if (isset($condition['not']) && ($pattern = $proves($condition['not'])) !== null) {
                    $all[] = $condition;
                    if ($this->namesTerm($said, $condition['not'])) {
                        $kept[] = ['pattern' => $pattern, 'term' => (string) $condition['not']['phrase'], 'before' => 'mentions', 'after' => 'does not mention'];
                    }
                } elseif (isset($condition['not']) && $this->namesTerm($said, $condition['not'])) {
                    $all[] = $condition['not'];
                    $inverted[] = (string) $condition['not']['phrase'];
                } else {
                    $all[] = $condition;
                }
            }

            return $inverted === [] ? $dsl : StudioDsl::normalize(['all' => $all] + $dsl);
        };

        $out = $understood;
        if (($understood['intent'] ?? null) === 'question' && is_array($understood['query'] ?? null)) {
            $out['query'] = $without($understood['query']);
        } elseif (($understood['intent'] ?? null) === 'change' && is_array($understood['scope']['query'] ?? null)) {
            $out['scope']['query'] = $without($understood['scope']['query']);
        }
        if ($kept !== []) {
            $this->negationRulesRepaired($workspace, $turn, $understood, $kept, $trace);
        }
        if ($dropped === [] && $inverted === []) {
            return $understood;
        }

        Log::info('Studio understand repaired: invented negation', [
            'turn_id' => (string) $turn->id,
            'workspace_id' => $workspace->id,
            'intent' => $understood['intent'],
            'dropped' => $dropped,
            'inverted' => $inverted,
        ]);
        if ($dropped !== []) {
            $trace['repaired']['invented_negation'] = $dropped;
        }
        if ($inverted !== []) {
            $trace['repaired']['inverted_negation'] = $inverted;
        }

        return $out;
    }

    /**
     * P1 (the "not" rules, `studio:negation-rules`): where OFF keeps every
     * "not" because the conversation said one, a message that is exactly
     * «(ו)(ב)אילו טפסים (עדיין) + presence + (בהם/בו/את) + T» asks for T. A
     * "not T" carried over it becomes T, or is dropped where T is already
     * asked for; every other "not" stays as OFF keeps it (C1-17).
     *
     * @param  array<string, mixed>  $understood
     * @return array<string, mixed>
     */
    private function flipCarried(Workspace $workspace, StudioChatMessage $turn, array $understood, string $current, array &$trace): array
    {
        $flipped = [];
        $flip = function (?array $dsl) use (&$flipped, $current): ?array {
            if ($dsl === null) {
                return null;
            }
            $key = static fn (array $term) => mb_strtolower(StudioTextAnalyzer::canonical((string) ($term['phrase'] ?? '')));
            $asked = array_map($key, [
                ...array_filter((array) ($dsl['all'] ?? []), static fn (array $condition) => ! isset($condition['not'])),
                ...(array) ($dsl['any'] ?? []),
            ]);
            $all = [];
            $changed = false;
            foreach ((array) ($dsl['all'] ?? []) as $condition) {
                if (! isset($condition['not']) || ! $this->negationPatterns()->flips($current, $condition['not'])) {
                    $all[] = $condition;

                    continue;
                }
                $changed = true;
                $already = in_array($key($condition['not']), $asked, true);
                $flipped[] = ['pattern' => 'P1', 'term' => (string) $condition['not']['phrase'], 'before' => 'does not mention', 'after' => $already ? 'dropped' : 'mentions'];
                if (! $already) {
                    $all[] = $condition['not'];
                }
            }

            return $changed ? StudioDsl::normalize(['all' => $all] + $dsl) : $dsl;
        };

        $out = $understood;
        if (($understood['intent'] ?? null) === 'question' && is_array($understood['query'] ?? null)) {
            $out['query'] = $flip($understood['query']);
        } elseif (($understood['intent'] ?? null) === 'change' && is_array($understood['scope']['query'] ?? null)) {
            $out['scope']['query'] = $flip($understood['scope']['query']);
        }
        if ($flipped === []) {
            return $understood;
        }
        $this->negationRulesRepaired($workspace, $turn, $understood, $flipped, $trace);

        return $out;
    }

    /**
     * Every way the "not" rules read a reading otherwise than OFF does,
     * logged and kept in the trace: such a reading is never kept for the day.
     *
     * @param  array<string, mixed>  $understood
     * @param  list<array{pattern: string, term: string, before: string, after: string}>  $changes
     */
    private function negationRulesRepaired(Workspace $workspace, StudioChatMessage $turn, array $understood, array $changes, array &$trace): void
    {
        Log::info('Studio understand repaired: negation rules', [
            'turn_id' => (string) $turn->id,
            'workspace_id' => $workspace->id,
            'intent' => $understood['intent'] ?? null,
            'changes' => $changes,
        ]);
        $trace['repaired']['negation_rules'] = [...(array) ($trace['repaired']['negation_rules'] ?? []), ...$changes];
    }

    /**
     * C1 (the "not" rules): whether every "not T" of a reading is said, in the
     * current message, in one of the shapes a kept reading's "not" must have.
     *
     * @param  array<string, mixed>  $understood
     */
    private function everyNotPatterned(array $understood, string $asked): bool
    {
        $dsl = ($understood['intent'] ?? null) === 'question' ? ($understood['query'] ?? null) : ($understood['scope']['query'] ?? null);
        foreach (is_array($dsl) ? (array) ($dsl['all'] ?? []) : [] as $condition) {
            if (is_array($condition) && is_array($condition['not'] ?? null) && ! $this->negationPatterns()->patterned($asked, $condition['not'])) {
                return false;
            }
        }

        return true;
    }

    private function negationPatterns(): StudioNegationPatterns
    {
        return $this->negationPatterns ??= new StudioNegationPatterns($this->analyzer);
    }

    /** Whether the person's words name a term, as the term is matched in the forms. */
    private function namesTerm(string $said, array $term): bool
    {
        $phrase = (string) ($term['phrase'] ?? '');
        if (trim($phrase) === '') {
            return false;
        }
        $words = StudioRequestText::normalize(str_replace("\n", ' ', $said));
        if (StudioArabic::isArabic($phrase)) {
            return preg_match(StudioArabic::phraseRegex($phrase), StudioArabic::fold($words)) === 1;
        }

        return preg_match($this->analyzer->phraseRegex($phrase, (string) ($term['morphology'] ?? 'none'), true), $words) === 1;
    }

    /**
     * Whether an understanding still asks for forms that do not mention
     * something the person never said "not" about: one the guard leaves (a
     * reading that is nothing but that, of words they did not name) is
     * answered, never kept for the day.
     *
     * @param  array<string, mixed>  $understood
     */
    private static function negatesUnsaid(array $understood, string $said): bool
    {
        $dsl = ($understood['intent'] ?? null) === 'question' ? ($understood['query'] ?? null) : ($understood['scope']['query'] ?? null);

        return is_array($dsl) && ! self::saysNot($said)
            && collect((array) ($dsl['all'] ?? []))->contains(static fn ($condition) => is_array($condition) && isset($condition['not']));
    }

    /**
     * Whether the person's words say "not" anywhere outside a wording they
     * quote: Hebrew, with the letters a word carries ("ולא", "שאין",
     * "כשאין"), English and Arabic.
     */
    private static function saysNot(string $said): bool
    {
        $words = '';
        foreach (preg_split('/\n/u', $said) ?: [] as $message) {
            $words .= ' ' . preg_replace('/"[^"]{1,200}"/u', ' ', StudioRequestText::normalize($message));
        }

        return preg_match(self::SAYS_NOT, $words) === 1;
    }

    /** A word that says "not". */
    private const SAYS_NOT = '/(?<![\p{L}\p{N}])(?:'
        . '[ושכה]{0,2}(?:לא|אין|אינו|אינה|אינם|אינן|בלי|ללא|מבלי|חסר|חסרה|חסרים|חסרות|חסרי|למעט|מלבד|חוץ|פרט)'
        . '|not|no|without|except|excluding|lacks?|lacking|missing|never|none|\p{L}*n[\'’]t'
        . '|[وف]?(?:لا|ليس|ليست|ليسوا|بدون|غير|دون|عدا|باستثناء|ماعدا|بلا)'
        . ')(?![\p{L}\p{N}])/iu';

    /** Whether a query asks for nothing at all: no term, no filter, no order. */
    private static function asksNothing(array $dsl): bool
    {
        return $dsl['all'] === [] && $dsl['any'] === [] && $dsl['variants_of'] === null && ! isset($dsl['sort']) && ! isset($dsl['group_by'])
            && $dsl['filters'] == StudioDsl::normalize([])['filters'];
    }

    /** A question whose query asks for nothing at all. */
    private static function emptyQuestion(array $understood): bool
    {
        return ($understood['intent'] ?? null) === 'question' && is_array($understood['query'] ?? null) && self::asksNothing($understood['query']);
    }

    /**
     * Call 1, until its answer validates; a clarify when it never does.
     *
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @param  list<string>  $history
     * @return array<string, mixed>
     */
    private function understand(Workspace $workspace, string $request, ?array $selection, array $history, array &$trace, ?string $said = null, ?array $catalogue = null): array
    {
        $catalogue ??= $this->catalogue($workspace);
        $feedback = null;
        $attempts = max(1, (int) config('studio.chat.attempts', 3));
        // Understanding ends within one stalled call's waits (18 s, then 15
        // s): asked again over an answer that did not validate, the model gets
        // only what is left of them, and none when too little is - the
        // question's own words are searched instead. Three re-asks, each after
        // a stall, could otherwise take about 100 s.
        $waits = array_sum(self::waits('understand'));
        $until = $waits > 0 ? self::clock() + $waits + 1 : null;
        // Every request of it together, the once-more included, ends within its bound (40 s).
        $bound = self::clock() + StudioAiCalls::budget() + 1;
        $ownLogo = StudioOwnLogo::on();

        for ($attempt = 1; $attempt <= $attempts; $attempt++) {
            if ($attempt > 1 && $until !== null && $until - self::clock() < self::LEAST_WAIT) {
                $trace['validation'][] = ['call' => 'understand', 'attempt' => $attempt, 'errors' => 'no time left to ask again'];

                throw new StudioCutOffException(503, self::he('cut_off'), stalled: true);
            }
            $prompt = new StudioUnderstandPrompt($request, $catalogue, $selection['total'] ?? null, $history, $feedback, $ownLogo);
            try {
                $raw = $this->call($prompt, 'understand', $trace, $until);
            } catch (StudioCutOffException $cutOff) {
                $raw = $this->afterStall($prompt, $cutOff, $trace, $bound);
            }

            try {
                return $this->validUnderstanding($raw, $request, $catalogue, $said ?? $request);
            } catch (InvalidArgumentException $exception) {
                $feedback = $exception->getMessage();
                $trace['validation'][] = ['call' => 'understand', 'attempt' => $attempt, 'errors' => $feedback];
            }
        }

        return [
            'intent' => 'clarify',
            'title_he' => Str::limit($request, 60, ''),
            'search' => [],
            'clarify' => ['question_he' => self::he('not_understood'), 'options' => []],
        ];
    }

    /**
     * «החליפו את הלוגו», asked back «באיזה לוגו להחליף?» while the workspace
     * has its new logo - its default template's, else its profile's, the one a
     * logo change puts in - and `studio:own-logo` is on: the question is the
     * studio's to answer (D5 and DEMO5, read by gpt-6-sol on the demo
     * profile's emblem). Call 1 is asked once more, told so; a change that
     * replaces the logo is the reading. Anything else - another question, an
     * answer that does not validate, none in time - leaves the question as it
     * was asked, and so does a request that is not to replace the logo with
     * the workspace's own ({@see StudioOwnLogo::asksWhichLogo()}), a workspace
     * with no new logo, which a change could not put in, and the switch off.
     *
     * @param  array<string, mixed>  $understood
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @param  list<string>  $history
     * @param  array<string, mixed>  $catalogue
     * @return array<string, mixed>
     */
    private function withOwnLogo(Workspace $workspace, array $understood, string $request, ?array $selection, array $history, array &$trace, ?string $said, array $catalogue): array
    {
        if (! StudioOwnLogo::asksWhichLogo($understood, $request) || ! StudioOwnLogo::on() || ! app(StudioAssets::class)->hasNewLogo($workspace->id)) {
            return $understood;
        }

        $trace['own_logo'] = ['asked' => $understood['clarify']['question_he'], 'answered' => false];
        $prompt = new StudioUnderstandPrompt($request, $catalogue, $selection['total'] ?? null, $history, StudioOwnLogo::FEEDBACK, ownLogo: true);
        try {
            // One request, within the understanding's first wait: the question is already an answer.
            $again = $this->validUnderstanding($this->call($prompt, 'understand', $trace, null, array_slice(self::waits('understand'), 0, 1)), $request, $catalogue, $said ?? $request);
        } catch (HttpException|InvalidArgumentException $exception) {
            $trace['own_logo']['error'] = Str::limit($exception->getMessage(), 300);

            return $understood;
        }
        if ($again['intent'] !== 'change' || ! collect($again['ops'] ?? [])->contains('op', 'replace_logo')) {
            return $understood;
        }
        $trace['own_logo']['answered'] = true;

        return $again;
    }

    /**
     * An understanding the model never answered, on every try of its call
     * (both of a hedged call's requests, or 18 s then 15 s), is asked once
     * more, quietly, before it is answered without the model: one request,
     * not hedged, on a connection of its own, within
     * `studio.chat.timeouts.understand_retry` (15 s), when the turn has the
     * time - once it is switched on (`studio:stall-retry --on`, a setting;
     * off until then). A click on «ניסיון נוסף» sends that same request;
     * code makes it instead (SAME12 and EX3b, October 22: asked to send it
     * again after 25 s). Once a turn; however it fails, the turn goes on to
     * its fallback as the stall it was.
     *
     * It may ask another model or tier (`studio:ai-calls`: `retry.model`,
     * `retry.tier`, `retry.within`), the same request read by the same
     * checks; what another model read is never kept. It waits no longer than
     * what is left of the understanding's bound ($bound, 40 s in all).
     *
     * @return array<string, mixed>
     */
    private function afterStall(StudioUnderstandPrompt $prompt, StudioCutOffException $cutOff, array &$trace, ?float $bound = null): array
    {
        $within = self::plainWaits('understand_retry')[0] ?? 0;
        if ($bound !== null) {
            $within = min($within, (int) floor($bound - self::clock()));
        }
        if (! $cutOff->stalled || ! self::stallRetryOn() || isset($trace['stall_retry']) || $within < self::LEAST_WAIT || $this->deadline - microtime(true) < $within + self::LEAST_WAIT) {
            throw $cutOff;
        }

        $model = StudioAiCalls::retry()['model'];
        if ($model !== null && $model !== $prompt->model()) {
            $prompt = (clone $prompt)->useModel($model);
        }
        $started = microtime(true);
        $trace['stall_retry'] = ['answered' => false];
        try {
            $raw = $this->call($prompt, 'understand_retry', $trace, null, [$within]);
        } catch (Throwable) {
            // However it failed, the turn goes on as the stall it was.
            throw $cutOff;
        } finally {
            $trace['stall_retry']['answered'] = isset($raw);
            $trace['stall_retry']['ms'] = (int) round((microtime(true) - $started) * 1000);
            Log::info('Studio understanding asked once more after a stall', $trace['stall_retry']);
        }

        return $raw;
    }

    /**
     * @return array<string, mixed>
     *
     * @throws InvalidArgumentException with what to fix, for the re-ask
     */
    private function validUnderstanding(array $raw, string $request, array $catalogue, ?string $said = null): array
    {
        $said ??= $request;
        $intent = $raw['intent'] ?? null;
        if (! in_array($intent, StudioChatMessage::KINDS, true)) {
            throw new InvalidArgumentException('intent must be question, change, clarify, unsupported or document.');
        }

        $grounded = fn (?string $text) => self::grounded($text, $said);
        $search = [];
        foreach ((array) ($raw['search'] ?? []) as $item) {
            if (is_array($item) && in_array($item['kind'] ?? 'phrase', ['phone_numbers', 'web_addresses'], true)) {
                $search[] = ['kind' => $item['kind']];
            } elseif (is_array($item) && is_string($item['phrase'] ?? null) && trim($item['phrase']) !== '') {
                if (preg_match('/\||\\\\[a-zA-Z]|\.[*+?]|\(\?/u', $item['phrase']) === 1) {
                    throw new InvalidArgumentException("search phrase \"{$item['phrase']}\" is a pattern; give literal text, one wording per phrase.");
                }
                $search[] = ['kind' => 'phrase', 'phrase' => $item['phrase'], 'morphology' => $item['morphology'] ?? null, 'digits_flexible' => $item['digits_flexible'] ?? null];
            }
        }

        $out = [
            'intent' => $intent,
            'title_he' => $grounded(trim((string) ($raw['title_he'] ?? ''))) ?: Str::limit($request, 60, ''),
            'search' => $search,
        ];
        // Each phrase in the library's other language, as the model proposes it; code keeps
        // only those the library prints ({@see groundEquivalents()}).
        $equivalents = self::proposedEquivalents($raw['equivalents'] ?? []);

        switch ($intent) {
            case 'document':
                // The forms as the person named them; code finds them (more
                // than two is asked about, none means the selection).
                $out['forms'] = array_values(array_slice(array_unique(array_filter(array_map(
                    static fn ($form) => is_string($form) ? Str::limit(trim($form), 120, '') : '',
                    (array) ($raw['forms'] ?? []),
                ), static fn (string $form) => $form !== '')), 0, 4));
                break;

            case 'question':
                if (! is_array($raw['query'] ?? null)) {
                    throw new InvalidArgumentException('a question needs query.');
                }
                $dsl = StudioDsl::normalize($raw['query']);
                $dsl['filters']['folders'] = self::resolveFolders($dsl['filters']['folders'], array_column($catalogue['folders'], 'name'));
                // The wordings of a known field are code's, the same every time.
                if (($dsl['variants_of'] ?? null) !== null) {
                    $dsl['variants_of'] = StudioWordings::family($dsl['variants_of']) ?? $dsl['variants_of'];
                }
                if (self::asksNothing($dsl)) {
                    throw new InvalidArgumentException('a question needs at least one condition or filter.');
                }
                $out['query'] = self::withEquivalents($dsl, $equivalents);
                break;

            case 'change':
                $ops = [];
                foreach ((array) ($raw['ops'] ?? []) as $index => $op) {
                    if (! is_array($op) || ! in_array($op['op'] ?? null, StudioUnderstandPrompt::OPS, true)) {
                        throw new InvalidArgumentException("ops[{$index}] has an unknown op.");
                    }
                    $new = is_string($op['new_text'] ?? null) ? self::unquote($op['new_text']) : null;
                    $find = array_values(array_filter((array) ($op['find'] ?? []), static fn ($find) => is_string($find) && trim($find) !== ''));
                    $written = $new === null ? null : self::provenance($op['op'], $new, $find, $said);
                    if (in_array($op['op'], ['rename_entity', 'replace_text', 'insert_text', 'bump_version_label'], true)) {
                        if ($new === null || $new === '') {
                            throw new InvalidArgumentException("ops[{$index}] ({$op['op']}) needs new_text, the person's own new text; when they did not give it, answer clarify.");
                        }
                        if ($written === null) {
                            throw new InvalidArgumentException("ops[{$index}] new_text \"{$new}\" is not in the request; copy the person's new text exactly, or answer clarify.");
                        }
                    }
                    $scope = in_array($op['scope'] ?? null, ['span', 'line', 'lists'], true) ? $op['scope'] : 'span';
                    // "הסירו את X מהוראות המשלוח": out of the lists it is an
                    // item of, said by the request itself, whatever the model chose.
                    if ($op['op'] === 'delete_text' && $scope === 'span' && preg_match(self::FROM_LISTS, $request) === 1) {
                        $scope = 'lists';
                    }
                    $ops[] = [
                        'op' => $op['op'],
                        'find' => $find,
                        'new_text' => $written,
                        'scope' => $op['op'] === 'delete_text' ? $scope : ($scope === 'lists' ? 'span' : $scope),
                    ];
                }
                if ($ops === []) {
                    throw new InvalidArgumentException('a change needs ops.');
                }
                $scope = is_array($raw['scope'] ?? null) ? $raw['scope'] : ['target' => 'library', 'query' => null];
                $target = in_array($scope['target'] ?? null, ['selection', 'previous', 'query', 'library'], true) ? $scope['target'] : 'library';
                $out['ops'] = $ops;
                $scopeQuery = $target === 'query' && is_array($scope['query'] ?? null) ? StudioDsl::normalize($scope['query']) : null;
                if ($scopeQuery !== null) {
                    $scopeQuery['filters']['folders'] = self::resolveFolders($scopeQuery['filters']['folders'], array_column($catalogue['folders'], 'name'));
                }
                $out['scope'] = ['target' => $target, 'query' => $scopeQuery === null ? null : self::withEquivalents($scopeQuery, $equivalents)];
                // What each find and each new text says in the library's other language, for the
                // plan's own row of it: a find's is confirmed by the library, a new text's proposed.
                $finds = array_map('mb_strtolower', array_merge(...array_column($ops, 'find')));
                $news = array_map('mb_strtolower', array_filter(array_column($ops, 'new_text'), 'is_string'));
                $out['equivalents'] = array_values(array_filter(array_map(static fn (array $equivalent) => match (true) {
                    in_array(mb_strtolower($equivalent['of']), $finds, true) => $equivalent + ['role' => 'find'],
                    in_array(mb_strtolower($equivalent['of']), $news, true) => $equivalent + ['role' => 'new_text'],
                    default => null,
                }, $equivalents)));
                // What the request also asks for and the studio cannot do
                // ("…ואז שלחו במייל") is kept, to be listed beside the plan.
                $out['unsupported_parts'] = self::unsupportedParts($raw['unsupported'] ?? null);
                break;

            case 'clarify':
                $part = is_array($raw['clarify'] ?? null) ? $raw['clarify'] : throw new InvalidArgumentException('clarify needs its question.');
                $question = $grounded(trim((string) ($part['question_he'] ?? '')));
                if ($question === null || $question === '') {
                    throw new InvalidArgumentException('clarify needs question_he, with no number the request does not give.');
                }
                $out['clarify'] = [
                    'question_he' => Str::limit($question, 300, ''),
                    'options' => array_values(array_slice(array_filter(array_map(fn ($option) => is_array($option) && trim((string) ($option['message'] ?? '')) !== '' ? [
                        'label_he' => Str::limit($grounded(trim((string) ($option['label_he'] ?? ''))) ?: trim((string) ($option['phrase']['phrase'] ?? $option['message'])), 120, ''),
                        'message' => Str::limit(trim((string) $option['message']), 500, ''),
                        'phrase' => is_array($option['phrase'] ?? null) && is_string($option['phrase']['phrase'] ?? null) ? $option['phrase'] : null,
                    ] : null, (array) ($part['options'] ?? []))), 0, 4)),
                ];
                break;

            default:
                $part = is_array($raw['unsupported'] ?? null) ? $raw['unsupported'] : throw new InvalidArgumentException('unsupported needs its explanation.');
                $out['unsupported'] = [
                    'reason' => in_array($part['reason'] ?? null, StudioUnderstandPrompt::UNSUPPORTED_REASONS, true) ? $part['reason'] : 'other',
                    'message_he' => Str::limit($grounded(trim((string) ($part['message_he'] ?? ''))) ?: self::he('unsupported'), 1000, ''),
                    'parts' => array_values(array_slice(array_filter(array_map(static fn ($item) => is_array($item) && trim((string) ($item['text_he'] ?? '')) !== '' ? [
                        'text_he' => Str::limit(trim((string) $item['text_he']), 300, ''),
                        'reason_he' => Str::limit(trim((string) ($item['reason_he'] ?? '')), 500, ''),
                    ] : null, (array) ($part['parts'] ?? []))), 0, 5)),
                    'alternatives' => array_values(array_slice(array_filter(array_map(static fn ($item) => is_array($item)
                        && in_array($item['kind'] ?? null, ['mark_manual', 'download_docx', 'message'], true)
                        && trim((string) ($item['label_he'] ?? '')) !== '' ? [
                            'kind' => $item['kind'],
                            // The download's label is the studio's own, whatever the model wrote.
                            'label_he' => $item['kind'] === 'download_docx' ? self::he('download_docx') : Str::limit(trim((string) $item['label_he']), 120, ''),
                            'message' => $item['kind'] === 'message' && is_string($item['message'] ?? null) ? Str::limit(trim($item['message']), 500, '') : null,
                        ] : null, (array) ($part['alternatives'] ?? []))), 0, 3)),
                ];
                // "אפשר להפוך את טופס 972 לטופס מקוון?": the forms named, for the import.
                $out['forms'] = array_values(array_slice(array_unique(array_filter(array_map(
                    static fn ($form) => is_string($form) ? Str::limit(trim($form), 120, '') : '',
                    (array) ($raw['forms'] ?? []),
                ), static fn (string $form) => $form !== '')), 0, 4));
        }

        return $out;
    }

    /**
     * The model's equivalents: each `{of, language, phrase}`, never a
     * pattern, never longer than a phrase.
     *
     * @return list<array{of: string, language: string, phrase: string}>
     */
    private static function proposedEquivalents(mixed $raw): array
    {
        $out = [];
        foreach (array_slice(is_array($raw) ? $raw : [], 0, StudioUnderstandPrompt::MAX_SEARCH) as $item) {
            $of = is_array($item) && is_string($item['of'] ?? null) ? StudioTextAnalyzer::canonical($item['of']) : '';
            $phrase = is_array($item) && is_string($item['phrase'] ?? null) ? StudioTextAnalyzer::canonical($item['phrase']) : '';
            if ($of === '' || $phrase === '' || mb_strlen($phrase) > 120 || preg_match('/\||\\\\[a-zA-Z]|\.[*+?]|\(\?/u', $phrase) === 1) {
                continue;
            }
            $language = in_array($item['language'] ?? null, StudioQuery::MATCH_LANGUAGES, true) ? $item['language'] : (StudioArabic::isArabic($phrase) ? 'ar' : 'he');
            // An equivalent is in the other language than what it is of.
            if ((StudioArabic::isArabic($phrase) ? 'ar' : 'he') !== $language || StudioArabic::isArabic($of) === ($language === 'ar')) {
                continue;
            }
            $out[] = ['of' => $of, 'language' => $language, 'phrase' => $phrase];
        }

        return $out;
    }

    /**
     * A query with each phrase's proposed equivalents on it.
     *
     * @param  array<string, mixed>  $dsl
     * @param  list<array{of: string, language: string, phrase: string}>  $equivalents
     * @return array<string, mixed>
     */
    private static function withEquivalents(array $dsl, array $equivalents): array
    {
        if ($equivalents === []) {
            return $dsl;
        }
        $for = static function (array $term) use ($equivalents): array {
            $mine = array_values(array_filter($equivalents, static fn (array $equivalent) => mb_strtolower($equivalent['of']) === mb_strtolower($term['phrase'])));
            $kept = StudioDsl::equivalents([...($term['equivalents'] ?? []), ...$mine], $term['phrase']);

            return $kept === [] ? $term : ['equivalents' => $kept] + $term;
        };
        $dsl['all'] = array_map(static fn (array $condition) => isset($condition['not']) ? ['not' => $for($condition['not'])] : $for($condition), $dsl['all']);
        $dsl['any'] = array_map($for, $dsl['any']);

        return $dsl;
    }

    /**
     * Only the equivalents the library prints: each counted on its own over
     * the forms the question is asked of, and kept with its count when some
     * form says it; the others dropped. The model proposes, the library
     * confirms; nothing is invented. A Hebrew phrase's Arabic the profile
     * does not give it is never another name's either: refused, it is no
     * change's Arabic row and never remembered ({@see vetEquivalents()}).
     *
     * @param  array<string, mixed>  $understood
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @return array<string, mixed>
     */
    private function groundEquivalents(Workspace $workspace, array $understood, ?array $selection, array &$trace): array
    {
        $understood = $this->withRememberedEquivalents($workspace, $understood, $trace);
        $paths = [];
        if (is_array($understood['query'] ?? null)) {
            $paths['query'] = $understood['query'];
        }
        if (is_array($understood['scope']['query'] ?? null)) {
            $paths['scope'] = $understood['scope']['query'];
        }

        $queries = [];
        foreach ($paths as $dsl) {
            foreach ([...$dsl['all'], ...$dsl['any']] as $condition) {
                foreach (($condition['not'] ?? $condition)['equivalents'] ?? [] as $equivalent) {
                    $queries[self::equivalentKey($equivalent)] = ['all' => [['type' => 'phrase', 'phrase' => $equivalent['phrase'], 'morphology' => StudioDsl::equivalentMorphology($equivalent)]]];
                }
            }
        }
        foreach ((array) ($understood['equivalents'] ?? []) as $equivalent) {
            if (($equivalent['role'] ?? 'find') === 'find') {
                $queries[self::equivalentKey($equivalent)] = ['all' => [['type' => 'phrase', 'phrase' => $equivalent['phrase'], 'morphology' => StudioDsl::equivalentMorphology($equivalent)]]];
            }
        }
        // Vetted as switched (`studio:vet-equivalents`): not at all, said in the trace, or enforced.
        $vetting = StudioEquivalents::vetting();
        [$refused, $beside] = $vetting === 'off' ? [[], []] : $this->vetEquivalents($workspace, $understood, $paths);
        $enforced = $vetting === 'enforce';
        $vetted = static function (string $role, string $of, array $equivalent) use (&$refused, $enforced): bool {
            return ! $enforced || ! isset($refused[self::vettedKey($role, $of, $equivalent)]);
        };
        if ($queries === []) {
            // Nothing to count: a new text's proposals alone, each kept unless it is another name's.
            if ($refused !== []) {
                $understood['equivalents'] = array_values(array_filter((array) $understood['equivalents'], static fn (array $equivalent) => $vetted($equivalent['role'] ?? 'find', (string) $equivalent['of'], $equivalent)));
                $this->refusedEquivalents($workspace, array_values($refused), $vetting, $trace);
            }

            return $understood;
        }

        $scope = $selection['document_ids'] ?? null;
        $results = $this->query->runMany($workspace->id, $queries + array_column($beside, 'query', 'key'), $scope);
        $counts = array_map(static fn (array $result) => $result['count'], array_intersect_key($results, $queries));
        $printed = static fn (array $pair): bool => ($counts[self::equivalentKey(['language' => 'ar', 'phrase' => $pair['phrase']])] ?? 0) > 0;
        // A find's Arabic the selection prints, never beside its phrase there: as the workspace's
        // bilingual forms print the two ({@see StudioArabicLookup::neverBeside()}).
        $unseen = array_filter($beside, static fn (array $pair) => $printed($pair['pair']) && ($results[$pair['key']]['count'] ?? 0) === 0);
        $library = $this->arabicLookup->bilingualCounts($workspace->id, array_map(
            static fn (array $pair) => ['hebrew' => $pair['pair']['of'], 'morphology' => $pair['morphology'], 'arabic' => $pair['pair']['phrase']],
            $unseen,
        ));
        foreach ($unseen as $key => $pair) {
            if (StudioArabicLookup::neverBeside($library[$key])) {
                $refused[$key] = $pair['pair'] + ['reason' => 'not_beside', 'library' => $library[$key]];
            }
        }
        // Said for what the library would have kept: an Arabic it does not print is dropped, as before.
        $said = array_values(array_filter($refused, static fn (array $pair) => $pair['role'] !== 'find' || $printed($pair)));
        $grounded = static function (array $term) use ($counts): array {
            if (($term['equivalents'] ?? []) === []) {
                return $term;
            }
            $kept = [];
            foreach ($term['equivalents'] as $equivalent) {
                $count = $counts[self::equivalentKey($equivalent)] ?? 0;
                if ($count > 0) {
                    $kept[] = ['language' => $equivalent['language'], 'phrase' => $equivalent['phrase'], 'count' => $count];
                }
            }
            unset($term['equivalents']);

            return $kept === [] ? $term : ['equivalents' => $kept] + $term;
        };
        $out = $understood;
        foreach ($paths as $path => $dsl) {
            $dsl['all'] = array_map(static fn (array $condition) => isset($condition['not']) ? ['not' => $grounded($condition['not'])] : $grounded($condition), $dsl['all']);
            $dsl['any'] = array_map($grounded, $dsl['any']);
            if ($path === 'query') {
                $out['query'] = $dsl;
            } else {
                $out['scope']['query'] = $dsl;
            }
        }
        if (isset($understood['equivalents'])) {
            // A find's equivalent stays when the library prints it; a new text's is a proposal, kept;
            // either only when it is not another name's.
            $out['equivalents'] = array_values(array_filter(array_map(static fn (array $equivalent) => match (true) {
                ! $vetted($equivalent['role'] ?? 'find', (string) $equivalent['of'], $equivalent) => null,
                ($equivalent['role'] ?? 'find') !== 'find' => $equivalent,
                ($counts[self::equivalentKey($equivalent)] ?? 0) > 0 => $equivalent + ['count' => $counts[self::equivalentKey($equivalent)]],
                default => null,
            }, $understood['equivalents'])));
        }
        $trace['equivalents'] = $counts;
        $this->refusedEquivalents($workspace, $said, $vetting, $trace);
        $this->rememberEquivalents($workspace, $out, $vetted);

        return $out;
    }

    /**
     * What the vetting refused, said in the trace with how it was switched
     * (`equivalents_refused`, `equivalents_vetting`); enforced, each one
     * kept from before is forgotten too, for whatever reads it next.
     *
     * @param  list<array<string, mixed>>  $refused
     */
    private function refusedEquivalents(Workspace $workspace, array $refused, string $vetting, array &$trace): void
    {
        if ($refused === []) {
            return;
        }
        $trace['equivalents_refused'] = $refused;
        $trace['equivalents_vetting'] = $vetting;
        if ($vetting === 'enforce') {
            foreach ($refused as $pair) {
                StudioEquivalents::forget($workspace->id, (string) $pair['of'], (string) $pair['role'], (string) $pair['phrase']);
            }
        }
    }

    /**
     * Each Hebrew phrase's Arabic that the workspace's profile does not give
     * it - the model's, or one remembered - vetted before it is a change's
     * Arabic row or remembered for later plans and answers (the API review,
     * October 24). Refused when it holds the Arabic the profile gives another
     * name (`claimed`, {@see StudioArabicLookup::claimedInProfile()}); a
     * find's, too, when the selection never prints it beside the phrase and
     * the workspace's bilingual forms do not either, while more than a slip
     * of them print it, or the phrase, without the other (`not_beside`,
     * {@see StudioArabicLookup::neverBeside()}): printed only beside other
     * names, it may be any of theirs. A new text's is a proposal no form
     * prints yet: only never another name's. Refused only once enforced
     * ({@see StudioEquivalents::vetting()}); a question still searches what
     * the library prints, as before.
     *
     * @param  array<string, mixed>  $understood
     * @param  array<string, array<string, mixed>>  $paths  the query, and a change's scope query
     * @return array{0: array<string, array<string, mixed>>, 1: array<string, array{key: string, pair: array<string, string>, morphology: string, query: array<string, mixed>}>}  the refused, and each find's to look for beside its phrase
     */
    private function vetEquivalents(Workspace $workspace, array $understood, array $paths): array
    {
        $pairs = [];
        foreach ($paths as $dsl) {
            foreach ([...$dsl['all'], ...$dsl['any']] as $condition) {
                $term = $condition['not'] ?? $condition;
                foreach ($term['equivalents'] ?? [] as $equivalent) {
                    $pairs[] = ['find', (string) $term['phrase'], $term['morphology'] ?? null, $equivalent];
                }
            }
        }
        // A find matched as the change searches it.
        $searched = [];
        foreach ((array) ($understood['search'] ?? []) as $item) {
            if (is_string($item['phrase'] ?? null)) {
                $searched[mb_strtolower(StudioTextAnalyzer::canonical($item['phrase']))] ??= $item['morphology'] ?? null;
            }
        }
        foreach ((array) ($understood['equivalents'] ?? []) as $equivalent) {
            $of = (string) ($equivalent['of'] ?? '');
            $pairs[] = [$equivalent['role'] ?? 'find', $of, $searched[mb_strtolower(StudioTextAnalyzer::canonical($of))] ?? null, $equivalent];
        }

        $refused = [];
        $beside = [];
        foreach ($pairs as [$role, $of, $morphology, $equivalent]) {
            $key = self::vettedKey($role, $of, $equivalent);
            if (isset($refused[$key]) || isset($beside[$key]) || ($equivalent['language'] ?? null) !== 'ar' || ! is_string($equivalent['phrase'] ?? null)
                || preg_match('/\p{Hebrew}/u', $of) !== 1 || self::profileGives($workspace, $of, $equivalent['phrase'])) {
                continue;
            }
            $pair = ['role' => $role, 'of' => $of, 'phrase' => $equivalent['phrase']];
            $claimed = $this->arabicLookup->claimedInProfile($workspace->id, $of, $equivalent['phrase']);
            if ($claimed !== null) {
                $refused[$key] = $pair + $claimed;
            } elseif ($role === 'find') {
                $morphology = in_array($morphology, ['none', 'he_prefixes', 'he_definite_np'], true) ? $morphology : StudioDsl::defaultMorphology($of);
                $beside[$key] = ['key' => "beside\0" . $key, 'pair' => $pair, 'morphology' => $morphology, 'query' => ['all' => [
                    ['type' => 'phrase', 'phrase' => $of, 'morphology' => $morphology],
                    ['type' => 'phrase', 'phrase' => $equivalent['phrase'], 'morphology' => StudioArabic::MORPHOLOGY],
                ]]];
            }
        }

        return [$refused, $beside];
    }

    /** Whether the workspace's profile gives a phrase this equivalent: its own name, never vetted. */
    private static function profileGives(Workspace $workspace, string $of, string $phrase): bool
    {
        $folded = StudioArabic::fold(StudioTextAnalyzer::canonical($phrase));

        return collect(StudioEquivalents::fromProfile($workspace->id, $of))
            ->contains(static fn (array $given) => StudioArabic::fold(StudioTextAnalyzer::canonical($given['phrase'])) === $folded);
    }

    /** An equivalent as it is vetted: what it is the equivalent of, as what, and its text. */
    private static function vettedKey(string $role, string $of, array $equivalent): string
    {
        return $role . "\0" . mb_strtolower(StudioTextAnalyzer::canonical($of)) . "\0" . self::equivalentKey($equivalent);
    }

    /**
     * Each phrase with its equivalent in the library's other language as
     * code knows it, whatever the model said this once: the organisation's
     * own names from its profile first («המוסד לביטוח לאומי» /
     * «مؤسسة التأمين الوطني»), then, where the model gave none, what the
     * library confirmed before for the same phrase (R4 #5: one question, one
     * answer). Grounded again like any.
     *
     * @param  array<string, mixed>  $understood
     * @return array<string, mixed>
     */
    private function withRememberedEquivalents(Workspace $workspace, array $understood, array &$trace): array
    {
        $fromProfile = [];
        $remembered = [];
        $for = function (array $term) use ($workspace, &$fromProfile, &$remembered): array {
            if (! is_string($term['phrase'] ?? null)) {
                return $term;
            }
            $own = (array) ($term['equivalents'] ?? []);
            $profile = StudioEquivalents::fromProfile($workspace->id, $term['phrase']);
            $kept = $own === [] && $profile === [] ? StudioEquivalents::remembered($workspace->id, $term['phrase'], 'find') : [];
            $equivalents = StudioDsl::equivalents([...$profile, ...$own, ...$kept], $term['phrase']);
            if ($equivalents === [] || $equivalents === StudioDsl::equivalents($own, $term['phrase'])) {
                return $term;
            }
            if ($profile !== []) {
                $fromProfile[] = $term['phrase'];
            } else {
                $remembered[] = $term['phrase'];
            }

            return ['equivalents' => array_map(static fn (array $equivalent) => ['language' => $equivalent['language'], 'phrase' => $equivalent['phrase']], $equivalents)] + $term;
        };
        foreach (['query' => $understood['query'] ?? null, 'scope' => $understood['scope']['query'] ?? null] as $path => $dsl) {
            if (! is_array($dsl)) {
                continue;
            }
            $dsl['all'] = array_map(static fn (array $condition) => isset($condition['not']) ? ['not' => $for($condition['not'])] : $for($condition), $dsl['all']);
            $dsl['any'] = array_map($for, $dsl['any']);
            if ($path === 'query') {
                $understood['query'] = $dsl;
            } else {
                $understood['scope']['query'] = $dsl;
            }
        }
        if (is_array($understood['ops'] ?? null)) {
            $have = array_map(static fn (array $equivalent) => ($equivalent['role'] ?? 'find') . '|' . mb_strtolower($equivalent['of']), (array) ($understood['equivalents'] ?? []));
            $said = [];
            foreach ($understood['ops'] as $op) {
                foreach ((array) $op['find'] as $find) {
                    $said[] = ['find', (string) $find];
                }
                if (is_string($op['new_text'] ?? null) && $op['new_text'] !== '') {
                    $said[] = ['new_text', $op['new_text']];
                }
            }
            // The profile's first: the plan's Arabic row takes the first equivalent of its find.
            $first = [];
            $later = [];
            foreach ($said as [$role, $phrase]) {
                $of = StudioTextAnalyzer::canonical($phrase);
                $profile = StudioEquivalents::fromProfile($workspace->id, $phrase);
                foreach ($profile as $equivalent) {
                    $first[] = ['of' => $of, 'language' => $equivalent['language'], 'phrase' => $equivalent['phrase'], 'role' => $role];
                    $fromProfile[] = $phrase;
                }
                if ($profile !== [] || in_array($role . '|' . mb_strtolower($of), $have, true)) {
                    continue;
                }
                foreach (StudioDsl::equivalents(StudioEquivalents::remembered($workspace->id, $phrase, $role), $phrase) as $equivalent) {
                    $later[] = ['of' => $of, 'language' => $equivalent['language'], 'phrase' => $equivalent['phrase'], 'role' => $role];
                    $remembered[] = $phrase;
                }
            }
            if ($first !== [] || $later !== []) {
                $understood['equivalents'] = [...$first, ...(array) ($understood['equivalents'] ?? []), ...$later];
            }
        }
        if ($fromProfile !== []) {
            $trace['equivalents_profile'] = array_values(array_unique($fromProfile));
        }
        if ($remembered !== []) {
            $trace['equivalents_remembered'] = array_values(array_unique($remembered));
        }

        return $understood;
    }

    /**
     * Keep what each phrase was confirmed to be in the library's other
     * language (and what a new text was proposed to be), for the next time
     * it is asked without one: only what was not refused as another name's
     * ({@see vetEquivalents()}), whatever this question searched.
     *
     * @param  array<string, mixed>  $understood
     * @param  callable(string, string, array<string, mixed>): bool  $vetted  by role, phrase and equivalent
     */
    private function rememberEquivalents(Workspace $workspace, array $understood, callable $vetted): void
    {
        $keep = static fn (string $phrase, string $role, array $equivalents) => StudioEquivalents::remember($workspace->id, $phrase, $role, $equivalents);
        foreach ([$understood['query'] ?? null, $understood['scope']['query'] ?? null] as $dsl) {
            foreach (is_array($dsl) ? [...$dsl['all'], ...$dsl['any']] : [] as $condition) {
                $term = $condition['not'] ?? $condition;
                if (is_string($term['phrase'] ?? null) && ($term['equivalents'] ?? []) !== []) {
                    $keep($term['phrase'], 'find', array_values(array_filter($term['equivalents'], static fn (array $equivalent) => $vetted('find', $term['phrase'], $equivalent))));
                }
            }
        }
        $byPhrase = [];
        foreach ((array) ($understood['equivalents'] ?? []) as $equivalent) {
            $byPhrase[($equivalent['role'] ?? 'find') . "\0" . $equivalent['of']][] = $equivalent;
        }
        foreach ($byPhrase as $key => $equivalents) {
            [$role, $phrase] = explode("\0", $key, 2);
            $keep($phrase, $role, $equivalents);
        }
    }

    /**
     * Each equivalent in a query with the forms that say it, counted now:
     * one the person edited is counted as they wrote it.
     *
     * @param  array<string, mixed>  $dsl
     * @param  list<string>|null  $scope
     * @return array<string, mixed>
     */
    private function countEquivalents(Workspace $workspace, array $dsl, ?array $scope): array
    {
        $queries = [];
        foreach ([...($dsl['all'] ?? []), ...($dsl['any'] ?? [])] as $condition) {
            foreach (($condition['not'] ?? $condition)['equivalents'] ?? [] as $equivalent) {
                $queries[self::equivalentKey($equivalent)] = ['all' => [['type' => 'phrase', 'phrase' => $equivalent['phrase'], 'morphology' => StudioDsl::equivalentMorphology($equivalent)]]];
            }
        }
        if ($queries === []) {
            return $dsl;
        }
        $counts = array_map(static fn (array $result) => $result['count'], $this->query->runMany($workspace->id, $queries, $scope));
        $counted = static fn (array $term) => ($term['equivalents'] ?? []) === [] ? $term : ['equivalents' => array_map(
            static fn (array $equivalent) => ['language' => $equivalent['language'], 'phrase' => $equivalent['phrase'], 'count' => $counts[self::equivalentKey($equivalent)] ?? 0],
            $term['equivalents'],
        )] + $term;
        $dsl['all'] = array_map(static fn (array $condition) => isset($condition['not']) ? ['not' => $counted($condition['not'])] : $counted($condition), $dsl['all'] ?? []);
        $dsl['any'] = array_map($counted, $dsl['any'] ?? []);

        return $dsl;
    }

    private static function equivalentKey(array $equivalent): string
    {
        return $equivalent['language'] . ':' . mb_strtolower($equivalent['phrase']);
    }

    /**
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function question(Workspace $workspace, StudioChatMessage $turn, array $understood, ?array $selection): array
    {
        $scopeIds = $selection['document_ids'] ?? null;
        $total = $scopeIds === null ? $this->libraryTotal($workspace) : count($scopeIds);
        $label = StudioQuerySentence::interpretation($understood['query']);

        $this->step($turn, 'search', 'active', self::he('step_search_active', ['where' => self::inForms($total)]));
        $answer = $this->answer($workspace, $understood['query'], $scopeIds);
        $this->step($turn, 'search', 'done', self::he('step_search_done', ['where' => self::inForms($total), 'found' => self::found($answer['count'])]), $answer['count'], $answer['document_ids']);

        // What the request named that the search left out, said with the answer (`studio:coverage-guard`, off by default).
        if (StudioCoverage::on()) {
            $missing = StudioCoverage::missing((string) (((array) $turn->payload)['request'] ?? ''), $understood['query'], $this->folderNames($workspace), $this->scopeFolders($selection));
            if ($missing !== []) {
                $answer['not_searched'] = $missing;
                $answer['not_searched_he'] = StudioCoverage::sentence($missing);
                $answer['answer_he'] = trim($answer['answer_he'] . ' ' . $answer['not_searched_he']);
                Log::info('Studio question left out what it was asked', [
                    'turn_id' => (string) $turn->id,
                    'workspace_id' => $workspace->id,
                    'kinds' => array_count_values(array_column($missing, 'kind')),
                ]);
            }
        }

        return ['question', $answer['answer_he'], $answer];
    }

    /** @return list<string> the library's folders, as a request may name them */
    private function folderNames(Workspace $workspace): array
    {
        return StudioDocument::forWorkspace($workspace)->whereNotNull('folder')->toBase()
            ->distinct()->orderBy('folder')->limit(500)->pluck('folder')->map(static fn ($folder) => (string) $folder)->all();
    }

    /**
     * The folder a question was asked within: its selection's filter, or the
     * one folder every selected form is in.
     *
     * @param  array{document_ids?: list<string>, filter?: array<string, mixed>|null}|null  $selection
     * @return list<string>
     */
    private function scopeFolders(?array $selection): array
    {
        if ($selection === null) {
            return [];
        }
        if (is_string($selection['filter']['folder'] ?? null) && $selection['filter']['folder'] !== '') {
            return [$selection['filter']['folder']];
        }
        $folders = [];
        foreach (array_chunk((array) ($selection['document_ids'] ?? []), 500) as $chunk) {
            $folders = array_merge($folders, StudioDocument::query()->whereIn('id', $chunk)->toBase()->distinct()->pluck('folder')->all());
        }
        $folders = array_values(array_unique(array_map('strval', $folders)));

        return count($folders) === 1 && $folders[0] !== '' ? $folders : [];
    }

    /**
     * A clarify from call 1. Options naming a phrase are counted; asked about
     * "the phone" with no number, the options are the numbers the forms print.
     *
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function clarify(Workspace $workspace, StudioChatMessage $turn, array $understood, string $request, ?array $selection): array
    {
        $clarify = $understood['clarify'];
        $texts = null;
        $options = [];

        if (collect($understood['search'])->contains('kind', 'phone_numbers')) {
            $texts = $this->scopeTexts($workspace, $selection['document_ids'] ?? null);
            $this->step($turn, 'search', 'active', self::he('step_phones', ['where' => self::inForms(count($texts))]));
            foreach (array_slice($this->candidates->phoneNumbers($texts), 0, 4) as $number) {
                $options[] = [
                    'label_he' => trans_choice('studio.chat.option_count', $number['documents'], ['label' => $number['phrase'], 'count' => $number['documents']], 'he'),
                    'patch' => ['message' => $request . ' ' . $number['phrase']],
                    'count' => $number['documents'],
                    'document_ids' => $number['document_ids'],
                ];
            }
            $this->step($turn, 'search', 'done', self::he('step_phones_done', ['where' => self::inForms(count($texts))], count($options)));
        }

        // "תעדכן את כתובת האתר": the addresses the forms print, each with its count.
        if (collect($understood['search'])->contains('kind', 'web_addresses')) {
            $texts ??= $this->scopeTexts($workspace, $selection['document_ids'] ?? null);
            $this->step($turn, 'search:web', 'active', self::he('step_addresses', ['where' => self::inForms(count($texts))]));
            $found = 0;
            foreach (array_slice($this->candidates->webAddresses($texts), 0, 4) as $address) {
                if (count($options) >= 4) {
                    break;
                }
                $found++;
                $options[] = [
                    'label_he' => trans_choice('studio.chat.option_count', $address['documents'], ['label' => $address['phrase'], 'count' => $address['documents']], 'he'),
                    'patch' => ['message' => $request . ' ' . $address['phrase']],
                    'count' => $address['documents'],
                    'document_ids' => $address['document_ids'],
                ];
            }
            $this->step($turn, 'search:web', 'done', self::he('step_addresses_done', ['where' => self::inForms(count($texts)), 'count' => $found], $found));
        }

        foreach ($clarify['options'] as $option) {
            if (count($options) >= 4) {
                break;
            }
            $count = null;
            $ids = [];
            if ($option['phrase'] !== null) {
                $texts ??= $this->scopeTexts($workspace, $selection['document_ids'] ?? null);
                $found = $this->candidates->build($texts, [$option['phrase']])[0] ?? null;
                $count = $found['documents'] ?? 0;
                $ids = $found['document_ids'] ?? [];
            }
            $options[] = ['label_he' => $option['label_he'], 'patch' => ['message' => $option['message']], 'count' => $count, 'document_ids' => $ids];
        }

        return ['clarify', $clarify['question_he'], ['question_he' => $clarify['question_he'], 'options' => $options]];
    }

    /**
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function change(Workspace $workspace, StudioChatMessage $turn, array $understood, string $request, ?array $selection, array &$trace, ?string $said = null): array
    {
        $said ??= $request;
        $ids = $this->changeScope($workspace, $turn, $understood['scope'], $selection);
        if ($ids === []) {
            return $this->built('clarify', self::he('no_documents_to_change'), [[
                'label_he' => self::he('whole_library'),
                'patch' => ['message' => $request . ' — ' . self::he('whole_library')],
                'count' => null,
                'document_ids' => [],
            ]]);
        }

        $texts = $this->scopeTexts($workspace, $ids);
        $table = $this->evidence($turn, $understood, $texts);

        $needsFind = collect($understood['ops'])->contains(static fn (array $op) => in_array($op['op'], ['rename_entity', 'replace_text', 'delete_text'], true));
        if ($needsFind && collect($table)->every(static fn (array $candidate) => $candidate['occurrences'] === 0)) {
            return $this->notFound($table, $request, $this->scopeWhere($turn, $understood['scope'], $selection, count($ids)));
        }

        $this->step($turn, 'compile', 'active');
        try {
            [$plan, $assumptions, $clarify] = $this->compile($workspace, $turn, $understood, $request, $table, $texts, $ids, $trace, $said);
        } catch (StudioCutOffException $cutOff) {
            // A plan the model never answered: asked again as it was; one that ran into its ceiling: said, with what to do.
            $this->step($turn, 'compile', 'done');

            return $cutOff->stalled ? $this->retryAsWas('stalled_retry_plan', $request, $trace) : $this->built('clarify', self::he('compile_slow'), []);
        }
        $this->step($turn, 'compile', 'done');

        if ($clarify !== null) {
            return $this->built('clarify', $clarify['question_he'], $clarify['options']);
        }
        if (! StudioPlan::hasEnabledRules($plan)) {
            // Nothing to do but what cannot be done, said with the way forward
            // (a logo change for a workspace with no new logo).
            $parts = array_values(array_filter((array) ($plan['unsupported'] ?? []), static fn ($part) => is_array($part) && ($part['alternative_he'] ?? null) !== null));
            if ($parts !== []) {
                $message = $parts[0]['reason_he'];

                return ['unsupported', $message, [
                    'reason' => 'other',
                    'message_he' => $message,
                    'parts' => array_map(static fn (array $part) => ['text_he' => $part['text_he'], 'reason_he' => $part['reason_he']], $parts),
                    'alternatives' => array_map(static fn (array $part) => ['kind' => 'message', 'label_he' => $part['alternative_he'], 'message' => null], $parts),
                ]];
            }

            return $this->notFound($table, $request, null, named: false);
        }

        // More forms than one run may change is said plainly, never cut short.
        $scopeIds = $this->candidates->affected($plan, $texts) ?? $ids;
        $max = (int) config('studio.runs.max_documents', 2000);
        if (count($scopeIds) > $max) {
            $message = trans('studio.run.scope_too_large', ['count' => $max], 'he');

            return ['unsupported', $message, ['reason' => 'other', 'message_he' => $message, 'parts' => [], 'alternatives' => []]];
        }

        $this->step($turn, 'check', 'active');
        $user = User::query()->find($turn->user_id);
        $run = $this->runs->createPlanned($workspace, $user, $request, $scopeIds, $plan, ['chat' => ['turn_id' => $turn->id] + $trace], $ids);
        $this->step($turn, 'check', 'done', self::he('step_check_done', ['count' => (int) ($run->scope['total'] ?? 0)], (int) ($run->scope['total'] ?? 0)), (int) ($run->scope['total'] ?? 0), $run->scopedDocumentIds());

        return ['change', $plan['summary_he'], ['run_id' => $run->id, 'assumptions_he' => $assumptions]];
    }

    /**
     * Look up every phrase the request names, one live step each.
     *
     * @param  array<string, string>  $texts
     * @return list<array<string, mixed>>
     */
    private function evidence(StudioChatMessage $turn, array $understood, array $texts): array
    {
        $phrases = array_values(array_filter($understood['search'], static fn (array $item) => $item['kind'] === 'phrase'));
        foreach ($understood['ops'] as $op) {
            foreach ($op['find'] as $find) {
                $phrases[] = ['phrase' => $find, 'morphology' => $op['op'] === 'rename_entity' ? 'he_definite_np' : null, 'digits_flexible' => null];
            }
        }

        $table = [];
        foreach ($phrases as $phrase) {
            $label = StudioTextAnalyzer::canonical((string) $phrase['phrase']);
            $this->step($turn, 'search:' . md5($label), 'active', self::he('step_phrase_active', ['phrase' => $label, 'where' => self::inForms(count($texts))]));
            $rows = $this->candidates->build($texts, [$phrase]);
            if ($rows === [] || collect($table)->contains('phrase', $rows[0]['phrase'])) {
                $this->step($turn, 'search:' . md5($label), 'done');

                continue;
            }

            $row = ['id' => 'p' . (count($table) + 1)] + $rows[0];
            $row['variants'] = array_map(static fn (array $variant, int $position) => ['id' => $row['id'] . '.v' . ($position + 1)] + array_diff_key($variant, ['id' => true]), $row['variants'], array_keys($row['variants']));
            $row['lists'] = array_map(static fn (array $list, int $position) => ['id' => $row['id'] . '.c' . ($position + 1)] + array_diff_key($list, ['id' => true]), $row['lists'], array_keys($row['lists']));
            $table[] = $row;
            $this->step($turn, 'search:' . md5($label), 'done', self::he('step_phrase_done', [
                'phrase' => $label, 'where' => self::inForms(count($texts)), 'found' => self::found($row['documents']),
            ]), $row['documents'], $row['document_ids']);
        }

        if (collect($understood['search'])->contains('kind', 'phone_numbers')) {
            array_push($table, ...$this->candidates->phoneNumbers($texts, count($table) + 1));
        }
        if (collect($understood['search'])->contains('kind', 'web_addresses')) {
            array_push($table, ...$this->candidates->webAddresses($texts, count($table) + 1));
        }

        return $table;
    }

    /**
     * Rules from the table: by code alone when the matchers cover the
     * change (a rename, a number, a logo, a date, a footer line), else by
     * call 2 citing ids, validated, with a targeted re-ask.
     *
     * @param  array<string, string>  $texts
     * @param  list<string>  $ids
     * @return array{0: array<string, mixed>, 1: list<string>, 2: array{question_he: string, options: list<array<string, mixed>>}|null}
     */
    private function compile(Workspace $workspace, StudioChatMessage $turn, array $understood, string $request, array $table, array $texts, array $ids, array &$trace, ?string $said = null): array
    {
        $said ??= $request;
        // Taking an item out of the lists it is in is code's: one rule per
        // list, from the reading the table gives it, and the other sentences
        // the item is in are reported, never edited.
        [$listRules, $reports, $understood['ops'], $listItems] = $this->listDeletes($understood['ops'], $table, $texts);
        $direct = collect($understood['ops'])->every(static fn (array $op) => match ($op['op']) {
            'rename_entity', 'replace_logo', 'bump_version_label', 'insert_text' => true,
            // A number, or a word the bank-details question was answered for (built by code).
            'replace_text' => $op['find'] !== [] && (isset($understood['bank_fields'])
                || collect($op['find'])->every(static fn (string $find) => StudioPlan::looksLikeNumber($find))),
            default => false,
        });

        $run = new StudioRun(['workspace_id' => $workspace->id, 'scope' => ['document_ids' => $ids, 'total' => count($ids)]]);
        $feedback = null;
        $assumptions = [];
        $unsupported = [];
        $looked = null;
        $attempts = max(1, (int) config('studio.chat.attempts', 3));

        for ($attempt = 1; ; $attempt++) {
            if ($direct) {
                $rules = [...$listRules, ...$this->rulesFromOps($understood['ops'], $table)];
            } else {
                $prompt = new StudioCompileChangePrompt($request, $understood['ops'], StudioCandidates::describe($table), $feedback);
                $raw = $this->call($prompt, 'compile', $trace);

                if (is_array($raw['clarify'] ?? null) && ($raw['rules'] ?? []) === []) {
                    return [StudioPlan::fromModel([]), [], $this->compileClarify($raw['clarify'], $table, $said)];
                }

                $rules = [...$listRules, ...array_values(array_filter((array) ($raw['rules'] ?? []), 'is_array'))];
                $unsupported = (array) ($raw['unsupported'] ?? []);
                $assumptions = array_values(array_filter(array_map(static fn ($text) => is_string($text) ? self::grounded(trim($text), $said) : null, (array) ($raw['assumptions_he'] ?? []))));
            }

            // Whatever the model proposed: an item of lists comes out of each
            // list by its own reading. Asked out of instructions or lists, only
            // there; asked out of the forms, from every other sentence too.
            [$rules, $listReports, $modelItems] = $this->listsOnly($rules, $table, $texts, preg_match(self::FROM_LISTS, $request) !== 1);
            [$modelRules, $problems] = $this->resolveRules($rules, $table, $said);
            [$modelRules, $kept] = $this->guardRemovals($modelRules, $texts);
            [$modelRules, $doubled] = $this->guardDoubles($modelRules, $texts, $turn);
            // What a change takes out of the Hebrew stays in the forms' Arabic: said.
            $removed = [...$listItems, ...$modelItems, ...array_column(array_filter($modelRules, static fn (array $rule) => ($rule['type'] ?? null) === 'delete_text'), 'find')];
            $kept = [...$listReports, ...$kept, ...$doubled, ...self::arabicLeft($removed, (array) ($understood['equivalents'] ?? []), $texts)];
            // Each report once: the lists path and the guard may both say where an item stays.
            $seen = [];
            $reported = array_values(array_filter([...$unsupported, ...$reports, ...$kept], static function ($part) use (&$seen) {
                $key = is_array($part) ? (string) ($part['text_he'] ?? '') . '|' . (string) ($part['reason_he'] ?? '') : '';
                if ($key !== '|' && isset($seen[$key])) {
                    return false;
                }
                $seen[$key] = true;

                return true;
            }));
            $plan = StudioPlan::fromModel(['rules' => $modelRules, 'unsupported' => self::withParts($reported, (array) ($understood['unsupported_parts'] ?? []))]);
            if (($understood['bank_fields'] ?? null) === 'outside') {
                $plan = $this->withBankFieldsKept($plan, $texts);
            }
            // Each change the library also prints in Arabic, as its own row under it; a name
            // no equivalent covers is looked up once, in the forms' own Arabic.
            $equivalents = (array) ($understood['equivalents'] ?? []);
            if ($looked === null) {
                $looked = $this->arabicLookup->forPlan($workspace->id, $plan, $texts, $equivalents, function (StudioArabicLookupPrompt $lookup) use (&$trace): array {
                    return $this->call($lookup, 'arabic_lookup', $trace);
                });
                if ($looked['trace'] !== null) {
                    $trace['arabic_lookup'] = $looked['trace'];
                }
            }
            $plan = StudioPlan::withArabicRows($plan, [...$equivalents, ...$looked['equivalents']]);
            if (($understood['bank_fields'] ?? null) === 'outside') {
                // Its Arabic rows keep the bank labels the Arabic forms print too.
                $plan = self::withArabicBankFieldsKept($plan, $texts);
            }
            $plan = $this->annotator->annotate($run, $plan, $texts);
            $problems = array_merge($problems, array_column(StudioPlanValidator::problems($plan), 'message'));
            $trace['validation'][] = ['call' => $direct ? 'direct' : 'compile', 'attempt' => $attempt, 'errors' => $problems];

            if ($problems === [] || $direct || $attempt >= $attempts) {
                break;
            }

            $this->step($turn, 'compile', 'active', self::he('step_retry'));
            $feedback = implode("\n", $problems) . "\nThe nearest real wordings:\n" . $this->nearest($table);
        }

        // Settled, the Arabic rows follow what became of their Hebrew changes.
        return [StudioPlanSummary::render(StudioPlan::withArabicState(StudioPlanValidator::settle($plan, StudioPlanValidator::problems($plan)))), $assumptions, null];
    }

    /**
     * Call 2's question back, its options counted from the table.
     *
     * @return array{question_he: string, options: list<array<string, mixed>>}
     */
    private function compileClarify(array $clarify, array $table, string $request): array
    {
        $options = [];

        foreach (array_slice((array) ($clarify['options'] ?? []), 0, 4) as $option) {
            $documents = [];
            $labels = [];
            foreach ((array) ($option['find_ids'] ?? []) as $id) {
                $candidate = is_string($id) ? StudioCandidates::find($table, $id) : null;
                if ($candidate !== null) {
                    // A wording counts its own forms ("בסניף": 80, not every form with "סניף").
                    $parent = isset($candidate['parent']) ? StudioCandidates::find($table, $candidate['parent']) : $candidate;
                    foreach (isset($candidate['parent'], $candidate['document_ids']) ? $candidate['document_ids'] : ($parent['document_ids'] ?? []) as $documentId) {
                        $documents[$documentId] = true;
                    }
                    $labels[] = $candidate['phrase'];
                }
            }
            if ($labels === []) {
                continue;
            }

            $label = self::grounded(trim((string) ($option['label_he'] ?? '')), $request) ?: implode(', ', array_map(StudioHebrew::quote(...), $labels));
            $options[] = [
                'label_he' => Str::limit($label, 120, ''),
                // A request read again by this chat: « » keep the choice out of its quoted-wording rules.
                'patch' => ['message' => $request . ' — ' . '«' . implode('», «', $labels) . '»'],
                'count' => count($documents),
                'document_ids' => array_keys($documents),
            ];
        }

        $question = self::grounded(trim((string) ($clarify['question_he'] ?? '')), $request) ?: self::he('which_one');

        return ['question_he' => Str::limit($question, 300, ''), 'options' => $options];
    }

    /**
     * Labels of bank-account details forms print, a word of which a change
     * may not be meant for ("החליפו "סניף" ב"מרכז שירות"" and "שם הסניף").
     */
    private const BANK_FIELDS = [
        'שם הסניף', 'מספר הסניף', "מס' הסניף", "מס' סניף", 'מספר סניף', 'סניף הבנק', 'סניף בנק',
        'שם הבנק', 'מספר הבנק', "מס' הבנק", "מס' בנק", 'מספר בנק', 'קוד הבנק', 'קוד בנק',
        'מספר חשבון', 'מספר החשבון', "מס' חשבון", "מס' החשבון", 'חשבון בנק', 'חשבון הבנק', 'בעל החשבון', 'שם בעל החשבון',
    ];

    /** The words of those labels a change may be asked of: not "שם" or "מספר", which every form prints elsewhere. */
    private const BANK_WORDS = ['סניף', 'בנק', 'חשבון'];

    /** A replacement asked of one quoted word, for quoted text: "החליפו "סניף" ב"מרכז שירות"". */
    private const QUOTED_REPLACE = '/^\s*(?:החליפו|תחליפו|תחליף|שנו|תשנו|תשנה)\s+(?:את\s+)?"([^"\s]{2,40})"\s+(?:ב|ל)-?"([^"]{1,80})"\s*[.!]?\s*$/u';

    /**
     * The request without the choice an option of the bank-details question
     * added to it, and that choice: "outside", "everywhere", or none.
     *
     * @return array{0: string, 1: ?string}
     */
    private static function bankChoice(string $request): array
    {
        foreach (['outside' => 'bank_choice_outside', 'everywhere' => 'bank_choice_everywhere'] as $choice => $key) {
            $marker = ' — ' . self::he($key);
            if (str_ends_with(rtrim($request), $marker)) {
                return [rtrim(mb_substr(rtrim($request), 0, mb_strlen(rtrim($request)) - mb_strlen($marker))), $choice];
            }
        }

        return [$request, null];
    }

    /**
     * The bank-details labels the forms print with this word in them, as
     * the forms print them, most widespread first, and the forms each is in.
     *
     * @param  array<string, string>  $texts
     * @return array<string, list<string>>  label => document ids
     */
    private function bankLabels(string $word, array $texts): array
    {
        $bare = static fn (string $w) => (string) preg_replace('/^[ובלמהכש]{1,2}(?=\p{Hebrew}{3})/u', '', $w);
        if (! in_array($bare($word), self::BANK_WORDS, true)) {
            return [];
        }
        $labels = [];
        foreach (self::BANK_FIELDS as $label) {
            if (! collect(explode(' ', $label))->contains(static fn (string $w) => $w === $word || $bare($w) === $bare($word))) {
                continue;
            }
            $regex = $this->analyzer->phraseRegex($label, 'he_prefixes');
            $ids = [];
            foreach ($texts as $id => $text) {
                if ($text !== '' && preg_match($regex, $text) === 1) {
                    $ids[] = (string) $id;
                }
            }
            if ($ids !== []) {
                $labels[$label] = $ids;
            }
        }
        uasort($labels, static fn (array $a, array $b) => count($b) <=> count($a));

        return $labels;
    }

    /**
     * "החליפו "סניף" ב"מרכז שירות"" where the forms print the word in bank
     * details too: the question whether those are meant, by code, its two
     * answers each with the forms it changes (only outside them, or there
     * too); answered, the change built by code from the request. Null for
     * any other request, or a word no bank detail holds.
     *
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @return array{0: string, 1: string, 2: array<string, mixed>}|null
     */
    private function bankFields(Workspace $workspace, StudioChatMessage $turn, string $request, ?string $choice, ?array $selection, array &$trace, string $said): ?array
    {
        if (preg_match(self::QUOTED_REPLACE, StudioRequestText::normalize($request), $asked) !== 1) {
            return null;
        }
        [, $word, $new] = $asked;
        $texts = $this->scopeTexts($workspace, $selection['document_ids'] ?? null);
        $labels = $this->bankLabels($word, $texts);
        if ($labels === []) {
            return null;
        }
        // The Arabic of each, as the workspace knows it: its profile first, else as remembered.
        $equivalents = StudioEquivalents::forPlan($workspace->id, ['rules' => [['type' => 'replace_text', 'pairs' => [['find' => $word, 'replace' => $new]]]]]);

        if ($choice === null) {
            // Where the word is said outside every bank label, and anywhere - in Hebrew, and in
            // Arabic as the plan's Arabic row will change it, outside the Arabic forms' labels.
            $wordRegex = $this->analyzer->phraseRegex($word, 'he_prefixes');
            $labelRegexes = array_map(fn (string $label) => $this->analyzer->phraseRegex($label, 'he_prefixes'), array_keys($labels));
            $all = [];
            $outside = [];
            // Whether the word as written is said inside a bank label at all: the answer then
            // changes what the forms say, even where each such form says it outside one too.
            $inLabel = false;
            foreach ($texts as $id => $text) {
                if ($text === '' || preg_match_all($wordRegex, $text, $found, PREG_OFFSET_CAPTURE) < 1) {
                    continue;
                }
                $all[(string) $id] = true;
                $spans = [];
                foreach ($labelRegexes as $regex) {
                    if (preg_match_all($regex, $text, $inside, PREG_OFFSET_CAPTURE) > 0) {
                        foreach ($inside[0] as [$match, $at]) {
                            $spans[] = [$at, $at + strlen($match)];
                        }
                    }
                }
                foreach ($found[0] as [$match, $at]) {
                    if (collect($spans)->contains(static fn (array $span) => $span[0] <= $at && $at + strlen($match) <= $span[1])) {
                        $inLabel = true;
                    } else {
                        $outside[(string) $id] = true;
                    }
                }
            }
            // The forms the plan's Arabic row changes, as it will: only while the engine writes
            // Arabic (before, the row is locked), only with the new text's Arabic known (without
            // it the row is off), and only the first Arabic of the word (the one the row takes).
            $arabicOf = static fn (string $of, string $role) => collect($equivalents)->first(static fn (array $equivalent) => ($equivalent['role'] ?? 'find') === $role
                && ($equivalent['language'] ?? null) === 'ar' && mb_strtolower(StudioTextAnalyzer::canonical((string) ($equivalent['of'] ?? ''))) === mb_strtolower(StudioTextAnalyzer::canonical($of)));
            $rowFind = $arabicOf($word, 'find');
            $rowReplace = $arabicOf($new, 'new_text');
            $rowChanges = $rowFind !== null && $rowReplace !== null && trim((string) $rowReplace['phrase']) !== '' && $rowReplace['phrase'] !== $rowFind['phrase'];
            foreach ($rowChanges && app(\App\Service\Studio\Engine\DocsEngineClient::class)->writesArabic() === true ? [$rowFind] : [] as $equivalent) {
                $arabic = (string) $equivalent['phrase'];
                $kept = array_values(array_filter(self::BANK_FIELDS_AR, static fn (string $label) => StudioArabic::find($label, $arabic) !== []));
                foreach ($texts as $id => $text) {
                    if ($text === '' || ! StudioArabic::has($text) || ($matches = StudioArabic::find($text, $arabic)) === []) {
                        continue;
                    }
                    $all[(string) $id] = true;
                    $spans = [];
                    foreach ($kept as $label) {
                        foreach (StudioArabic::find($text, $label) as $inside) {
                            $spans[] = [$inside['start'], $inside['end']];
                        }
                    }
                    foreach ($matches as $match) {
                        if (collect($spans)->contains(static fn (array $span) => $span[0] <= $match['start'] && $match['end'] <= $span[1])) {
                            $inLabel = true;
                        } else {
                            $outside[(string) $id] = true;
                        }
                    }
                }
            }
            // Asked only where the answer changes what the forms say: the word as written inside a
            // bank label somewhere, whatever the forms count - every form that prints "שם הסניף"
            // may say "בסניף" elsewhere too (the API review). A word the forms say only outside
            // their bank labels is the model's to read ("לחשבון" beside "מספר חשבון").
            if (! $inLabel) {
                return null;
            }
            $this->step($turn, 'understand', 'done');
            $examples = array_map(StudioHebrew::quote(...), array_slice(array_keys($labels), 0, 2));
            $question = StudioHebrew::trans('studio.chat.bank_question', ['word' => $word, 'examples' => implode(' ו', $examples)]);
            $trace['understood'] = ['intent' => 'clarify', 'bank_fields' => $word];

            return $this->built('clarify', $question, [
                [
                    'label_he' => trans_choice('studio.chat.option_count', count($outside), ['label' => self::he('bank_outside_label'), 'count' => count($outside)], 'he'),
                    'patch' => ['message' => $request . ' — ' . self::he('bank_choice_outside')],
                    'count' => count($outside),
                    'document_ids' => array_keys($outside),
                ],
                [
                    'label_he' => trans_choice('studio.chat.option_count', count($all), ['label' => self::he('bank_everywhere_label'), 'count' => count($all)], 'he'),
                    'patch' => ['message' => $request . ' — ' . self::he('bank_choice_everywhere')],
                    'count' => count($all),
                    'document_ids' => array_keys($all),
                ],
            ]);
        }

        $this->step($turn, 'understand', 'done');
        $understood = [
            'intent' => 'change',
            'title_he' => Str::limit($request, 60, ''),
            'search' => [['kind' => 'phrase', 'phrase' => $word, 'morphology' => 'he_prefixes', 'digits_flexible' => null]],
            'ops' => [['op' => 'replace_text', 'find' => [$word], 'new_text' => $new, 'scope' => null]],
            'scope' => ['target' => 'library', 'query' => null],
            'unsupported_parts' => [],
            'bank_fields' => $choice,
            'equivalents' => $equivalents,
        ];
        $trace['understood'] = $understood + ['routed' => 'bank_fields'];

        return $this->change($workspace, $turn, $understood, $request, $selection, $trace, $said);
    }

    /**
     * A change answered "only outside the bank details": each word it
     * replaces keeps the bank labels the forms print it in, as exceptions.
     *
     * @param  array<string, mixed>  $plan
     * @param  array<string, string>  $texts
     * @return array<string, mixed>
     */
    private function withBankFieldsKept(array $plan, array $texts): array
    {
        foreach ((array) ($plan['rules'] ?? []) as $index => $rule) {
            if (($rule['type'] ?? null) !== 'replace_text') {
                continue;
            }
            $kept = [];
            foreach ((array) ($rule['pairs'] ?? []) as $pair) {
                array_push($kept, ...array_keys($this->bankLabels((string) ($pair['find'] ?? ''), $texts)));
            }
            if ($kept !== []) {
                $plan['rules'][$index]['exceptions'] = array_values(array_unique([...(array) ($rule['exceptions'] ?? []), ...$kept]));
            }
        }

        return $plan;
    }

    /** The same labels as Arabic forms print them, which an Arabic row keeps alike. */
    private const BANK_FIELDS_AR = [
        'اسم الفرع', 'رقم الفرع', 'رمز الفرع', 'فرع البنك', 'اسم البنك', 'رقم البنك', 'رمز البنك',
        'رقم الحساب', 'حساب البنك', 'الحساب البنكي', 'صاحب الحساب', 'اسم صاحب الحساب',
    ];

    /**
     * The Arabic rows of a change answered "only outside the bank details":
     * each keeps the Arabic bank labels its word is in, as the Arabic forms
     * print them, as exceptions.
     *
     * @param  array<string, mixed>  $plan
     * @param  array<string, string>  $texts
     * @return array<string, mixed>
     */
    private static function withArabicBankFieldsKept(array $plan, array $texts): array
    {
        $arabic = array_filter($texts, static fn ($text) => is_string($text) && $text !== '' && StudioArabic::has($text));
        foreach ((array) ($plan['rules'] ?? []) as $index => $rule) {
            if (! is_array($rule) || ($rule['language'] ?? 'he') !== 'ar' || ! isset($rule['of_rule'])) {
                continue;
            }
            $find = (string) ($rule['find'] ?? '');
            $kept = array_values(array_filter(self::BANK_FIELDS_AR, static fn (string $label) => $find !== '' && StudioArabic::find($label, $find) !== []
                && collect($arabic)->contains(static fn (string $text) => StudioArabic::find($text, $label) !== [])));
            if ($kept !== []) {
                $plan['rules'][$index]['exceptions'] = array_values(array_unique([...(array) ($rule['exceptions'] ?? []), ...$kept]));
            }
        }

        return $plan;
    }

    /** A request to take something out: "הסירו", "תורידו", "מחקו", "בטלו". */
    private const REMOVE_WORDS = '/(?:^|\s)(?:הסירו|הסר|תסיר|תסירו|תסירי|להסיר|הורידו|הורד|תוריד|תורידו|תורידי|להוריד|מחקו|מחק|תמחק|תמחקו|תמחקי|למחוק|בטלו|תבטלו|לבטל)(?=\s|$)/u';

    /** A change about the forms an earlier answer found, which the model reads. */
    private const ABOUT_PREVIOUS = '/ממה\s+שמצאת|מהם|מהן|מאלה|בטפסים\s+האלה|באלה|שמצאת/u';

    /**
     * "הסירו את האפשרות לשלוח בפקס מהוראות המשלוח", "תורידו את הפקס מרשימת
     * אפשרויות המשלוח": a request to take an item out of the lists it is in,
     * understood by code when the library prints the item in lists - the
     * words as written, or as a list item reads ("בפקס" for "הפקס" or "פקס").
     * The plan is the one DEMO3 gets: one rule per list, the other sentences
     * reported. Null when it is not such a request; the model reads it.
     *
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @return array{0: string, 1: string, 2: array<string, mixed>}|null
     */
    private function listRemoval(Workspace $workspace, StudioChatMessage $turn, string $request, ?array $selection, array &$trace, string $said): ?array
    {
        if (preg_match(self::REMOVE_WORDS, $request) !== 1 || preg_match(self::FROM_LISTS, $request) !== 1 || preg_match(self::ABOUT_PREVIOUS, $request) === 1) {
            return null;
        }

        $items = [];
        if (preg_match('/["״“„\'׳]([^"״”“\'׳]{2,40})["״”“\'׳]/u', $request, $quoted) === 1) {
            $items[] = trim($quoted[1]);
        }
        foreach (preg_split('/\s+/u', trim((string) preg_replace('/[?!.,;:״"\'׳“”„()]+/u', ' ', $request))) ?: [] as $word) {
            if (mb_strlen($word) < 3 || preg_match(self::REMOVE_WORDS, ' ' . $word . ' ') === 1 || preg_match(self::FROM_LISTS, ' ' . $word) === 1) {
                continue;
            }
            $items[] = str_starts_with($word, 'ב') ? $word : 'ב' . (str_starts_with($word, 'ה') ? mb_substr($word, 1) : $word);
        }
        $items = array_values(array_unique($items));
        if ($items === []) {
            return null;
        }

        $texts = $this->scopeTexts($workspace, $selection['document_ids'] ?? null);
        $item = null;
        foreach ($this->candidates->build($texts, array_map(static fn (string $phrase) => ['phrase' => $phrase, 'morphology' => 'he_prefixes'], $items)) as $row) {
            if (collect($row['lists'])->contains(static fn (array $list) => $list['documents'] >= 2)) {
                $item = $row['phrase'];
                break;
            }
        }
        if ($item === null) {
            return null;
        }

        $this->step($turn, 'understand', 'done');
        $understood = [
            'intent' => 'change',
            'title_he' => Str::limit($request, 60, ''),
            'search' => [['kind' => 'phrase', 'phrase' => $item, 'morphology' => 'he_prefixes', 'digits_flexible' => null]],
            'ops' => [['op' => 'delete_text', 'find' => [$item], 'new_text' => null, 'scope' => 'lists']],
            'scope' => ['target' => 'library', 'query' => null],
            'unsupported_parts' => [],
        ];
        // What the profile and the library said before the item is in Arabic, as a model's reading has it.
        $understood = $this->withRememberedEquivalents($workspace, $understood, $trace);
        $trace['understood'] = $understood + ['routed' => 'lists'];

        return $this->change($workspace, $turn, $understood, $request, $selection, $trace, $said);
    }

    /**
     * A plan's span deletion of an item the library prints in lists: each
     * list it is in, that no rule already rewrites, gets a rule from its own
     * reading ("מחיקות, בכתב ברור," → "מחיקות,"), whatever the model proposed.
     * Asked out of instructions or lists ("מהוראות המשלוח"), that is all: the
     * deletion goes, and the other sentences are reported, not edited (DEMO3).
     * Asked out of the forms (`$everywhere`, "תמחקו את המילים…"), the deletion
     * stays for every other sentence, the lists its exceptions (C10). (Deleting
     * a list whole is the validator's to send back.)
     *
     * @param  list<array<string, mixed>>  $rules  as the model gave them
     * @param  array<string, string>  $texts
     * @return array{0: list<array<string, mixed>>, 1: list<array<string, mixed>>, 2: list<string>}  rules, reports, the items taken out of lists
     */
    private function listsOnly(array $rules, array $table, array $texts, bool $everywhere = false): array
    {
        $items = [];
        $out = [];
        foreach ($rules as $rule) {
            $rows = [];
            if (($rule['type'] ?? null) === 'delete_text' && ($rule['scope'] ?? null) !== 'line') {
                foreach ((array) ($rule['find_ids'] ?? []) as $id) {
                    // The item itself or a wording of it, not one of its lists.
                    if (! is_string($id) || str_contains($id, '.c')) {
                        continue;
                    }
                    $row = StudioCandidates::find($table, explode('.', $id)[0]);
                    $lists = array_values(array_filter((array) ($row['lists'] ?? []), static fn (array $list) => $list['documents'] >= 2));
                    if ($row !== null && $lists !== []) {
                        $rows[$row['id']] = [$row, $lists];
                    }
                }
            }
            if ($rows === []) {
                $out[] = $rule;

                continue;
            }
            $items += $rows;
            if ($everywhere) {
                $rule['exception_ids'] = array_values(array_unique([
                    ...(array) ($rule['exception_ids'] ?? []),
                    ...array_merge(...array_map(static fn (array $pair) => array_column($pair[1], 'id'), array_values($rows))),
                ]));
                $out[] = $rule;
            }
        }
        if ($items === []) {
            return [$rules, [], []];
        }

        $rewritten = [];
        foreach ($out as $rule) {
            if (($rule['type'] ?? null) === 'replace_text') {
                foreach ((array) ($rule['find_ids'] ?? []) as $id) {
                    $rewritten[(string) $id] = true;
                }
            }
        }
        $reports = [];
        foreach ($items as [$row, $lists]) {
            foreach ($lists as $list) {
                if (! isset($rewritten[$list['id']]) && ($rule = $this->listRule($list, $lists, $texts)) !== null) {
                    $out[] = $rule;
                }
            }
            if (! $everywhere && ($report = $this->elsewhere($row, $lists, $texts)) !== null) {
                $reports[] = $report;
            }
        }

        return [$out, $reports, array_values(array_map(static fn (array $pair) => (string) $pair[0]['phrase'], $items))];
    }

    /** A request that takes something out of instructions or lists, not out of every sentence. */
    private const FROM_LISTS = '/(?:^|\s)מ(?:ה)?(?:הוראות|הוראת|רשימ|רשימת|אפשרויות|אופני|דרכי)/u';

    /**
     * What may follow a removed word that still needs it: a number, a colon
     * or a dash before one, "למספר", "לכתובת", "שמספרו"… Taken out there,
     * "ניתן לשלוח את הטופס בפקס למספר 02-…" would send the form to a number.
     */
    private const COMPLEMENT = '/^[^\S\n]*(?:[:\-–][^\S\n]*)?(?:\*?\d|ל(?:מספר|מס[\'׳.]|כתובת|טלפון|פקס|פקסימיליה|דואר)|ש(?:מספרו|מספרה|מספרם|כתובתו|כתובתה)|(?:מספר|מס[\'׳.])(?=[^\S\n]|$))/u';

    /** The most kept places a rule names before it is left out whole. */
    private const MAX_KEPT = 10;

    /**
     * Deletions scoped to lists ("הסירו את 'בפקס' מהוראות המשלוח") become one
     * rule per list the item is in, with the reading the table gives it; a
     * list seen in only one form is too likely a broken extraction to change.
     * Where else the item appears is reported. An item with no list is left
     * to the ordinary path, as a deletion of the span.
     *
     * @param  list<array<string, mixed>>  $ops
     * @param  list<array<string, mixed>>  $table
     * @param  array<string, string>  $texts
     * @return array{0: list<array<string, mixed>>, 1: list<array<string, mixed>>, 2: list<array<string, mixed>>, 3: list<string>}  rules, reports, the ops left, the items taken out of lists
     */
    private function listDeletes(array $ops, array $table, array $texts): array
    {
        $rules = [];
        $reports = [];
        $rest = [];
        $items = [];

        foreach ($ops as $op) {
            if ($op['op'] !== 'delete_text' || ($op['scope'] ?? null) !== 'lists') {
                $rest[] = $op;

                continue;
            }

            $left = [];
            foreach ($op['find'] as $find) {
                $candidate = collect($table)->first(static fn (array $row) => $row['phrase'] === StudioTextAnalyzer::canonical($find));
                $lists = array_values(array_filter((array) ($candidate['lists'] ?? []), static fn (array $list) => $list['documents'] >= 2));
                if ($candidate === null || $lists === []) {
                    $left[] = $find;

                    continue;
                }

                foreach ($lists as $list) {
                    if (($rule = $this->listRule($list, $lists, $texts)) !== null) {
                        $rules[] = $rule;
                    }
                }
                $items[] = (string) $find;

                $elsewhere = $this->elsewhere($candidate, $lists, $texts);
                if ($elsewhere !== null) {
                    $reports[] = $elsewhere;
                }
            }

            if ($left !== []) {
                $rest[] = ['find' => $left, 'scope' => 'span'] + $op;
            }
        }

        return [$rules, $reports, $rest, $items];
    }

    /**
     * The rule that takes an item out of one of its lists, by the list's own
     * reading. Where a longer reading of the same item takes in the same place
     * ("בדואר או ⟦בפקס⟧, או להניח" is both "בדואר או בפקס" and "או בפקס, או"),
     * the longer one changes it, as the engine would choose: it is an
     * exception of this rule, and a list every place of which a longer reading
     * takes in has no rule.
     *
     * @param  array<string, mixed>  $list
     * @param  list<array<string, mixed>>  $lists  the item's lists
     * @param  array<string, string>  $texts
     * @return array<string, mixed>|null
     */
    private function listRule(array $list, array $lists, array $texts): ?array
    {
        $longer = [];
        foreach ($lists as $other) {
            if ($other['id'] !== $list['id'] && mb_strlen((string) $other['text']) > mb_strlen((string) $list['text'])) {
                $longer[(string) $other['id']] = $this->analyzer->phraseRegex((string) $other['text'], 'none');
            }
        }

        $exceptions = [];
        $alone = $longer === [];
        if ($longer !== []) {
            $mine = $this->analyzer->phraseRegex((string) $list['text'], 'none');
            foreach ($texts as $text) {
                $theirs = array_map(static fn (string $regex) => self::spansOf([$regex], $text), $longer);
                foreach (self::spansOf([$mine], $text) as [$start, $end]) {
                    $met = array_keys(array_filter($theirs, static fn (array $spans) => collect($spans)->contains(static fn (array $span) => $start < $span[1] && $span[0] < $end)));
                    $alone = $alone || $met === [];
                    array_push($exceptions, ...$met);
                }
            }
        }
        if (! $alone) {
            return null;
        }

        return ['type' => 'replace_text', 'find_ids' => [$list['id']], 'exception_ids' => array_values(array_unique($exceptions)), 'new_text' => $list['without'], 'scope' => null, 'skip_if_present' => null];
    }

    /**
     * The forms where a phrase appears outside the lists that change: said,
     * with the first sentence, and left as they are.
     *
     * @param  array<string, mixed>  $candidate
     * @param  list<array<string, mixed>>  $lists
     * @param  array<string, string>  $texts
     * @return array<string, mixed>|null
     */
    private function elsewhere(array $candidate, array $lists, array $texts): ?array
    {
        $regex = $this->analyzer->phraseRegex($candidate['phrase'], $candidate['digits_flexible'] ? 'digits_flexible' : $candidate['morphology']);
        $listRegexes = array_map(fn (array $list) => $this->analyzer->phraseRegex($list['text'], 'none'), $lists);
        $documents = [];
        $example = null;

        foreach ($texts as $id => $text) {
            if ($text === '' || ! preg_match_all($regex, $text, $found, PREG_OFFSET_CAPTURE)) {
                continue;
            }
            $spans = [];
            foreach ($listRegexes as $listRegex) {
                if (preg_match_all($listRegex, $text, $hits, PREG_OFFSET_CAPTURE)) {
                    foreach ($hits[0] as [$hit, $at]) {
                        $spans[] = [$at, $at + strlen($hit)];
                    }
                }
            }
            foreach ($found[0] as [$match, $offset]) {
                $end = $offset + strlen($match);
                foreach ($spans as [$from, $to]) {
                    if ($offset < $to && $end > $from) {
                        continue 2;
                    }
                }
                $documents[(string) $id] = true;
                $example ??= self::sentenceAround($text, $offset, $end);
            }
        }

        if ($documents === []) {
            return null;
        }

        return [
            'text_he' => self::he('elsewhere_title', ['phrase' => $candidate['phrase']]),
            'reason_he' => StudioHebrew::trans('studio.chat.elsewhere', ['phrase' => $candidate['phrase'], 'count' => count($documents), 'example' => $example], count($documents)),
            'alternative_he' => self::he('elsewhere_alternative'),
            'document_ids' => array_keys($documents),
        ];
    }

    /**
     * What a change takes out of the Hebrew that the forms print in Arabic
     * too: said, with the forms and an example, and left as it is. A removal
     * has no Arabic row of its own (those rename and replace,
     * {@see StudioPlan::withArabicRows()}), so a bilingual form lost "בפקס"
     * from its Hebrew line and kept "فاكس" in the Arabic line under it, and
     * nothing said so (A's re-sweep, T580, October 23). A way of sending by
     * fax is said of every form whose Arabic still mentions fax at all
     * ({@see StudioWordings::FAX_AR}); another item, of the forms that print
     * its Arabic as the reading, the profile or the library before gave it.
     *
     * @param  list<string>  $items  the Hebrew the change takes out
     * @param  list<array<string, mixed>>  $equivalents  the reading's, each `{of, language, phrase, role}`
     * @param  array<string, string>  $texts
     * @return list<array<string, mixed>>
     */
    private static function arabicLeft(array $items, array $equivalents, array $texts): array
    {
        // Each item's Arabic, under the phrase its row is named by.
        $groups = [];
        foreach (array_unique(array_filter($items, static fn ($item) => is_string($item) && trim($item) !== '')) as $item) {
            $of = mb_strtolower(StudioTextAnalyzer::canonical($item));
            $phrases = [];
            if (StudioWordings::byFax($item)) {
                $phrases = StudioWordings::FAX_AR;
            } else {
                foreach ($equivalents as $equivalent) {
                    if (($equivalent['language'] ?? null) === 'ar' && ($equivalent['role'] ?? 'find') === 'find' && is_string($equivalent['phrase'] ?? null)
                        && mb_strtolower(StudioTextAnalyzer::canonical((string) ($equivalent['of'] ?? ''))) === $of) {
                        $phrases[] = StudioTextAnalyzer::canonical($equivalent['phrase']);
                    }
                }
            }
            $phrases = array_values(array_unique(array_filter($phrases, StudioArabic::isArabic(...))));
            if ($phrases !== []) {
                $group = StudioArabic::fold($phrases[0]);
                $groups[$group] ??= ['phrases' => $phrases, 'items' => []];
                $groups[$group]['items'][] = $item;
            }
        }

        $reports = [];
        foreach ($groups as ['phrases' => $phrases, 'items' => $removed]) {
            $documents = [];
            $example = null;
            foreach ($texts as $id => $text) {
                foreach ($phrases as $phrase) {
                    $found = StudioArabic::find($text, $phrase);
                    if ($found !== []) {
                        $documents[(string) $id] = true;
                        $example ??= StudioArabic::asPrinted(self::sentenceAround($text, $found[0]['start'], $found[0]['end']));
                        break;
                    }
                }
            }
            if ($documents === []) {
                continue;
            }

            $reports[] = [
                'text_he' => self::he('arabic_elsewhere_title', ['phrase' => $phrases[0]]),
                'reason_he' => self::he('arabic_elsewhere', ['phrase' => $phrases[0], 'count' => count($documents), 'example' => $example], count($documents)),
                'alternative_he' => null,
                'document_ids' => array_keys($documents),
                // Each form's grade after the run reads it again ({@see StudioItemProcessor}).
                'arabic_left' => ['items' => array_values(array_unique($removed)), 'phrases' => $phrases],
            ];
        }

        return $reports;
    }

    /**
     * A removal (a deletion, or a list read without an item) is never applied
     * where what follows still needs the removed words: those places become
     * the rule's exceptions, and are reported. A rule with more such places
     * than it can name is left out, and reported.
     *
     * @param  list<array<string, mixed>>  $rules  as resolveRules() gives them
     * @param  array<string, string>  $texts
     * @return array{0: list<array<string, mixed>>, 1: list<array<string, mixed>>}
     */
    private function guardRemovals(array $rules, array $texts): array
    {
        $out = [];
        $reports = [];

        foreach ($rules as $rule) {
            $finds = match ($rule['type'] ?? null) {
                'delete_text' => ($rule['scope'] ?? 'span') === 'span' ? [(string) $rule['find']] : [],
                'replace_text' => array_values(array_map(static fn (array $pair) => (string) $pair['find'], array_filter((array) ($rule['pairs'] ?? []), static fn (array $pair) => self::removes((string) $pair['find'], (string) $pair['replace'])))),
                default => [],
            };

            $kept = [];
            $documents = [];
            $example = null;
            foreach ($finds as $find) {
                $morphology = ($rule['digits_flexible'] ?? false) && StudioPlan::looksLikeNumber($find) ? 'digits_flexible' : (string) ($rule['morphology'] ?? 'none');
                $regex = $this->analyzer->phraseRegex($find, $morphology, ($rule['whole_word'] ?? true) !== false);
                foreach ($texts as $id => $text) {
                    if ($text === '' || ! preg_match_all($regex, $text, $found, PREG_OFFSET_CAPTURE)) {
                        continue;
                    }
                    foreach ($found[0] as [$match, $offset]) {
                        $after = mb_scrub(substr($text, $offset + strlen($match), 80));
                        if (preg_match(self::COMPLEMENT, $after) !== 1 || preg_match('/^[^\S\n]*([:\-–]?[^\S\n]*[^\s]+)/u', $after, $next) !== 1) {
                            continue;
                        }
                        $kept[StudioTextAnalyzer::canonical($match . ' ' . trim($next[1]))] = true;
                        $documents[(string) $id] = true;
                        $example ??= self::sentenceAround($text, $offset, $offset + strlen($match));
                    }
                }
            }

            if ($kept === []) {
                $out[] = $rule;

                continue;
            }

            $phrase = $finds[0];
            $reports[] = [
                'text_he' => self::he('kept_title', ['phrase' => $phrase]),
                'reason_he' => StudioHebrew::trans('studio.chat.kept_complement', ['phrase' => $phrase, 'count' => count($documents), 'example' => $example], count($documents)),
                'alternative_he' => null,
                'document_ids' => array_keys($documents),
            ];
            if (count($kept) <= self::MAX_KEPT) {
                $rule['exceptions'] = array_values(array_unique([...(array) ($rule['exceptions'] ?? []), ...array_keys($kept)]));
                $out[] = $rule;
            }
        }

        return [$out, $reports];
    }

    /**
     * No change is made where it would leave a word written twice: B's
     * preview of form 2655 read "או בדואר, או או במסירה ידנית", graded green.
     * Each pair that replaces or deletes text is tried where it applies, as the
     * engine applies it (a deleted span takes one space with it), and a place
     * where a word comes out written twice that was not twice before is kept
     * as it is - the words around it become an exception of the rule - and
     * reported. A pair with more such places than a rule can name is left out,
     * and reported. Each is logged ("Studio plan repaired: doubled word").
     *
     * @param  list<array<string, mixed>>  $rules  as resolveRules() gives them
     * @param  array<string, string>  $texts
     * @return array{0: list<array<string, mixed>>, 1: list<array<string, mixed>>}
     */
    private function guardDoubles(array $rules, array $texts, StudioChatMessage $turn): array
    {
        $out = [];
        $reports = [];

        foreach ($rules as $rule) {
            $type = $rule['type'] ?? null;
            $pairs = match ($type) {
                'replace_text' => array_values(array_filter((array) ($rule['pairs'] ?? []), 'is_array')),
                'delete_text' => ($rule['scope'] ?? 'span') === 'span' ? [['find' => (string) $rule['find'], 'replace' => '']] : [],
                default => [],
            };
            if ($pairs === []) {
                $out[] = $rule;

                continue;
            }

            // Places an exception already keeps are not changed, so not tried.
            $exceptions = array_map(fn (string $phrase) => $this->analyzer->phraseRegex($phrase, 'none'), array_values(array_filter((array) ($rule['exceptions'] ?? []), static fn ($phrase) => is_string($phrase) && trim($phrase) !== '')));
            $left = [];
            foreach ($pairs as $pair) {
                $find = (string) $pair['find'];
                $replace = (string) ($pair['replace'] ?? '');
                $morphology = ($rule['digits_flexible'] ?? false) && StudioPlan::looksLikeNumber($find) ? 'digits_flexible' : (string) ($rule['morphology'] ?? 'none');
                $regex = $this->analyzer->phraseRegex($find, $morphology, ($rule['whole_word'] ?? true) !== false);
                $places = [];
                $documents = [];
                $example = null;
                $words = null;

                foreach ($texts as $id => $text) {
                    if ($text === '' || ! preg_match_all($regex, $text, $found, PREG_SET_ORDER | PREG_OFFSET_CAPTURE)) {
                        continue;
                    }
                    $kept = self::spansOf($exceptions, $text);
                    foreach ($found as $groups) {
                        [$match, $start] = $groups[0];
                        $end = $start + strlen($match);
                        if (collect($kept)->contains(static fn (array $span) => $start < $span[1] && $span[0] < $end)) {
                            continue;
                        }
                        // A prefix the find was read with stays in front of the new text.
                        $head = $groups['head'] ?? null;
                        $prefix = is_array($head) && $head[1] >= $start ? substr($text, $start, $head[1] - $start) : '';
                        $double = self::doubledWord($text, $start, $end, $replace === '' ? '' : $prefix . $replace);
                        if ($double === null) {
                            continue;
                        }
                        [$from, $to] = self::wordsAround($text, $start, $end);
                        $places[StudioTextAnalyzer::canonical(mb_scrub(substr($text, $from, $to - $from)))] = true;
                        $documents[(string) $id] = true;
                        $example ??= self::sentenceAround($text, $start, $end);
                        $words ??= $double . ' ' . $double;
                    }
                }

                if ($places === []) {
                    $left[] = $pair;

                    continue;
                }

                $dropped = count($places) > self::MAX_KEPT;
                if (! $dropped) {
                    $rule['exceptions'] = array_values(array_unique([...(array) ($rule['exceptions'] ?? []), ...array_keys($places)]));
                    $left[] = $pair;
                }
                Log::info('Studio plan repaired: doubled word', [
                    'turn_id' => (string) $turn->id,
                    'workspace_id' => $turn->workspace_id,
                    'rule' => $type,
                    'find' => $find,
                    'replace' => $replace,
                    'words' => $words,
                    'documents' => count($documents),
                    'places' => count($places),
                    'dropped' => $dropped,
                ]);
                $reports[] = [
                    'text_he' => self::he('doubled_title', ['phrase' => $find]),
                    'reason_he' => StudioHebrew::trans('studio.chat.' . ($dropped ? 'doubled_dropped' : 'doubled'), [
                        'phrase' => $find, 'count' => count($documents), 'words' => $words, 'example' => $example,
                    ], count($documents)),
                    'alternative_he' => null,
                    'document_ids' => array_keys($documents),
                ];
            }

            if ($left === []) {
                continue;
            }
            if ($type === 'replace_text') {
                $rule['pairs'] = $left;
            }
            $out[] = $rule;
        }

        return [$out, $reports];
    }

    /**
     * The word a change leaves written twice in a row that was not before
     * ("או" in "או בדואר, או או במסירה"), or null. Only words with nothing but
     * space between them count: "או, או" is a list.
     */
    private static function doubledWord(string $text, int $start, int $end, string $replacement): ?string
    {
        $before = mb_scrub(substr($text, max(0, $start - 80), min(80, $start)));
        $after = mb_scrub(substr($text, $end, 80));
        $match = substr($text, $start, $end - $start);
        $repeats = static function (string $window): array {
            preg_match_all('/[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}"\'׳״\-]*|[^\s\p{L}\p{M}\p{N}]/u', $window, $tokens);
            $twice = [];
            foreach ($tokens[0] as $index => $token) {
                if ($index > 0 && preg_match('/^[\p{L}\p{N}]/u', $token) === 1 && mb_strtolower($token) === mb_strtolower($tokens[0][$index - 1])) {
                    $twice[] = mb_strtolower($token);
                }
            }

            return $twice;
        };

        $was = $repeats($before . $match . $after);
        foreach ($repeats($before . ($replacement === '' ? ' ' : $replacement) . $after) as $word) {
            $at = array_search($word, $was, true);
            if ($at === false) {
                return $word;
            }
            unset($was[$at]);
        }

        return null;
    }

    /**
     * A match with the word before it and the word after it, as byte offsets:
     * what an exception keeps, so the rule still changes the match elsewhere.
     *
     * @return array{0: int, 1: int}
     */
    private static function wordsAround(string $text, int $start, int $end): array
    {
        $word = '[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}"\'׳״\-]*';
        $from = $start;
        if (preg_match('/' . $word . '[^\p{L}\p{M}\p{N}\n]*$/u', mb_scrub(substr($text, max(0, $start - 80), min(80, $start))), $before) === 1) {
            $from = $start - strlen($before[0]);
        }
        $to = $end;
        if (preg_match('/^[^\p{L}\p{M}\p{N}\n]*' . $word . '/u', mb_scrub(substr($text, $end, 80)), $after) === 1) {
            $to = $end + strlen($after[0]);
        }

        return [$from, $to];
    }

    /**
     * Where these phrases are in a text, as byte spans.
     *
     * @param  list<string>  $regexes
     * @return list<array{0: int, 1: int}>
     */
    private static function spansOf(array $regexes, string $text): array
    {
        $spans = [];
        foreach ($regexes as $regex) {
            if (preg_match_all($regex, $text, $found, PREG_OFFSET_CAPTURE)) {
                foreach ($found[0] as [$match, $offset]) {
                    $spans[] = [$offset, $offset + strlen($match)];
                }
            }
        }

        return $spans;
    }

    /** Whether a pair takes words out and adds none ("בדואר, בפקס או" → "בדואר או"). */
    private static function removes(string $find, string $replace): bool
    {
        $words = static fn (string $text) => array_values(array_filter(preg_split('/[\s,.;:]+/u', StudioTextAnalyzer::canonical($text)) ?: [], static fn (string $word) => $word !== ''));
        $from = $words($find);
        $to = $words($replace);
        if ($to === [] || count($to) >= count($from)) {
            return false;
        }

        $at = 0;
        foreach ($from as $word) {
            if ($at < count($to) && $word === $to[$at]) {
                $at++;
            }
        }

        return $at === count($to);
    }

    /** A few words either side of a match, as a person would quote them. */
    private static function sentenceAround(string $text, int $start, int $end): string
    {
        $before = mb_substr(StudioTextAnalyzer::canonical(mb_scrub(substr($text, max(0, $start - 200), min(200, $start)))), -40);
        $after = mb_substr(StudioTextAnalyzer::canonical(mb_scrub(substr($text, $end, 160))), 0, 30);
        $match = StudioTextAnalyzer::canonical(mb_scrub(substr($text, $start, $end - $start)));

        return trim('…' . $before . ' ' . $match . ' ' . $after . '…');
    }

    /**
     * Rules straight from call 1's sketch, each find pointing at its row.
     *
     * @return list<array<string, mixed>>
     */
    private function rulesFromOps(array $ops, array $table): array
    {
        $rules = [];

        foreach ($ops as $op) {
            $findIds = [];
            foreach ($op['find'] as $find) {
                foreach ($table as $candidate) {
                    if ($candidate['phrase'] === StudioTextAnalyzer::canonical($find)) {
                        $findIds[] = $candidate['id'];
                        break;
                    }
                }
            }
            $rules[] = ['type' => $op['op'], 'find_ids' => $findIds, 'exception_ids' => [], 'new_text' => $op['new_text'], 'scope' => $op['scope'], 'skip_if_present' => null];
        }

        return $rules;
    }

    /**
     * Rules citing ids, as plan rules with their strings copied from the
     * table — and what is wrong with them, for the re-ask.
     *
     * @return array{0: list<array<string, mixed>>, 1: list<string>}
     */
    private function resolveRules(array $rules, array $table, string $request): array
    {
        $out = [];
        $problems = [];

        foreach (array_values($rules) as $index => $rule) {
            if (! is_array($rule) || ! in_array($rule['type'] ?? null, StudioCompileChangePrompt::TYPES, true)) {
                $problems[] = "rule {$index}: unknown type";

                continue;
            }

            $finds = [];
            foreach ((array) ($rule['find_ids'] ?? []) as $id) {
                $candidate = is_string($id) ? StudioCandidates::find($table, $id) : null;
                if ($candidate === null) {
                    $problems[] = "rule {$index}: there is no id \"{$id}\" in the table";
                } elseif ($candidate['occurrences'] === 0) {
                    $problems[] = "rule {$index}: \"{$candidate['phrase']}\" ({$id}) is not in the forms";
                } else {
                    $finds[] = $candidate;
                }
            }
            $exceptions = array_values(array_filter(array_map(
                static fn ($id) => is_string($id) ? (StudioCandidates::find($table, $id)['phrase'] ?? null) : null,
                (array) ($rule['exception_ids'] ?? []),
            )));

            $type = $rule['type'];
            $raw = is_string($rule['new_text'] ?? null) ? self::unquote($rule['new_text']) : null;
            $new = $raw === null ? null : StudioProvenance::fromRequest($raw, $request);
            $replacements = [];

            // A list is taken apart by replacing it with its reading; deleted
            // whole, it would take the words around the item with it.
            if ($type === 'delete_text' && collect($finds)->contains(static fn (array $find) => isset($find['without']))) {
                $problems[] = "rule {$index}: a list id cannot be deleted whole; use replace_text citing it, with the reading the table gives";

                continue;
            }

            // Each find takes the new text on its own: a list only the reading
            // the table gives it, any other find the person's own text or
            // itself with only words they named taken out.
            if ($type === 'replace_text' && $raw !== null && $finds !== []) {
                foreach ($finds as $find) {
                    $replacements[] = isset($find['without'])
                        ? (StudioProvenance::normalize($raw) === StudioProvenance::normalize((string) $find['without']) ? (string) $find['without'] : null)
                        : ($new ?? StudioProvenance::trimmed($raw, [(string) $find['phrase']], $request));
                }
                if (in_array(null, $replacements, true)) {
                    $problems[] = "rule {$index}: new_text \"{$raw}\" is not the person's own text from the request, nor what each cited text reads without the words they named; make one rule per list, each with its own reading";

                    continue;
                }
                $new = $replacements[0];
            }

            if (in_array($type, ['rename_entity', 'replace_text', 'insert_text', 'bump_version_label'], true) && $new === null) {
                $problems[] = "rule {$index}: new_text \"" . ($rule['new_text'] ?? '') . "\" is not the person's own text from the request";

                continue;
            }
            if (in_array($type, ['rename_entity', 'replace_text', 'delete_text'], true) && $finds === []) {
                $problems[] = "rule {$index}: {$type} needs find_ids that have occurrences";

                continue;
            }

            $id = 'r' . (count($out) + 1);
            $base = ['id' => $id, 'type' => $type, 'enabled' => true, 'exceptions' => $exceptions];

            switch ($type) {
                case 'rename_entity':
                    $out[] = $base + ['find' => $finds[0]['phrase'], 'replace' => $new, 'morphology' => 'he_definite_np', 'extra_variants' => array_values(array_slice(array_column($finds, 'phrase'), 1)), 'ambiguous' => []];
                    break;

                case 'replace_text':
                    $out[] = $base + [
                        'pairs' => array_map(static fn (array $find, int $position) => ['find' => $find['phrase'], 'replace' => $replacements[$position] ?? $new], $finds, array_keys($finds)),
                        'morphology' => $finds[0]['morphology'],
                        'digits_flexible' => (bool) $finds[0]['digits_flexible'],
                        'whole_word' => true,
                    ];
                    break;

                case 'delete_text':
                    foreach ($finds as $position => $find) {
                        $out[] = array_merge($base, [
                            'id' => $position === 0 ? $id : $id . chr(97 + $position),
                            'find' => $find['phrase'],
                            'scope' => in_array($rule['scope'] ?? null, ['span', 'line'], true) ? $rule['scope'] : 'span',
                            'morphology' => $find['morphology'],
                            'digits_flexible' => (bool) $find['digits_flexible'],
                        ]);
                    }
                    break;

                case 'insert_text':
                    // A note that the form is worded in the masculine goes only where none is yet.
                    $out[] = $base + ['text' => $new, 'placement' => 'footer', 'skip_if_present' => is_string($rule['skip_if_present'] ?? null)
                        ? $rule['skip_if_present']
                        : (preg_match(self::GENDER_NOTE, (string) $new) === 1 ? self::GENDER_MARKER : null)];
                    break;

                case 'bump_version_label':
                    $out[] = $base + ['value' => $new, 'only_if_changed' => true];
                    break;

                default:
                    $out[] = $base + ['asset' => 'studio_asset:new_logo', 'match' => 'header_logo'];
            }
        }

        return [$out, $problems];
    }

    /**
     * The documents a change applies to.
     *
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @return list<string>
     */
    private function changeScope(Workspace $workspace, StudioChatMessage $turn, array $scope, ?array $selection): array
    {
        return match ($scope['target']) {
            'previous' => $this->previousScope($workspace, $turn, $selection)[0],
            'query' => $scope['query'] === null
                ? ($selection['document_ids'] ?? $this->allIds($workspace))
                : $this->sortedScope($this->query->run($workspace->id, StudioDsl::toQuery($scope['query']), $selection['document_ids'] ?? null)['ids'], $scope['query']),
            default => $selection['document_ids'] ?? $this->allIds($workspace),
        };
    }

    /**
     * The forms "בטפסים האלה" / "בהם" names: the answer before it, within what
     * is selected. A pin out of the answer is the pin (12 of its 40); an
     * answer asked within a selection is the answer (40 of the 100 selected,
     * never the 60 it did not find); a selection that shares none of the
     * answer is the selection. With nothing selected, the answer; with no
     * answer before it, the selection, else the library.
     *
     * @param  array{document_ids?: list<string>}|null  $selection
     * @return array{0: list<string>, 1: string}  the forms, and whose: previous, selection or library
     */
    private function previousScope(?Workspace $workspace, StudioChatMessage $turn, ?array $selection): array
    {
        $selected = $selection['document_ids'] ?? null;
        $previous = $this->previousAnswerIds($turn);
        if ($selected !== null && $previous !== null) {
            $within = array_values(array_intersect($selected, $previous));

            return $within !== [] ? [$within, 'previous'] : [$selected, 'selection'];
        }
        if ($selected !== null) {
            return [$selected, 'selection'];
        }
        if ($previous !== null) {
            return [$previous, 'previous'];
        }

        return [$workspace === null ? [] : $this->allIds($workspace), 'library'];
    }

    /**
     * "The five oldest forms" as a change's scope is those five, never every
     * form the rest of the query matches.
     *
     * @param  list<string>  $ids
     * @return list<string>
     */
    private function sortedScope(array $ids, array $dsl): array
    {
        if (! isset($dsl['sort'])) {
            return $ids;
        }

        return array_column(StudioVersionOrder::top($ids, $dsl['sort'])['rows'], 'id');
    }

    /**
     * Where a change looks, as changeScope() chose it, to follow a verb:
     * "בטופס 972", "ב־3 הטפסים שנבחרו". Null for the whole library.
     *
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     */
    private function scopeWhere(StudioChatMessage $turn, array $scope, ?array $selection, int $count): ?string
    {
        if ($scope['target'] === 'previous' && $this->previousScope(null, $turn, $selection)[1] === 'previous') {
            return trans_choice('studio.chat.in_previous', $count, ['count' => $count], 'he');
        }
        if ($scope['target'] === 'query' && $scope['query'] !== null && ($where = StudioQuerySentence::where($scope['query'])) !== null) {
            return $where;
        }

        return $selection === null ? null : trans_choice('studio.chat.in_selection', $count, ['count' => $count], 'he');
    }

    /** @return list<string>|null */
    private function previousAnswerIds(StudioChatMessage $turn): ?array
    {
        $previous = StudioChatMessage::query()
            ->where('conversation_id', $turn->conversation_id)
            ->where('role', StudioChatMessage::ROLE_ASSISTANT)
            ->where('kind', 'question')
            ->where('status', 'done')
            ->whereKeyNot($turn->id)
            ->latest('created_at')
            ->first();

        // An answer that found nothing leaves nothing to change, not the library.
        $ids = $previous?->payload['document_ids'] ?? null;

        return is_array($ids) ? array_values($ids) : null;
    }

    /**
     * Nothing a change names is where it looks: said with the phrase and the
     * place ("«פקס» לא מופיע בטופס 972."), offering only what is really close
     * there. Unnamed when the phrases were found but nothing came of them.
     *
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function notFound(array $table, string $request, ?string $where, bool $named = true): array
    {
        $phrases = $named ? array_values(array_unique(array_column($table, 'phrase'))) : [];
        $quoted = array_map(StudioHebrew::quote(...), $phrases);
        $last = array_pop($quoted);
        $message = $last === null
            ? self::he('nothing_found')
            : trans_choice($where === null ? 'studio.chat.not_found_library' : 'studio.chat.not_found', count($phrases), [
                'phrases' => $quoted === [] ? $last : implode(', ', $quoted) . ' ו' . $last,
                'where' => $where,
            ], 'he');
        $options = $this->nearMissOptions($table, $request);

        return $this->built('clarify', $options === [] ? $message : $message . ' ' . self::he('did_you_mean'), $options);
    }

    /**
     * Options made by code from what was close: each a request the person
     * can send, with its count and documents.
     *
     * @return list<array<string, mixed>>
     */
    private function nearMissOptions(array $table, string $request): array
    {
        $options = [];

        foreach ($table as $candidate) {
            if ($candidate['occurrences'] > 0) {
                $options[] = ['text' => $candidate['phrase'], 'documents' => $candidate['documents'], 'occurrences' => $candidate['occurrences'], 'ids' => $candidate['document_ids'], 'from' => $candidate['phrase']];
            }
            foreach ($candidate['near_misses'] as $miss) {
                $options[] = ['text' => $miss['text'], 'documents' => null, 'occurrences' => $miss['occurrences'], 'ids' => [], 'from' => $candidate['phrase']];
            }
        }

        usort($options, static fn (array $a, array $b) => $b['occurrences'] <=> $a['occurrences']);

        return array_map(static fn (array $option) => [
            'label_he' => $option['documents'] === null ? StudioHebrew::quote($option['text']) : trans_choice('studio.chat.option_count', $option['documents'], ['label' => StudioHebrew::quote($option['text']), 'count' => $option['documents']], 'he'),
            // A request read again by this chat: « » keep the choice out of its quoted-wording rules.
            'patch' => ['message' => str_contains($request, $option['from']) ? str_replace($option['from'], $option['text'], $request) : $request . ' — «' . $option['text'] . '»'],
            'count' => $option['documents'],
            'document_ids' => $option['ids'],
        ], array_slice($options, 0, 4));
    }

    private function nearest(array $table): string
    {
        $lines = [];
        foreach ($table as $candidate) {
            $close = array_merge(array_column($candidate['variants'], 'text'), array_column($candidate['near_misses'], 'text'));
            $lines[] = sprintf('%s "%s": %s', $candidate['id'], $candidate['phrase'], $close === [] ? 'nothing close' : implode(', ', array_map(static fn ($text) => "\"{$text}\"", array_slice($close, 0, 5))));
        }

        return implode("\n", $lines);
    }

    /**
     * @param  list<array<string, mixed>>  $options
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function built(string $kind, string $question, array $options): array
    {
        return [$kind, $question, ['question_he' => $question, 'options' => $options]];
    }

    /**
     * One structured call. A provider refusal or a cut-off answer surfaces as
     * an exception from the completer and is never read as an answer.
     *
     * Each call fits what is left of the turn's time: its token ceiling is
     * what the model can write in it, and the completer sizes its wait from
     * that ceiling. An answer cut off at its ceiling — the model's reasoning
     * counts against it too — is reported as what it is, not as the service
     * being down; there is no time left in the turn to ask again for more.
     *
     * @param  float|null  $until  when the call must be over by ({@see clock()}), its waits cut to fit
     * @param  list<int>|null  $waits  its waits, when its caller knows them exactly (the once-more's, cut to its bound)
     * @return array<string, mixed>
     */
    private function call(Prompt $prompt, string $name, array &$trace, ?float $until = null, ?array $waits = null): array
    {
        // Each call's waits, one per attempt: a call the connection stalled
        // on is asked once more on a fresh connection, the same turn, the same
        // request (two stalls in 21 runs on October 15). Only the HTTP call is
        // repeated: no second turn, nothing counted twice.
        // Hedged only while one of the few hedge slots is free (studio.chat.hedge_slots,
        // across every worker): a provider that is slow for everyone is not asked twice
        // by everyone. Without one, attempts in turn, as before, within the same bound.
        $hedge = self::hedge($name);
        $slot = $hedge !== null ? self::hedgeSlot($hedge['within']) : null;
        if ($slot === null) {
            $hedge = null;
        }
        $waits ??= $hedge !== null ? [$hedge['within']] : self::plainWaits($name);
        $attempts = max(1, count($waits));
        // Once stalled, a call that then fails some other way failed for the same reason.
        $stalledBefore = false;

        try {
            return $this->attempts($prompt, $name, $trace, $until, $waits, $attempts, $hedge, $stalledBefore);
        } finally {
            $slot?->release();
        }
    }

    /**
     * @param  list<int>  $waits
     * @param  array{after: float, within: int}|null  $hedge
     * @return array<string, mixed>
     */
    private function attempts(Prompt $prompt, string $name, array &$trace, ?float $until, array $waits, int $attempts, ?array $hedge, bool &$stalledBefore): array
    {
        for ($attempt = 1; ; $attempt++) {
            $ceiling = $this->ceiling(self::ceilingFor($name));
            if ($ceiling === null) {
                $trace['calls'][] = ['call' => $name, 'model' => $prompt->model(), 'error' => 'no time left in the turn'];

                throw new HttpException(503, self::he('slow'));
            }

            $prompt->setMaxTokens($ceiling);
            $prompt->setGptCompleter($completer = $this->completers->make($prompt->model()));
            // The first request's tier, as set (`studio:ai-calls`); nothing set, Standard as before.
            if (($tier = self::legTier($name)) !== null) {
                $completer->useServiceTier($tier);
            }
            // Each request sent, by leg, model and tier: what a call cost, counted.
            $legs = [['leg' => $name === 'understand_retry' ? 'retry' : 'primary', 'model' => $prompt->model(), 'tier' => $completer->serviceTier()]];
            $limit = $waits[$attempt - 1] ?? 0;
            if ($until !== null) {
                $left = max(1, (int) floor($until - self::clock()));
                $limit = $limit > 0 ? min($limit, $left) : $left;
            }
            if ($limit > 0) {
                $completer->capRequestTimeout($limit);
            }
            $started = microtime(true);
            $race = $hedge !== null && $limit >= $hedge['after'] + self::LEAST_WAIT ? ['after' => $hedge['after'], 'sent' => false, 'won' => null] : null;

            try {
                if ($race !== null) {
                    [$raw, $completer] = $this->hedged($prompt, $limit, $race, $hedge, $legs);
                } else {
                    $raw = (array) $prompt->execute();
                }
            } catch (Throwable $exception) {
                $stalled = self::stalled($exception);
                $timedOut = $stalled || $stalledBefore;
                $stalledBefore = $timedOut;
                $cutOff = ($exception instanceof InvalidStructuredResponseException && $exception->finishReason === 'length')
                    || (in_array($name, ['understand', 'understand_retry', 'compile', 'document'], true) && $timedOut);
                $elapsed = (int) round((microtime(true) - $started) * 1000);
                $trace['calls'][] = [
                    'call' => $name,
                    'model' => $prompt->model(),
                    'max_tokens' => $ceiling,
                    'attempt' => $attempt,
                    'error' => Str::limit($exception->getMessage(), 500),
                    'output_tokens' => $exception instanceof InvalidStructuredResponseException ? $exception->outputTokens : null,
                    'ms' => $elapsed,
                    'legs' => $legs,
                ] + ($race === null ? [] : ['hedge' => $race]);
                Log::info('Studio model call legs', ['call' => $name, 'attempt' => $attempt, 'legs' => $legs, 'won' => null, 'outcome' => $stalled ? 'stalled' : 'failed', 'elapsed_ms' => $elapsed]);

                $retry = $stalled && $attempt < $attempts && $this->deadline - microtime(true) > ($waits[$attempt] ?? 0) + 5
                    && ($until === null || $until - self::clock() >= self::LEAST_WAIT);
                if ($stalled) {
                    Log::warning('Studio model call stalled', [
                        'call' => $name,
                        'attempt' => $attempt,
                        'of' => $attempts,
                        'elapsed_ms' => $elapsed,
                        'timeout_s' => $limit,
                        'request_id' => self::requestId($exception),
                        'error' => $exception::class,
                        'retry' => $retry,
                    ] + ($race === null ? [] : ['hedged' => $race['sent']]));
                }
                if ($retry) {
                    continue;
                }

                throw $cutOff
                    ? new StudioCutOffException(503, self::he('cut_off'), $exception, stalled: $timedOut)
                    : new HttpException(503, self::he('unavailable'), $exception);
            }

            if ($attempt > 1) {
                Log::info('Studio model call answered after a stall', ['call' => $name, 'attempt' => $attempt, 'elapsed_ms' => (int) round((microtime(true) - $started) * 1000)]);
            }
            if ($race !== null && $race['sent']) {
                // Asked twice: which answered, and when; the stall rate and its cost, measured.
                Log::info('Studio model call hedged', ['call' => $name, 'won' => $race['won'], 'after_s' => $race['after'], 'elapsed_ms' => (int) round((microtime(true) - $started) * 1000)]);
            }
            // The leg that answered: the hedge's when the second won.
            $won = $race !== null && $race['won'] === 'second' ? end($legs) : $legs[0];
            $trace['calls'][] = [
                'call' => $name,
                'model' => $prompt->model(),
                'max_tokens' => $ceiling,
                'attempt' => $attempt,
                'system_sha256' => hash('sha256', $prompt instanceof StudioUnderstandPrompt ? $prompt->system() : (string) constant($prompt::class . '::SYSTEM_MESSAGE')),
                'prompt_sha256' => hash('sha256', method_exists($prompt, 'renderedPrompt') ? $prompt->renderedPrompt() : ''),
                'response' => Str::limit((string) json_encode($raw, JSON_UNESCAPED_UNICODE), 20_000, ''),
                'input_tokens' => $completer->getInputTokens(),
                'output_tokens' => $completer->getOutputTokens(),
                'ms' => (int) round((microtime(true) - $started) * 1000),
                'legs' => $legs,
            ] + ($race === null ? [] : ['hedge' => $race]);
            Log::info('Studio model call legs', ['call' => $name, 'attempt' => $attempt, 'legs' => $legs, 'won' => $won['leg'], 'outcome' => 'answered', 'elapsed_ms' => (int) round((microtime(true) - $started) * 1000)]);
            if (in_array($name, ['understand', 'understand_retry'], true)) {
                // Which model read the request: one not the chat's is never kept ({@see readByAnother()}).
                $trace['understood_by'] = ['call' => $name] + $won;
            }

            return $raw;
        }
    }

    /**
     * What one or two named forms say; a reading the model never answered in
     * time is offered again as it was, never a failed turn.
     *
     * @param  array<string, mixed>  $understood
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function documentAnswer(Workspace $workspace, StudioChatMessage $turn, array $understood, string $request, ?array $selection, array &$trace): array
    {
        try {
            return $this->documents->answer($workspace, $understood['forms'], $request, $selection, $trace,
                function (Prompt $prompt, string $name) use (&$trace): array {
                    return $this->call($prompt, $name, $trace);
                },
                fn (string $key, string $status, ?string $label = null) => $this->step($turn, $key, $status, $label),
                $this->deadline);
        } catch (StudioCutOffException $cutOff) {
            if (! $cutOff->stalled) {
                throw $cutOff;
            }

            return $this->retryAsWas('stalled_retry_document', $request, $trace);
        }
    }

    /**
     * The model never answered in time (twice, or both of a hedged call's
     * requests): said as that, with the request offered again as it was -
     * one click, the same words. Rephrasing would not help; asking again may.
     *
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function retryAsWas(string $key, string $request, array &$trace): array
    {
        $trace['fallback'] = 'retry';
        $trace['fallback_cause'] = 'stalled';
        $message = self::he($key);

        return ['clarify', $message, ['question_he' => $message, 'options' => [['label_he' => self::he('retry'), 'patch' => ['message' => $request]]]]];
    }

    /**
     * One call asked again when it has not answered `after` seconds in: the
     * same prompt, the same model, the same request, on a fresh connection.
     * The first answer wins and the other request is cancelled; one not yet
     * sent never is. Both are over by `$limit` seconds. A first request that
     * fails other than by stalling before the second is sent ends it at
     * once (the same request would fail the same way); otherwise each waits
     * for the other, and when both fail the first's failure is the call's.
     *
     * The second may ask another model or tier (`studio:ai-calls`): only a
     * request not stuck where the first is answers when the first is stuck.
     *
     * @param  array{after: float, sent: bool, won: ?string}  $race  filled in: whether the second was sent, which won
     * @param  array{model?: ?string, tier?: ?string}  $hedge  the second's model and tier, as set; none, the first's model at Standard
     * @param  list<array{leg: string, model: string, tier: string}>  $legs  the second's added, once sent
     * @return array{0: array<string, mixed>, 1: GptCompleter}  the answer, and the completer that gave it
     */
    private function hedged(Prompt $prompt, int $limit, array &$race, array $hedge = [], array &$legs = []): array
    {
        $after = $race['after'];
        $second = clone $prompt;
        $secondCompleter = null;
        $sent = false;
        $model = $hedge['model'] ?? null;
        $tier = $hedge['tier'] ?? null;

        $result = ConcurrentRequests::first([
            'first' => static fn (): array => (array) $prompt->execute(),
            'second' => function () use ($second, $limit, $after, $model, $tier, &$secondCompleter, &$sent): array {
                ConcurrentRequests::sleep((int) round($after * 1000));
                if ($model !== null && $model !== $second->model()) {
                    $second->useModel($model);
                }
                $second->setGptCompleter($secondCompleter = $this->completers->make($second->model()));
                if ($tier !== null) {
                    $secondCompleter->useServiceTier($tier);
                }
                $secondCompleter->capRequestTimeout(max(1, (int) floor($limit - $after)));
                $secondCompleter->useFreshConnection();
                $sent = true;

                return (array) $second->execute();
            },
        ], static function (Throwable $exception, string $key) use (&$sent): bool {
            return $key === 'first' && ! $sent && ! self::stalled($exception);
        });

        $race['sent'] = $sent;
        if ($sent && $secondCompleter !== null) {
            $legs[] = ['leg' => 'hedge', 'model' => $second->model(), 'tier' => $secondCompleter->serviceTier()];
        }
        if ($result['key'] === null) {
            throw $result['errors']['first'] ?? $result['errors']['second'];
        }
        $race['won'] = $result['key'];

        return [$result['value'], $result['key'] === 'second' ? $secondCompleter : $prompt->getCompleter()];
    }

    /**
     * A call's waits, one per attempt: its own (`studio.chat.timeouts`), or
     * one hedged attempt's (`studio.chat.hedge`) where it is hedged.
     *
     * @return list<int>
     */
    private static function waits(string $name): array
    {
        $hedge = self::hedge($name);

        return $hedge !== null ? [$hedge['within']] : self::plainWaits($name);
    }

    /** @return list<int> */
    private static function plainWaits(string $name): array
    {
        $waits = (array) config("studio.chat.timeouts.{$name}", []);
        // The once-more's wait, as set (`studio:ai-calls`).
        if ($name === 'understand_retry' && ($within = StudioAiCalls::retry()['within']) !== null) {
            $waits = [$within];
        }

        return array_values(array_filter(array_map('intval', $waits), static fn (int $seconds) => $seconds > 0));
    }

    /**
     * One of the few hedge slots, held for a hedged call's time (and freed
     * after it, or by itself a little later should the worker die); null
     * when every one is taken, or there is no store to keep them in.
     */
    private static function hedgeSlot(int $seconds): ?Lock
    {
        $slots = max(0, (int) config('studio.chat.hedge_slots', 3));
        try {
            for ($slot = 1; $slot <= $slots; $slot++) {
                $lock = Cache::lock("studio:chat-hedge:{$slot}", $seconds + 5);
                if ($lock->get()) {
                    return $lock;
                }
            }
        } catch (Throwable $exception) {
            Log::warning('Studio hedge slot unavailable', ['error' => $exception::class]);
        }

        return null;
    }

    /**
     * When a call is asked again, and by when both must be over; null where
     * it is not hedged: switched off, not set for it, or where two requests
     * cannot be in flight at once (inside a destructor, or a task already
     * running alongside others).
     *
     * @return array{after: float, within: int}|null
     */
    private static function hedge(string $name): ?array
    {
        $hedge = config("studio.chat.hedge.{$name}");
        if (! config('studio.chat.hedge_enabled', false) || ! is_array($hedge) || self::hedgingSwitchedOff()) {
            return null;
        }
        // Tuned without a deploy (`studio:ai-calls`); what is not set is the config's.
        $set = in_array($name, StudioAiCalls::CALLS, true) ? StudioAiCalls::call($name) : [];
        $after = (float) ($set['after'] ?? $hedge['after'] ?? 0);
        $within = (int) ($set['within'] ?? $hedge['within'] ?? 0);
        if ($name === 'understand') {
            // Never past an understanding's whole bound, its once-more included.
            $within = min($within, StudioAiCalls::budget());
        }
        if ($after <= 0 || $within < $after + self::LEAST_WAIT || ! ConcurrentRequests::available()) {
            return null;
        }

        return ['after' => $after, 'within' => $within, 'model' => $set['hedge_model'] ?? null, 'tier' => $set['hedge_tier'] ?? null];
    }

    /**
     * The tier a call's own first request asks for, as set (`studio:ai-calls`);
     * null, as before, for Standard.
     */
    private static function legTier(string $name): ?string
    {
        return match (true) {
            $name === 'understand_retry' => StudioAiCalls::retry()['tier'],
            in_array($name, StudioAiCalls::CALLS, true) => StudioAiCalls::call($name)['tier'],
            default => null,
        };
    }

    /** Whether hedging was switched off without a deploy (`studio:hedge --off`); a setting that cannot be read is no switch. */
    public static function hedgingSwitchedOff(): bool
    {
        try {
            return (Setting::get(SettingsKey::STUDIO_HEDGE)['off'] ?? false) === true;
        } catch (Throwable) {
            return false;
        }
    }

    /** Switches hedging off (or back to what the config says), saying who and when. */
    public static function switchHedging(bool $off, ?string $by = null): void
    {
        Setting::set(SettingsKey::STUDIO_HEDGE, ['off' => $off, 'by' => $by, 'at' => now()->toIso8601String()]);
    }

    /** Whether a stalled understanding is asked once more ({@see afterStall()}): `retry.on` of {@see StudioAiCalls}; absent, no. */
    public static function stallRetryOn(): bool
    {
        return StudioAiCalls::retryOn();
    }

    /** Switches asking a stalled understanding once more on or off (`retry.on`), saying who and when. */
    public static function switchStallRetry(bool $on, ?string $by = null): void
    {
        StudioAiCalls::set(['retry.on' => $on], $by);
    }

    /** The least wait worth asking the model for, in seconds. */
    private const LEAST_WAIT = 5;

    /** Seconds now, from the app's clock (which tests can move). */
    private static function clock(): float
    {
        return now()->getTimestampMs() / 1000;
    }

    /** A call the connection stalled on: no answer in time, or none at all. */
    public static function stalled(Throwable $exception): bool
    {
        return self::timedOut($exception) || $exception instanceof \OpenAI\Exceptions\TransporterException;
    }

    /** OpenAI's id for a request that got an answer, when it did ("x-request-id"). */
    public static function requestId(Throwable $exception): ?string
    {
        for ($cause = $exception; $cause !== null; $cause = $cause->getPrevious()) {
            $response = method_exists($cause, 'getResponse') ? $cause->getResponse() : ($cause->response ?? null);
            if ($response instanceof \Psr\Http\Message\ResponseInterface && $response->getHeaderLine('x-request-id') !== '') {
                return $response->getHeaderLine('x-request-id');
            }
        }

        return null;
    }

    /** Whether a call failed because its answer did not come in time. */
    private static function timedOut(Throwable $exception): bool
    {
        for ($cause = $exception; $cause !== null; $cause = $cause->getPrevious()) {
            if ($cause instanceof \GuzzleHttp\Exception\ConnectException
                && ($cause->getHandlerContext()['errno'] ?? null) === (defined('CURLE_OPERATION_TIMEDOUT') ? CURLE_OPERATION_TIMEDOUT : 28)) {
                return true;
            }
            if (preg_match('/timed out|timeout/i', $cause->getMessage()) === 1) {
                return true;
            }
        }

        return false;
    }

    /** Words of a question that are not what it asks about. */
    private const QUESTION_WORDS = ['אילו', 'איזה', 'איזו', 'באילו', 'באיזה', 'באיזו', 'כמה', 'מה', 'מי', 'איפה', 'היכן', 'האם',
        'טפסים', 'טופס', 'הטפסים', 'הטופס', 'בטפסים', 'בטופס', 'בספרייה', 'יש', 'עדיין', 'עוד', 'כתוב', 'כתובה', 'כתובים',
        'מופיע', 'מופיעה', 'מופיעים', 'מזכיר', 'מזכירה', 'מזכירים', 'כולל', 'כוללת', 'כוללים', 'מכיל', 'מכילה', 'מכילים',
        'מבקש', 'מבקשת', 'מבקשים', 'דורש', 'דורשת', 'דורשים', 'צריך', 'צריכה', 'צריכים', 'נמצא', 'נמצאת', 'נמצאים',
        'את', 'של', 'על', 'עם', 'גם', 'בהם', 'בה', 'בו', 'להם', 'הם', 'זה', 'זו', 'אלה', 'לי', 'לנו', 'תראה', 'הראו', 'ספרו',
        'ניסוח', 'ניסוחים', 'בניסוחים', 'נוסח', 'בנוסח', 'איך', 'רשום', 'מנוסח'];

    /** A question about how something is worded. */
    private const ASKS_WORDINGS = '/ניסוח|נוסח|איך\s+(?:כתוב|מופיע|רשום|מנוסח)/u';

    /**
     * What a question's words ask forms to mention ("with") and not to
     * ("without"), the question words taken out: "X ולא Y", "X בלי Y", "X ללא
     * Y", "X אבל לא Y", or only "לא Y". A "לא" inside the words ("אישור
     * רפואי לא יותר מחודש") is theirs.
     */
    private const NEGATION = '/^(?:(?<with>.+?)\s+(?:ולא|אבל\s+לא|אך\s+לא|בלי|ללא)|לא|בלי|ללא)\s+(?<without>\S.*)$/u';

    /** A word that turns a question's words into "does not mention". */
    private const NEGATION_WORD = '/(?:^|\s)(?:ולא|לא|בלי|ללא)(?:\s|$)/u';

    /** A wording a request quotes. */
    private const QUOTED = '/["״“„\'׳]([^"״”“\'׳]{2,80})["״”“\'׳]/u';

    /** The first words of a request to change forms. */
    private const CHANGE_WORDS = ['החליפו', 'תחליפו', 'תחליף', 'שנו', 'תשנו', 'תשנה', 'הסירו', 'תסירו', 'תסיר', 'מחקו', 'תמחקו', 'תמחק',
        'הוסיפו', 'תוסיפו', 'תוסיף', 'עדכנו', 'תעדכנו', 'תעדכן', 'אחדו', 'תאחדו', 'תאחד'];

    /** A request about an online form, not about a printed form's fields. */
    private const ONLINE_FORM = '/מקוו[ןנ]|דיגיטלי|אונליין|אינטרנטי|online|web\s*form/iu';

    /** Words that name a language, or languages: Hebrew, Arabic and English. */
    private const NAMES_LANGUAGE = '/(?<![\p{L}\p{N}])(?:[ובלמהכש]{0,3}(?:עברית|ערבית|ערבי|ערביים|ערביות|אנגלית|רוסית|אמהרית|שפה|שפות|שפת|דוברי|דו[-־‑\s]?לשוני\p{Hebrew}*)'
        . '|hebrew|arabic|english|language|languages|bilingual|[وفب]?(?:ال)?(?:عربي|عربية|عبري|عبرية|لغة|اللغة|لغتين))(?![\p{L}\p{N}])/iu';

    /** A form named by its number in a request: "טופס 972", "בל/972", "בל 972". */
    private const FORM_NUMBER = '/(?:טופס|בל)\s*\/?\s*(\d{1,6}[א-ת]?)(?![\d])/u';

    /**
     * "אפשר להפוך את טופס 972 לטופס מקוון?": yes. Formy builds online forms
     * from documents ("ייבוא מסמכים"); here each form named, or the ones
     * selected, gets a button that imports it as a draft
     * (`POST /documents/{id}/import-form`). The kind stays "unsupported", so a
     * client that does not know the button still shows the answer.
     *
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function onlineForm(Workspace $workspace, array $understood, string $request, ?array $selection): array
    {
        $named = $understood['forms'] ?? [];
        if ($named === [] && preg_match_all(self::FORM_NUMBER, $request, $found) > 0) {
            $named = array_values(array_unique($found[1]));
        }

        $documents = [];
        if ($named !== []) {
            $documents = $this->forms->resolve($workspace, array_slice($named, 0, 2), null)['documents'];
        } elseif ($selection !== null && count($selection['document_ids']) <= self::MAX_IMPORT) {
            $documents = StudioDocument::forWorkspace($workspace)->whereIn('id', $selection['document_ids'])
                ->whereNotNull('current_version_id')->orderBy('title')->get(['id', 'title', 'form_code'])->all();
        }

        if ($documents === []) {
            $message = self::he('online_form_how', ['count' => self::MAX_IMPORT]);

            return ['unsupported', $message, ['reason' => 'create_form', 'message_he' => $message, 'parts' => [], 'alternatives' => [], 'limit' => self::MAX_IMPORT]];
        }

        $name = static fn (StudioDocument $document) => ($document->form_code ?? '') !== ''
            ? trans('studio.chat.form_label', ['code' => $document->form_code], 'he')
            : StudioHebrew::quote((string) $document->title);
        $alternatives = $named !== []
            ? array_map(static fn (StudioDocument $document) => [
                'kind' => 'import_form',
                'label_he' => self::he('online_form_import', ['form' => $name($document)]),
                'message' => null,
                'document_ids' => [(string) $document->id],
            ], $documents)
            : [[
                'kind' => 'import_form',
                'label_he' => trans_choice('studio.chat.online_form_import_selected', count($documents), ['count' => count($documents)], 'he'),
                'message' => null,
                'document_ids' => array_map(static fn (StudioDocument $document) => (string) $document->id, $documents),
            ]];
        $message = $named !== []
            ? trans_choice('studio.chat.online_form', count($documents), ['forms' => implode(self::he('and_join'), array_map($name, $documents))], 'he')
            : trans_choice('studio.chat.online_form_selected', count($documents), ['count' => count($documents)], 'he');

        return ['unsupported', $message, ['reason' => 'create_form', 'message_he' => $message, 'parts' => [], 'alternatives' => $alternatives,
            // The forms the answer names, as code read them.
            'count' => count($documents),
            'documents' => array_map(static fn (StudioDocument $document) => ['id' => (string) $document->id, 'form_code' => $document->form_code, 'title' => $document->title], $documents),
        ]];
    }

    /** The most selected forms one answer offers to import: the bulk import's batch. */
    private const MAX_IMPORT = 20;

    /** A request that the forms address women too ("שהטפסים יפנו גם לנשים"). */
    private const GENDER_REQUEST = '/(?:(?:יפנו|יפנה|תפנה|לפנות|פונים|פונה|פנייה|יתאימו|ינוסחו|לנסח|מנוסחים)\s+(?:\S+\s+){0,2}?(?:גם\s+)?(?:ל|אל\s+)?נשים'
        . '|לשון\s+נקבה|שני\s+המינים|שוויון\s+מגדרי|(?:ניסוח|לשון|פנייה)\s+(?:שוויוני|שוויונית|מכליל|מכלילה|ניטרלי|ניטרלית|מגדרי|מגדרית))/u';

    /** The words every note on the masculine wording holds, and the marker of one. */
    private const GENDER_NOTE = '/בלשון\s+זכר/u';

    private const GENDER_MARKER = 'בלשון זכר';

    /**
     * "תעשה שכל הטפסים יפנו גם לנשים": what can be done for all of them at
     * once is the note that a form is worded in the masculine and meant for
     * women and men alike, added where there is none yet; any other wording
     * is the person's to name. Counted by code, with the forms each way.
     *
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function genderNote(Workspace $workspace, StudioChatMessage $turn, ?array $selection): array
    {
        $texts = $this->scopeTexts($workspace, $selection['document_ids'] ?? null);
        $this->step($turn, 'search', 'active', self::he('step_search_active', ['where' => self::inForms(count($texts))]));
        $regex = $this->analyzer->termRegex(self::GENDER_MARKER);
        $has = array_map('strval', array_keys(array_filter($texts, static fn (string $text) => preg_match($regex, $text) === 1)));
        $missing = array_values(array_diff(array_map('strval', array_keys($texts)), $has));
        $this->step($turn, 'search', 'done', self::he('step_search_done', ['where' => self::inForms(count($texts)), 'found' => self::found(count($missing))]), count($missing), $missing);

        $options = [];
        if ($missing !== []) {
            $options[] = [
                'label_he' => trans_choice('studio.chat.gender_add', count($missing), ['count' => count($missing)], 'he'),
                'patch' => ['message' => self::he('gender_add_message', ['note' => self::he('gender_note_text')])],
                'count' => count($missing),
                'document_ids' => $missing,
            ];
        }
        if ($has !== []) {
            $options[] = [
                'label_he' => trans_choice('studio.chat.gender_has', count($has), ['count' => count($has)], 'he'),
                'patch' => ['message' => self::he('gender_has_message')],
                'count' => count($has),
                'document_ids' => $has,
            ];
        }

        $question = trans_choice('studio.chat.gender_note', count($missing), ['count' => count($missing), 'total' => count($texts)], 'he');

        return ['clarify', $question, ['question_he' => $question, 'options' => $options, 'total' => count($texts)]];
    }

    /**
     * A request to fill a form in for someone: an imperative "fill" ("תמלא",
     * "מלאו", "אפשר למלא לי") with the form as its object. Not "מה צריך למלא
     * בטופס 972?", a question about the form, nor "אילו טפסים צריך למלא…".
     */
    private const FILL_REQUEST = '/^\s*(?:(?:היי|הי|שלום|בבקשה|אפשר|תוכל|תוכלי|תוכלו|האם\s+אפשר|האם\s+תוכל)[,!.]?\s+)*'
        . '(?:ת?מלא(?:י|ו)?|למלא\s+(?:לי|לנו|עבורי|בשבילי|עבורו|עבורה))\s+(?:(?:לי|לנו|עבורי|בשבילי)\s+)?(?:את\s+)?(?:ה?טופס|ה?טפסים)(?:\s|$|[?.!,])/u';

    /**
     * Filling a form in with a person's details is not what the studio does:
     * it edits the forms themselves. Said by code, with the Word file to fill
     * in by hand and, for a form named, what it asks to fill in.
     *
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function fillUnsupported(string $request): array
    {
        $message = self::he('fill_unsupported');
        $alternatives = [['kind' => 'download_docx', 'label_he' => self::he('fill_download'), 'message' => null]];
        if (config('studio.chat.document_answers', true) && preg_match(self::FORM_NUMBER, $request, $form) === 1) {
            $question = self::he('fill_what', ['code' => $form[1]]);
            $alternatives[] = ['kind' => 'message', 'label_he' => $question, 'message' => $question];
        }

        return ['unsupported', $message, ['reason' => 'other', 'message_he' => $message, 'parts' => [], 'alternatives' => $alternatives]];
    }

    /** A message that only asks what the studio can do. */
    private const CAPABILITIES = '/^\s*(?:(?:היי|הי|שלום)[,!.]?\s+)?(?:'
        . 'מה\s+(?:(?:אתה|את|אתם|אתן)\s+)?(?:יודע|יודעת|יודעים|יודעות|יכול|יכולה|יכולים|יכולות)\s+לעשות(?:\s+(?:כאן|פה|בשבילי|בשבילנו))?'
        . '|מה\s+(?:אפשר|ניתן)\s+לעשות(?:\s+(?:כאן|פה|איתך|איתכם|בסטודיו))?'
        . '|(?:במה|איך)\s+(?:(?:אתה|את|אתם)\s+)?(?:יכול|יכולה|יכולים)\s+(?:לעזור|לסייע)(?:\s+(?:לי|לנו))?'
        . '|עזרה|what\s+can\s+you\s+do|help'
        . ')\s*[?!.]*\s*$/iu';

    /**
     * What the studio does, said by code at once, with the requests to try
     * the request bar offers: the workspace's own, else the generic set any
     * form library can ask ({@see StudioProfile::examples()}).
     *
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function capabilities(Workspace $workspace): array
    {
        $documents = (bool) config('studio.chat.document_answers', true);

        return $this->built('clarify', self::he($documents ? 'capabilities' : 'capabilities_no_documents'), array_map(static fn (string $example) => [
            'label_he' => $example,
            'patch' => ['message' => $example],
            'count' => null,
            'document_ids' => [],
        ], $this->profile->examples($workspace)['examples']));
    }

    /**
     * A question that asks what forms mention and what they do not ("אילו
     * טפסים מזכירים פקס ולא וואטסאפ?") is answered for both. Understood as
     * half of it (the post-D2 board: DEMO-CHK twice in seven only "ולא
     * וואטסאפ", 530 forms instead of 168), the query is repaired to mention
     * what was asked and not what was asked not to. The model's own terms
     * stay where they name the request's words, a term of the "not" half
     * asked as mentioned becomes "not", and a missing half is searched as a
     * question's own words are. A question that asks nothing to be mentioned
     * ("אילו טפסים לא מזכירים וואטסאפ?") stays as understood.
     *
     * @param  array<string, mixed>  $understood
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @return array<string, mixed>
     */
    private function repairNegation(Workspace $workspace, StudioChatMessage $turn, array $understood, string $request, ?array $selection, array &$trace): array
    {
        $query = $understood['query'] ?? null;
        $negation = ($understood['intent'] ?? null) === 'question' && is_array($query) && ($query['variants_of'] ?? null) === null
            ? self::negation($request)
            : null;
        if ($negation === null || $negation['with'] === '') {
            return $understood;
        }
        // Only the words that tell the halves apart ("מספר טלפון ולא מספר פקס").
        [$withWords, $withoutWords] = [self::contentWords($negation['with']), self::contentWords($negation['without'])];
        [$with, $without] = [array_values(array_diff($withWords, $withoutWords)), array_values(array_diff($withoutWords, $withWords))];
        if ($with === [] || $without === []) {
            return $understood;
        }

        // A wording the model kept whole, the word in it ("בלי ספח"), is its own.
        $terms = array_map(static fn (array $condition) => $condition['not'] ?? $condition, [...$query['all'], ...$query['any']]);
        if (collect($terms)->contains(static fn (array $term) => preg_match(self::NEGATION_WORD, $term['phrase']) === 1)) {
            return $understood;
        }

        // Each term by the half whose words it says: as written first, then
        // inside a longer word ("בפקס" for "פקס"). In "ביטוח לאומי ולא הביטוח
        // הלאומי" «ביטוח לאומי» is the first half, not both. A term that says
        // both alike stays as it is.
        $half = static function (array $term) use ($with, $without): ?string {
            $order = self::wordsSaid($term['phrase'], $with) <=> self::wordsSaid($term['phrase'], $without);

            return $order === 0 ? null : ($order > 0 ? 'with' : 'without');
        };
        $mentioned = [];
        $notMentioned = [];
        $other = [];
        foreach ($query['all'] as $condition) {
            $term = $condition['not'] ?? $condition;
            match ($half($term)) {
                'without' => $notMentioned[] = $term,
                'with' => $mentioned[] = $term,
                default => $other[] = $condition,
            };
        }
        $any = [];
        foreach ($query['any'] as $term) {
            if ($half($term) === 'without') {
                $notMentioned[] = $term;
            } else {
                $any[] = $term;
            }
        }
        // A missing half, searched as the question's own words; never one the
        // query already says, in whatever morphology.
        $says = static fn (array $term) => collect([...$mentioned, ...$notMentioned, ...$any, ...array_map(static fn (array $condition) => $condition['not'] ?? $condition, $other)])
            ->contains(static fn (array $said) => mb_strtolower($said['phrase']) === mb_strtolower($term['phrase']));
        if ($mentioned === [] && ! collect($any)->contains(static fn (array $term) => $half($term) === 'with')
            && ! $says($own = $this->ownWords($workspace, $negation['with'], $negation['without'], $selection))) {
            $mentioned[] = $own;
        }
        if ($notMentioned === [] && ! $says($own = $this->ownWords($workspace, $negation['without'], $negation['with'], $selection, excluded: true))) {
            $notMentioned[] = $own;
        }

        $repaired = StudioDsl::normalize([
            'all' => [...$mentioned, ...$other, ...array_map(static fn (array $term) => ['not' => $term], $notMentioned)],
            'any' => $any,
        ] + $query);
        if (StudioQuery::signature(StudioDsl::toQuery($repaired)) === StudioQuery::signature(StudioDsl::toQuery($query))) {
            return $understood;
        }

        $said = static fn (array $dsl) => [
            ...array_map(static fn (array $condition) => isset($condition['not']) ? 'not ' . $condition['not']['phrase'] : $condition['phrase'], $dsl['all']),
            ...array_map(static fn (array $term) => 'any ' . $term['phrase'], $dsl['any']),
        ];
        Log::info('Studio understand repaired: negation', [
            'turn_id' => (string) $turn->id,
            'workspace_id' => $workspace->id,
            'understood' => $said($query),
            'repaired' => $said($repaired),
        ]);
        $trace['repaired'] = ['negation' => $query];

        return ['query' => $repaired] + $understood;
    }

    /**
     * Only the person narrows what a request covers: a folder or a form number
     * the understanding limited it to stays only when this request names it,
     * or it is the folder the request bar's scope was set to. Never one the
     * conversation said before, nor one nobody said: "אילו טפסים עדיין כתוב
     * בהם "המוסד לביטוח לאומי"?" was understood once (Friday's board) as in
     * the folder «סיעוד», 0 forms instead of 532. A question that narrows the
     * message before it ("ובלי וואטסאפ ובלי דואר רשום?" after "אילו טפסים
     * בתיקיית אבטלה מזכירים פקס?") asks it again, narrowed: what that message
     * named stays with it (L5, October 24: the folder dropped, 168 forms of
     * the library instead of those in «אבטלה») - its words back to, and with,
     * the message it follows up ({@see followedUp()}); never while the request
     * bar scopes the request, nor when it names the whole library. A folder is named by
     * a word of its name (its last part), with or without its prefixes
     * ("בתיקיית אבטלה", "טפסי הנכות"); a form by its number. The others are
     * dropped from a question's query and a change's scope, each logged
     * ("Studio understand repaired: folder", "… form code") and kept in the
     * turn's trace; a change's scope left with nothing to narrow is the
     * library. Forms the person selected stay the selection either way.
     *
     * @param  array<string, mixed>  $understood
     * @param  array<string, mixed>|null  $scopeFilter  the request bar's filter, when the scope was one
     * @param  array<string, mixed>|null  $read  the understanding as the model gave it, before any repair: the numbers it searched
     * @param  list<string>  $before  what was asked before it in this conversation, oldest first; none while the request bar scopes it
     * @return array<string, mixed>
     */
    private function repairScope(Workspace $workspace, StudioChatMessage $turn, array $understood, string $request, ?array $scopeFilter, array &$trace, ?array $read = null, array $before = []): array
    {
        $chain = ($understood['intent'] ?? null) === 'question' ? self::followedUp($request, $before) : [];
        // One that names its own folder or form asks there, never where the message before it did
        // ("מה עם הטפסים בתיקיית X?"), unless it adds it to them ("וגם בתיקיית X?").
        if ($chain !== [] && preg_match(self::ADDS, StudioRequestText::normalize($request)) !== 1 && self::namesOwnScope($understood, $request)) {
            $chain = [];
        }
        $heard = StudioTextAnalyzer::canonical(implode("\n", [...$chain, $request]));
        $scopeFolder = StudioUploader::normalizeFolder(is_string($scopeFilter['folder'] ?? null) ? $scopeFilter['folder'] : null);
        $dropped = ['folders' => [], 'form_codes' => [], 'languages' => []];
        // The numbers the reading searched for, as the model gave it: its queries' terms ("does not
        // mention" ones too) and what a change finds and writes.
        $asRead = [];
        foreach ([$read ?? [], $understood] as $reading) {
            foreach ([$reading['query'] ?? null, $reading['scope']['query'] ?? null] as $dsl) {
                foreach (is_array($dsl) ? [...(array) ($dsl['all'] ?? []), ...(array) ($dsl['any'] ?? [])] : [] as $condition) {
                    $asRead[] = is_array($condition) ? (string) (($condition['not'] ?? $condition)['phrase'] ?? '') : '';
                }
            }
            foreach ((array) ($reading['ops'] ?? []) as $op) {
                array_push($asRead, ...array_map('strval', array_filter((array) ($op['find'] ?? []), 'is_string')));
                $asRead[] = is_string($op['new_text'] ?? null) ? $op['new_text'] : '';
            }
        }
        $numbers = $this->numberSpans($heard, array_values(array_unique($asRead)));
        // A language stays only when these words name one ("בערבית", "רק בעברית", "Arabic"), or the
        // request bar's scope was set to it: never one nobody said (SAME15, October 23: "(בעברית)",
        // 397 forms instead of 532).
        $languageNamed = preg_match(self::NAMES_LANGUAGE, $heard) === 1;
        $scopeLanguage = is_string($scopeFilter['language'] ?? null) ? $scopeFilter['language'] : null;
        $named = function (array $dsl) use ($heard, $scopeFolder, $numbers, $languageNamed, $scopeLanguage, &$dropped): array {
            $folders = array_values(array_filter($dsl['filters']['folders'], static fn (string $folder) => self::folderNamed($folder, $heard)
                || ($scopeFolder !== null && ($folder === $scopeFolder || str_starts_with($folder, $scopeFolder . '/')))));
            $listed = $dsl['filters']['form_codes'] ?? [];
            $codes = array_values(array_filter($listed, static fn (string $code) => self::formCodeNamed($code, $heard, $numbers, $listed)));
            array_push($dropped['folders'], ...array_values(array_diff($dsl['filters']['folders'], $folders)));
            array_push($dropped['form_codes'], ...array_values(array_diff($dsl['filters']['form_codes'] ?? [], $codes)));
            $dsl['filters']['folders'] = $folders;
            $dsl['filters']['form_codes'] = $codes;
            if (! $languageNamed) {
                $language = $dsl['filters']['language'] ?? null;
                if (is_string($language) && $language !== $scopeLanguage) {
                    $dropped['languages'][] = $language;
                    $dsl['filters']['language'] = null;
                }
                if (($dsl['languages'] ?? []) !== []) {
                    array_push($dropped['languages'], ...array_map('strval', (array) $dsl['languages']));
                    unset($dsl['languages']);
                }
            }

            return $dsl;
        };

        $out = $understood;
        if (($understood['intent'] ?? null) === 'question' && is_array($understood['query'] ?? null)) {
            $out['query'] = $named($understood['query']);
        } elseif (($understood['intent'] ?? null) === 'change' && ($understood['scope']['target'] ?? null) === 'query' && is_array($understood['scope']['query'] ?? null)) {
            $query = $named($understood['scope']['query']);
            $empty = $query['all'] === [] && $query['any'] === [] && $query['variants_of'] === null && ! isset($query['sort']) && ! isset($query['group_by'])
                && $query['filters'] == StudioDsl::normalize([])['filters'];
            $out['scope'] = $empty ? ['target' => 'library', 'query' => null] : ['target' => 'query', 'query' => $query];
        }
        if ($dropped === ['folders' => [], 'form_codes' => [], 'languages' => []]) {
            return $understood;
        }

        foreach (['folders' => 'folder', 'form_codes' => 'form code', 'languages' => 'language'] as $key => $label) {
            if ($dropped[$key] === []) {
                continue;
            }
            Log::info("Studio understand repaired: {$label}", [
                'turn_id' => (string) $turn->id,
                'workspace_id' => $workspace->id,
                'intent' => $understood['intent'],
                'dropped' => array_values(array_unique($dropped[$key])),
            ]);
            $trace['repaired'][$key] = array_values(array_unique($dropped[$key]));
        }

        return $out;
    }

    /**
     * What a question that narrows the message before it said before it:
     * each earlier message back from the last, while the one after it
     * narrows ({@see NARROWS}: "ובלי…", "ורק…", "בלי…", "מהם…"), down to the
     * message it follows up, which is the last taken. None when the request
     * does not narrow - a question asked anew is asked alone - or names the
     * whole library ("בכל הספרייה", "בכלל").
     *
     * @param  list<string>  $before  oldest first
     * @return list<string>  oldest first
     */
    private static function followedUp(string $request, array $before): array
    {
        if (self::namesWholeLibrary(StudioRequestText::normalize($request))) {
            return [];
        }
        $chain = [];
        $after = $request;
        for ($at = count($before) - 1; $at >= 0 && preg_match(self::NARROWS, StudioRequestText::normalize($after)) === 1; $at--) {
            array_unshift($chain, $before[$at]);
            $after = $before[$at];
        }

        return $chain;
    }

    /**
     * A request that narrows the message before it, so what that one named
     * carries over ({@see followedUp()}): "ובלי…", "וללא…", "וגם…", "ורק…",
     * "ומה…", "ולא…", "ומהם…", "ובתיקיית…", "ובערבית…", "בלי…", "רק…",
     * "גם…", "מהם…", "(ו)כמה מהם…", "(ו)אילו מתוכם…", "מה עם…", "only…",
     * "and without…". Stricter than a follow-up as the understanding is kept
     * by ({@see FOLLOW_UP}): never a word that only opens with ו ("ועדות…",
     * "ויתור…", "וכמה טפסים…"), "אז…", "מהם הטפסים ש…" (a question asked
     * anew), "בלי קשר", "רק שאלה", "רק תגיד(י)", "רק לוודא".
     */
    private const NARROWS = '/^\s*(?!ו?(?:בלי\s+קשר|רק\s+(?:שאלה|תגיד|תגידו|תגידי|לוודא|לשאול|רציתי))(?![\p{L}\p{N}]))(?:ו?(?:כמה|אילו|איזה|איזו|מה)\s+(?:מהם|מתוכם|מביניהם|מאלה)|ו?מה\s+עם|ו?(?:בלי|ללא|גם|רק|מלבד|חוץ|מתוכם|מביניהם)|ו?מהם(?!\s+ה\p{Hebrew})|ו(?:מה|לא|בתיקיית|בתיקייה|בתיקיה|בתיקיות|בעברית|בערבית|באנגלית))(?![\p{L}\p{N}])|^\s*(?:and\s+(?:without|only|also|not|in)|only|also|without)(?![\p{L}\p{N}])/iu';

    /**
     * A request that names the whole library: "בספרייה", "בכל הספרייה",
     * "כל הטפסים" (never "כל הטפסים האלה"), "בכלל", "בסך הכל".
     */
    private const WHOLE_LIBRARY = '/(?<![\p{L}\p{N}])(?:ב?כל\s+ה?ספרי?יה|ש?בספרי?יה|ב?כל\s+הטפסים(?!\s+(?:האלה|האלו|הללו)(?![\p{L}\p{N}])|\s+ש\p{Hebrew})|בכלל|בסך\s+הכל|בסה["״]כ)(?![\p{L}\p{N}])/u';

    /** A word that says "not": before "בכלל", or right after it, "בכלל" says "at all" ("ובלי פקס בכלל?", "בכלל לא"). */
    private const NOT_WORD = '/(?<![\p{L}\p{N}])ו?(?:בלי|ללא|לא|אין)(?![\p{L}\p{N}])/u';

    /**
     * Whether a request names the whole library ({@see WHOLE_LIBRARY}): never
     * "בכלל" beside a "not", nor "כל הטפסים" that a clause narrows ("כל
     * הטפסים שמצאת", "כל הטפסים האלה").
     */
    private static function namesWholeLibrary(string $request): bool
    {
        if (preg_match_all(self::WHOLE_LIBRARY, $request, $found, PREG_OFFSET_CAPTURE) < 1) {
            return false;
        }

        return collect($found[0])->contains(static fn (array $match) => $match[0] !== 'בכלל'
            || (preg_match(self::NOT_WORD, substr($request, 0, $match[1])) !== 1
                && preg_match('/^\s*(?:לא|אין)(?![\p{L}\p{N}])/u', substr($request, $match[1] + strlen($match[0]))) !== 1));
    }

    /** A request that adds to where the message before it asked: "וגם בתיקיית X?", "גם בטופס 972?". */
    private const ADDS = '/^\s*ו?גם(?![\p{L}\p{N}])/u';

    /**
     * A folder said as one: "בתיקיית", "תיקייה", "בתיקיות" - never the one
     * already asked about, "באותה תיקייה", "בתיקייה הזאת".
     */
    private const FOLDER_WORD = '/(?<![\p{L}\p{N}])(?<!אותה\s)(?<!אותן\s)ו?(?:ב|מ|ל)?(?:ה)?תיקי(?:י)?(?:ה|ת|ות)(?![\p{L}\p{N}])(?!\s+(?:הזאת|הזו|הזה|האלה|האלו|הללו)(?![\p{L}\p{N}]))/u';

    /**
     * Whether a request names a folder or a form of its own: a folder its
     * reading narrows to, by a word of its name ({@see folderNamed()}), or a
     * folder said as one ("בתיקיית…"); a form its reading asks for, by its
     * number.
     *
     * @param  array<string, mixed>  $understood
     */
    private static function namesOwnScope(array $understood, string $request): bool
    {
        $heard = StudioTextAnalyzer::canonical($request);
        $filters = (array) ($understood['query']['filters'] ?? []);

        return preg_match(self::FOLDER_WORD, $heard) === 1
            || collect((array) ($filters['folders'] ?? []))->contains(static fn ($folder) => is_string($folder) && self::folderNamed($folder, $heard))
            || collect((array) ($filters['form_codes'] ?? []))->contains(static fn ($code) => is_string($code) && preg_match('/(?<!\d)' . preg_quote($code, '/') . '(?!\d)/u', $heard) === 1);
    }

    /**
     * Whether a form's number stands in these words on its own: never as
     * digits of a longer number, joined to them by a dash ("03" of
     * "03-1234567", «03־1234567») - unless those digits are another of the
     * forms asked for («101/102», «106-108») - nor inside a number the
     * reading searched for, however it is punctuated («03 1234567»,
     * «(03) 1234567»).
     *
     * @param  list<array{0: int, 1: int}>  $numbers  where these words say the reading's numbers
     * @param  list<string>  $listed  the forms' numbers the reading asks for
     */
    private static function formCodeNamed(string $code, string $heard, array $numbers, array $listed = []): bool
    {
        $dash = '[\-.\/\x{05BE}\x{2010}-\x{2015}]';
        if (preg_match_all('/(?<!\d)' . preg_quote($code, '/') . '(?!\d)/u', $heard, $found, PREG_OFFSET_CAPTURE) < 1) {
            // A form between two the words join as a range ("106-108", "106 עד 108", read as 106, 107 and 108).
            return ctype_digit($code) && collect($listed)->contains(static fn (string $from) => ctype_digit($from) && (int) $from < (int) $code
                && collect($listed)->contains(static fn (string $to) => ctype_digit($to) && (int) $code < (int) $to
                    && preg_match('/(?<!\d)' . $from . '\s*(?:[\-\x{05BE}\x{2010}-\x{2015}]|עד)\s*' . $to . '(?!\d)/u', $heard) === 1));
        }
        // Digits joined to it by a dash are another form asked for, or part of a longer number.
        $another = static fn (?string $digits): bool => $digits === null
            || collect($listed)->contains(static fn (string $other) => $other !== $code && StudioQuery::formCode($digits) === $other);

        return collect($found[0])->contains(static function (array $match) use ($heard, $numbers, $dash, $another): bool {
            [$text, $at] = $match;
            $before = preg_match('/(\d+[א-ת]?)' . $dash . '$/u', substr($heard, 0, $at), $left) === 1 ? $left[1] : null;
            $after = preg_match('/^' . $dash . '(\d+[א-ת]?)/u', substr($heard, $at + strlen($text)), $right) === 1 ? $right[1] : null;

            return $another($before) && $another($after) && ! collect($numbers)->contains(
                static fn (array $span) => $span[0] <= $at && $at + strlen($text) <= $span[1],
            );
        });
    }

    /**
     * Where these words say any of these numbers, as its digits, however
     * they are punctuated. What is not a number is passed over.
     *
     * @param  list<string>  $phrases
     * @return list<array{0: int, 1: int}>
     */
    private function numberSpans(string $heard, array $phrases): array
    {
        $spans = [];
        foreach ($phrases as $phrase) {
            if (! StudioPlan::looksLikeNumber($phrase)) {
                continue;
            }
            if (preg_match_all($this->analyzer->phraseRegex($phrase, 'digits_flexible', true), $heard, $found, PREG_OFFSET_CAPTURE) > 0) {
                foreach ($found[0] as [$match, $offset]) {
                    $spans[] = [$offset, $offset + strlen($match)];
                }
            }
        }

        return $spans;
    }

    /** Whether a word of a folder's name (its last part) is in these words. */
    private static function folderNamed(string $folder, string $heard): bool
    {
        $leaf = StudioTextAnalyzer::canonical((string) preg_replace('/[()\[\]{}_\-]+/u', ' ', (string) last(explode('/', $folder))));
        foreach (self::contentWords($leaf) as $word) {
            if (mb_strlen($word) >= 3 && mb_stripos($heard, $word) !== false) {
                return true;
            }
        }

        return false;
    }

    /**
     * What a question asks forms to mention and not to mention, in its own
     * words with the question words taken out: "פקס ולא וואטסאפ", "פקס בלי
     * וואטסאפ", "פקס ללא וואטסאפ", "פקס אבל לא וואטסאפ"; "לא מזכירים
     * וואטסאפ" asks nothing to be mentioned (`with` is empty). Null when it
     * asks neither, or the word is inside a wording it quotes ("לא רלוונטי").
     *
     * @return array{with: string, without: string}|null
     */
    private static function negation(string $request): ?array
    {
        if (preg_match_all(self::QUOTED, $request, $quotes) > 0
            && collect($quotes[1])->contains(static fn (string $quote) => preg_match(self::NEGATION_WORD, $quote) === 1)) {
            return null;
        }
        $words = preg_split('/\s+/u', trim((string) preg_replace('/[?!.,;:״"\'׳“”„()]+/u', ' ', $request))) ?: [];
        $plain = trim(implode(' ', array_filter($words, static fn (string $word) => $word !== '' && ! in_array($word, self::QUESTION_WORDS, true))));

        return preg_match(self::NEGATION, $plain, $parts) === 1
            ? ['with' => trim($parts['with']), 'without' => trim($parts['without'])]
            : null;
    }

    /** @return list<string> a request's words that say what it is about */
    private static function contentWords(string $text): array
    {
        return array_values(array_unique(array_filter(
            preg_split('/\s+/u', StudioTextAnalyzer::canonical($text)) ?: [],
            static fn (string $word) => mb_strlen($word) >= 2 && ! in_array($word, self::QUESTION_WORDS, true),
        )));
    }

    /**
     * How many of these words a phrase says: as written, then only inside a
     * longer word or with a prefix ("בפקס" for "פקס", "הביטוח" for
     * "ביטוח"); compared in that order.
     *
     * @param  list<string>  $words
     * @return array{0: int, 1: int}
     */
    private static function wordsSaid(string $phrase, array $words): array
    {
        $exact = 0;
        $within = 0;
        foreach (self::contentWords($phrase) as $term) {
            if (in_array($term, $words, true)) {
                $exact++;
            } elseif (self::names($term, $words)) {
                $within++;
            }
        }

        return [$exact, $within];
    }

    /**
     * Whether a phrase names one of these words, with or without its
     * prefixes or a longer form of it: "בפקס" and "פקסימיליה" name "פקס".
     *
     * @param  list<string>  $words
     */
    private static function names(string $phrase, array $words): bool
    {
        foreach (self::contentWords($phrase) as $term) {
            foreach ($words as $word) {
                $shorter = mb_strlen($term) <= mb_strlen($word) ? $term : $word;
                if ($term === $word || (mb_strlen($shorter) >= 3 && (str_contains($term, $word) || str_contains($word, $term)))) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * A half of a question searched as its own words are when it was not
     * understood ({@see literalWords()}). A definite name is read with the
     * article dropping after ב/ל/כ, as the understanding reads one: "not
     * «הביטוח הלאומי»" leaves out "לביטוח הלאומי" too (Tomer's question,
     * October 16: 266 forms instead of 251 when it was added as written).
     *
     * @param  string  $other  the other half's words
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @param  bool  $excluded  the half forms must not mention: searched whole
     * @return array{phrase: string, morphology: string, digits_flexible: bool}
     */
    private function ownWords(Workspace $workspace, string $words, string $other, ?array $selection, bool $excluded = false): array
    {
        $phrase = $this->literalWords($workspace, $words, $selection, $other, $excluded);

        return [
            'phrase' => $phrase,
            'morphology' => $this->searchedAs($workspace, $phrase, $selection, other: $other),
            'digits_flexible' => StudioPlan::looksLikeNumber($phrase),
        ];
    }

    /** A wording of two words or more whose first opens with ה, as a noun with the article does. */
    private static function opensWithArticle(string $phrase): bool
    {
        $words = array_values(array_filter(explode(' ', StudioTextAnalyzer::canonical($phrase)), static fn (string $word) => $word !== ''));

        return count($words) > 1 && preg_match('/^ה\p{Hebrew}{2}/u', $words[0]) === 1;
    }

    /**
     * How a question's own words are searched when the model did not read
     * them. A name with its article is searched as the model searches one,
     * the article dropping after ב/ל/כ («למרכז לשירותי רווחה»): when the
     * person quoted it as one, when its noun and its last word both carry
     * the article ({@see definiteName()}), or when the forms print it so -
     * searched as a name, it is found in more of them («המרכז לשירותי
     * רווחה» unquoted: a stalled question counted fewer forms than the
     * model's answer, SAME15). A wording whose ה is its own is found in no
     * more that way («הודעה בכתב»), and keeps its prefixes: as a name,
     * «ההודעה בכתב» would be missed.
     *
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @param  string  $other  the other half's words, for half of a question
     */
    private function searchedAs(Workspace $workspace, string $phrase, ?array $selection, bool $quoted = false, string $other = ''): string
    {
        $words = StudioDsl::defaultMorphology($phrase);
        if (($quoted && self::opensWithArticle($phrase)) || self::definiteName($phrase, $other)) {
            return 'he_definite_np';
        }
        if ($words !== 'he_prefixes' || ! self::opensWithArticle($phrase)) {
            return $words;
        }

        $queries = [];
        try {
            foreach (['name' => 'he_definite_np', 'words' => $words] as $key => $morphology) {
                $queries[$key] = StudioDsl::toQuery(StudioDsl::normalize(['all' => [[
                    'phrase' => $phrase,
                    'morphology' => $morphology,
                    'digits_flexible' => StudioPlan::looksLikeNumber($phrase),
                    'not' => null,
                ]]]));
            }
        } catch (InvalidArgumentException) {
            return $words;
        }
        $found = $this->query->runMany($workspace->id, $queries, $selection['document_ids'] ?? null);

        return $found['name']['count'] > $found['words']['count'] ? 'he_definite_np' : $words;
    }

    /**
     * Whether a phrase is a definite name: its noun and its last word both
     * with the article ("הביטוח הלאומי"), or the other half's words with the
     * article added ("ביטוח לאומי ולא הביטוח הלאומי"). Not a word whose ה is
     * its own ("הצהרה"): read as a definite name, "ההצהרה" would be missed.
     */
    private static function definiteName(string $phrase, string $other): bool
    {
        $words = array_values(array_filter(explode(' ', StudioTextAnalyzer::canonical($phrase)), static fn (string $word) => $word !== ''));
        if ($words === [] || preg_match('/^ה\p{Hebrew}{2}/u', $words[0]) !== 1) {
            return false;
        }
        if (count($words) > 1 && preg_match('/^ה\p{Hebrew}{2}/u', (string) end($words)) === 1) {
            return true;
        }

        $bare = static fn (array $words) => array_map(static fn (string $word) => (string) preg_replace('/^ה(?=\p{Hebrew}{2})/u', '', $word), $words);
        $otherWords = $bare(self::contentWords($other));

        return array_diff($bare($words), $otherWords) === [] && array_diff($words, self::contentWords($other)) !== [];
    }

    /**
     * When understanding the request ran into its ceiling: a question is
     * searched for its own words, literally, and answered with real counts,
     * said as such; a change is asked again in a short sentence. Never an
     * error after a long wait.
     *
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function literal(Workspace $workspace, StudioChatMessage $turn, string $request, ?array $selection, array &$trace, bool $stalled = false, ?string $cause = null): array
    {
        $trace['fallback'] = 'literal';
        // Out of time (the model did not answer, twice) is said as that, never as a request not understood.
        $trace['fallback_cause'] = $cause ?? ($stalled ? 'stalled' : 'cut_off');
        $said = static fn (string $key, array $replace = []): string => self::he($stalled ? $key . '_stalled' : $key, $replace);
        [$asked, $words, $phrase, $quoted] = self::ownWordsOf($request);

        if (! self::searchesOwnWords($words, $phrase)) {
            if ($stalled) {
                return $this->retryAsWas('stalled_retry', $request, $trace);
            }
            $message = self::he('cut_off_rephrase');

            return ['clarify', $message, ['question_he' => $message, 'options' => []]];
        }

        // "באילו ניסוחים מופיע 'מספר זהות'?": the wordings of a known field,
        // compared as an understood question compares them (Q4 ran away).
        $family = preg_match(self::ASKS_WORDINGS, $asked) === 1 ? StudioWordings::family([$phrase]) : null;

        // "פקס ולא וואטסאפ", "בלי וואטסאפ", "לא מזכירים פקס": what the forms
        // mention and what they do not, each half searched as a question's own
        // words are (EX2 lost "ולא וואטסאפ" when both tries stalled).
        $negation = $family === null ? self::negation($asked) : null;
        if ($negation !== null) {
            $all = $negation['with'] === '' ? [] : [$this->ownWords($workspace, $negation['with'], $negation['without'], $selection)];
            $all[] = ['not' => $this->ownWords($workspace, $negation['without'], $negation['with'], $selection, excluded: true)];
            [$kind, $text, $answer] = $this->question($workspace, $turn, $this->literalUnderstood($workspace, ['all' => $all], $selection, $trace), $selection);
            $text = $said('literal_answer', ['answer' => $text]);

            return [$kind, $text, ['answer_he' => $text, 'literal' => true] + $answer];
        }

        $searched = $family === null && $quoted === [] ? $this->literalWords($workspace, $phrase, $selection) : $phrase;
        $query = match (true) {
            $family !== null => ['variants_of' => $family],
            // "בפקס", found in the words: every way forms say it, as an understood question asks for them.
            $quoted === [] && StudioWordings::byFax($searched) => ['any' => StudioWordings::byFaxTerms()],
            default => null,
        } ?? ['all' => [[
            'phrase' => $searched,
            // A name with its article («המרכז לשירותי רווחה») read as the model reads it, a definite
            // name, so the forms that print it after ל («למרכז לשירותי רווחה») are counted too: the
            // same answer whether the model answered or not, quoted or not.
            'morphology' => $this->searchedAs($workspace, $searched, $selection, quoted: $quoted !== []),
            'digits_flexible' => StudioPlan::looksLikeNumber($searched),
            'not' => null,
        ]]];
        [$kind, $text, $answer] = $this->question($workspace, $turn, $this->literalUnderstood($workspace, $query, $selection, $trace), $selection);
        $text = match (true) {
            $family !== null => $said('literal_wordings', ['phrase' => $phrase, 'answer' => $text]),
            $searched !== $phrase => $said('literal_part', ['phrase' => $searched, 'answer' => $text]),
            default => $said('literal_answer', ['answer' => $text]),
        };

        return [$kind, $text, ['answer_he' => $text, 'literal' => true] + $answer];
    }

    /**
     * Two wordings of one term are either, never both (DEMO-CHK on
     * gpt-6-sol, October 24: «פקס», and the «פקסימיליה» it added, read as
     * both required - "fax and not WhatsApp" found none of the 165 forms).
     * The wordings of one family ({@see StudioWordings::familyOf()}) that a
     * question asks forms to mention, of which the request itself says at
     * most one, are its alternatives: those in `all` - two or more, or one
     * beside an `any` of that family alone - become its `any`. Where the
     * question's `any` holds other alternatives already, which a second list
     * cannot join, the wording the request says (else the first) stays and
     * the others go. Wordings the request says itself («גם פקס וגם
     * פקסימיליה»), and what a question asks forms not to mention (neither),
     * stay as they are.
     *
     * @param  array<string, mixed>  $understood
     * @return array<string, mixed>
     */
    private static function withAlternatives(array $understood, string $asked, array &$trace): array
    {
        $dsl = $understood['query'] ?? null;
        if (($understood['intent'] ?? null) !== 'question' || ! is_array($dsl)) {
            return $understood;
        }
        $familyOf = static fn ($term) => is_array($term) && ! isset($term['not']) && is_string($term['phrase'] ?? null) ? StudioWordings::familyOf($term['phrase']) : null;
        $all = array_values((array) ($dsl['all'] ?? []));
        $any = array_values((array) ($dsl['any'] ?? []));
        $families = array_values(array_unique(array_filter(array_map($familyOf, $all))));

        $repaired = [];
        foreach ($families as $family) {
            $inAll = array_keys(array_filter($all, static fn ($term) => $familyOf($term) === $family));
            $inAny = array_keys(array_filter($any, static fn ($term) => $familyOf($term) === $family));
            $phrases = [...array_map(static fn (int $i) => $all[$i]['phrase'], $inAll), ...array_map(static fn (int $i) => $any[$i]['phrase'], $inAny)];
            $said = array_values(array_filter($phrases, static fn (string $phrase) => StudioWordings::says($asked, $phrase)));
            if (count($phrases) < 2 || count($said) > 1) {
                continue;
            }
            if (count($inAny) === count($any)) {
                $any = [...array_map(static fn (int $i) => $all[$i], $inAll), ...$any];
                $all = array_values(array_diff_key($all, array_flip($inAll)));
                $repaired[] = ['family' => $family, 'any' => array_column($any, 'phrase')];
            } elseif (count($inAll) > 1) {
                $kept = collect($inAll)->first(static fn (int $i) => in_array($all[$i]['phrase'], $said, true)) ?? $inAll[0];
                $dropped = array_values(array_diff($inAll, [$kept]));
                $repaired[] = ['family' => $family, 'kept' => $all[$kept]['phrase'], 'dropped' => array_map(static fn (int $i) => $all[$i]['phrase'], $dropped)];
                $all = array_values(array_diff_key($all, array_flip($dropped)));
            }
        }
        if ($repaired === []) {
            return $understood;
        }
        $trace['repaired']['alternatives'] = $repaired;
        $understood['query'] = ['all' => $all, 'any' => $any] + $dsl;

        return $understood;
    }

    /**
     * A question that asks for one of the ways forms say "by fax" asks for
     * all of them, each with its Arabic, in a fixed order: among other ways
     * of saying it, or as the one thing asked for (B-F01, October 23: "…לשלוח
     * בפקס?" answered 122 or 107 with which of them the model thought of). A
     * wording the person quoted is searched as written.
     *
     * @param  array<string, mixed>  $understood
     * @return array<string, mixed>
     */
    private static function withWholeFamilies(array $understood, string $asked): array
    {
        $dsl = $understood['query'] ?? null;
        if (($understood['intent'] ?? null) !== 'question' || ! is_array($dsl)) {
            return $understood;
        }
        $member = static fn ($term) => is_array($term) && ! isset($term['not']) && is_string($term['phrase'] ?? null)
            && StudioWordings::byFax($term['phrase']) && ! str_contains($asked, '"' . $term['phrase'] . '"');
        $family = StudioWordings::byFaxTerms();
        $phrases = array_column($family, 'phrase');

        if (collect($dsl['any'] ?? [])->contains($member)) {
            $others = array_values(array_filter((array) $dsl['any'], static fn ($term) => ! (is_array($term) && in_array($term['phrase'] ?? null, $phrases, true))));
            $dsl['any'] = [...$family, ...$others];
        } elseif (($dsl['any'] ?? []) === [] && collect($dsl['all'] ?? [])->filter($member)->count() === 1) {
            $dsl['all'] = array_values(array_filter((array) $dsl['all'], static fn ($term) => ! $member($term)));
            $dsl['any'] = $family;
        } else {
            return $understood;
        }
        $understood['query'] = $dsl;

        return $understood;
    }

    /**
     * A request's own words, as a question not understood searches them:
     * the request with its punctuation made one (a "?" caught inside the
     * quotes is not part of the wording), its words, and what is searched -
     * a wording it quotes, else its words without the question words.
     *
     * @return array{0: string, 1: list<string>, 2: string, 3: array<int, string>}
     */
    private static function ownWordsOf(string $request): array
    {
        $asked = StudioRequestText::normalize($request);
        $words = preg_split('/\s+/u', trim((string) preg_replace('/[?!.,;:״"\'׳“”„()]+/u', ' ', $asked))) ?: [];
        $phrase = preg_match('/["״“„\'׳]([^"״”“\'׳]{2,80})["״”“\'׳]/u', $asked, $quoted) === 1
            ? trim($quoted[1])
            : trim(implode(' ', array_filter($words, static fn (string $word) => $word !== '' && ! in_array($word, self::QUESTION_WORDS, true))));

        return [$asked, $words, $phrase, $quoted];
    }

    /**
     * Whether a request's own words can be searched: a question that names
     * something, of no more than a phrase - never a change.
     *
     * @param  list<string>  $words
     */
    private static function searchesOwnWords(array $words, string $phrase): bool
    {
        return array_intersect($words, self::CHANGE_WORDS) === [] && $phrase !== '' && mb_strlen($phrase) <= 80;
    }

    /**
     * A question searched as its own words, with what the workspace knows
     * of them in the library's other language - its profile's names, what
     * the library confirmed before - grounded as the model's are: answered
     * in Hebrew and in Arabic as the model's answer is (R4 #1a, #5).
     *
     * @param  array<string, mixed>  $dsl
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @return array<string, mixed>
     */
    private function literalUnderstood(Workspace $workspace, array $dsl, ?array $selection, array &$trace): array
    {
        return $this->groundEquivalents($workspace, ['intent' => 'question', 'query' => StudioDsl::normalize($dsl)], $selection, $trace);
    }

    /**
     * What a question's own words are searched as, when it was not
     * understood: a word of a known field as written ("בפקס" in "מציעים
     * לשלוח בפקס"), else the longest run of its words some form prints (the
     * later of two as long), never a whole phrase no form prints. One read
     * of the library for all of them. Half of a question ("X ולא Y") reads
     * a definite name as one ({@see definiteName()}), so "הביטוח הלאומי" is
     * found where forms print "לביטוח הלאומי".
     *
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @param  string|null  $other  the other half's words, for half of a question
     * @param  bool  $whole  the words as a whole, never fewer of them: what a question asks forms not to mention ("not «הביטוח הלאומי»" is not "not «הלאומי»")
     */
    private function literalWords(Workspace $workspace, string $phrase, ?array $selection, ?string $other = null, bool $whole = false): string
    {
        $words = array_values(array_slice(array_filter(explode(' ', $phrase), static fn (string $word) => $word !== ''), 0, 8));
        foreach ($words as $word) {
            $bare = (string) preg_replace('/^[ובלמהכש]{1,2}(?=\p{Hebrew}{3})/u', '', $word);
            if (StudioWordings::family([$word]) !== null || StudioWordings::family([$bare]) !== null) {
                return $word;
            }
        }
        if ($whole) {
            return trim(implode(' ', $words)) !== '' ? implode(' ', $words) : $phrase;
        }

        $runs = [];
        for ($length = count($words); $length >= 1; $length--) {
            for ($start = count($words) - $length; $start >= 0; $start--) {
                $run = implode(' ', array_slice($words, $start, $length));
                if (mb_strlen($run) >= 2) {
                    $runs['r' . count($runs)] = $run;
                }
            }
        }
        $queries = [];
        foreach ($runs as $key => $run) {
            try {
                $queries[$key] = StudioDsl::toQuery(StudioDsl::normalize(['all' => [[
                    'phrase' => $run,
                    'morphology' => $other !== null && self::definiteName($run, $other) ? 'he_definite_np' : StudioDsl::defaultMorphology($run),
                    'digits_flexible' => StudioPlan::looksLikeNumber($run),
                    'not' => null,
                ]]]));
            } catch (InvalidArgumentException) {
                continue;
            }
        }
        foreach ($this->query->runMany($workspace->id, $queries, $selection['document_ids'] ?? null) as $key => $found) {
            if ($found['count'] > 0) {
                return $runs[$key];
            }
        }

        return $phrase;
    }

    /**
     * Each call's token ceiling: room for its answer and the thinking before
     * it, and no more, so an answer that runs on is stopped in seconds.
     * Understanding a request writes about 150 tokens (530 at most in the
     * production eval); a ceiling far above that only lets a runaway cost
     * a minute and a half.
     */
    private static function ceilingFor(string $name): int
    {
        return (int) match ($name) {
            'understand', 'understand_retry' => config('studio.chat.understand_max_tokens', 1_500),
            'compile' => config('studio.chat.compile_max_tokens', 3_000),
            // A few short Arabic names.
            'arabic_lookup' => 2_000,
            default => config('studio.chat.max_tokens', 8_000),
        };
    }

    /**
     * The most a call may write in the time the turn has left, so the
     * completer's wait on it — sized from the ceiling, at least
     * `DEFAULT_REQUEST_TIMEOUT` — ends in time. Null when too little is left
     * to start one.
     */
    private function ceiling(int $wanted): ?int
    {
        $left = $this->deadline - microtime(true);
        if ($left < GptCompleter::DEFAULT_REQUEST_TIMEOUT) {
            return null;
        }

        $ceiling = $wanted;
        while ($ceiling > 1_000 && GptCompleter::answerTimeout($ceiling) > $left) {
            $ceiling -= 500;
        }

        return $ceiling;
    }

    /**
     * New text as it may be written into forms: the person's own words, or
     * — for a replacement — the text it replaces with only words they named
     * taken out of it. Null when it comes from anywhere else.
     *
     * @param  list<string>  $finds
     */
    private static function provenance(string $type, string $new, array $finds, string $request): ?string
    {
        return StudioProvenance::fromRequest($new, $request)
            ?? ($type === 'replace_text' ? StudioProvenance::trimmed($new, $finds, $request) : null);
    }

    /** The chat's own words are Hebrew, whatever the request's locale. */
    private static function he(string $key, array $replace = [], ?int $count = null): string
    {
        return StudioHebrew::trans('studio.chat.' . $key, $replace, $count);
    }

    /** Where a step looks: "ב-564 טפסים", "בטופס אחד". */
    private static function inForms(int $total): string
    {
        return trans_choice('studio.chat.in_forms', $total, ['count' => $total], 'he');
    }

    /** What a step found: "נמצאו 168", "נמצא אחד", "לא נמצאו". */
    private static function found(int $count): string
    {
        return trans_choice('studio.chat.found', $count, ['count' => $count], 'he');
    }

    /**
     * Text without the quotes around it. Not trim(): its character list is
     * bytes, and Hebrew letters share their lead byte with ״ and ׳.
     */
    private static function unquote(string $text): string
    {
        return (string) preg_replace('/^[\s"\'״׳“”„]+|[\s"\'״׳“”„]+$/u', '', $text);
    }

    /**
     * Model-written Hebrew may only carry numbers the request gives; a text
     * with any other number is dropped.
     */
    public static function grounded(?string $text, string $request): ?string
    {
        if ($text === null || $text === '') {
            return $text;
        }

        $digits = (string) preg_replace('/\D/u', '', $request);
        preg_match_all('/\d[\d\-.\/]*\d|\d/u', $text, $numbers);
        foreach ($numbers[0] as $number) {
            $plain = (string) preg_replace('/\D/u', '', $number);
            if (strlen($plain) >= 2 && ! str_contains($digits, $plain)) {
                return null;
            }
        }

        return StudioHebrew::straightQuotes($text);
    }

    /**
     * What call 1 sees of the library: names and counts, never text.
     *
     * @return array<string, mixed>
     */
    private function catalogue(Workspace $workspace): array
    {
        $folders = StudioDocument::forWorkspace($workspace)->whereNotNull('folder')->toBase()
            ->selectRaw('folder, COUNT(*) AS n')->groupBy('folder')->orderBy('folder')->limit(80)->get()
            ->map(static fn ($row) => ['name' => $row->folder, 'documents' => (int) $row->n])->all();
        $checks = $this->checks->list($workspace->id);
        $languages = StudioDocument::forWorkspace($workspace)->whereNotNull('current_version_id')->toBase()
            ->selectRaw('language, COUNT(*) AS n')->groupBy('language')->pluck('n', 'language')->all();

        return [
            'documents' => $this->libraryTotal($workspace),
            'folders' => $folders,
            'checks' => array_map(static fn (array $entry) => ['label_he' => $entry['check']->label_he, 'documents' => $entry['count']], $checks['checks']),
            // As stored: a bilingual Hebrew–Arabic form is "mixed"; filter "ar" finds those too.
            'languages' => array_map(static fn (string $language) => ['code' => $language, 'documents' => (int) ($languages[$language] ?? 0)], StudioDocument::LANGUAGES),
            'doc_types' => StudioDocument::FORMATS,
        ];
    }

    /**
     * With answers about forms turned off: the forms a question names, found
     * as a question finds them; the selection when it names none.
     *
     * @param  array{document_ids: list<string>, total: int}|null  $selection
     * @return array{0: string, 1: string, 2: array<string, mixed>}
     */
    private function formsAsQuestion(Workspace $workspace, StudioChatMessage $turn, array $understood, ?array $selection): array
    {
        $codes = array_values(array_filter(array_map(static fn (string $form) => StudioQuery::formCode($form), (array) ($understood['forms'] ?? []))));
        if ($codes === [] && ($selection['document_ids'] ?? []) === []) {
            $message = self::he('document_answers_off');

            return ['unsupported', $message, ['reason' => 'other', 'message_he' => $message, 'parts' => [], 'alternatives' => []]];
        }

        $filters = $codes === [] ? ['doc_type' => StudioDocument::FORMATS] : ['form_codes' => $codes];

        return $this->question($workspace, $turn, $understood + ['query' => StudioDsl::normalize(['filters' => $filters])], $selection);
    }

    /**
     * Folder names as the person says them, matched to the library's: the
     * name itself, a folder whose last part it is ("אבטלה" →
     * "BTL-demo-library/אבטלה"), or the one folder that contains it ("לידה" →
     * "דמי לידה"). More than one is asked about, never guessed.
     *
     * @param  list<string>  $folders
     * @param  list<string>  $catalogue
     * @return list<string>
     *
     * @throws InvalidArgumentException naming the candidates, for the re-ask
     */
    private static function resolveFolders(array $folders, array $catalogue): array
    {
        $resolved = [];
        foreach ($folders as $folder) {
            $folder = trim((string) $folder, " /\t\n");
            if (in_array($folder, $catalogue, true)) {
                $resolved[] = $folder;

                continue;
            }

            $byLastPart = array_values(array_filter($catalogue, static fn (string $name) => $name === $folder || str_ends_with($name, '/' . $folder)));
            $containing = array_values(array_filter($catalogue, static fn (string $name) => $folder !== '' && mb_stripos($name, $folder) !== false));
            $matches = $byLastPart !== [] ? $byLastPart : $containing;

            if (count($matches) === 1) {
                $resolved[] = $matches[0];
            } elseif ($matches === []) {
                throw new InvalidArgumentException("there is no folder \"{$folder}\"; use only the catalogue's folder names.");
            } else {
                throw new InvalidArgumentException("folder \"{$folder}\" could be any of: \"" . implode('", "', array_slice($matches, 0, 4)) . '"; use the one the person means, or answer clarify asking which.');
            }
        }

        return array_values(array_unique($resolved));
    }

    /**
     * The parts of a request the studio cannot do, as call 1 named them.
     *
     * @return list<array{text_he: string, reason_he: string, alternative_he: ?string}>
     */
    private static function unsupportedParts(mixed $unsupported): array
    {
        if (! is_array($unsupported)) {
            return [];
        }

        $alternative = collect((array) ($unsupported['alternatives'] ?? []))
            ->first(static fn ($item) => is_array($item) && trim((string) ($item['label_he'] ?? '')) !== '');
        $alternative = $alternative === null ? null : Str::limit(trim((string) $alternative['label_he']), 120, '');

        return array_values(array_slice(array_filter(array_map(static fn ($item) => is_array($item) && trim((string) ($item['text_he'] ?? '')) !== '' ? [
            'text_he' => Str::limit(trim((string) $item['text_he']), 300, ''),
            'reason_he' => Str::limit(trim((string) ($item['reason_he'] ?? $unsupported['message_he'] ?? '')), 500, ''),
            'alternative_he' => $alternative,
        ] : null, (array) ($unsupported['parts'] ?? []))), 0, 5));
    }

    /**
     * Call 2's list of what cannot be done, with call 1's parts it did not
     * already name.
     *
     * @param  list<mixed>  $unsupported
     * @param  list<array{text_he: string, reason_he: string, alternative_he: ?string}>  $parts
     * @return list<mixed>
     */
    private static function withParts(array $unsupported, array $parts): array
    {
        $named = array_map(static fn ($item) => is_array($item) ? StudioTextAnalyzer::canonical((string) ($item['text_he'] ?? '')) : '', $unsupported);
        foreach ($parts as $part) {
            if (! in_array(StudioTextAnalyzer::canonical($part['text_he']), $named, true)) {
                $unsupported[] = $part;
            }
        }

        return $unsupported;
    }

    /**
     * What the person wrote earlier in this conversation, oldest first.
     *
     * @return list<string>
     */
    private function said(StudioConversation $conversation): array
    {
        return $conversation->messages()
            ->where('role', StudioChatMessage::ROLE_USER)
            ->orderByDesc('created_at')
            ->limit(10)
            ->pluck('text')
            ->reverse()
            ->map(static fn ($text) => Str::limit((string) $text, 2000, ''))
            ->values()
            ->all();
    }

    /**
     * The conversation so far: the last turns as they were, older ones short.
     *
     * @return list<string>
     */
    private function history(StudioConversation $conversation): array
    {
        $messages = $conversation->messages()->orderBy('created_at')->get();
        $lines = [];

        foreach ($messages as $position => $message) {
            $recent = $position >= $messages->count() - self::HISTORY_VERBATIM * 2;
            if ($message->role === StudioChatMessage::ROLE_USER) {
                $lines[] = 'user: ' . Str::limit($message->text, $recent ? 500 : 120);

                continue;
            }

            $summary = Str::limit($message->text, $recent ? 300 : 80);
            if ($message->kind === 'question') {
                $summary .= sprintf(' [%d forms found]', (int) ($message->payload['count'] ?? 0));
            }
            $lines[] = sprintf('assistant (%s): %s', $message->kind ?? $message->status, $summary);
        }

        return array_slice($lines, -40);
    }

    /**
     * @param  list<string>|null  $ids
     * @return array<string, string>
     */
    private function scopeTexts(Workspace $workspace, ?array $ids): array
    {
        return $this->textsOf($ids ?? $this->allIds($workspace));
    }

    /**
     * @param  list<string>  $ids
     * @return array<string, string>
     */
    private function textsOf(array $ids): array
    {
        $read = [];

        foreach (array_chunk($ids, 500) as $chunk) {
            StudioDocument::query()->whereIn('id', $chunk)->whereNotNull('current_version_id')
                ->with('currentVersion:id,document_id,text_excerpt')
                ->get(['id', 'current_version_id'])
                ->each(function (StudioDocument $document) use (&$read) {
                    $read[(string) $document->id] = (string) ($document->currentVersion?->text_excerpt ?? '');
                });
        }

        // In the order asked for, never the order the database returned
        // them: what the plan's model is shown of a phrase (its first
        // examples, lists of equal counts) must not turn on it (C11).
        $texts = [];
        foreach ($ids as $id) {
            if (isset($read[(string) $id])) {
                $texts[(string) $id] = $read[(string) $id];
            }
        }

        return $texts;
    }

    /** @return list<string> */
    private function allIds(Workspace $workspace): array
    {
        return StudioDocument::forWorkspace($workspace)->whereNotNull('current_version_id')->orderBy('created_at')->orderBy('id')
            ->pluck('id')->map(static fn ($id) => (string) $id)->all();
    }

    private function libraryTotal(Workspace $workspace): int
    {
        return StudioDocument::forWorkspace($workspace)->whereNotNull('current_version_id')->count();
    }

    /**
     * Record a step as it happens, for the client polling the turn. A step
     * that starts closes the one before it.
     *
     * @param  list<string>  $ids
     */
    private function step(StudioChatMessage $turn, string $key, string $status, ?string $label = null, ?int $count = null, array $ids = []): void
    {
        $steps = (array) $turn->steps;
        $found = false;

        foreach ($steps as $index => $step) {
            if ($step['key'] === $key) {
                $steps[$index] = self::stepRow($key, $status, $label ?? $step['label_he'], $count ?? $step['count'], $ids !== [] ? $ids : $step['document_ids']);
                $found = true;
            } elseif ($status === 'active' && $step['status'] === 'active') {
                $steps[$index]['status'] = 'done';
            }
        }
        if (! $found) {
            $steps[] = self::stepRow($key, $status, $label, $count, $ids);
        }

        $turn->forceFill(['steps' => array_values($steps)])->save();
    }

    /**
     * @param  list<string>  $ids
     * @return array{key: string, label_he: string, status: string, count: ?int, document_ids: list<string>}
     */
    private static function stepRow(string $key, string $status, ?string $label = null, ?int $count = null, array $ids = []): array
    {
        $base = str_contains($key, ':') ? strstr($key, ':', true) : $key;

        return [
            'key' => $key,
            'label_he' => $label ?? self::he('step_' . $base),
            'status' => $status,
            'count' => $count,
            'document_ids' => array_values(array_slice($ids, 0, (int) config('studio.runs.max_documents', 2000))),
        ];
    }
}
