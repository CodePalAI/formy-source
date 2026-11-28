<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Admin\Backoffice\Concerns\SortsBackofficeLists;
use App\Http\Controllers\Controller;
use App\Http\Resources\Admin\Backoffice\EmailAutomationResource;
use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailTemplate;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Email\EmailAutomationFunnel;
use App\Service\Email\EmailConditionRegistry;
use App\Service\Email\EmailConversionTracker;
use App\Service\Email\EmailTriggerRegistry;
use App\Service\Email\Recovery\RecoveryPurpose;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;

/**
 * The journeys, and what they are doing right now.
 *
 * The screen this backs answers three questions an operator used to have to
 * ask Make.com support: what is scheduled to go out, why did this person get
 * this email, and what happens if I change it. The funnel on the show endpoint
 * is the second one — it reports, per step, how many runs reached it and how
 * many were stopped there by a condition, which is the only way to notice that
 * a journey has been quietly sending nothing for a month.
 *
 * `is_system` automations are the ten shipped as JSON. They can be paused,
 * promoted and edited, but not deleted: the next import would recreate them and
 * the delete would read as data loss when it was really a no-op.
 */
class EmailAutomationController extends Controller
{
    use SortsBackofficeLists;

    public const PER_PAGE_DEFAULT = 25;
    public const PER_PAGE_MAX = 100;

    /**
     * @return array<string, array{0: string|\Closure, 1: string}>
     */
    public static function sorts(): array
    {
        return [
            'newest' => ['email_automations.created_at', 'desc'],
            'oldest' => ['email_automations.created_at', 'asc'],
            'name' => ['email_automations.name', 'asc'],
        ];
    }

    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(Request $request)
    {
        $request->validate([
            'q' => 'nullable|string|max:255',
            'status' => 'nullable|in:'.implode(',', array_merge(['all'], EmailAutomation::STATUSES)),
            'trigger' => 'nullable|string|max:100',
            'per_page' => 'nullable|integer|min:1|max:'.self::PER_PAGE_MAX,
            'sort' => $this->backofficeSortRule(self::sorts()),
        ]);

        $query = EmailAutomation::query()
            ->select('email_automations.*')
            ->with(['steps', 'creator:id,name,email', 'customizer:id,name'])
            ->withCount([
                'runs',
                'runs as active_runs_count' => fn ($q) => $q->where('status', EmailAutomationRun::STATUS_ACTIVE),
            ]);

        if ($term = trim((string) $request->input('q'))) {
            $query->where(function ($q) use ($term) {
                $q->where('name', 'like', '%'.$term.'%')
                    ->orWhere('key', 'like', '%'.$term.'%')
                    ->orWhere('description', 'like', '%'.$term.'%');
            });
        }

        if (($status = (string) $request->input('status', 'all')) !== 'all' && $status !== '') {
            $query->where('status', $status);
        }

        if ($trigger = trim((string) $request->input('trigger'))) {
            $query->where('trigger_event', $trigger);
        }

        $this->applyBackofficeSort(
            $query,
            $request->input('sort'),
            self::sorts(),
            'newest',
            'email_automations.id',
        );

        return EmailAutomationResource::collection(
            $query->paginate((int) $request->input('per_page', self::PER_PAGE_DEFAULT))->withQueryString()
        );
    }

    /**
     * Counts per status, for the tabs above the list.
     */
    public function summary()
    {
        $byStatus = EmailAutomation::query()
            ->groupBy('status')
            ->selectRaw('status, count(*) as aggregate')
            ->pluck('aggregate', 'status')
            ->all();

        return response()->json([
            'total' => array_sum($byStatus),
            'by_status' => collect(EmailAutomation::STATUSES)
                ->mapWithKeys(fn (string $status) => [$status => (int) ($byStatus[$status] ?? 0)])
                ->all(),
            'active_runs' => EmailAutomationRun::query()
                ->where('status', EmailAutomationRun::STATUS_ACTIVE)
                ->count(),
            'due_now' => EmailAutomationRun::query()->due()->count(),
        ]);
    }

    /**
     * Everything the builder needs to render its dropdowns.
     *
     * Triggers, conditions and templates come from the same registries the
     * engine reads, so a UI that offers an option is offering one that will
     * actually resolve at send time.
     */
    public function options()
    {
        return response()->json([
            'triggers' => collect(EmailTriggerRegistry::all())
                ->map(fn (array $trigger, string $key) => [
                    'key' => $key,
                    'label' => $trigger['label'],
                    'description' => $trigger['description'] ?? null,
                    'category' => $trigger['category'],
                    'variables' => collect($trigger['variables'] ?? [])
                        ->map(fn (array $v, string $name) => [
                            'key' => $name,
                            'label' => $v['label'],
                            'sample' => $v['sample'] ?? null,
                        ])->values(),
                ])->values(),
            'conditions' => collect(EmailConditionRegistry::all())
                ->map(fn (array $condition, string $key) => [
                    'key' => $key,
                    'label' => $condition['label'],
                    'description' => $condition['description'] ?? null,
                ])->values(),
            'templates' => EmailTemplate::query()
                ->whereIn('status', [EmailTemplate::STATUS_ACTIVE, EmailTemplate::STATUS_DRAFT])
                ->orderBy('key')
                ->get(['key', 'name', 'category', 'status'])
                ->map(fn (EmailTemplate $t) => [
                    'key' => $t->key,
                    'name' => $t->name,
                    'category' => $t->category,
                    'status' => $t->status,
                ]),
            'statuses' => EmailAutomation::STATUSES,
            'reentry_policies' => EmailAutomation::REENTRY_POLICIES,
            'default_goal_window_hours' => EmailConversionTracker::DEFAULT_WINDOW_HOURS,
            // So the editor can name the window an automation inherits rather
            // than hardcoding hours that config is free to change.
            'default_quiet_hours' => [
                'start' => config('email.send_window.quiet_start'),
                'end' => config('email.send_window.quiet_end'),
            ],
            'step_types' => EmailAutomationStep::TYPES,
        ]);
    }

    public function show(string $uuid)
    {
        $automation = EmailAutomation::query()
            ->with(['steps', 'creator:id,name,email', 'customizer:id,name'])
            ->where('uuid', $uuid)
            ->firstOrFail();

        $funnel = $this->funnel($automation);

        return (new EmailAutomationResource($automation))
            ->additional(['meta' => [
                'funnel' => $funnel['steps'],
                'conversion' => Arr::except($funnel, 'steps'),
            ]]);
    }

    public function store(Request $request)
    {
        $data = $this->validatePayload($request);

        $automation = DB::transaction(function () use ($data, $request) {
            $automation = EmailAutomation::create([
                'key' => $data['key'],
                'name' => $data['name'],
                'description' => $data['description'] ?? null,
                'trigger_event' => $data['trigger_event'],
                'trigger_filters' => $data['trigger_filters'] ?? null,
                'recovery_purpose' => $data['recovery_purpose'] ?? null,
                'exit_events' => $data['exit_events'] ?? null,
                'goal_event' => $data['goal_event'] ?? null,
                'goal_window_hours' => $data['goal_window_hours'] ?? null,
                'reentry_policy' => $data['reentry_policy'],
                'quiet_hours' => $data['quiet_hours'],
                // Never straight to active. A journey nobody has previewed is a
                // journey nobody has read, and it would start mailing on save.
                'status' => EmailAutomation::STATUS_DRAFT,
                'is_system' => false,
                'created_by' => $request->user()->id,
            ]);

            $this->syncSteps($automation, $data['steps']);

            return $automation;
        });

        return (new EmailAutomationResource($automation->fresh(['steps', 'creator', 'customizer'])))
            ->response()
            ->setStatusCode(201);
    }

    public function update(Request $request, string $uuid)
    {
        $automation = EmailAutomation::query()->where('uuid', $uuid)->firstOrFail();
        $data = $this->validatePayload($request, $automation);

        DB::transaction(function () use ($automation, $data) {
            $automation = EmailAutomation::query()->whereKey($automation->id)->lockForUpdate()->firstOrFail();
            $this->syncSteps($automation, $data['steps']);

            $automation->update([
                'key' => $data['key'],
                'name' => $data['name'],
                'description' => $data['description'] ?? null,
                'trigger_event' => $data['trigger_event'],
                'trigger_filters' => array_key_exists('trigger_filters', $data)
                    ? $data['trigger_filters']
                    : $automation->trigger_filters,
                'recovery_purpose' => array_key_exists('recovery_purpose', $data)
                    ? $data['recovery_purpose']
                    : $automation->recovery_purpose,
                'exit_events' => $data['exit_events'] ?? null,
                'goal_event' => $data['goal_event'] ?? null,
                'goal_window_hours' => $data['goal_window_hours'] ?? null,
                'reentry_policy' => $data['reentry_policy'],
                'quiet_hours' => $data['quiet_hours'],
            ]);

            // A shipped journey that has been edited here is now divergent from
            // the JSON file the importer reads. Marking it means the next
            // deploy reports it and leaves it alone instead of quietly undoing
            // this edit — see ImportEmailAutomations.
            if ($automation->is_system) {
                $automation->forceFill([
                    'customized_at' => now(),
                    'customized_by' => auth()->id(),
                ])->save();
            }
        });

        return new EmailAutomationResource($automation->fresh(['steps', 'creator', 'customizer']));
    }

    /**
     * Put a shipped journey back to the definition in its JSON file.
     *
     * The counterpart to the customisation marker. Without this the only way
     * out of a divergent state is to reproduce the shipped steps by hand, and
     * the importer's `--force` is a blunt instrument that does every journey at
     * once. Nothing is destroyed that is not already in version control.
     */
    public function restoreShipped(string $uuid)
    {
        $automation = EmailAutomation::query()->where('uuid', $uuid)->firstOrFail();

        if (! $automation->is_system) {
            return response()->json([
                'message' => 'רק רצף מובנה ניתן לשחזור מהגדרת המקור.',
            ], 422);
        }

        // The key regex forbids slashes, but this path is built from stored
        // data and read off disk, so it is checked rather than trusted.
        $relative = 'database/email-automations/'.$automation->key.'.json';

        if (basename($relative) !== $automation->key.'.json' || ! File::exists(base_path($relative))) {
            return response()->json([
                'message' => 'לא נמצא קובץ הגדרה עבור הרצף הזה.',
            ], 422);
        }

        $exit = Artisan::call('email:automations:import', [
            '--path' => $relative,
            '--force' => true,
        ]);

        if ($exit !== 0) {
            return response()->json([
                'message' => trim(Artisan::output()) ?: 'שחזור הרצף נכשל. ייתכן שקובץ ההגדרה חסר.',
                'output' => trim(Artisan::output()),
            ], 422);
        }

        AdminAuditLogger::log(
            action: 'email.automation.restored',
            actor: auth()->user(),
            targetType: 'email_automation',
            targetId: (string) $automation->uuid,
            summary: 'שחזור רצף מובנה להגדרת המקור: '.$automation->name,
        );

        return new EmailAutomationResource(
            $automation->fresh(['steps', 'creator', 'customizer'])
        );
    }

    /**
     * Move between draft, shadow, active and paused.
     *
     * Separate from `update` because it is the only mutation with an immediate
     * effect on real inboxes, and because it is the one an operator reaches for
     * in a hurry — pausing a journey that is misfiring should not require
     * re-submitting its steps.
     */
    public function status(Request $request, string $uuid)
    {
        $data = $request->validate([
            'status' => 'required|in:'.implode(',', EmailAutomation::STATUSES),
        ]);

        $automation = EmailAutomation::query()->with('steps')->where('uuid', $uuid)->firstOrFail();

        if ($data['status'] === EmailAutomation::STATUS_ACTIVE && $automation->steps->isEmpty()) {
            return response()->json([
                'message' => 'לא ניתן להפעיל רצף ללא שלבים.',
            ], 422);
        }

        $automation->update(['status' => $data['status']]);

        return new EmailAutomationResource($automation->fresh(['steps', 'creator', 'customizer']));
    }

    /**
     * Delete a journey and stop whatever it had in flight.
     *
     * Soft-deleting the automation alone would leave active runs pointing at a
     * journey that no longer appears anywhere, still due, still sending. The
     * runs are ended with a reason instead of deleted, so the ledger rows they
     * produced keep their explanation.
     */
    public function destroy(string $uuid)
    {
        $automation = EmailAutomation::query()->where('uuid', $uuid)->firstOrFail();

        if ($automation->is_system) {
            return response()->json([
                'message' => 'רצף מובנה לא ניתן למחיקה. אפשר להשהות אותו במקום.',
            ], 422);
        }

        DB::transaction(function () use ($automation) {
            $automation = EmailAutomation::query()->whereKey($automation->id)->lockForUpdate()->firstOrFail();
            $automation->runs()
                ->where('status', EmailAutomationRun::STATUS_ACTIVE)
                ->update([
                    'status' => EmailAutomationRun::STATUS_EXITED,
                    'exit_reason' => 'automation_deleted',
                    'next_run_at' => null,
                    'completed_at' => now(),
                ]);

            $automation->delete();
        });

        return response()->json(['deleted' => true]);
    }

    /**
     * The runs a journey has opened, newest first.
     */
    public function runs(Request $request, string $uuid)
    {
        $request->validate([
            'status' => 'nullable|in:'.implode(',', array_merge(['all'], EmailAutomationRun::STATUSES)),
            'per_page' => 'nullable|integer|min:1|max:'.self::PER_PAGE_MAX,
        ]);

        $automation = EmailAutomation::query()->where('uuid', $uuid)->firstOrFail();

        $query = $automation->runs()
            ->with('user:id,name,email')
            ->orderByDesc('id');

        if (($status = (string) $request->input('status', 'all')) !== 'all' && $status !== '') {
            $query->where('status', $status);
        }

        $runs = $query->paginate((int) $request->input('per_page', self::PER_PAGE_DEFAULT))->withQueryString();

        $runs->getCollection()->transform(fn (EmailAutomationRun $run) => [
            'id' => $run->id,
            'email' => $run->email,
            'user' => $run->user ? ['id' => $run->user->id, 'name' => $run->user->name] : null,
            'status' => $run->status,
            'current_position' => $run->current_position,
            'exit_reason' => $run->exit_reason,
            'next_run_at' => $run->next_run_at?->toIso8601String(),
            'completed_at' => $run->completed_at?->toIso8601String(),
            'created_at' => $run->created_at?->toIso8601String(),
        ]);

        return $runs;
    }

    /**
     * Put a failed run back on the road.
     *
     * A failed run is terminal: the step that broke stays broken, and nothing
     * retries it. Usually the cause is external and now fixed — a template that
     * was archived, a breaker that was open, a provider that was down — and the
     * customer is still sitting there without their email.
     *
     * The position is rewound to the step that failed, not to the start, so a
     * retry does not re-send the mail that already went out. Everything the
     * engine normally checks still applies: conditions are re-evaluated, the
     * window still holds it, the breaker still holds it.
     */
    public function retryRun(string $uuid, int $runId)
    {
        $automation = EmailAutomation::query()->where('uuid', $uuid)->firstOrFail();

        $run = DB::transaction(function () use ($automation, $runId) {
            $automation = EmailAutomation::query()->whereKey($automation->id)->lockForUpdate()->firstOrFail();
            $run = $automation->runs()->whereKey($runId)->lockForUpdate()->firstOrFail();

            if ($run->status !== EmailAutomationRun::STATUS_FAILED) {
                abort(422, 'אפשר לנסות מחדש רק ריצה שנכשלה.');
            }

            // Failure retains the step's position, not the next step's.
            $run->update([
                'status' => EmailAutomationRun::STATUS_ACTIVE,
                'exit_reason' => null,
                'completed_at' => null,
                'next_run_at' => now(),
            ]);

            return $run;
        });

        AdminAuditLogger::log(
            action: 'email.automation.run_retried',
            actor: auth()->user(),
            targetType: 'email_automation_run',
            targetId: (string) $run->id,
            summary: 'ניסיון חוזר לריצה ברצף '.$automation->name,
            meta: ['automation' => $automation->key, 'position' => $run->current_position],
        );

        return response()->json([
            'id' => $run->id,
            'status' => $run->status,
            'current_position' => $run->current_position,
            'next_run_at' => $run->next_run_at?->toIso8601String(),
        ]);
    }

    /**
     * How far runs actually get.
     *
     * Reach is cumulative — a run sitting on step 3 reached steps 1 and 2 — so
     * the drop between two rows is the number of people a step stopped. A send
     * step whose reach is high and whose sent count is near zero is a condition
     * that never passes, which is the failure mode that hides longest.
     */
    /**
     * Delegated to the funnel service so the console, the API and any future
     * report all read the same numbers. It used to live here, which meant the
     * only way to see a journey's funnel was to open the page.
     */
    private function funnel(EmailAutomation $automation): array
    {
        return app(EmailAutomationFunnel::class)->forAutomation($automation);
    }

    /**
     * @return array{key: string, name: string, description: ?string, trigger_event: string, trigger_filters: ?array, exit_events: ?array, reentry_policy: string, steps: array}
     */
    private function validatePayload(Request $request, ?EmailAutomation $existing = null): array
    {
        $unique = 'unique:email_automations,key'.($existing ? ','.$existing->id : '');

        $data = $request->validate([
            'key' => ['required', 'string', 'max:100', 'regex:/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/', $unique],
            'name' => 'required|string|max:191',
            'description' => 'nullable|string|max:2000',
            'trigger_event' => ['required', 'string', function ($attribute, $value, $fail) {
                if (! EmailTriggerRegistry::exists($value)) {
                    $fail('הטריגר אינו מוכר למערכת.');
                }
            }],
            'trigger_filters' => 'nullable|array',
            // Which stuck-user slot this journey fills. Null is the norm and
            // means the recovery rules — contact ceilings, slot accounting,
            // the manual-send handshake — simply do not apply to it.
            'recovery_purpose' => ['nullable', 'string', function ($attribute, $value, $fail) {
                if (RecoveryPurpose::tryFromValue($value) === null) {
                    $fail('מטרת השחזור אינה מוכרת למערכת.');
                }
            }],
            'exit_events' => 'nullable|array',
            'exit_events.*' => ['string', function ($attribute, $value, $fail) {
                if (! EmailTriggerRegistry::exists($value)) {
                    $fail('אירוע יציאה אינו מוכר למערכת.');
                }
            }],
            // What this journey claims to cause. Declared in advance on
            // purpose: a goal chosen after seeing the numbers can be chosen to
            // make any journey look successful.
            'goal_event' => ['nullable', 'string', function ($attribute, $value, $fail) {
                if (! EmailTriggerRegistry::exists($value)) {
                    $fail('אירוע היעד אינו מוכר למערכת.');
                }
            }],
            'goal_window_hours' => 'nullable|integer|min:1|max:'.(24 * 90),
            'reentry_policy' => 'required|in:'.implode(',', EmailAutomation::REENTRY_POLICIES),
            // Omitted entirely means "inherit the global window". `enabled:
            // false` is the only way to say a journey has no quiet hours of
            // its own, because a null start is indistinguishable from unset.
            'quiet_hours' => 'nullable|array',
            'quiet_hours.enabled' => 'nullable|boolean',
            'quiet_hours.start' => 'nullable|integer|min:0|max:23',
            'quiet_hours.end' => 'nullable|integer|min:0|max:23',
            'steps' => 'required|array|min:1|max:20',
            'steps.*.type' => 'required|in:'.implode(',', EmailAutomationStep::TYPES),
            'steps.*.template_key' => 'nullable|string|max:100',
            'steps.*.wait_minutes' => 'nullable|integer|min:1|max:'.(60 * 24 * 365),
            'steps.*.conditions' => 'nullable|array',
            'steps.*.conditions.*' => ['string', function ($attribute, $value, $fail) {
                if (! EmailConditionRegistry::exists($value)) {
                    $fail('התנאי אינו מוכר למערכת.');
                }
            }],
        ]);

        $templateKeys = EmailTemplate::query()->pluck('key')->all();

        foreach ($data['steps'] as $index => $step) {
            $field = "steps.$index";

            if ($step['type'] === EmailAutomationStep::TYPE_SEND) {
                // A send step with no template is the one mistake that produces
                // silence rather than an error at run time.
                if (empty($step['template_key'])) {
                    abort(422, "שלב שליחה חייב לכלול תבנית (שלב ".($index + 1).").");
                }
                if (! in_array($step['template_key'], $templateKeys, true)) {
                    abort(422, "התבנית \"{$step['template_key']}\" לא קיימת (שלב ".($index + 1).").");
                }
            }

            if ($step['type'] === EmailAutomationStep::TYPE_WAIT && empty($step['wait_minutes'])) {
                abort(422, "שלב המתנה חייב לכלול משך (שלב ".($index + 1).").");
            }

            if ($step['type'] === EmailAutomationStep::TYPE_CONDITION && empty($step['conditions'])) {
                abort(422, "שלב תנאי חייב לכלול לפחות תנאי אחד (שלב ".($index + 1).").");
            }

            unset($field);
        }

        // The funnel counts a step's sends by template key, because that is
        // what the ledger records. Two send steps sharing a template would
        // therefore report each other's numbers — both rows showing the sum,
        // and every conversion counted twice. Rejected here rather than
        // silently mis-reported later.
        $sendTemplates = array_column(
            array_filter($data['steps'], fn ($s) => $s['type'] === EmailAutomationStep::TYPE_SEND),
            'template_key',
        );
        $duplicate = array_diff_assoc($sendTemplates, array_unique($sendTemplates));

        if ($duplicate !== []) {
            abort(422, "התבנית \"".reset($duplicate)."\" מופיעה ביותר משלב שליחה אחד. כל שלב צריך תבנית משלו כדי שהנתונים יהיו נכונים.");
        }

        $data['key'] = Str::lower($data['key']);
        $data['quiet_hours'] = $this->normaliseQuietHours($data['quiet_hours'] ?? null);

        return $data;
    }

    /**
     * Reduce the submitted window to one of three unambiguous shapes.
     *
     * `null` inherits the global window, `['enabled' => false]` opts out, and a
     * start/end pair overrides it. Anything else is rejected rather than
     * stored: a window with only a start silently takes its end from the global
     * config, which reads in the UI as a setting that did not save.
     *
     * @param  array<string, mixed>|null  $window
     * @return array<string, mixed>|null
     */
    private function normaliseQuietHours(?array $window): ?array
    {
        if ($window === null || $window === []) {
            return null;
        }

        if (array_key_exists('enabled', $window) && $window['enabled'] === false) {
            return ['enabled' => false];
        }

        $start = $window['start'] ?? null;
        $end = $window['end'] ?? null;

        if ($start === null && $end === null) {
            return null;
        }

        if ($start === null || $end === null) {
            abort(422, 'שעות שקט חייבות לכלול שעת התחלה ושעת סיום, או להישאר ריקות כדי לרשת את הגדרת המערכת.');
        }

        // A window that starts and ends at the same hour is either "always
        // quiet" or "never quiet" depending on how it is read. Neither is what
        // anyone means, so it is refused rather than guessed.
        if ((int) $start === (int) $end) {
            abort(422, 'שעת ההתחלה ושעת הסיום של שעות השקט חייבות להיות שונות.');
        }

        return ['enabled' => true, 'start' => (int) $start, 'end' => (int) $end];
    }

    /**
     * Replace a journey's steps wholesale.
     *
     * Positions are renumbered from the submitted order rather than trusted
     * from the payload, because a run's `current_position` is an index into
     * this sequence and a gap or a duplicate would strand it.
     */
    private function syncSteps(EmailAutomation $automation, array $steps): void
    {
        $definitions = [];
        foreach (array_values($steps) as $index => $step) {
            $definitions[] = [
                'position' => $index + 1,
                'type' => $step['type'],
                'template_key' => $step['type'] === EmailAutomationStep::TYPE_SEND
                    ? $step['template_key']
                    : null,
                'wait_minutes' => $step['type'] === EmailAutomationStep::TYPE_WAIT
                    ? (int) $step['wait_minutes']
                    : null,
                'conditions' => $step['conditions'] ?? null,
            ];
        }

        $automation->replaceSteps($definitions);
    }
}
