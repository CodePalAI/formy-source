<?php

namespace App\Http\Controllers\Studio;

use App\Http\Requests\Studio\StoreStudioCheckRequest;
use App\Http\Resources\Studio\StudioCheckResource;
use App\Models\Studio\StudioChatMessage;
use App\Models\Workspace;
use App\Service\Studio\StudioAudit;
use App\Service\Studio\StudioChecks;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Str;
use InvalidArgumentException;

/**
 * Library checks: saved questions with a count, shown on the library page.
 */
class StudioCheckController extends StudioController
{
    public function __construct(private StudioChecks $checks)
    {
    }

    public function index(Request $request, Workspace $workspace): JsonResponse
    {
        $list = $this->checks->list($workspace->id);
        $questions = self::questions($workspace, array_map(static fn (array $entry) => $entry['check'], $list['checks']));

        return response()->json([
            'status' => $list['status'],
            'total' => $list['total'],
            'checks' => array_map(
                static fn (array $entry) => (new StudioCheckResource($entry + [
                    'total' => $list['total'],
                    'question_he' => $questions[$entry['check']->id] ?? null,
                ]))->resolve($request),
                $list['checks'],
            ),
        ]);
    }

    public function store(StoreStudioCheckRequest $request, Workspace $workspace): JsonResponse
    {
        $user = $this->user($request);
        [$kind, $params, $label, $description, $messageId] = $this->definition($request, $workspace);

        try {
            $result = $this->checks->pin($workspace->id, $user, $kind, $params, $label, $messageId, $description);
        } catch (InvalidArgumentException $exception) {
            abort(422, trans('studio.checks.invalid'));
        }

        if ($result['created']) {
            StudioAudit::record(StudioAudit::CHECK_CREATED, $workspace->id, $user, $result['check'], ['kind' => $kind]);
        }

        $list = $this->checks->list($workspace->id);
        $entry = collect($list['checks'])->first(fn (array $entry) => $entry['check']->is($result['check']));

        return response()->json([
            'check' => (new StudioCheckResource(($entry ?? ['check' => $result['check'], 'count' => null]) + [
                'total' => $list['total'],
                'question_he' => self::questions($workspace, [$result['check']])[$result['check']->id] ?? null,
            ]))->resolve($request),
        ], $result['created'] ? 201 : 200);
    }

    /**
     * The question each check was pinned from, as the person asked it: the
     * request of the answer it came from.
     *
     * @param  list<\App\Models\Studio\StudioCheck>  $checks
     * @return array<string, string>  check id => question
     */
    private static function questions(Workspace $workspace, array $checks): array
    {
        $sources = [];
        foreach ($checks as $check) {
            if (is_string($check->source_message_id) && Str::isUuid($check->source_message_id)) {
                $sources[$check->source_message_id][] = $check->id;
            }
        }
        if ($sources === []) {
            return [];
        }

        $questions = [];
        foreach (StudioChatMessage::query()->where('workspace_id', $workspace->id)->whereIn('id', array_keys($sources))->get(['id', 'payload->request as request']) as $message) {
            $text = trim((string) $message->getAttribute('request'));
            foreach ($text === '' ? [] : $sources[$message->id] as $checkId) {
                $questions[$checkId] = Str::limit($text, 300, '…');
            }
        }

        return $questions;
    }

    public function destroy(Request $request, Workspace $workspace, string $check): Response
    {
        $user = $this->user($request);
        $model = $this->checks->find($workspace->id, $check);
        abort_if($model === null, 404, trans('studio.checks.not_found'));

        $this->checks->remove($model);
        StudioAudit::record(StudioAudit::CHECK_REMOVED, $workspace->id, $user, $model, ['kind' => $model->kind]);

        return response()->noContent();
    }

    /**
     * @return array{0: string, 1: array<string, mixed>, 2: string, 3: ?string, 4: ?string}
     */
    private function definition(StoreStudioCheckRequest $request, Workspace $workspace): array
    {
        if ($request->filled('message_id')) {
            $message = StudioChatMessage::query()
                ->where('workspace_id', $workspace->id)
                ->where('role', StudioChatMessage::ROLE_ASSISTANT)
                ->where('kind', 'question')
                ->find((string) $request->input('message_id'));
            $check = $message?->payload['check'] ?? null;
            abort_unless(is_array($check), 422, trans('studio.checks.not_pinnable'));

            // Described by the reading the person saw: "טפסים שמזכירים «פקס» …".
            return [(string) $check['kind'], (array) ($check['params'] ?? []), (string) ($check['label_he'] ?? Str::limit((string) $message->text, 80)), $message->payload['interpretation_he'] ?? null, $message->id];
        }

        return [
            (string) $request->input('kind'),
            (array) $request->input('params', []),
            (string) $request->input('label_he'),
            $request->input('description_he'),
            null,
        ];
    }
}
