<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Http\Resources\Admin\Backoffice\WhatsappWelcomeRuleResource;
use App\Http\Resources\Admin\Backoffice\WhatsappWelcomeSendResource;
use App\Models\AdminAuditLog;
use App\Models\Messaging\WhatsappWelcomeRule;
use App\Models\Messaging\WhatsappWelcomeSend;
use App\Models\User;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Auth\AccountPhone;
use App\Service\Forms\TemplateSourceAttribution;
use App\Services\Messaging\Welcome\WelcomeHealth;
use App\Services\Messaging\Welcome\WelcomeRules;
use App\Services\Messaging\Welcome\WelcomeRunner;
use App\Services\Messaging\Welcome\WelcomeSettings;
use App\Services\Messaging\Welcome\WelcomeSms;
use App\Services\Messaging\Welcome\WelcomeVideoCheck;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * The WhatsApp welcome, operated: the mode switch and its health, the rules
 * that pick each account's tutorial, a test send and the delivery log.
 *
 * Deliberately not part of the email automation engine. The welcome is one
 * message per account with its own consent, ledger and Meta template, and the
 * engine's steps, ledger and reporting are all built around email.
 *
 * Every write is audited with the acting admin.
 */
class WhatsappWelcomeController extends Controller
{
    public const PER_PAGE_DEFAULT = 25;

    public const PER_PAGE_MAX = 100;

    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function settings(Request $request, WelcomeSettings $settings, WelcomeHealth $health): JsonResponse
    {
        /** @var User $admin */
        $admin = $request->user();

        return response()->json([
            'settings' => $settings->all(),
            'readiness' => $health->readiness(),
            'counts_7d' => $health->counts(7),
            'notices' => collect((array) config('whatsapp_welcome.notices'))
                ->map(fn (array $notice) => $notice['text'] ?? null)
                ->all(),
            'sms_preview' => $this->smsPreview($admin),
            'admin_phone' => $admin->phone,
            'admin_phone_display' => AccountPhone::display($admin->phone),
        ]);
    }

    public function updateSettings(Request $request, WelcomeSettings $settings): JsonResponse
    {
        $data = $request->validate([
            'mode' => ['sometimes', Rule::in(WelcomeSettings::MODES)],
            'sms_fallback' => ['sometimes', 'boolean'],
            'delay_seconds' => ['sometimes', 'integer', 'between:'.implode(',', WelcomeSettings::LIMITS['delay_seconds'])],
            'hourly_cap' => ['sometimes', 'integer', 'between:'.implode(',', WelcomeSettings::LIMITS['hourly_cap'])],
            'daily_cap' => ['sometimes', 'integer', 'between:'.implode(',', WelcomeSettings::LIMITS['daily_cap'])],
            'dedupe_days' => ['sometimes', 'integer', 'between:'.implode(',', WelcomeSettings::LIMITS['dedupe_days'])],
            'allowed_countries' => ['sometimes', 'array', 'max:250'],
            'allowed_countries.*' => ['string', 'regex:/\A[A-Za-z]{2}\z/'],
            'quiet_hours' => ['sometimes', 'array'],
            'quiet_hours.enabled' => ['sometimes', 'boolean'],
            'quiet_hours.shabbat' => ['sometimes', 'boolean'],
            'quiet_hours.timezone' => ['sometimes', 'timezone'],
            'quiet_hours.night_start' => ['sometimes', 'date_format:H:i'],
            'quiet_hours.night_end' => ['sometimes', 'date_format:H:i'],
            'quiet_hours.shabbat_start' => ['sometimes', 'date_format:H:i'],
            'quiet_hours.shabbat_end' => ['sometimes', 'date_format:H:i'],
        ]);

        $before = $settings->all();
        try {
            $after = $settings->update($data);
        } catch (\RuntimeException) {
            return response()->json(['message' => trans('messages.whatsapp_welcome.settings_unreadable')], 503);
        }

        AdminAuditLogger::log(
            'whatsapp_welcome.settings.update',
            summary: match (true) {
                $before['mode'] !== $after['mode'] => "WhatsApp welcome switched {$after['mode']}",
                $before['sms_fallback'] !== $after['sms_fallback'] => 'WhatsApp welcome SMS fallback switched '.($after['sms_fallback'] ? 'on' : 'off'),
                default => 'WhatsApp welcome settings changed',
            },
            meta: ['before' => $before, 'after' => $after],
        );

        return response()->json(['settings' => $after]);
    }

    public function rules(Request $request): JsonResponse
    {
        return response()->json([
            'data' => WhatsappWelcomeRuleResource::collection(
                WhatsappWelcomeRule::query()->with('editor:id,name')
                    ->orderByDesc('is_default')->orderBy('intent')->orderBy('template_slug')->orderBy('id')
                    ->get()
            )->resolve($request),
        ]);
    }

    public function storeRule(Request $request, WelcomeRules $rules): JsonResponse
    {
        $data = $this->validatedRule($request, null);

        $rule = WhatsappWelcomeRule::create([...$data, 'updated_by' => $request->user()->id]);
        $rules->flush();

        AdminAuditLogger::log('whatsapp_welcome.rule.create', targetType: $rule,
            summary: "Welcome rule added for {$rule->intent}", meta: ['rule' => $data]);

        return response()->json(['data' => (new WhatsappWelcomeRuleResource($rule->load('editor:id,name')))->resolve($request)], 201);
    }

    public function updateRule(Request $request, int $rule, WelcomeRules $rules): JsonResponse
    {
        $rule = WhatsappWelcomeRule::findOrFail($rule);
        $data = $this->validatedRule($request, $rule);
        $before = $rule->only(array_keys($data));

        $rule->fill([...$data, 'updated_by' => $request->user()->id])->save();
        $rules->flush();

        AdminAuditLogger::log('whatsapp_welcome.rule.update', targetType: $rule,
            summary: "Welcome rule for {$rule->intent} changed", meta: ['before' => $before, 'after' => $data]);

        return response()->json(['data' => (new WhatsappWelcomeRuleResource($rule->load('editor:id,name')))->resolve($request)]);
    }

    public function destroyRule(int $rule, WelcomeRules $rules): JsonResponse
    {
        $rule = WhatsappWelcomeRule::findOrFail($rule);
        if ($rule->is_default) {
            return response()->json(['message' => trans('messages.whatsapp_welcome.default_rule_locked')], 422);
        }

        $snapshot = $rule->only(['intent', 'template_slug', 'topic', 'video_url']);
        $rule->delete();
        $rules->flush();

        AdminAuditLogger::log('whatsapp_welcome.rule.delete', targetType: WhatsappWelcomeRule::class, targetId: $rule->id,
            summary: "Welcome rule for {$snapshot['intent']} deleted", meta: ['rule' => $snapshot]);

        return response()->json(['deleted' => true]);
    }

    public function testRule(Request $request, int $rule, WelcomeRunner $runner): JsonResponse
    {
        $rule = WhatsappWelcomeRule::findOrFail($rule);
        /** @var User $admin */
        $admin = $request->user();
        $request->validate(['phone' => ['nullable', 'string', 'max:64']]);
        $raw = $request->filled('phone') ? $request->input('phone') : $admin->phone;
        $phone = AccountPhone::parse($raw);

        if ($phone === null) {
            throw ValidationException::withMessages(['phone' => trans($raw === null
                ? 'messages.whatsapp_welcome.test_phone_required'
                : 'messages.auth.phone.invalid')]);
        }

        $send = $runner->sendTest($rule, $phone, $admin);

        AdminAuditLogger::log('whatsapp_welcome.rule.test', targetType: $rule,
            summary: "Test welcome sent to {$phone->masked()}",
            meta: ['send' => $send->uuid, 'status' => $send->status, 'reason' => $send->skip_reason, 'error_code' => $send->error_code],
            status: $send->status === WhatsappWelcomeSend::STATUS_SENT ? AdminAuditLog::STATUS_SUCCESS : AdminAuditLog::STATUS_FAILURE);

        return response()->json([
            'data' => (new WhatsappWelcomeSendResource($send->load(['rule', 'requester', 'delivery', 'smsDelivery'])))->resolve($request),
        ]);
    }

    public function checkVideo(Request $request, WelcomeVideoCheck $videos): JsonResponse
    {
        $data = $request->validate(['url' => ['required', 'string', 'max:2048']]);
        $url = WelcomeRules::absoluteUrl($data['url']);

        return response()->json(['url' => $url, ...$videos->check((string) $url, fresh: true)]);
    }

    public function sends(Request $request)
    {
        $request->validate([
            'status' => ['nullable', Rule::in(['all', ...WhatsappWelcomeSend::STATUSES, 'delivered', 'read', 'sms'])],
            'intent' => ['nullable', Rule::in(['all', ...WhatsappWelcomeRule::INTENTS])],
            'kind' => ['nullable', Rule::in(['all', WhatsappWelcomeSend::KIND_WELCOME, WhatsappWelcomeSend::KIND_TEST])],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'user_id' => ['nullable', 'integer', 'min:1'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:'.self::PER_PAGE_MAX],
        ]);

        $query = WhatsappWelcomeSend::query()->with([
            'user:id,name,email', 'requester:id,name', 'rule:id,intent,template_slug,topic', 'delivery', 'smsDelivery',
        ]);

        $status = (string) $request->input('status', 'all');
        match ($status) {
            'all' => null,
            'delivered' => $query->whereHas('delivery', fn (Builder $delivery) => $delivery->whereIn('status', ['delivered', 'read'])),
            'read' => $query->whereHas('delivery', fn (Builder $delivery) => $delivery->where('status', 'read')),
            // Every welcome the SMS fallback looked at, whatever came of it.
            'sms' => $query->whereNotNull('sms_status'),
            default => $query->where('status', $status),
        };

        if (($intent = (string) $request->input('intent', 'all')) !== 'all') {
            $query->where('intent', $intent);
        }
        if (($kind = (string) $request->input('kind', 'all')) !== 'all') {
            $query->where('kind', $kind);
        }
        if ($request->filled('user_id')) {
            $query->where('user_id', (int) $request->input('user_id'));
        }
        if ($request->filled('from')) {
            $query->where('created_at', '>=', Carbon::parse($request->input('from'))->startOfDay());
        }
        if ($request->filled('to')) {
            $query->where('created_at', '<=', Carbon::parse($request->input('to'))->endOfDay());
        }

        return WhatsappWelcomeSendResource::collection(
            $query->orderByDesc('created_at')->orderByDesc('id')
                ->paginate((int) $request->input('per_page', self::PER_PAGE_DEFAULT))
                ->withQueryString()
        );
    }

    public function retrySend(Request $request, int $send): JsonResponse
    {
        $send = WhatsappWelcomeSend::findOrFail($send);
        if ($send->kind !== WhatsappWelcomeSend::KIND_WELCOME || ! $send->retryable()) {
            return response()->json(['message' => trans('messages.whatsapp_welcome.not_retryable')], 409);
        }

        $before = $send->only(['status', 'skip_reason', 'error_code', 'attempts']);
        $send->forceFill([
            'status' => WhatsappWelcomeSend::STATUS_PENDING,
            'skip_reason' => null,
            'attempts' => 0,
            'due_at' => now(),
            'requested_by' => $request->user()->id,
        ])->save();

        AdminAuditLogger::log('whatsapp_welcome.send.retry', targetType: WhatsappWelcomeSend::class, targetId: $send->id,
            summary: "Welcome {$send->uuid} queued again", meta: ['before' => $before]);

        return response()->json([
            'data' => (new WhatsappWelcomeSendResource($send->load(['user:id,name,email', 'requester:id,name', 'rule', 'delivery', 'smsDelivery'])))->resolve($request),
        ]);
    }

    /** @return array<string, mixed> */
    private function validatedRule(Request $request, ?WhatsappWelcomeRule $rule): array
    {
        $creating = $rule === null;
        $location = fn (string $attribute, mixed $value, \Closure $fail) => self::isLocation($value)
            ? null
            : $fail(trans('messages.whatsapp_welcome.location_invalid'));

        $data = $request->validate([
            'intent' => [$creating ? 'required' : 'sometimes', Rule::in(array_diff(WhatsappWelcomeRule::INTENTS, [WhatsappWelcomeRule::DEFAULT_INTENT]))],
            'template_slug' => ['sometimes', 'nullable', 'string', 'max:160'],
            // Finishes "a short tutorial video that shows how to …" inside a
            // Meta template parameter, which refuses line breaks and tabs.
            'topic' => [$creating ? 'required' : 'sometimes', 'string', 'max:120', 'not_regex:/[\r\n\t]/u', 'not_regex:/ {4,}/'],
            'video_url' => [$creating ? 'required' : 'sometimes', 'string', 'max:2048', $location],
            'poster_url' => ['sometimes', 'nullable', 'string', 'max:2048', $location],
            'continue_path' => [$creating ? 'required' : 'sometimes', 'string', 'max:255', 'regex:#\A/?[A-Za-z0-9\-._~/?=&%{}]*\z#'],
            'enabled' => ['sometimes', 'boolean'],
        ]);

        if ($rule?->is_default) {
            if (array_key_exists('intent', $data) && $data['intent'] !== $rule->intent) {
                throw ValidationException::withMessages(['intent' => trans('messages.whatsapp_welcome.default_rule_locked')]);
            }
            if (($data['enabled'] ?? true) === false) {
                throw ValidationException::withMessages(['enabled' => trans('messages.whatsapp_welcome.default_rule_locked')]);
            }
            if (($data['template_slug'] ?? null) !== null) {
                throw ValidationException::withMessages(['template_slug' => trans('messages.whatsapp_welcome.default_rule_locked')]);
            }
            unset($data['intent']);
        }

        $intent = $data['intent'] ?? $rule?->intent;
        $slug = array_key_exists('template_slug', $data) ? $data['template_slug'] : $rule?->template_slug;
        if ($slug !== null && ($intent !== 'template' || ! app(TemplateSourceAttribution::class)->isPublic($slug))) {
            throw ValidationException::withMessages(['template_slug' => trans('messages.whatsapp_welcome.template_invalid')]);
        }

        $key = WhatsappWelcomeRule::matchKey((string) $intent, $slug);
        if (WhatsappWelcomeRule::where('match_key', $key)->when($rule, fn ($query) => $query->whereKeyNot($rule->id))->exists()) {
            throw ValidationException::withMessages(['intent' => trans('messages.whatsapp_welcome.rule_exists')]);
        }

        if (isset($data['video_url']) && ($creating || $data['video_url'] !== $rule->video_url)) {
            $check = app(WelcomeVideoCheck::class)->check((string) WelcomeRules::absoluteUrl($data['video_url']), fresh: true);
            if (! $check['ok']) {
                throw ValidationException::withMessages(['video_url' => self::videoProblem((string) $check['reason'])]);
            }
        }

        if (array_key_exists('continue_path', $data)) {
            $data['continue_path'] = ltrim($data['continue_path'], '/');
        }

        return $data;
    }

    /** What the admin is told when Meta would not be able to fetch a video. */
    /**
     * How the SMS fallback reads for the default rule, and how many billed
     * parts it takes, so the operator sees the cost before switching it on.
     *
     * @return array{text: string, parts: int, characters: int}|null
     */
    private function smsPreview(User $admin): ?array
    {
        $rule = app(WelcomeRules::class)->default();
        if ($rule === null) {
            return null;
        }

        $text = WelcomeSms::text(WelcomeRules::firstName($admin->name), $rule->topic, WelcomeSms::link($rule->video_url, 'general'));

        return [
            'text' => $text,
            'parts' => WelcomeSms::parts($text),
            'characters' => WelcomeSms::characters($text),
        ];
    }

    private static function videoProblem(string $reason): string
    {
        $key = str_starts_with($reason, 'http_') ? 'http' : $reason;

        return trans("messages.whatsapp_welcome.video.{$key}", ['status' => substr($reason, 5)]);
    }

    /** An https URL, or a path on this site such as /video/how-to/clip.mp4. */
    private static function isLocation(mixed $value): bool
    {
        if (! is_string($value) || $value === '' || preg_match('/\s/u', $value) === 1) {
            return false;
        }

        if (str_starts_with($value, '/')) {
            return ! str_starts_with($value, '//');
        }

        return filter_var($value, FILTER_VALIDATE_URL) !== false
            && strtolower((string) parse_url($value, PHP_URL_SCHEME)) === 'https';
    }
}
