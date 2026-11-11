<?php

namespace App\Http\Controllers\Studio;

use App\Http\Requests\Studio\StudioChatRequest;
use App\Http\Resources\Studio\StudioChatMessageResource;
use App\Models\Studio\StudioChatMessage;
use App\Models\Studio\StudioConversation;
use App\Models\Workspace;
use App\Service\Studio\StudioChat;
use App\Service\Studio\StudioDsl;
use App\Service\Studio\StudioScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use InvalidArgumentException;

/**
 * The studio chat: a message becomes a turn worked on in the background,
 * which the client polls; a query can also be run on its own, without the
 * model, when a person edits the reading of an answer.
 */
class StudioChatController extends StudioController
{
    public function index(Request $request, Workspace $workspace): JsonResponse
    {
        $page = StudioConversation::forWorkspace($workspace)
            ->whereNull('hidden_at')
            ->orderByDesc('updated_at')
            ->paginate(min(50, max(1, (int) $request->integer('per_page', 20))));

        $runIds = StudioChatMessage::query()
            ->whereIn('conversation_id', $page->getCollection()->modelKeys())
            ->whereNotNull('run_id')
            ->orderBy('created_at')
            ->get(['conversation_id', 'run_id'])
            ->groupBy('conversation_id');

        return response()->json([
            'data' => $page->getCollection()->map(fn (StudioConversation $conversation) => [
                'id' => $conversation->id,
                'title_he' => $conversation->title_he,
                'created_at' => optional($conversation->created_at)->toIso8601String(),
                'updated_at' => optional($conversation->updated_at)->toIso8601String(),
                'last_kind' => $conversation->last_kind,
                'run_ids' => ($runIds->get($conversation->id) ?? collect())->pluck('run_id')->values(),
            ])->values(),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
        ]);
    }

    public function show(Request $request, Workspace $workspace, string $conversation): JsonResponse
    {
        $model = $this->conversation($workspace, $conversation);
        // A message and the turn that answers it are kept in the same second: the id, time-ordered, keeps them in order.
        $messages = $model->messages()->with(['user:id,name', 'run'])->orderBy('created_at')->orderBy('id')->get()->values();
        $answering = self::answeringTurns($messages);

        return response()->json(['conversation' => [
            'id' => $model->id,
            'title_he' => $model->title_he,
            'created_at' => optional($model->created_at)->toIso8601String(),
            'updated_at' => optional($model->updated_at)->toIso8601String(),
            // Each person's message with the selection it was asked with, kept by the turn that answered it.
            'messages' => $messages->map(function (StudioChatMessage $message) use ($answering, $request) {
                $resource = new StudioChatMessageResource($message);
                if (isset($answering[$message->id])) {
                    $resource->withScopeOf((array) ($answering[$message->id]->payload ?? []));
                }

                return $resource->resolve($request);
            })->values(),
        ]]);
    }

    public function store(StudioChatRequest $request, Workspace $workspace, StudioChat $chat): JsonResponse
    {
        $conversationId = $request->input('conversation_id');
        if (is_string($conversationId)) {
            $this->conversation($workspace, $conversationId);
        }

        $user = $this->user($request);
        $result = $chat->start($workspace, $user, (string) $request->input('message'), $conversationId, $request->scope());
        $result['user_message']->setRelation('user', $user);

        return response()->json([
            'conversation_id' => $result['conversation']->id,
            'user_message' => (new StudioChatMessageResource($result['user_message']))->withScopeOf((array) ($result['turn']->payload ?? []))->resolve($request),
            'turn' => $this->turnOf($result['turn']->fresh(), $request),
        ], 202);
    }

    public function turn(Request $request, Workspace $workspace, string $turn): JsonResponse
    {
        return response()->json(['turn' => $this->turnOf($this->assistantTurn($workspace, $turn), $request)]);
    }

    public function cancel(Request $request, Workspace $workspace, string $turn, StudioChat $chat): JsonResponse
    {
        return response()->json(['turn' => $this->turnOf($chat->cancel($this->assistantTurn($workspace, $turn)), $request)]);
    }

    /**
     * A query with no model: the chips of an answer, edited. Answers as a
     * question turn's result would.
     */
    public function query(Request $request, Workspace $workspace, StudioChat $chat, StudioScope $scopes): JsonResponse
    {
        $data = $request->validate([
            'query' => ['required', 'array'],
            // The selection the answer was asked over, as the chat takes it: the forms it names, or the filter it was made under.
            ...StudioChatRequest::scopeRules(),
            // The phrases the person changed or added in the sentence: each is given its Arabic.
            'arabic_for' => ['nullable', 'array', 'max:8'],
            'arabic_for.*' => ['string', 'max:200'],
        ], (array) trans('studio.validation.messages'), (array) trans('studio.validation.attributes'));

        try {
            $dsl = StudioDsl::normalize((array) $data['query']);
        } catch (InvalidArgumentException $exception) {
            return response()->json(['message' => trans('studio.chat.invalid_query'), 'errors' => ['query' => explode("\n", $exception->getMessage())]], 422);
        }

        // A selection made under a filter ("all the forms in אבטלה") is that filter's forms, never the library.
        $asked = StudioChatRequest::scopeOf((array) ($data['scope'] ?? []));
        $scope = $asked === null ? null : $scopes->resolve($workspace, $asked['document_ids'] ?? null, $asked['filter'] ?? null)['document_ids'];
        // Forms named or filtered, none of them here (all gone, of another workspace, or none matching): refused, never the library.
        abort_if($scope === [], 422, trans('studio.chat.no_forms_selected'));
        $dsl = $chat->withArabicFor($workspace, $dsl, (array) ($data['arabic_for'] ?? []), $scope, $request->user());
        $answer = $chat->answer($workspace, $dsl, $scope);

        return response()->json(StudioChatMessageResource::question($answer));
    }

    /**
     * The turn that answers each person's message: the one that names it;
     * a turn kept before turns named their message answers the earliest
     * message before it with its words that no turn answers yet. Two
     * messages sent at once never take each other's.
     *
     * @param  \Illuminate\Support\Collection<int, StudioChatMessage>  $messages  oldest first
     * @return array<string, StudioChatMessage>  message id => its turn
     */
    private static function answeringTurns(\Illuminate\Support\Collection $messages): array
    {
        $answering = [];
        $turns = $messages->where('role', StudioChatMessage::ROLE_ASSISTANT);
        foreach ($turns as $turn) {
            $named = ((array) ($turn->payload ?? []))['user_message_id'] ?? null;
            if (is_string($named) && $messages->contains(fn (StudioChatMessage $message) => $message->id === $named && $message->role === StudioChatMessage::ROLE_USER)) {
                $answering[$named] = $turn;
            }
        }
        foreach ($turns as $position => $turn) {
            if (isset(((array) ($turn->payload ?? []))['user_message_id'])) {
                continue;
            }
            $asked = trim((string) (((array) ($turn->payload ?? []))['request'] ?? ''));
            $message = $messages->slice(0, $position)->first(fn (StudioChatMessage $message) => $message->role === StudioChatMessage::ROLE_USER
                && ! isset($answering[$message->id]) && trim((string) $message->text) === $asked);
            if ($message !== null) {
                $answering[$message->id] = $turn;
            }
        }

        return $answering;
    }

    /**
     * @return array<string, mixed>
     */
    private function turnOf(StudioChatMessage $turn, Request $request): array
    {
        $turn->loadMissing('run');

        return [
            'id' => $turn->id,
            'conversation_id' => $turn->conversation_id,
            'status' => $turn->status,
            'steps' => array_values(array_map(static fn (array $step) => [
                'key' => $step['key'],
                'label_he' => $step['label_he'],
                'status' => $step['status'],
                'count' => $step['count'] ?? null,
                'document_ids' => $step['document_ids'] ?? [],
            ], (array) ($turn->steps ?? []))),
            'result' => $turn->status === 'done' ? (new StudioChatMessageResource($turn))->withRunDetail()->resolve($request) : null,
            'error_he' => $turn->error_he,
            'created_at' => optional($turn->created_at)->toIso8601String(),
            'updated_at' => optional($turn->updated_at)->toIso8601String(),
        ];
    }

    private function assistantTurn(Workspace $workspace, string $id): StudioChatMessage
    {
        abort_unless(Str::isUuid($id), 404, trans('studio.chat.turn_not_found'));

        $turn = StudioChatMessage::query()
            ->where('workspace_id', $workspace->id)
            ->where('role', StudioChatMessage::ROLE_ASSISTANT)
            ->find($id);
        abort_if($turn === null, 404, trans('studio.chat.turn_not_found'));

        return $turn;
    }

    private function conversation(Workspace $workspace, string $id): StudioConversation
    {
        abort_unless(Str::isUuid($id), 404, trans('studio.chat.conversation_not_found'));

        $conversation = StudioConversation::forWorkspace($workspace)->find($id);
        abort_if($conversation === null, 404, trans('studio.chat.conversation_not_found'));

        return $conversation;
    }
}
