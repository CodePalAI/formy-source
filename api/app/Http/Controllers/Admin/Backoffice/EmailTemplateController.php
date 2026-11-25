<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Admin\Backoffice\Concerns\SortsBackofficeLists;
use App\Http\Controllers\Controller;
use App\Http\Resources\Admin\Backoffice\EmailTemplateResource;
use App\Mail\Email\RenderedTemplateMail;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailConsentService;
use App\Service\Email\EmailTemplateRenderer;
use App\Service\Email\EmailTemplateValidator;
use App\Service\Email\EmailTriggerRegistry;
use App\Service\Email\TemplateMailer;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * CRUD for admin-editable email content.
 *
 * Two rules shape the whole controller.
 *
 * Activation is gated on validation, not on the admin's confidence. A template
 * that references a variable its trigger does not provide renders a blank space
 * in a real inbox, and the person who would notice is the customer. So `update`
 * always re-validates, and a template can only reach `active` with no errors.
 *
 * Every content change snapshots the previous state first. Email copy is edited
 * live against production traffic; the useful question after a bad edit is not
 * "what did I change" but "put it back", and that needs the *previous* content
 * stored, not a diff.
 */
class EmailTemplateController extends Controller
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
            'recent' => ['email_templates.updated_at', 'desc'],
            'name' => ['email_templates.name', 'asc'],
            'key' => ['email_templates.key', 'asc'],
            'category' => ['email_templates.category', 'asc'],
        ];
    }

    public function __construct(
        private readonly EmailTemplateValidator $validator,
        private readonly EmailTemplateRenderer $renderer,
    ) {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(Request $request)
    {
        $request->validate([
            'q' => 'nullable|string|max:255',
            'status' => 'nullable|in:'.implode(',', array_merge(['all'], EmailTemplate::STATUSES)),
            'category' => 'nullable|in:'.implode(',', array_merge(['all'], EmailMessage::CATEGORIES)),
            'trigger_key' => 'nullable|string|max:191',
            'per_page' => 'nullable|integer|min:1|max:'.self::PER_PAGE_MAX,
            'sort' => $this->backofficeSortRule(self::sorts()),
        ]);

        $query = EmailTemplate::query()->select('email_templates.*')->with('editor:id,name');

        if ($term = trim((string) $request->input('q'))) {
            // Same case/escape reconciliation as the other backoffice searches.
            $like = '%'.str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $term).'%';
            $operator = $query->getConnection()->getDriverName() === 'pgsql' ? 'ILIKE' : 'LIKE';

            $query->where(function ($inner) use ($like, $operator) {
                $inner->whereRaw("email_templates.name {$operator} ? ESCAPE ?", [$like, '\\'])
                    ->orWhereRaw("email_templates.key {$operator} ? ESCAPE ?", [$like, '\\'])
                    ->orWhereRaw("email_templates.description {$operator} ? ESCAPE ?", [$like, '\\']);
            });
        }

        foreach (['status', 'category', 'trigger_key'] as $filter) {
            $value = (string) $request->input($filter, 'all');

            if ($value !== '' && $value !== 'all') {
                $query->where('email_templates.'.$filter, $value);
            }
        }

        $paginator = $query
            ->tap(fn ($q) => $this->applyBackofficeSort(
                $q,
                $request->input('sort'),
                self::sorts(),
                'recent',
                'email_templates.id',
            ))
            ->paginate((int) $request->input('per_page', self::PER_PAGE_DEFAULT))
            ->withQueryString();

        return EmailTemplateResource::collection($paginator);
    }

    public function show(string $uuid)
    {
        $template = EmailTemplate::query()->where('uuid', $uuid)->with('editor:id,name')->firstOrFail();

        return (new EmailTemplateResource($template))->withContent();
    }

    public function store(Request $request)
    {
        $data = $this->validatePayload($request);

        $template = new EmailTemplate($data);

        // Applied here rather than left to the column defaults, because the
        // validator runs against this in-memory model and a default that only
        // exists in the schema is not set until after the insert — which would
        // make every new template fail validation on its own format and locale.
        $template->body_format ??= EmailTemplate::FORMAT_BLOCKS;
        $template->default_locale ??= config('app.locale', 'he');

        $template->status = EmailTemplate::STATUS_DRAFT;
        $template->created_by = $request->user()->id;
        $template->updated_by = $request->user()->id;
        $template->version = 1;
        $this->stampValidation($template);
        DB::transaction(function () use ($template, $request) {
            $template->save();
            $template->snapshot($request->user()->id, 'נוצר');
        });

        return (new EmailTemplateResource($template))->withContent()
            ->response()
            ->setStatusCode(201);
    }

    public function update(Request $request, string $uuid)
    {
        return DB::transaction(function () use ($uuid, $request) {
            $template = EmailTemplate::query()->where('uuid', $uuid)->lockForUpdate()->firstOrFail();
            $data = $this->validatePayload($request, $template);

            // The key is the contract between this row and the code that sends it.
            // Renaming a system template's key does not break the send loudly; it
            // makes it stop happening.
            if ($template->is_system && ($data['key'] ?? $template->key) !== $template->key) {
                throw ValidationException::withMessages([
                    'key' => __('לא ניתן לשנות את המזהה של תבנית מערכת.'),
                ]);
            }

            $template->snapshot($request->user()->id, $request->input('note'));

            $template->fill($data);
            $template->updated_by = $request->user()->id;
            $template->version = $template->version + 1;
            $this->stampValidation($template);
            $template->save();

            return (new EmailTemplateResource($template->fresh('editor')))->withContent();
        });
    }

    /**
     * Publish or unpublish.
     *
     * Separate from `update` because it is a different decision with a different
     * risk: saving a half-written draft must always work, and publishing must
     * only work when the content actually renders.
     */
    public function updateStatus(Request $request, string $uuid)
    {
        $request->validate([
            'status' => ['required', Rule::in(EmailTemplate::STATUSES)],
        ]);

        $status = (string) $request->input('status');
        $template = DB::transaction(function () use ($request, $uuid, $status) {
            $template = EmailTemplate::query()->where('uuid', $uuid)->lockForUpdate()->firstOrFail();
            $errors = $this->validator->validate($template);
            $this->stampValidation($template, $errors);

            if ($status === EmailTemplate::STATUS_ACTIVE && $errors !== []) {
                $template->save();

                return $template;
            }

            if ($status === EmailTemplate::STATUS_ARCHIVED && $template->is_system) {
                throw ValidationException::withMessages([
                    'status' => __('לא ניתן לארכב תבנית מערכת. השביתו את האוטומציה במקום.'),
                ]);
            }

            $template->status = $status;
            $template->updated_by = $request->user()->id;
            $template->save();

            return $template;
        });

        if ($status === EmailTemplate::STATUS_ACTIVE && $template->validation_errors !== null) {
            throw ValidationException::withMessages([
                'status' => __('לא ניתן להפעיל תבנית עם שגיאות. תקנו אותן תחילה.'),
            ]);
        }

        return (new EmailTemplateResource($template))->withContent();
    }

    public function destroy(string $uuid)
    {
        $template = EmailTemplate::query()->where('uuid', $uuid)->firstOrFail();

        if ($template->is_system) {
            throw ValidationException::withMessages([
                'uuid' => __('לא ניתן למחוק תבנית מערכת.'),
            ]);
        }

        $template->delete();

        return response()->json(['message' => __('התבנית נמחקה.')]);
    }

    /**
     * Render unsaved content.
     *
     * Takes blocks from the request rather than the stored row so the editor can
     * preview an edit before committing to it — previewing what is already saved
     * would answer the wrong question.
     */
    public function preview(Request $request)
    {
        $request->validate([
            'body_format' => ['nullable', Rule::in(EmailTemplate::FORMATS)],
            'category' => ['nullable', Rule::in(EmailMessage::CATEGORIES)],
            'reply_to' => 'nullable|email|max:255',
            'advertising_label_enabled' => 'sometimes|boolean',
            'subject' => 'nullable|string|max:998',
            'preheader' => 'nullable|string|max:255',
            'blocks' => 'nullable|array',
            'html' => 'nullable|string',
            'locale' => 'nullable|string|max:10',
            'trigger_key' => 'nullable|string|max:191',
            'sample_data' => 'nullable|array',
        ]);

        $locale = (string) $request->input('locale', 'he');
        $data = $request->input('sample_data')
            ?: EmailTriggerRegistry::sampleDataFor($request->input('trigger_key'));

        if ($request->input('body_format') === EmailTemplate::FORMAT_HTML) {
            $html = $this->renderer->renderRawHtml((string) $request->input('html', ''), $data);
        } else {
            $html = $this->renderer->renderBlocks(
                $request->input('blocks', []),
                $data,
                $locale,
                (string) $request->input('preheader', ''),
                $request->input('reply_to'),
                $request->input('category'),
            );
        }

        return response()->json([
            'subject' => $this->renderer->labelSubject(
                $this->renderer->renderSubject((string) $request->input('subject', ''), $data),
                $request->input('category'),
                $request->boolean('advertising_label_enabled', true),
            ),
            'html' => $html,
            'locale' => $locale,
        ]);
    }

    /**
     * Send the template to one address, for real.
     *
     * Through the same Mail pipeline as production so the test lands in the
     * ledger with the same headers, tracking and identity. A preview that goes
     * out through a different path proves the preview works, not the email.
     */
    public function test(Request $request, string $uuid, EmailConsentService $consent, TemplateMailer $templates)
    {
        $request->validate([
            'email' => 'required|email',
            'locale' => 'nullable|string|max:10',
        ]);

        $template = EmailTemplate::query()->where('uuid', $uuid)->firstOrFail();
        $email = (string) $request->input('email');
        $unsubscribeUrl = $consent->unsubscribeUrlFor($email, $template->category);
        $oneClickUnsubscribeUrl = $consent->oneClickUnsubscribeUrlFor($email, $template->category);
        $data = collect(EmailTriggerRegistry::sampleDataFor($template->trigger_key))
            ->except(TemplateMailer::GLOBAL_VARIABLE_ROOTS)->all();

        $rendered = $this->renderer->render(
            $template,
            $templates->withGlobals($data, $email, $unsubscribeUrl),
            $request->input('locale'),
        );

        // Human diagnostics bypass the bulk breaker, not recipient consent.
        // Laravel returns null when a MessageSending listener cancels the send.
        $sent = Mail::mailer($templates->mailerName($template))->to($email)->send(new RenderedTemplateMail(
            template: $template,
            renderedSubject: '[בדיקה] '.$rendered['subject'],
            bodyHtml: $rendered['html'],
            locale: $rendered['locale'],
            unsubscribeUrl: $unsubscribeUrl,
            oneClickUnsubscribeUrl: $oneClickUnsubscribeUrl,
            // An administrator testing a template asked for this one email.
            // Without saying so it inherits the conservative default for
            // template mail — proactive — and the transport gate would judge a
            // diagnostic against the recipient's marketing budget.
            initiation: \App\Models\Email\EmailMessage::INITIATION_REQUESTED,
        )) !== null;

        return response()->json([
            'sent' => $sent,
            'message' => $sent
                ? __('נשלח אל :email', ['email' => $email])
                : __('The test email was not sent. Check recipient suppression and email preferences.'),
        ]);
    }

    public function versions(string $uuid)
    {
        $template = EmailTemplate::query()->where('uuid', $uuid)->firstOrFail();

        return response()->json([
            'versions' => $template->versions()->with('author:id,name')->limit(50)->get()
                ->map(fn ($version) => [
                    'version' => $version->version,
                    'note' => $version->note,
                    'status' => $version->status,
                    'body_format' => $version->body_format,
                    'advertising_label_enabled' => $version->advertising_label_enabled,
                    'content' => $version->content,
                    'author' => $version->author?->name,
                    'created_at' => $version->created_at?->toIso8601String(),
                ]),
        ]);
    }

    /**
     * Restore an old version as a new one.
     *
     * Rolling *forward* to old content rather than deleting history: the bad
     * version stays in the log, which is what makes the log trustworthy.
     */
    public function rollback(Request $request, string $uuid)
    {
        $request->validate(['version' => 'required|integer|min:1']);

        return DB::transaction(function () use ($uuid, $request) {
            $template = EmailTemplate::query()->where('uuid', $uuid)->lockForUpdate()->firstOrFail();
            $target = $template->versions()->where('version', (int) $request->input('version'))->firstOrFail();

            $template->snapshot($request->user()->id, __('לפני שחזור לגרסה :v', ['v' => $target->version]));

            $template->content = $target->content;
            $template->body_format = $target->body_format;
            $template->category = $target->category;
            $template->advertising_label_enabled = $target->advertising_label_enabled;
            $template->trigger_key = $target->trigger_key;
            $template->version = $template->version + 1;
            $template->updated_by = $request->user()->id;
            $this->stampValidation($template);
            $template->save();

            return (new EmailTemplateResource($template))->withContent();
        });
    }

    /**
     * Everything the editor needs to offer choices, in one call.
     */
    public function options()
    {
        return response()->json([
            'triggers' => collect(EmailTriggerRegistry::all())
                ->map(fn ($trigger, $key) => [
                    'key' => $key,
                    'label' => $trigger['label'],
                    'description' => $trigger['description'] ?? null,
                    'category' => $trigger['category'],
                    'variables' => EmailTriggerRegistry::variablesFor($key),
                ])
                ->values(),
            'categories' => EmailMessage::CATEGORIES,
            'advertising_label' => [
                'text' => trim((string) config('email.advertising_label.text', '')),
                'categories' => EmailTemplateRenderer::advertisingCategories(),
            ],
            'statuses' => EmailTemplate::STATUSES,
            'formats' => EmailTemplate::FORMATS,
            'block_types' => \App\Service\Email\EmailBlockRenderer::TYPES,
            'global_variables' => EmailTriggerRegistry::GLOBAL_VARIABLES,
        ]);
    }

    private function validatePayload(Request $request, ?EmailTemplate $existing = null): array
    {
        $rules = [
            'key' => [
                $existing ? 'sometimes' : 'required',
                'string',
                'max:191',
                'regex:/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/',
                // Deliberately *not* scoped to non-deleted rows. The ledger
                // records `template_key` as a string so a message sent last
                // year still names its template after the row is gone; letting
                // a new template claim a retired key would silently merge two
                // different emails in every per-template statistic.
                Rule::unique('email_templates', 'key')->ignore($existing?->id),
            ],
            'name' => [$existing ? 'sometimes' : 'required', 'string', 'max:191'],
            'description' => 'nullable|string|max:1000',
            'category' => [$existing ? 'sometimes' : 'required', Rule::in(EmailMessage::CATEGORIES)],
            'advertising_label_enabled' => 'sometimes|boolean',
            'trigger_key' => ['nullable', Rule::in(EmailTriggerRegistry::keys())],
            'body_format' => ['nullable', Rule::in(EmailTemplate::FORMATS)],
            'content' => [$existing ? 'sometimes' : 'required', 'array'],
            'default_locale' => 'nullable|string|max:10',
            'from_name' => 'nullable|string|max:191',
            'from_email' => ['nullable', 'email', 'max:191', function (string $attribute, mixed $value, \Closure $fail): void {
                $policy = app(\App\Service\Email\SenderDomainPolicy::class);
                if (is_string($value) && $value !== '' && ! $policy->allows($value)) {
                    $fail($policy->domains() === []
                        ? 'לא הוגדר דומיין שולח מורשה: הגדירו FORMY_EMAIL_ALLOWED_SENDER_DOMAINS או MAIL_FROM_ADDRESS.'
                        : sprintf('כתובת השולח חייבת להיות בדומיין %s.', implode(', ', $policy->domains())));
                }
            }],
            'reply_to' => 'nullable|email|max:191',
            'note' => 'nullable|string|max:191',
        ];

        $data = $request->validate($rules);
        unset($data['note']);

        return $data;
    }

    /**
     * Record what the validator currently thinks, without deciding anything.
     *
     * Stored on every save so the list view can show a broken template as broken
     * without re-rendering every row, and so an activation attempt is checking a
     * fresh result rather than one from an earlier edit.
     */
    private function stampValidation(EmailTemplate $template, ?array $errors = null): void
    {
        $errors ??= $this->validator->validate($template);

        $template->validation_errors = $errors ?: null;
        $template->last_validated_at = now();

        // A template that has gone invalid cannot stay live. Leaving it active
        // would mean the gate only applies to people who use the button.
        if ($errors !== [] && $template->status === EmailTemplate::STATUS_ACTIVE) {
            $template->status = EmailTemplate::STATUS_DRAFT;
        }
    }
}
