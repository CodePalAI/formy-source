<?php

namespace App\Http\Controllers\Fireberry;

use App\Http\Controllers\Controller;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Fireberry\FireberryReturn;
use App\Models\Fireberry\FireberryTemplate;
use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerConnection;
use App\Service\Fireberry\Connector\FireberryApiException;
use App\Service\Fireberry\Connector\FireberryClient;
use App\Service\Fireberry\Returns\FireberryWriteBack;
use App\Service\Fireberry\Returns\ReturnDocument;
use App\Service\Fireberry\Send\FillLinkPresenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * What came back to a card, for a component that writes it in the browser.
 *
 * A component claims a return for a minute before writing, so the side
 * panel and the record component open on the same card — or two people —
 * never write the same answers twice; then it reports what it did.
 */
class FireberryReturnsController extends Controller
{
    public function __construct(private readonly FireberryWriteBack $writeBack)
    {
    }

    public function show(Request $request, int $return): JsonResponse
    {
        $model = $this->find($request, $return);

        return response()->json(['return' => FillLinkPresenter::presentReturn($model)])->header('Cache-Control', 'no-store');
    }

    public function claim(Request $request, int $return): JsonResponse
    {
        $id = $this->find($request, $return)->id;
        $token = Str::random(40);

        $claimed = DB::transaction(function () use ($id, $token) {
            /** @var FireberryReturn $locked */
            $locked = FireberryReturn::query()->lockForUpdate()->findOrFail($id);

            // Fields already written but the signed document still waiting:
            // the record component (or a later visit) may still attach it.
            $fileWaiting = $locked->file_status === 'pending' && $locked->applied_at !== null;

            if ((! $locked->isOpen() && ! $fileWaiting) || $locked->claimIsLive()) {
                return null;
            }

            $locked->forceFill([
                'claim_token_hash' => hash('sha256', $token),
                'claim_expires_at' => now()->addSeconds((int) config('fireberry.writeback.claim_seconds', 60)),
                'status' => $locked->status === FireberryReturn::STATUS_PENDING ? FireberryReturn::STATUS_CLAIMED : $locked->status,
            ])->save();

            return $locked;
        });

        if ($claimed === null) {
            return response()->json(['claimed' => false], 409);
        }

        $link = $claimed->fillLink()->with('form', 'submission')->first();

        return response()->json([
            'claimed' => true,
            'claim' => $token,
            'return' => FillLinkPresenter::presentReturn($claimed),
            'file_name' => $link?->submission !== null ? ReturnDocument::filename($this->starterKey($link), $link->submission) : null,
        ])->header('Cache-Control', 'no-store');
    }

    public function applied(Request $request, int $return): JsonResponse
    {
        $data = $request->validate([
            'claim' => ['required', 'string', 'size:40'],
            'fields' => ['present', 'array', 'max:200'],
            'fields.*.target' => ['required', 'string', 'in:self,account'],
            'fields.*.fb_field' => ['required', 'string', 'max:100'],
            'fields.*.action' => ['required', 'string', 'in:filled,same,conflict,failed'],
            'fields.*.old' => ['nullable'],
            'file' => ['nullable', 'array'],
            'file.status' => ['required_with:file', 'string', 'in:attached,skipped,failed'],
            'file.id' => ['nullable', 'string', 'max:64'],
            'note' => ['nullable', 'array'],
            'note.status' => ['required_with:note', 'string', 'in:created,skipped,failed'],
            'note.id' => ['nullable', 'string', 'max:64'],
        ]);

        $model = $this->find($request, $return);

        if ($model->claim_token_hash === null || ! hash_equals($model->claim_token_hash, hash('sha256', $data['claim']))) {
            return response()->json(['message' => trans('fireberry.errors.session_expired'), 'code' => 'fireberry.claim_lost'], 409);
        }

        $this->writeBack->recordInApp($model, $data['fields'], $data['file'] ?? null, $data['note'] ?? null);

        return response()->json(['return' => FillLinkPresenter::presentReturn($model->fresh())]);
    }

    /**
     * Conflict decisions. `keep` is always allowed. `update` is either
     * reported as already written by the browser (`applied: true`, the
     * person's own Fireberry permissions applied), or written here with the
     * organization's token — which only an owner or editor may ask for, so
     * nobody uses the token to change what their own role could not.
     */
    public function decisions(Request $request, int $return): JsonResponse
    {
        $data = $request->validate([
            'decisions' => ['required', 'array', 'max:100'],
            'decisions.*.target' => ['required', 'string', 'in:self,account'],
            'decisions.*.fb_field' => ['required', 'string', 'max:100'],
            'decisions.*.decision' => ['required', 'string', 'in:update,keep'],
            'decisions.*.applied' => ['sometimes', 'boolean'],
        ]);

        $model = $this->find($request, $return);
        /** @var FireberryIdentity $identity */
        $identity = $request->attributes->get('fireberry_identity');
        $needsToken = collect($data['decisions'])->contains(fn ($d) => $d['decision'] === 'update' && empty($d['applied']));
        $client = null;

        if ($needsToken) {
            abort_unless($identity->canManage(), 403, trans('fireberry.errors.manage_only'));
            $client = FireberryClient::forConnection($this->connection($request));
            abort_if($client === null, 409, trans('fireberry.errors.manage_only'));
        }

        try {
            $this->writeBack->decide($model, $data['decisions'], $identity->displayName(), $client);
        } catch (FireberryApiException $exception) {
            return response()->json(['message' => trans('fireberry.errors.write_failed'), 'code' => 'fireberry.write_failed', 'kind' => $exception->kind], 502);
        }

        return response()->json(['return' => FillLinkPresenter::presentReturn($model->fresh())]);
    }

    /**
     * The signed document's bytes, for the record component to attach to the
     * card through Fireberry's own file storage (no token needed there).
     * Streamed through this API so the component's origin rules apply.
     */
    public function file(Request $request, int $return)
    {
        $model = $this->find($request, $return);
        $link = $model->fillLink()->with('form', 'submission')->first();
        abort_if($link?->submission === null || $link->form === null, 404);

        $bytes = ReturnDocument::bytes($link->form, $link->submission);
        abort_if($bytes === null, 404);

        return response($bytes, 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => 'attachment; filename="' . ReturnDocument::filename($this->starterKey($link), $link->submission) . '"',
            'Cache-Control' => 'no-store',
        ]);
    }

    private function starterKey(FillLink $link): string
    {
        $template = FireberryTemplate::query()->find((int) (($link->external_ref ?? [])['template_id'] ?? 0));

        return (string) ($template?->starter_key ?? 'form');
    }

    private function find(Request $request, int $id): FireberryReturn
    {
        $model = FireberryReturn::query()
            ->visibleTo($this->connection($request))
            ->find($id);

        abort_if($model === null, 404);

        return $model;
    }

    private function connection(Request $request): PartnerConnection
    {
        return $request->attributes->get('fireberry_connection');
    }
}
