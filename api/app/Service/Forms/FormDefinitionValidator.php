<?php

namespace App\Service\Forms;

use App\Http\Requests\Workspace\CustomDomainRequest;
use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Rules\CustomSlugRule;
use App\Rules\FormPropertiesRule;
use App\Rules\MaxMentionTextLength;
use App\Rules\PropertyValidators\RememberOnDevicePropertyValidator;
use App\Service\Forms\Computed\ComputedDisplay;
use App\Service\AI\FormChat\FormChatOutputValidator;
use App\Service\Payments\PaymentBlock;
use App\Service\Payments\PaymentFormConflicts;
use App\Service\Plans\PlanPolicy;
use App\Service\Privacy\FormPrivacyPolicy;
use Illuminate\Validation\ValidationException;
use Illuminate\Contracts\Validation\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Support\Facades\Validator as ValidatorFactory;
use Illuminate\Support\Str;
use App\Rules\CssOnlyRule;
use Stevebauman\Purify\Facades\Purify;

final class FormDefinitionValidator
{
    private array $data = [];

    /**
     * Pro-only flags that were silently coerced away in `prepareForValidation`
     * because the target workspace lacks the matching plan feature. Each entry
     * maps a scenario `code` to its feature key so the controller can build a
     * `plan_strip_warnings` payload identical to `PlanPolicy::buildLimitWarning`.
     *
     * Recorded only when the *incoming* value differed from the coerced value,
     * so toggling a flag that was already off does not generate noise.
     *
     * @var array<int, array{code:string, feature:string}>
     */
    public array $planStripWarnings = [];
    private array $rawRepeaterMoveData = [];

    /**
     * The only keys the app reads back: the editor's SEO panel writes the four
     * `page_*` ones, and `site_name` (no UI, settable through the API) names the
     * logo in the public form's `alt` text — see `OpenForm.vue` /
     * `OpenFormFocused.vue`. Anything else in the payload is dropped: `seo_meta`
     * is a free-form JSON column, so without a whitelist a client could park
     * arbitrary (unbounded) data on every form it owns.
     */
    private const SEO_META_TEXT_LIMITS = [
        'page_title' => 120,
        'page_description' => 320,
        'site_name' => 255,
    ];

    private const SEO_META_URL_KEYS = ['page_thumbnail', 'page_favicon'];

    /**
     * `page_thumbnail` becomes an `og:image` and `page_favicon` becomes a
     * `<link rel="icon">` on the public form page, so the scheme has to be
     * constrained — `javascript:` and `data:` have no business there.
     */
    private const SEO_META_URL_PATTERN = '/^(https?:\/\/|\/)[^\s<>"\']+$/i';

    public function __construct(
        private readonly ?Form $form,
        private readonly ?Workspace $workspace,
    ) {
    }

    public function normalize(array $data): array
    {
        $this->rawRepeaterMoveData = $data;
        $this->planStripWarnings = [];

        if (isset($data['title']) && is_string($data['title'])) {
            $data['title'] = Str::substr(trim($data['title']), 0, 255);
        }

        if (array_key_exists('seo_meta', $data)) {
            $data['seo_meta'] = $this->normalizeSeoMeta($data['seo_meta']);
        }

        // A stored domain that is no longer one Formy serves for this
        // workspace is let go rather than refused, so it never blocks other
        // edits. A new or changed one is judged in validateCustomDomain().
        if (array_key_exists('custom_domain', $data)) {
            $domain = is_string($data['custom_domain']) ? trim($data['custom_domain']) : $data['custom_domain'];
            $data['custom_domain'] = $domain === '' ? null : $domain;
            if ($data['custom_domain'] !== null
                && $data['custom_domain'] === $this->form?->custom_domain
                && !FormCustomDomainPolicy::verified($data['custom_domain'], $this->resolveWorkspaceForGating())) {
                $data['custom_domain'] = null;
            }
        }

        if (isset($data['analytics']) && is_array($data['analytics']) && array_key_exists('tracking_id', $data['analytics'])) {
            $data['analytics']['tracking_id'] = FormAnalyticsPolicy::normalizeTrackingId(
                is_string($data['analytics']['provider'] ?? null) ? $data['analytics']['provider'] : null,
                $data['analytics']['tracking_id'],
            );
        }

        // Page background, brand opt-outs and the PDF letterhead are cleaned
        // to their one shape (or dropped) rather than refused, like the other
        // design settings: the editor, an import, the API and the AI assistant
        // all write here, and none of them should fail a save over a stray key.
        FormBrand::normalizeFormPayload($data);

        if (! config('formy.upstream_v2.auto_next', false) && isset($data['settings']) && is_array($data['settings'])) {
            unset($data['settings']['auto_next']);
        }

        if (isset($data['properties']) && is_array($data['properties'])) {
            $this->assertRepeaterContractVersion($data);
            $data['properties'] = array_map(function ($property) {
                if (! is_array($property)) {
                    return $property;
                }

                if (isset($property['name']) && is_string($property['name'])) {
                    $property['name'] = trim(strip_tags($property['name']));
                }

                // Two ways to answer off the list, on one question. The editor
                // keeps them apart, but a form written before that was true, or
                // through the API, an import or the AI generator, can carry
                // both. Coerced rather than refused: failing the save would
                // block an edit the author made somewhere else entirely, on a
                // form they did not break.
                if (in_array($property['type'] ?? null, ['select', 'multi_select'], true)
                    && filter_var($property['allow_creation'] ?? false, FILTER_VALIDATE_BOOLEAN)
                    && filter_var($property['allow_other'] ?? false, FILTER_VALIDATE_BOOLEAN)) {
                    $property['allow_creation'] = false;
                }

                if (isset($property['help']) && is_string($property['help'])) {
                    $property['help'] = Purify::clean($property['help']);
                    if (strip_tags($property['help']) === '') {
                        $property['help'] = null;
                    }
                }
                $property = $this->normalizeRepeaterChildren($property);
                $property = $this->normalizeSelectOptionIds($property);
                $property = $this->sanitizeUpstreamV2Property($property);

                return $property;
            }, $data['properties']);

            $data['properties'] = $this->sanitizeOvernightBehavior($data['properties']);
        }

        // Text block content, the description and repeater fields' help are
        // owner HTML that the editor and the backoffice render as well as the
        // public page, so they are stored purified like `help` above.
        $data = FormRichTextPurifier::purify($data);

        if (array_key_exists('ending_rules', $data)) {
            $data['ending_rules'] = $this->sanitizeEndingRules($data['ending_rules']);
        }

        // Plan cleanup must not turn a secret/generated field into an eligible
        // browser-saving field before the property rules can reject the conflict.
        $rememberErrors = [];
        $rememberValidator = new RememberOnDevicePropertyValidator();
        foreach (is_array($data['properties'] ?? null) ? $data['properties'] : [] as $index => $property) {
            if (!is_array($property)) {
                continue;
            }
            foreach ($rememberValidator->validate($property, $index, []) as $key => $message) {
                $rememberErrors["properties.{$index}.{$key}"] = $message;
            }
        }
        if ($rememberErrors !== []) {
            throw ValidationException::withMessages($rememberErrors);
        }

        // Sanitize Pro-only fields when the target workspace is Free. We
        // strip / coerce client-supplied values *before* validation so the
        // FormCleaner read-time fallback is never the only thing standing
        // between a Free user and a Pro feature. This is the write-time gate
        // that backs the FE locked-state UX in workspaces/settings/* and the
        // form editor. The shared coercion helper also powers the duplicate
        // / move flows so all write paths emit identical plan_strip_warnings.
        $workspace = $this->resolveWorkspaceForGating();
        if ($workspace) {
            $this->planStripWarnings = array_merge(
                $this->planStripWarnings,
                PlanPolicy::coerceProFormFlags($data, $workspace),
                FormBrand::gateLetterheadWrite($data, $this->form, $workspace),
            );
            $this->assertRepeatableGroupsAllowed($data, $workspace);
        }

        return $this->data = $data;
    }

    public function validate(array $data): array
    {
        $validator = ValidatorFactory::make($this->normalize($data), $this->rules(), $this->messages());
        $this->withValidator($validator);

        return $validator->validate();
    }

    private function input(string $key): mixed
    {
        return $this->data[$key] ?? null;
    }

    private function has(string $key): bool
    {
        return array_key_exists($key, $this->data);
    }

    private function assertRepeaterContractVersion(array $data): void
    {
        if ((int) ($data['repeater_contract_version'] ?? 0) >= RepeaterSchema::CONTRACT_VERSION) {
            return;
        }
        foreach (RepeaterSchema::repeatersIn($this->form?->properties ?? []) as $group) {
            if (RepeaterSchema::usesScopedContract($group)) {
                throw ValidationException::withMessages([
                    'properties' => 'בטופס הזה יש הגדרות חדשות לרשימת פריטים. טענו מחדש את העורך לפני השמירה כדי לא לאבד את תנאי ההצגה ואת האפשרויות שהוגדרו.',
                ]);
            }
        }
    }

    private function normalizeRepeaterChildren(array $property): array
    {
        if (!RepeaterSchema::isRepeater($property) || !is_array($property['repeater']['fields'] ?? null)) {
            return $property;
        }
        $property['repeater']['fields'] = array_map(function ($child) {
            if (!is_array($child)) {
                return $child;
            }
            if (is_string($child['name'] ?? null)) {
                $child['name'] = trim(strip_tags($child['name']));
            }
            if (is_string($child['help'] ?? null)) {
                $child['help'] = Purify::clean($child['help']);
            }
            if (RepeaterSchema::flag($child['hidden'] ?? false) || ($child['type'] ?? null) === 'computed') {
                $child['required'] = false;
            }
            if (($child['type'] ?? null) === 'computed') {
                unset($child['prefill']);
            }
            return $child;
        }, $property['repeater']['fields']);
        if (RepeaterSchema::usesScopedContract($property)
            && in_array($property['repeater']['version'] ?? 1, [1, RepeaterSchema::CONTRACT_VERSION], true)) {
            $property['repeater']['version'] = RepeaterSchema::CONTRACT_VERSION;
        }
        return $property;
    }

    private function validateRepeaterFieldMoves(Validator $validator): void
    {
        $properties = $this->rawRepeaterMoveData['properties'] ?? null;
        if (!$this->form || !is_array($properties) || $validator->errors()->isNotEmpty()) {
            return;
        }
        $groups = RepeaterSchema::repeatersIn($properties);
        if ($groups === []) {
            return;
        }
        $previous = $this->form->properties ?? [];
        $fieldIds = fn (array $fields) => array_map('strval', array_filter(
            array_column(array_filter($fields, 'is_array'), 'id'),
            fn ($id) => is_string($id) || is_int($id),
        ));
        $removedIds = array_diff($fieldIds($previous), $fieldIds($properties));
        $childIds = array_merge(...array_map(fn ($group) => $fieldIds(RepeaterSchema::childFields($group)), $groups));
        if (array_intersect($removedIds, $childIds) === []) {
            return;
        }
        foreach ($properties as $index => $property) {
            if (!is_string($property['id'] ?? null) && !is_int($property['id'] ?? null)) {
                $validator->errors()->add("properties.{$index}.id", 'מזהה השדה אינו תקין. טענו מחדש את העורך ובחרו את השדה להעברה שוב.');
                return;
            }
            if (isset($property['name']) && !is_scalar($property['name'])) {
                $validator->errors()->add("properties.{$index}.name", 'שם השדה אינו תקין. הזינו שם לפני העברת השדה.');
                return;
            }
        }
        $previous = array_values(array_filter($previous, fn ($field) => is_array($field)
            && (is_string($field['id'] ?? null) || is_int($field['id'] ?? null))));
        $previous = array_map(fn ($field) => [
            ...$field,
            'name' => is_scalar($field['name'] ?? null) ? (string) $field['name'] : 'שדה בטופס',
        ], $previous);
        // Read only after authorization. The raw snapshot prevents normalization
        // from hiding a dependency, and client inventories cannot omit mappings.
        $integrations = $this->form->integrations()->get(['integration_id', 'data', 'logic'])
            ->map(fn ($integration) => [
                'integration_id' => $integration->integration_id,
                'data' => json_decode(json_encode($integration->data), true) ?? [],
                'logic' => json_decode(json_encode($integration->logic), true) ?? [],
            ])->all();
        $violations = app(RepeaterFieldMoveGuard::class)->violations(
            $previous,
            $properties,
            array_replace($this->form->attributesToArray(), $this->rawRepeaterMoveData),
            $integrations,
        );
        foreach ($violations as $path => $violation) {
            $field = $violation['field'] ?: 'השדה';
            $consumer = match ($violation['consumer']) {
                'email' => 'התראת דוא״ל',
                'webhook' => 'Webhook',
                'google_sheets' => 'Google Sheets',
                default => $violation['consumer'] ?: 'הגדרה אחרת בטופס',
            };
            $reason = match ($violation['code']) {
                'integration_consumer' => "החיבור \"{$consumer}\" עדיין משתמש בשדה. עדכנו או הסירו את ההפניה בחיבור לפני ההעברה, גם אם החיבור מושהה.",
                'form_setting' => 'הגדרות הטופס עדיין משתמשות בשדה כערך יחיד. עדכנו את ההפניה בהגדרות לפני ההעברה.',
                'ambiguous_destination' => 'אפשר להעביר שדה לרשימת פריטים אחת בלבד בכל פעולה.',
                'ambiguous_reference' => "החישוב מפנה ל\"{$consumer}\", וברשימה קיים שדה נוסף באותו מזהה. בחרו הפניה חד־משמעית לפני ההעברה.",
                default => "השדה עדיין משמש את \"{$consumer}\" כערך יחיד. עדכנו או הסירו את ההפניה לפני ההעברה.",
            };
            $validator->errors()->add($path, "לא ניתן להעביר את השדה \"{$field}\" לרשימת פריטים: {$reason}");
        }
    }

    /**
     * Authoring gate for repeatable field groups ("רשימת פריטים").
     *
     * Deliberately a refusal, not a strip. Every other plan-gated field
     * option is a toggle whose removal leaves the question intact, so
     * coercing it away costs the author a setting. A group is the question:
     * dropping it would delete the field, its child fields and the shape
     * every downstream report is built on, and the author would find out from
     * a spreadsheet that stopped filling in rather than from the editor.
     *
     * Only *newly introduced* groups are gated. A group already saved on the
     * form stays saveable even if the workspace later loses the entitlement,
     * so a downgrade or a deployment switch never turns an unrelated edit
     * (fixing a typo in the title) into an unfixable 403 on a live form.
     */
    private function assertRepeatableGroupsAllowed(array $data, Workspace $workspace): void
    {
        $properties = $data['properties'] ?? null;
        if (!is_array($properties)) {
            return;
        }

        $incoming = RepeaterSchema::repeatersIn($properties);
        if ($incoming === []) {
            return;
        }

        $deploymentEnabled = RepeaterSchema::deploymentEnabled();
        $entitled = $deploymentEnabled
            && PlanPolicy::workspaceHasFeature($workspace, RepeaterSchema::FEATURE);

        if ($entitled) {
            return;
        }

        $existingIds = [];
        foreach (RepeaterSchema::repeatersIn($this->form?->properties ?? []) as $existing) {
            $id = $existing['id'] ?? null;
            if (is_string($id) && $id !== '') {
                $existingIds[$id] = true;
            }
        }

        foreach ($incoming as $group) {
            $id = $group['id'] ?? null;
            if (is_string($id) && $id !== '' && isset($existingIds[$id])) {
                continue;
            }

            throw new \App\Exceptions\PlanLimitException(
                limitCode: RepeaterSchema::FEATURE,
                feature: RepeaterSchema::FEATURE,
                targetPlan: $deploymentEnabled
                    ? PlanPolicy::minimumTierForFeature(RepeaterSchema::FEATURE)
                    : null,
                message: $deploymentEnabled
                    ? null
                    : trans('messages.plan_limit.repeatable_groups_unavailable'),
                context: $deploymentEnabled ? [] : ['reason' => 'feature_unavailable'],
            );
        }
    }

    /**
     * Whitelists, trims and caps the SEO payload before validation.
     *
     * Capping rather than rejecting mirrors how `title` is handled above: the
     * editor already enforces the same limits with `maxlength`, so a value that
     * arrives over them came from legacy data or the API, and failing the whole
     * save over it would block an edit the user made somewhere else entirely.
     * URLs are validated instead of trimmed — a truncated URL is just broken.
     */
    private function normalizeSeoMeta(mixed $value): array
    {
        if (!is_array($value)) {
            return [];
        }

        $normalized = [];

        foreach (self::SEO_META_TEXT_LIMITS as $key => $limit) {
            if (!array_key_exists($key, $value)) {
                continue;
            }

            $entry = $value[$key];
            if (is_string($entry)) {
                $entry = trim(preg_replace('/\s+/u', ' ', strip_tags($entry)) ?? '');
                $entry = $entry === '' ? null : Str::substr($entry, 0, $limit);
            }

            $normalized[$key] = $entry;
        }

        foreach (self::SEO_META_URL_KEYS as $key) {
            if (!array_key_exists($key, $value)) {
                continue;
            }

            $entry = $value[$key];
            if (is_string($entry)) {
                $entry = trim($entry);
                $entry = $entry === '' ? null : $entry;
            }

            $normalized[$key] = $entry;
        }

        return $normalized;
    }

    /**
     * `overnight` reads a negative duration as the end being on the next day,
     * which only makes sense when both endpoints are hours-only: a dated pair
     * carries its own day, so a negative result there is the wrong order and
     * nothing else.
     *
     * The editor only offers the option for an hours-only pair, but the pair
     * can change afterwards — unchecking "hours only" on a field that is
     * already an endpoint does it, from that field's own panel. Left alone, a
     * one-hour reversal would then read as "23 hours" in the submissions
     * table, the export, the email and the PDF alike. This runs on every form
     * write, so the stale option cannot outlive the pair that justified it.
     *
     * Endpoints that cannot be resolved are treated as not hours-only: the
     * option is dropped unless the pair is demonstrably a clock one.
     */
    private function sanitizeOvernightBehavior(array $properties): array
    {
        $timeOnlyIds = [];

        foreach ($properties as $property) {
            if (!is_array($property) || ($property['type'] ?? null) !== 'date' || !isset($property['id'])) {
                continue;
            }

            if ($property['time_only'] ?? false) {
                $timeOnlyIds[(string) $property['id']] = true;
            }
        }

        $sanitizeField = function ($property, array $clockIds) {
            if (!is_array($property) || ($property['type'] ?? null) !== 'computed') {
                return $property;
            }

            if (($property['negative_behavior'] ?? null) !== ComputedDisplay::NEGATIVE_OVERNIGHT) {
                return $property;
            }

            // Switching back to number mode hides the option without clearing
            // it, and the endpoint keys survive too — so the pair alone is not
            // enough to justify keeping it.
            if (($property['mode'] ?? null) !== ComputedDisplay::MODE_TIME_DIFFERENCE) {
                $property['negative_behavior'] = ComputedDisplay::NEGATIVE_TEXT;

                return $property;
            }

            $from = $property['from_field'] ?? null;
            $to = $property['to_field'] ?? null;
            if (!is_string($from) || !is_string($to) || !isset($clockIds[$from]) || !isset($clockIds[$to])) {
                $property['negative_behavior'] = ComputedDisplay::NEGATIVE_TEXT;
            }

            return $property;
        };

        return array_map(function ($property) use ($sanitizeField, $timeOnlyIds) {
            if (is_array($property) && ($property['type'] ?? null) === 'repeater' && is_array($property['repeater']['fields'] ?? null)) {
                $clockIds = $timeOnlyIds;
                foreach ($property['repeater']['fields'] as $child) {
                    if (!is_array($child) || !is_string($child['id'] ?? null)) {
                        continue;
                    }
                    unset($clockIds[$child['id']]);
                    if (($child['type'] ?? null) === 'date' && ($child['time_only'] ?? false)) {
                        $clockIds[$child['id']] = true;
                    }
                }
                $property['repeater']['fields'] = array_map(fn ($child) => $sanitizeField($child, $clockIds), $property['repeater']['fields']);
                return $property;
            }
            return $sanitizeField($property, $timeOnlyIds);
        }, $properties);
    }

    private function normalizeSelectOptionIds(array $property): array
    {
        $type = $property['type'] ?? null;

        if ($type === 'repeater' && is_array($property['repeater']['fields'] ?? null)) {
            $property['repeater']['fields'] = array_map(
                fn ($child) => is_array($child) && ($child['type'] ?? null) !== 'repeater'
                    ? $this->normalizeSelectOptionIds($child)
                    : $child,
                $property['repeater']['fields'],
            );
        }

        if (! in_array($type, ['select', 'multi_select'], true)) {
            return $property;
        }

        if (! isset($property[$type]['options']) || ! is_array($property[$type]['options'])) {
            return $property;
        }

        $property[$type]['options'] = array_map(function ($option) {
            if (! is_array($option) || ! empty($option['id'] ?? null)) {
                return $option;
            }

            if (! empty($option['name'] ?? null) && is_string($option['name'])) {
                $option['id'] = $option['name'];
            }

            return $option;
        }, $property[$type]['options']);

        return $this->separateDuplicateSelectOptionIds($property, $type);
    }

    /**
     * Give each repeated option id after the first a free one.
     *
     * Templates and forms written before ids had to be unique carry lists
     * such as Hebrew options that all have the id "-", which
     * SelectOptionsPropertyValidator now rejects. The author cannot see option
     * ids in the editor, so refusing the save would block every edit of a form
     * they did not break.
     * Answers and logic record the option name, not its id, so a new id
     * changes neither. The first holder keeps its id, because a select's
     * prefill stores the id. The replacement is the option's name when no
     * other option has that id, else "{id}-{n}", so a draft preview and its
     * apply produce the same definition.
     */
    private function separateDuplicateSelectOptionIds(array $property, string $type): array
    {
        $options = $property[$type]['options'];
        $taken = [];
        foreach ($options as $option) {
            if (is_array($option) && is_scalar($option['id'] ?? null)) {
                $taken[(string) $option['id']] = true;
            }
        }

        $seen = [];
        foreach ($options as $index => $option) {
            if (! is_array($option) || ! is_scalar($option['id'] ?? null)) {
                continue;
            }
            $id = (string) $option['id'];
            if (! isset($seen[$id])) {
                $seen[$id] = true;

                continue;
            }

            $name = is_string($option['name'] ?? null) ? $option['name'] : '';
            $replacement = $name !== '' && ! isset($taken[$name]) ? $name : null;
            for ($n = 2; $replacement === null; $n++) {
                if (! isset($taken["{$id}-{$n}"])) {
                    $replacement = "{$id}-{$n}";
                }
            }

            $options[$index]['id'] = $replacement;
            $taken[$replacement] = true;
            $seen[$replacement] = true;
        }
        $property[$type]['options'] = $options;

        return $property;
    }

    /**
     * Conditional endings, cleaned the way the single ending already is.
     *
     * `submitted_text` on the form goes through a model mutator that purifies
     * it; a rule's copy lives inside a json column where no mutator runs, so
     * the same author-supplied HTML would reach every respondent unfiltered.
     * Redirect targets are held to the http(s) rule the default redirect is
     * held to, and a rule that fails it keeps its conditions but loses its
     * destination — so the author sees an ending that needs fixing rather than
     * a save that vanished.
     */
    private function sanitizeEndingRules(mixed $rules): array
    {
        if (!is_array($rules)) {
            return [];
        }

        return array_values(array_map(function ($rule) {
            if (!is_array($rule)) {
                return ['action' => 'message', 'conditions' => null, 'submitted_text' => null, 'redirect_url' => null];
            }

            $action = in_array($rule['action'] ?? null, ['message', 'redirect'], true)
                ? $rule['action']
                : 'message';

            $text = null;
            if ($action === 'message' && is_string($rule['submitted_text'] ?? null)) {
                $text = Purify::clean($rule['submitted_text']);
                if (strip_tags($text) === '' && !str_contains($text, '<img')) {
                    $text = null;
                }
            }

            $url = null;
            if ($action === 'redirect' && is_string($rule['redirect_url'] ?? null)) {
                $candidate = trim($rule['redirect_url']);
                // Mentions arrive as `<span mention …>` markup and only resolve
                // at submission time, so a URL still carrying one cannot be
                // scheme-checked yet; the resolved result is re-checked in
                // `FormSubmissionProcessor::getRedirectData`. A plain URL never
                // contains markup, so this cannot be used to smuggle one past.
                $isTemplate = str_contains($candidate, '<span');
                $url = ($candidate === '' || (!$isTemplate && !FormSubmissionProcessor::isSafeRedirectUrl($candidate)))
                    ? null
                    : $candidate;
            }

            return [
                'action' => $action,
                'conditions' => is_array($rule['conditions'] ?? null) ? $rule['conditions'] : null,
                'submitted_text' => $text,
                'redirect_url' => $url,
            ];
        }, $rules));
    }

    private function sanitizeUpstreamV2Property(array $property): array
    {
        if (! config('formy.upstream_v2.input_masks', false)) {
            unset($property['input_mask'], $property['slot_char']);
        } elseif (($property['type'] ?? null) === 'text' && ! empty($property['input_mask'])) {
            $property['multi_lines'] = false;
            $property['secret_input'] = false;
        }

        if (! config('formy.upstream_v2.select_option_images', false)) {
            unset($property['option_display_mode'], $property['option_image_size']);

            $type = $property['type'] ?? null;
            if (in_array($type, ['select', 'multi_select'], true) && isset($property[$type]['options']) && is_array($property[$type]['options'])) {
                $property[$type]['options'] = array_map(function ($option) {
                    if (is_array($option)) {
                        unset($option['image']);
                    }

                    return $option;
                }, $property[$type]['options']);
            }
        }

        return $property;
    }

    /**
     * Cross-field privacy gates and raw repeater-move checks.
     *
     * Two things have to be true before a form can call itself protected, and
     * neither is expressible as a single-field rule.
     *
     * The plan gate refuses activation the workspace is not entitled to. It
     * runs on the *transition* only: a form that was protected before a
     * downgrade can still be saved, because refusing the edit would strand the
     * owner — unable to change the title of a form they can no longer turn
     * off. Downgrade handling belongs to the plan change, not to every
     * subsequent save.
     *
     * The retention gate refuses a protected form that has made no decision
     * about deletion. Collecting less and then keeping it forever is not
     * protection, and defaulting silently to "keep forever" is the outcome the
     * preset exists to stop an owner reaching by accident.
     */
    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator) {
            if (!$this->has('privacy_preset')) {
                return;
            }

            $incoming = FormPrivacyPolicy::normalizePreset($this->input('privacy_preset'));

            if ($incoming !== FormPrivacyPolicy::PRESET_PROTECTED) {
                return;
            }

            $wasProtected = FormPrivacyPolicy::isProtected($this->form);

            if (!$wasProtected) {
                $workspace = $this->resolveWorkspaceForGating();

                if (!$workspace || !$workspace->hasFeature('protected_questionnaire')) {
                    $validator->errors()->add(
                        'privacy_preset',
                        trans('validation.privacy_preset.plan_required')
                    );

                    return;
                }
            }

            // Evaluated against the values this request would produce, not the
            // stored ones: an owner settling retention and switching the
            // preset on in a single save must pass.
            $probe = $this->form ? clone $this->form : new Form();
            $probe->setAttribute('privacy_preset', $incoming);
            $probe->submission_retention_value = $this->has('submission_retention_value')
                ? $this->input('submission_retention_value')
                : $probe->submission_retention_value;
            $probe->submission_retention_unit = $this->has('submission_retention_unit')
                ? $this->input('submission_retention_unit')
                : $probe->submission_retention_unit;
            $probe->privacy_retention_justification = $this->has('privacy_retention_justification')
                ? $this->input('privacy_retention_justification')
                : $probe->privacy_retention_justification;
            $probe->privacy_retention_owner = $this->has('privacy_retention_owner')
                ? $this->input('privacy_retention_owner')
                : $probe->privacy_retention_owner;

            foreach (FormPrivacyPolicy::retentionIssues($probe) as $issue) {
                $validator->errors()->add(
                    $issue === 'retention_owner_required'
                        ? 'privacy_retention_owner'
                        : 'privacy_retention_justification',
                    trans("validation.privacy_preset.{$issue}")
                );
            }
        });
        $validator->after(function (Validator $validator) {
            $keys = ['signing_document_type', 'signing_evidence_profile', 'signing_signer_capacity', 'properties', 'custom_css', 'custom_code', 'custom_domain', 'signing_flow_enabled', 'document_template', 'editable_submissions', 'enable_partial_submissions'];
            $present = array_values(array_filter($keys, fn (string $key) => $this->has($key)));
            if ($present === []) {
                return;
            }

            $probe = $this->form ? clone $this->form : new Form();
            foreach ($present as $key) {
                $probe->setAttribute($key, $this->input($key));
            }
            if (! $probe->relationLoaded('workspace') && $this->form?->relationLoaded('workspace')) {
                $probe->setRelation('workspace', $this->form->workspace);
            } elseif ($this->resolveWorkspaceForGating()) {
                $probe->setRelation('workspace', $this->resolveWorkspaceForGating());
            }

            $decision = app(\App\Services\Evidence\Admission\ProfileAdmission::class)->evaluate($probe);
            if ($decision === null) {
                return;
            }
            if ($decision->purposeGroup === 'blocked') {
                $validator->errors()->add('signing_document_type', trans('messages.signing.unsupported_document_type'));
            }
            if (! in_array($decision->capacity, $decision->capacityOptions, true)) {
                $validator->errors()->add('signing_signer_capacity', trans('evidence.admission.capacity_not_allowed'));
            }
            if ($decision->optedIn && ! $decision->eligibleForOptIn) {
                $validator->errors()->add(
                    'signing_evidence_profile',
                    $decision->firstReason()?->toArray()['message'] ?? trans('evidence.admission.service_disabled')
                );
            }
        });
        $validator->after(fn (Validator $validator) => $this->validateCustomDomain($validator));
        $validator->after(fn (Validator $validator) => $this->validateAnalytics($validator));
        $validator->after(fn (Validator $validator) => $this->validateRepeaterFieldMoves($validator));
        $validator->after(fn (Validator $validator) => $this->validatePaymentConflicts($validator));
        $validator->after(function (Validator $validator) {
            if ($validator->errors()->isNotEmpty() || !is_array($this->input('properties'))) {
                return;
            }
            $result = FormChatOutputValidator::validate($this->form?->properties ?? [], $this->input('properties'), $this->data);
            if (!$result['valid']) {
                $this->addFormDefinitionReferenceErrors($validator);
            }
        });
    }

    /**
     * A form's custom domain must be one of its workspace's connected domains,
     * with custom domains on.
     */
    private function validateCustomDomain(Validator $validator): void
    {
        $domain = $this->input('custom_domain');
        if (!is_string($domain) || $validator->errors()->has('custom_domain')) {
            return;
        }
        if (!FormCustomDomainPolicy::verified($domain, $this->resolveWorkspaceForGating())) {
            $validator->errors()->add('custom_domain', trans('validation.form_custom_domain.not_connected'));
        }
    }

    /**
     * Each provider's id in its own shape, and Google Tag Manager only where
     * the form's custom code may run (see FormAnalyticsPolicy). Judged only
     * when the setting changes: a stored one the public page no longer loads
     * must not stop the owner saving other edits.
     */
    private function validateAnalytics(Validator $validator): void
    {
        $analytics = $this->input('analytics');
        if (!is_array($analytics) || $validator->errors()->has('analytics.provider') || $validator->errors()->has('analytics.tracking_id')) {
            return;
        }
        $provider = $analytics['provider'] ?? null;
        if (!is_string($provider) || $provider === '') {
            return;
        }
        $trackingId = $analytics['tracking_id'] ?? null;
        if ($this->analyticsUnchanged($provider, $trackingId)) {
            return;
        }

        $customDomain = $this->has('custom_domain') ? $this->input('custom_domain') : $this->form?->custom_domain;
        $customDomain = is_string($customDomain) ? $customDomain : null;
        if (!FormAnalyticsPolicy::providerAllowed($provider, $customDomain, $this->resolveWorkspaceForGating())) {
            $validator->errors()->add('analytics.provider', trans('validation.form_analytics.gtm_custom_domain_only'));

            return;
        }

        if (is_string($trackingId) && $trackingId !== '' && !FormAnalyticsPolicy::trackingIdIsValid($provider, $trackingId)) {
            $validator->errors()->add('analytics.tracking_id', trans("validation.form_analytics.tracking_id_format.{$provider}"));
        }
    }

    private function analyticsUnchanged(string $provider, mixed $trackingId): bool
    {
        $stored = $this->form?->analytics;
        if (!is_array($stored) || ($stored['provider'] ?? null) !== $provider) {
            return false;
        }

        return FormAnalyticsPolicy::normalizeTrackingId($provider, $stored['tracking_id'] ?? null) === $trackingId;
    }

    /**
     * Formy payments: settings a payment block cannot live with
     * (PaymentFormConflicts), on the form as this save would leave it. Runs
     * both ways: adding the block while one is on, and switching one on
     * while the block is there.
     */
    private function validatePaymentConflicts(Validator $validator): void
    {
        $properties = $this->has('properties') ? $this->input('properties') : ($this->form?->properties ?? []);
        $block = PaymentBlock::find($properties);
        if ($block === null) {
            return;
        }

        $probe = $this->form ? clone $this->form : new Form();
        foreach (['signing_flow_enabled', 'editable_submissions', 'database_fields_update'] as $key) {
            if ($this->has($key)) {
                $probe->setAttribute($key, $this->input($key));
            }
        }

        $blockIndex = array_search($block, is_array($properties) ? $properties : [], true);
        foreach (app(PaymentFormConflicts::class)->forForm($probe, $block) as $conflict) {
            $attribute = PaymentFormConflicts::ATTRIBUTES[$conflict];
            if ($conflict === PaymentFormConflicts::MORNING_TAX_INVOICE && $blockIndex !== false) {
                $attribute = "properties.{$blockIndex}.{$attribute}";
            }
            $validator->errors()->add($attribute, PaymentFormConflicts::message($conflict));
        }
    }

    private function addFormDefinitionReferenceErrors(Validator $validator): void
    {
        $properties = $this->input('properties');
        if (! is_array($properties)) {
            return;
        }

        $before = $this->form?->properties ?? [];
        $validator->errors()->add('properties', trans('messages.form.form_definition_references_invalid'));

        $indexById = [];
        foreach ($properties as $index => $property) {
            if (is_array($property) && is_scalar($property['id'] ?? null)) {
                $indexById[(string) $property['id']] = $index;
            }
        }

        $details = array_merge(
            FormChatOutputValidator::newErrorDetails($before, $properties, $this->data),
            FormChatOutputValidator::logicReferenceBreaks($before, $properties),
        );

        $added = [];
        foreach ($details as $detail) {
            $blockId = $detail['block_id'] ?? null;
            if (! is_string($blockId) || ! array_key_exists($blockId, $indexById)) {
                continue;
            }

            $index = $indexById[$blockId];
            $key = $this->formDefinitionReferenceErrorKey($index, $detail);
            $message = $this->formDefinitionReferenceErrorMessage($detail);
            $dedupeKey = $key . "\n" . $message;
            if (isset($added[$dedupeKey])) {
                continue;
            }
            $added[$dedupeKey] = true;

            $validator->errors()->add(
                $key,
                $message,
            );
        }
    }

    /**
     * @param  array{path:string,code:string|null,reference_id?:string,reference_name?:string}  $detail
     */
    private function formDefinitionReferenceErrorKey(int|string $index, array $detail): string
    {
        return match ($detail['path'] ?? null) {
            'logic' => "properties.{$index}.logic",
            'computed', 'formula' => "properties.{$index}.formula",
            'min_selection.available_options', 'min_selection.max_selection' => "properties.{$index}.min_selection",
            'exclusive_flags' => "properties.{$index}.type",
            default => "properties.{$index}",
        };
    }

    /**
     * @param  array{path:string,code:string|null,reference_id?:string,reference_name?:string}  $detail
     */
    private function formDefinitionReferenceErrorMessage(array $detail): string
    {
        $path = $detail['path'] ?? null;
        $code = $detail['code'] ?? null;
        $name = $detail['reference_name'] ?? null;
        $params = is_string($name) && $name !== ''
            ? ['name' => $name]
            : ['id' => $detail['reference_id'] ?? ''];

        // A rule that skips to a page whose page break was deleted: the
        // display conditions are fine, and saying they were sent authors
        // hunting through conditions that had nothing wrong with them.
        if ($path === 'logic' && $code === 'unknown_page') {
            return trans('messages.form.form_definition_reference_errors.logic_page_invalid');
        }

        if ($path === 'logic') {
            return is_string($name) && $name !== ''
                ? trans('messages.form.form_definition_reference_errors.logic_reference_invalid_named', $params)
                : trans('messages.form.form_definition_reference_errors.logic_reference_invalid', $params);
        }

        if ($path === 'computed' && $code === 'unknown_reference') {
            return is_string($name) && $name !== ''
                ? trans('messages.form.form_definition_reference_errors.computed_reference_invalid_named', $params)
                : trans('messages.form.form_definition_reference_errors.computed_reference_invalid', $params);
        }

        if ($path === 'formula') {
            return trans('messages.form.form_definition_reference_errors.' . match ($code) {
                'empty' => 'formula_empty',
                'too_long' => 'formula_too_long',
                'unknown_token' => 'formula_unknown_token',
                'unknown_reference' => 'computed_reference_invalid',
                'self_reference' => 'formula_self_reference',
                'syntax' => 'formula_syntax',
                'not_evaluable' => 'formula_not_evaluable',
                'cyclic_dependency' => 'formula_cyclic_dependency',
                'dependency_limit' => 'formula_dependency_limit',
                default => 'formula_invalid',
            }, $params);
        }

        if ($path === 'min_selection.available_options') {
            return trans('messages.form.form_definition_reference_errors.selection_min_available_options');
        }

        if ($path === 'min_selection.max_selection') {
            return trans('messages.form.form_definition_reference_errors.selection_min_above_max');
        }

        if ($path === 'exclusive_flags') {
            return trans('messages.form.form_definition_reference_errors.exclusive_flags');
        }

        return trans('messages.form.form_definition_references_invalid');
    }

    /**
     * Resolve the Workspace this request is targeting for plan-gating purposes.
     * Mirrors the workspace lookup in `rules()` so the gate runs against the
     * same entity we validate against.
     */
    protected function resolveWorkspaceForGating(): ?\App\Models\Workspace
    {
        return $this->workspace;
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array
     */
    public function rules()
    {
        $workspace = $this->workspace;

        return [
            // Form Info
            'title' => 'required|string|max:255',
            'description' => 'nullable|string|max:2000',
            'tags' => 'nullable|array',
            'visibility' => ['required', Rule::in(Form::VISIBILITY)],

            // Customization
            'language' => ['required', Rule::in(Form::LANGUAGES)],
            'font_family' => 'string|nullable',
            'theme' => ['required', Rule::in(Form::THEMES)],
            'presentation_style' => ['required', Rule::in(Form::PRESENTATION_STYLES)],
            'width' => ['required', Rule::in(Form::WIDTHS)],
            'size' => ['required', Rule::in(Form::SIZES)],
            'text_size' => ['sometimes', Rule::in(Form::TEXT_SIZES)],
            'layout_rtl' => 'boolean',
            'border_radius' => ['required', Rule::in(Form::BORDER_RADIUS)],
            'dark_mode' => ['required', Rule::in(Form::DARK_MODE_VALUES)],
            'color' => 'required|string',
            'uppercase_labels' => 'required|boolean',
            'no_branding' => 'required|boolean',
            'transparent_background' => 'required|boolean',
            'translations' => 'nullable|array',
            'closes_at' => 'date|nullable',
            'closed_text' => 'string|nullable',
            'logo_picture' => 'url|nullable|max:2048',
            'logo_settings' => 'nullable|array',
            'logo_settings.size' => 'sometimes|nullable|in:small,medium,large',
            'logo_settings.align' => 'sometimes|nullable|in:start,center,end',

            // Cover
            'cover_picture' => 'url|nullable|max:2048',
            'cover_settings' => 'nullable|array',
            'cover_settings.focal_point' => 'sometimes|nullable|array',
            'cover_settings.focal_point.x' => 'sometimes|nullable|numeric|min:0|max:100',
            'cover_settings.focal_point.y' => 'sometimes|nullable|numeric|min:0|max:100',
            'cover_settings.brightness' => 'sometimes|nullable|integer|min:-100|max:100',
            'cover_settings.height' => 'sometimes|nullable|in:short,medium,tall',
            'cover_settings.zoom' => 'sometimes|nullable|integer|min:100|max:300',
            'cover_settings.overlay' => 'sometimes|nullable|integer|min:0|max:100',

            // Custom Code
            'custom_code' => 'string|nullable',
            'custom_css' => ['string', 'nullable', new CssOnlyRule()],

            // Submission
            'submit_button_text' => 'nullable|string|max:50',
            're_fillable' => 'boolean',
            're_fill_button_text' => 'nullable|string|max:50',
            // Counted the way the editor's own counter counts it — stripped of
            // markup — so the number the author is shown while typing is the
            // number they are held to. `max:10000` measured Quill's HTML, so a
            // heavily formatted page could read well inside the limit and still
            // be refused. The byte ceiling keeps the TEXT column safe.
            'submitted_text' => ['string', new MaxMentionTextLength(10000, 60000)],
            'redirect_url' => 'nullable|string',

            // Conditional endings. Capped at ten because an ordered list read
            // top-to-bottom stops being something an author can hold in their
            // head long before that, and the cap is the only thing standing
            // between a pasted API payload and a first-match scan over
            // thousands of rules on every submission.
            'ending_rules' => 'nullable|array|max:10',
            'ending_rules.*.action' => ['required', Rule::in(['message', 'redirect'])],
            'ending_rules.*.conditions' => 'nullable|array',
            'ending_rules.*.submitted_text' => ['nullable', 'string', new MaxMentionTextLength(10000, 60000)],
            'ending_rules.*.redirect_url' => 'nullable|string|max:2000',
            'database_fields_update' => 'nullable|array',
            'max_submissions_count' => 'integer|nullable|min:1',
            'max_submissions_reached_text' => 'string|nullable',
            'editable_submissions' => 'boolean|nullable',
            'editable_submissions_button_text' => 'string|min:1|max:50',
            'confetti_on_submission' => 'boolean',
            'success_template' => ['nullable', Rule::in(Form::SUCCESS_TEMPLATES)],
            'success_cta_text' => 'nullable|string|max:120',
            'success_cta_url' => 'nullable|string|max:2000',
            'show_progress_bar' => 'boolean',
            'auto_save' => 'boolean',
            'auto_focus' => 'boolean',
            'enable_partial_submissions' => 'boolean',
            'save_for_later' => 'boolean',
            'enable_ip_tracking' => 'boolean',
            'require_signer_identity_verification' => 'boolean',
            'signing_document_type' => ['sometimes', 'required', Rule::in(\App\Services\Signing\SigningDocumentPolicy::types())],
            'signing_evidence_profile' => ['sometimes', 'required', Rule::in(['standard', 'protected'])],
            'signing_signer_capacity' => ['sometimes', 'required', Rule::in(['self', 'organization_representative', 'parent_or_guardian'])],

            // Retention window. Both halves are required together so a form can
            // never end up with a value and no unit (or the reverse), which
            // would be silently ignored by the purge rather than failing loudly.
            // The 3650 ceiling keeps a "window" from meaning ten years and up,
            // at which point the owner should simply leave retention off.
            'submission_retention_value' => [
                'nullable',
                'integer',
                'min:1',
                'max:3650',
                'required_with:submission_retention_unit',
            ],
            'submission_retention_unit' => [
                'nullable',
                Rule::in(Form::SUBMISSION_RETENTION_UNITS),
                'required_with:submission_retention_value',
            ],

            // Privacy preset. Only the declared presets are storable — an
            // unrecognised string would be normalised to "standard" on read,
            // meaning the owner could save something the UI showed as
            // protection and get none. Rejecting it is the only way the
            // setting and its effect stay the same thing.
            'privacy_preset' => [
                'nullable',
                Rule::in(FormPrivacyPolicy::PRESETS),
            ],
            // The disposition recorded when a protected form consciously keeps
            // answers with no deletion window. Bounded so the audit trail
            // stays a sentence, not a document.
            'privacy_retention_justification' => ['nullable', 'string', 'max:500'],
            'privacy_retention_owner' => ['nullable', 'string', 'max:120'],
            'pdf_settings' => [
                'nullable',
                'array:enabled,attach_to_owner_email,attach_to_respondent_email,show_on_thank_you,include_in_webhooks,include_signature_certificate,include_hidden_fields,accent_from_brand,letterhead,paper_from_background',
            ],
            'pdf_settings.enabled' => ['sometimes', 'boolean'],
            'pdf_settings.attach_to_owner_email' => ['sometimes', 'boolean'],
            'pdf_settings.attach_to_respondent_email' => ['sometimes', 'boolean'],
            'pdf_settings.show_on_thank_you' => ['sometimes', 'boolean'],
            'pdf_settings.include_signature_certificate' => ['sometimes', 'boolean'],
            'pdf_settings.include_hidden_fields' => ['sometimes', 'boolean'],
            // Print the form's accent colour instead of the default near-black.
            // Opt-in: absent means the historical all-black PDF, which is what
            // every form saved before this key existed still gets.
            'pdf_settings.accent_from_brand' => ['sometimes', 'boolean'],
            // The organisation's paper on every page (normalized above, gated
            // on `remove_branding` in normalize()).
            'pdf_settings.letterhead' => ['sometimes', 'nullable', 'array'],
            // Print a light tint of the page background as the paper.
            'pdf_settings.paper_from_background' => ['sometimes', 'boolean'],
            'pdf_settings.include_in_webhooks' => [
                'sometimes',
                'nullable',
                Rule::in(['url', 'url+base64']),
            ],

            // Properties - Single-pass validation for performance
            // Replaces ~35 wildcard rules (properties.*) with one efficient rule
            'properties' => [
                'present',
                'array',
                Rule::requiredIf(fn () => $this->input('visibility') !== 'draft'),
                // A draft keeps every question it has; the plan's question cap
                // applies to a form that is, or is becoming, public.
                new FormPropertiesRule($workspace, $this->input('visibility') !== 'draft', $this->form?->properties),
            ],

            // Security & Privacy
            'can_be_indexed' => 'boolean',
            'password' => 'sometimes|nullable',
            'use_captcha' => 'boolean',
            'captcha_provider' => ['sometimes', Rule::in(['recaptcha', 'hcaptcha'])],
            'slug' => [new CustomSlugRule($this->form)],

            // Custom SEO
            'seo_meta' => 'nullable|array',
            'seo_meta.page_title' => 'nullable|string|max:' . self::SEO_META_TEXT_LIMITS['page_title'],
            'seo_meta.page_description' => 'nullable|string|max:' . self::SEO_META_TEXT_LIMITS['page_description'],
            'seo_meta.site_name' => 'nullable|string|max:' . self::SEO_META_TEXT_LIMITS['site_name'],
            'seo_meta.page_thumbnail' => ['nullable', 'string', 'max:2048', 'regex:' . self::SEO_META_URL_PATTERN],
            'seo_meta.page_favicon' => ['nullable', 'string', 'max:2048', 'regex:' . self::SEO_META_URL_PATTERN],
            'custom_domain' => 'sometimes|nullable|regex:' . CustomDomainRequest::CUSTOM_DOMAINS_REGEX,

            // Settings
            'settings' => 'nullable|array',
            'settings.navigation_arrows' => 'sometimes|boolean',
            'settings.auto_next' => 'sometimes|boolean',
            'settings.page_background' => ['sometimes', 'nullable', 'array'],
            'settings.brand_opt_out' => ['sometimes', 'array'],
            'settings.brand_opt_out.*' => [Rule::in(FormBrand::PROPERTIES)],

            // Analytics
            'analytics' => 'nullable|array',
            'analytics.provider' => ['nullable', Rule::in(FormAnalyticsPolicy::PROVIDERS)],
            'analytics.tracking_id' => [
                'nullable',
                'string',
                'max:50',
                'regex:/^[A-Za-z0-9\-_\.]+$/',
                'required_if:analytics.provider,meta_pixel,google_analytics,gtm',
            ],
        ];
    }

    /**
     * Get the validation messages that apply to the request.
     *
     * @return array
     */
    public function messages()
    {
        // Note: Property-specific messages are now handled by FormPropertiesRule
        // for better performance (single-pass validation)
        return [];
    }
}
