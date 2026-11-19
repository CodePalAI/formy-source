<?php

namespace App\Http\Controllers\Admin;

use App\Exceptions\Billing\DiscountRequestRefused;
use App\Http\Controllers\Controller;
use App\Models\Billing\DiscountEligibilityRequest;
use App\Models\Billing\Subscription;
use App\Models\User;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Auth\AccountPhone;
use App\Service\Billing\DiscountEligibility;
use App\Service\Billing\DiscountProofStore;
use App\Service\Storage\ContentDispositionBuilder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\HeaderUtils;

/**
 * The moderators' side of the nonprofit / student discount: the review queue,
 * the decision, and the proof behind it.
 *
 * Moderators decide because they already apply this discount from the user
 * lookup; admins pass the same gate. The proof is personal data, so it is
 * never part of a list response: a reviewer asks for an audited link that
 * expires in five minutes, and that link is the only way to the file.
 */
class DiscountRequestReviewController extends Controller
{
    private const PER_PAGE = 25;

    private const PROOF_LINK_TTL_SECONDS = 300;

    /** Types a browser may show inline; anything else is downloaded. */
    private const INLINE_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

    public function __construct(
        private readonly DiscountEligibility $eligibility,
        private readonly DiscountProofStore $proofs,
    ) {
        $this->middleware('moderator')->except('proof');
    }

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['nullable', 'string', Rule::in(['all', ...DiscountEligibilityRequest::STATUSES])],
            'user_id' => ['nullable', 'integer'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);
        $status = $validated['status'] ?? DiscountEligibilityRequest::STATUS_PENDING;

        $query = DiscountEligibilityRequest::query()
            ->with(['user:id,name,email,phone', 'decidedBy:id,name'])
            ->when($status !== 'all', fn ($query) => $query->where('status', $status))
            ->when(isset($validated['user_id']), fn ($query) => $query->where('user_id', $validated['user_id']));

        // The queue is worked oldest first; a history reads newest first.
        $status === DiscountEligibilityRequest::STATUS_PENDING
            ? $query->orderBy('created_at')->orderBy('id')
            : $query->orderByDesc('created_at')->orderByDesc('id');

        $page = $query->paginate($validated['per_page'] ?? self::PER_PAGE);
        $items = collect($page->items());

        return response()->json([
            'data' => $this->present($items),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
            'counts' => [
                'pending' => DiscountEligibilityRequest::query()->pending()->count(),
            ],
            'retention_days' => (int) config('formy.discount_requests.proof_retention_days', 30),
        ]);
    }

    public function approve(Request $request, DiscountEligibilityRequest $discountRequest): JsonResponse
    {
        $validated = $request->validate([
            'internal_note' => ['nullable', 'string', 'max:1000'],
        ]);

        try {
            $result = $this->eligibility->approve($discountRequest, $request->user(), $validated['internal_note'] ?? null);
        } catch (DiscountRequestRefused $refusal) {
            return $this->error(['message' => $refusal->userMessage()], $refusal->status);
        }

        $message = match (true) {
            $result['apply_failed'] => trans('messages.admin.discount_request_approved_apply_failed'),
            $result['applied'] => trans('messages.admin.discount_request_approved_applied'),
            default => trans('messages.admin.discount_request_approved'),
        };

        return $this->success([
            'message' => $message,
            // The approval stands either way; the operator is told to retry
            // the subscription from the lookup.
            'warning' => $result['apply_failed'],
            'request' => $this->present(collect([$result['request']]))[0],
        ]);
    }

    public function reject(Request $request, DiscountEligibilityRequest $discountRequest): JsonResponse
    {
        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:5', 'max:1000'],
        ]);

        try {
            $rejected = $this->eligibility->reject($discountRequest, $request->user(), trim($validated['reason']));
        } catch (DiscountRequestRefused $refusal) {
            return $this->error(['message' => $refusal->userMessage()], $refusal->status);
        }

        return $this->success([
            'message' => trans('messages.admin.discount_request_rejected'),
            'request' => $this->present(collect([$rejected]))[0],
        ]);
    }

    /**
     * Mint the five-minute link to a request's proof. Every link is an audit
     * row: who looked at whose document, and when.
     */
    public function proofLink(Request $request, DiscountEligibilityRequest $discountRequest): JsonResponse
    {
        if (! $this->proofs->exists($discountRequest)) {
            return $this->error(['message' => trans('messages.admin.discount_request_proof_unavailable')], 404);
        }

        AdminAuditLogger::log(
            'discount_request.proof_accessed',
            actor: $request->user(),
            targetType: $discountRequest->user ?? User::class,
            targetId: $discountRequest->user_id,
            summary: 'Discount request proof link created',
            meta: [
                'request_id' => $discountRequest->id,
                'mime_type' => $discountRequest->proof_mime,
            ],
        );

        $expiresAt = now()->addSeconds(self::PROOF_LINK_TTL_SECONDS);

        return $this->success([
            'url' => URL::temporaryPublicSignedRoute(
                'discount-request-proofs.download',
                $expiresAt,
                ['discountRequest' => $discountRequest->id],
            ),
            'expires_in' => self::PROOF_LINK_TTL_SECONDS,
            'name' => $discountRequest->proof_name,
            'mime_type' => $discountRequest->proof_mime,
        ]);
    }

    /**
     * The file behind a signed link. A browser following the link sends no
     * bearer token, so the signature (route middleware `signed.public`) is the
     * whole guard, and it expires with the link.
     */
    public function proof(Request $request, DiscountEligibilityRequest $discountRequest)
    {
        if (! $this->proofs->exists($discountRequest)) {
            return $this->error(['message' => trans('messages.admin.discount_request_proof_unavailable')], 404);
        }

        $path = (string) $discountRequest->proof_path;
        $mimeType = (string) ($discountRequest->proof_mime ?: 'application/octet-stream');
        $extension = DiscountProofStore::ALLOWED_MIME_TYPES[$mimeType] ?? 'bin';
        $name = 'discount-proof-' . $discountRequest->id . '.' . $extension;
        $inline = in_array($mimeType, self::INLINE_MIME_TYPES, true);
        $privacyHeaders = [
            'Cache-Control' => 'no-store, private',
            'Referrer-Policy' => 'no-referrer',
            'X-Content-Type-Options' => 'nosniff',
        ];

        if (config('filesystems.default') !== 's3') {
            return response()->download(Storage::path($path), $name, [
                ...$privacyHeaders,
                'Content-Type' => 'application/octet-stream',
                'Content-Disposition' => ContentDispositionBuilder::attachment($name),
            ]);
        }

        $disposition = $inline
            ? HeaderUtils::makeDisposition(HeaderUtils::DISPOSITION_INLINE, $name, 'download')
            : ContentDispositionBuilder::attachment($name);

        return redirect(Storage::temporaryUrl(
            $path,
            now()->setTimestamp($request->integer('expires') ?: now()->addSeconds(self::PROOF_LINK_TTL_SECONDS)->timestamp),
            [
                'ResponseContentDisposition' => $disposition,
                'ResponseContentType' => $inline ? $mimeType : 'application/octet-stream',
                'ResponseCacheControl' => 'no-store, private',
            ],
        ))->withHeaders($privacyHeaders);
    }

    /**
     * The rows a reviewer reads, with what they need to decide: whether the
     * user already pays (and so what approving does), and whether the same
     * registration number or the same file came from another account.
     *
     * @param  Collection<int, DiscountEligibilityRequest>  $items
     * @return list<array<string, mixed>>
     */
    private function present(Collection $items): array
    {
        $userIds = $items->pluck('user_id')->unique()->values();
        $subscriptions = Subscription::query()
            ->where('billable_type', (new User())->getMorphClass())
            ->whereIn('billable_id', $userIds)
            ->where('type', 'default')
            ->whereIn('status', ['active', 'trialing', 'past_due'])
            ->where('paddle_id', 'not like', AdminSubscriptionService::MANUAL_PREFIX . '%')
            ->orderByDesc('created_at')
            ->get()
            ->unique('billable_id')
            ->keyBy('billable_id');

        $numbers = $items->pluck('registration_number')->filter()->unique()->values();
        $hashes = $items->pluck('proof_sha256')->filter()->unique()->values();
        $related = DiscountEligibilityRequest::query()
            ->with('user:id,email')
            ->where(fn ($query) => $query
                ->whereIn('registration_number', $numbers->all() ?: [''])
                ->orWhereIn('proof_sha256', $hashes->all() ?: ['']))
            ->get(['id', 'user_id', 'registration_number', 'proof_sha256', 'status']);

        return $items->map(function (DiscountEligibilityRequest $request) use ($subscriptions, $related) {
            /** @var Subscription|null $subscription */
            $subscription = $subscriptions->get($request->user_id);
            $others = fn (string $field) => $request->{$field} === null ? [] : $related
                ->filter(fn (DiscountEligibilityRequest $other) => $other->user_id !== $request->user_id
                    && $other->{$field} === $request->{$field})
                ->unique('user_id')
                ->take(5)
                ->map(fn (DiscountEligibilityRequest $other) => [
                    'user_id' => $other->user_id,
                    'email' => $other->user?->email,
                    'status' => $other->status,
                ])
                ->values()
                ->all();

            return [
                'id' => $request->id,
                'status' => $request->status,
                'type' => $request->type,
                'organization_name' => $request->organization_name,
                'registration_number' => $request->registration_number,
                'note' => $request->note,
                'reason' => $request->reason,
                'internal_note' => $request->internal_note,
                'submitted_at' => $request->created_at?->toIso8601String(),
                'decided_at' => $request->decided_at?->toIso8601String(),
                'decided_by' => $request->decidedBy ? ['id' => $request->decidedBy->id, 'name' => $request->decidedBy->name] : null,
                'user' => $request->user ? [
                    'id' => $request->user->id,
                    'name' => $request->user->name,
                    'email' => $request->user->email,
                    ...AccountPhone::fields($request->user->phone),
                ] : null,
                'plan_family' => $request->plan_family,
                'plan_interval' => $request->plan_interval,
                'source_surface' => $request->source_surface,
                'proof' => [
                    'available' => $request->hasProof(),
                    'mime_type' => $request->proof_mime,
                    'size' => $request->proof_size,
                    'purged_at' => $request->proof_purged_at?->toIso8601String(),
                ],
                'subscription' => [
                    'state' => $subscription?->status ?? 'none',
                    'discounted' => $subscription !== null && $this->eligibility->carriesDiscount($subscription),
                ],
                'applied_to_subscription' => $request->discount_applied_at !== null,
                'duplicates' => [
                    'registration_number' => $others('registration_number'),
                    'proof' => $others('proof_sha256'),
                ],
            ];
        })->values()->all();
    }
}
