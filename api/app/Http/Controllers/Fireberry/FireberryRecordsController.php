<?php

namespace App\Http\Controllers\Fireberry;

use App\Http\Controllers\Controller;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Fireberry\FireberryReturn;
use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerConnection;
use App\Service\Fireberry\Billing\FireberryEntitlement;
use App\Service\Fireberry\FireberryAvailability;
use App\Service\Fireberry\Send\FillLinkPresenter;
use App\Service\Fireberry\Send\FireberrySendException;
use App\Service\Fireberry\Send\FireberrySendService;
use App\Service\Forms\FillLinks\FillLinkService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\URL;

/**
 * One card's requests, sending from it, and what a sender can do with a
 * request afterwards (cancel, remind, open the signed document).
 */
class FireberryRecordsController extends Controller
{
    public function show(Request $request, int $object, string $record): JsonResponse
    {
        abort_unless(FireberryAvailability::isGuid($record), 404);
        $connection = $this->connection($request);

        $links = FillLink::query()->with('form:id,title')
            ->where('partner_connection_id', $connection->id)
            ->where('workspace_id', $connection->workspace_id)
            ->where('external_partner', PartnerConnection::PARTNER_FIREBERRY)
            ->where('external_record_id', strtolower($record))
            ->orderByDesc('created_at')
            ->limit(60)
            ->get();

        $returns = FireberryReturn::query()->whereIn('fill_link_id', $links->pluck('id'))->get()->keyBy('fill_link_id');

        return response()->json([
            'record' => ['object_type' => $object, 'record_id' => strtolower($record)],
            'requests' => $links
                ->filter(fn (FillLink $link) => (int) (($link->external_ref ?? [])['object_type'] ?? 0) === $object)
                ->map(fn (FillLink $link) => FillLinkPresenter::present($link, $returns->get($link->id)))
                ->values(),
            'entitlement' => FireberryEntitlement::make()->summary($connection),
        ])->header('Cache-Control', 'no-store');
    }

    public function send(Request $request, FireberrySendService $service): JsonResponse
    {
        $data = $request->validate([
            'template_id' => ['required', 'integer'],
            'object_type' => ['required', 'integer', 'in:1,4'],
            'record_id' => ['required', 'string', 'max:64'],
            'record_label' => ['nullable', 'string', 'max:255'],
            'card' => ['nullable', 'array'],
            'card.self' => ['nullable', 'array', 'max:60'],
            'card.account' => ['nullable', 'array', 'max:60'],
            'card.account_id' => ['nullable', 'string', 'max:64'],
            'channel' => ['required', 'string', 'in:' . implode(',', FireberrySendService::CHANNELS)],
            'recipient' => ['nullable', 'array'],
            'recipient.name' => ['nullable', 'string', 'max:255'],
            'recipient.phone' => ['nullable', 'string', 'max:40'],
            'recipient.email' => ['nullable', 'string', 'max:255'],
        ]);

        try {
            $result = $service->send($this->identity($request), $this->connection($request), $data);
        } catch (FireberrySendException $exception) {
            return response()->json(array_filter([
                'message' => $exception->message(),
                'code' => 'fireberry.send.' . $exception->reason,
                'issues' => $exception->context['issues'] ?? null,
                'entitlement' => FireberryEntitlement::make()->summary($this->connection($request)->fresh()),
            ], fn ($value) => $value !== null), $exception->status);
        }

        return response()->json($result, 201)->header('Cache-Control', 'no-store');
    }

    public function cancel(Request $request, string $link): JsonResponse
    {
        $model = $this->link($request, $link);

        if ($model->isOpenable()) {
            $model->forceFill(['status' => FillLink::STATUS_CANCELLED, 'cancelled_at' => now()])->save();
        }

        return response()->json(['fill_link' => FillLinkPresenter::present($model->fresh())]);
    }

    /**
     * A reminder by the same way it was sent. Phone channels and copied
     * links hand the sender a fresh link to pass on themselves; the old one
     * stops working, so only one live link per request ever exists.
     */
    public function remind(Request $request, string $link): JsonResponse
    {
        $model = $this->link($request, $link);
        abort_unless($model->isOpenable(), 409);

        $token = \Illuminate\Support\Str::random(FillLinkService::TOKEN_LENGTH);
        $model->forceFill([
            'token_hash' => FillLink::hashToken($token),
            'reminder_count' => $model->reminder_count + 1,
            'last_reminded_at' => now(),
        ])->save();

        $url = FillLinkService::url($token);

        if ($model->channel === FillLink::CHANNEL_EMAIL && $model->recipient_email) {
            \Illuminate\Support\Facades\Mail::to($model->recipient_email)->queue(new \App\Mail\Fireberry\FillLinkInvitationMail(
                $model, $url, (string) ($model->form?->title ?? ''), (string) ($model->sent_by_name ?? ''),
                $this->identity($request)->email,
            ));
        }

        return response()->json(['fill_link' => FillLinkPresenter::present($model->fresh()), 'url' => $url]);
    }

    /** A short-lived link to the signed document, for opening it from the card. */
    public function document(Request $request, string $link): JsonResponse
    {
        $model = $this->link($request, $link);
        abort_if($model->submission_id === null || ! config('pdf.enabled', false), 404);

        $ttl = max(30, (int) config('pdf.download_url_ttl_seconds', 60));

        return response()->json([
            'url' => URL::temporaryPublicSignedRoute('open.forms.submissions.pdf', now()->addSeconds($ttl), [
                'form' => $model->form_id,
                'submission' => $model->submission_id,
            ]),
            'expires_in' => $ttl,
        ])->header('Cache-Control', 'no-store');
    }

    private function link(Request $request, string $id): FillLink
    {
        $connection = $this->connection($request);
        $model = FillLink::query()->with('form')
            ->where('partner_connection_id', $connection->id)
            ->where('workspace_id', $connection->workspace_id)
            ->where('external_partner', PartnerConnection::PARTNER_FIREBERRY)
            ->find($id);

        abort_if($model === null, 404);

        return $model;
    }

    private function connection(Request $request): PartnerConnection
    {
        return $request->attributes->get('fireberry_connection');
    }

    private function identity(Request $request): FireberryIdentity
    {
        return $request->attributes->get('fireberry_identity');
    }
}
