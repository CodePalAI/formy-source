<?php

namespace App\Service\Forms;

use App\Http\Requests\UserFormRequest;
use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Stevebauman\Purify\Facades\Purify;

use function collect;

class FormCleaner
{
    /**
     * All the performed cleanings
     *
     * @var array
     */
    private array $cleanings = [];

    private array $data;

    /**
     * What processForm left out of the public page, by reason.
     *
     * @var list<string>
     */
    private array $publicDrops = [];

    /**
     * Keys whose value is a settings object rather than a single flag, and
     * which are therefore compared by *content* instead of by shape.
     *
     * The editor posts these fully keyed with nulls — `analytics` arrives as
     * `['provider' => null, 'tracking_id' => null]` on every save of a form
     * nobody has configured. Compared literally against the stripped default
     * `[]` that reads as a paid value being removed, so the author was told a
     * capability had been stripped the first time they saved a blank form.
     * Dropping the empty entries first makes "no provider chosen" equal to
     * "nothing set", which is what it means.
     */
    private array $customKeys = ['seo_meta', 'analytics'];

    private array $formDefaults = [
        'no_branding' => false,
        'database_fields_update' => null,
        'editable_submissions' => false,
        'custom_code' => null,
        'custom_css' => null,
        'seo_meta' => [],
        'analytics' => [],
        'redirect_url' => null,
        'enable_partial_submissions' => false,
        'enable_ip_tracking' => false,
    ];

    private array $formNonTrialingDefaults = [
        // Custom code protection disabled for now
        // 'custom_code' => null,
    ];

    private array $fieldDefaults = [
        // 'name' => '' TODO: prevent name changing, use alias for column and keep original name as it is
        'file_upload' => false,
        'secret_input' => false,
        'generates_uuid' => false,
        'generates_auto_increment_id' => false,
        'auto_increment_prefix' => null,
        'auto_increment_min_digits' => null,
        // A published form whose owner's plan no longer includes the stamp
        // keeps working as an ordinary signature.
        'signature_stamp' => 'off',
    ];

    /**
     * Settings that only shape another one: removing them is part of that
     * cleaning and is reported once, under its name.
     *
     * @var array<string, string>
     */
    private const CLEANING_ALIASES = [
        'auto_increment_prefix' => 'generates_auto_increment_id',
        'auto_increment_min_digits' => 'generates_auto_increment_id',
    ];

    /**
    * Maps a paid form payload key to the `config/plans.php` feature it
    * belongs to so cleanup follows the same tier matrix as write-time gates.
     *
     * @var array<string, string>
     */
    private const FORM_KEY_FEATURE_MAP = [
        'no_branding' => 'remove_branding',
        'enable_partial_submissions' => 'partial_submissions',
        'enable_ip_tracking' => 'ip_tracking',
        'editable_submissions' => 'editable_submissions',
        'custom_code' => 'custom_code',
        'custom_css' => 'custom_css',
        'database_fields_update' => 'database_fields_update',
        'redirect_url' => 'redirect_url',
        'seo_meta' => 'seo_meta',
        'analytics' => 'analytics',
    ];

    private const FIELD_KEY_FEATURE_MAP = [
        'file_upload' => 'file_upload',
        'secret_input' => 'secret_input',
        'generates_uuid' => 'generated_ids',
        'generates_auto_increment_id' => 'generated_ids',
        'auto_increment_prefix' => 'generated_ids',
        'auto_increment_min_digits' => 'generated_ids',
        'signature_stamp' => 'file_upload',
    ];

    // Policy toggles for current cleaning run
    private bool $allowCustomCode = true;

    /**
     * Cleaning identifiers surfaced to the dashboard when a free-tier
     * customer creates or updates a form with Pro-only features enabled.
     * The user-facing copy is sourced from `messages.form.cleanings.*` so
     * that Hebrew (default) and English deployments render naturally and
     * the Formy brand name is not leaked verbatim.
     */
    private array $cleaningKeys = [
        'no_branding',
        'database_fields_update',
        'editable_submissions',
        'custom_code',
        'custom_css',
        'seo_meta',
        'analytics',
        'redirect_url',
        'enable_partial_submissions',
        'enable_ip_tracking',
        'file_upload',
        'custom_block',
        'secret_input',
        'generates_uuid',
        'generates_auto_increment_id',
        'signature_stamp',
    ];

    /**
     * Returns form data after request ingestion
     */
    public function getData(): array
    {
        return $this->data;
    }

    /**
     * Returns true if at least one cleaning was done
     */
    public function hasCleaned(): bool
    {
        return count($this->cleanings) > 0;
    }

    /**
     * Returns the messages for each cleaning step performed
     */
    public function getPerformedCleanings(): array
    {
        $cleaningMsgs = [];
        foreach ($this->cleanings as $key => $val) {
            $cleaningMsgs[$key] = collect($val)->map(function ($cleaning) {
                if (!in_array($cleaning, $this->cleaningKeys, true)) {
                    return (string) $cleaning;
                }

                return (string) trans('messages.form.cleanings.' . $cleaning);
            });
        }

        return $cleaningMsgs;
    }

    /**
     * Returns the raw cleaning keys (e.g. `['form' => ['no_branding', 'custom_code']]`)
     * so callers can build structured payloads (plan_strip_warnings) without
     * reverse-engineering the localized message strings.
     */
    public function getRawCleanings(): array
    {
        return $this->cleanings;
    }

    /**
     * Removes form pro features from data if user isn't pro
     */
    public function processRequest(UserFormRequest $request): FormCleaner
    {
        return $this->processData($request->validated(), $request->form);
    }

    /**
     * $workspace is the form's workspace when there is no form yet (create).
     */
    public function processData(array $data, ?Form $form = null, ?Workspace $workspace = null): self
    {
        $customDomain = array_key_exists('custom_domain', $data) ? $data['custom_domain'] : $form?->custom_domain;
        $this->allowCustomCode = FormCustomDomainPolicy::allowsCustomCode($customDomain, $form?->workspace ?? $workspace);
        $this->data = $this->commonCleaning($data);

        return $this;
    }

    /**
     * Create form cleaner instance from existing form
     */
    public function processForm(Request $request, Form $form): FormCleaner
    {
        $data = (new FormResource($form))->asDefinitionRead()->toArray($request);

        // Custom code is delivered only for a domain Formy serves for this
        // workspace (or a self-hosted instance that allows it).
        $this->allowCustomCode = FormCustomDomainPolicy::allowsCustomCode($data['custom_domain'] ?? null, $form->workspace);

        $dropped = [];

        // Suppress top-level custom_code if not allowed (silent, not recorded as cleaning)
        if (!$this->allowCustomCode) {
            if (is_string($data['custom_code'] ?? null) && trim($data['custom_code']) !== '') {
                $dropped[] = 'custom_code_domain';
            }
            $data['custom_code'] = null;
            if (collect($data['properties'] ?? [])->contains(fn ($property) => is_array($property) && ($property['type'] ?? null) === 'nf-code')) {
                $dropped[] = 'code_block_domain';
            }
        }

        // Only analytics the public page may load (silent). The editor keeps
        // what was stored; the validator judges a setting when it changes.
        if (is_array($data['analytics'] ?? null)) {
            $data['analytics'] = $this->cleanAnalytics($data['analytics'], $analyticsDropped);
            if ($analyticsDropped !== null) {
                $dropped[] = $analyticsDropped;
            }
        }

        $this->publicDrops = $dropped;

        // Single pass over properties: sanitize text blocks and optionally remove nf-code blocks
        $this->data = $this->commonCleaning(FormRichTextPurifier::purify($data));

        return $this;
    }

    /**
     * The public page silently goes without what it may not load, so an owner
     * whose tracking stopped sees nothing wrong. One line an hour per form and
     * reason lets support see why; it names the form id and the reason only.
     * Call it after processForm on the public load (the editor shows what it
     * stored, so nothing is missing there).
     */
    public function logPublicDrops(Form $form): self
    {
        $reasons = $this->publicDrops;
        if ($reasons === []) {
            return $this;
        }

        try {
            sort($reasons);
            if (!Cache::add('form-public-drop:' . $form->id . ':' . implode(',', $reasons), 1, now()->addHour())) {
                return $this;
            }
            Log::warning('PublicFormFeatureDropped: the public form left out a setting it may not load.', [
                'event' => 'PublicFormFeatureDropped',
                'form_id' => $form->id,
                'reasons' => $reasons,
            ]);
        } catch (\Throwable) {
            // Loading the form matters more than the trace.
        }

        return $this;
    }

    private function isTrialing(Workspace $workspace)
    {
        return $workspace->is_trialing;
    }
    /**
     * Dry run celanings
     *
     * @param  User|null  $user
     */
    public function simulateCleaning(Workspace $workspace): FormCleaner
    {
        if ($this->isTrialing($workspace)) {
            $this->data = $this->removeNonTrialingFeatures($this->data, true);
        }

        $this->data = $this->removeProFeatures($this->data, true, $workspace);

        return $this;
    }

    /**
     * Perform Cleanigns
     *
     * @param  User|null  $user
     * @return $this|array
     */
    public function performCleaning(Workspace $workspace): FormCleaner
    {
        if ($this->isTrialing($workspace)) {
            $this->data = $this->removeNonTrialingFeatures($this->data, true);
        }

        $this->data = $this->removeProFeatures($this->data, false, $workspace);

        return $this;
    }

    /**
     * Clean all forms:
     * - Escape html of custom text block
     */
    private function commonCleaning(array $data)
    {
        if (!empty($data['properties']) && is_array($data['properties'])) {
            foreach ($data['properties'] as $index => &$property) {
                if (($property['type'] ?? null) === 'nf-text' && isset($property['content'])) {
                    $property['content'] = Purify::clean($property['content']);
                }

                if (!$this->allowCustomCode && ($property['type'] ?? null) === 'nf-code') {
                    // Remove the block entirely (silent, not recorded as cleaning)
                    unset($data['properties'][$index]);
                }
            }
            unset($property);
            // Reindex properties array if any removals occurred
            $data['properties'] = array_values($data['properties']);
        }

        return $data;
    }

    /**
     * Keep an analytics setting only when the public page may load it: a
     * provider allowed in this context and an id of that provider's shape.
     */
    private function cleanAnalytics(array $analytics, ?string &$droppedReason = null): array
    {
        $droppedReason = null;
        $provider = $analytics['provider'] ?? null;
        if ($provider === null || $provider === '') {
            return $analytics;
        }
        $trackingId = FormAnalyticsPolicy::normalizeTrackingId($provider, $analytics['tracking_id'] ?? null);
        $provider = FormAnalyticsPolicy::canonicalProvider($provider, $trackingId);
        $droppedReason = match (true) {
            !in_array($provider, FormAnalyticsPolicy::PROVIDERS, true) => 'analytics_provider',
            in_array($provider, FormAnalyticsPolicy::OWNER_SCRIPT_PROVIDERS, true) && !$this->allowCustomCode => 'analytics_domain',
            !FormAnalyticsPolicy::trackingIdIsValid($provider, $trackingId) => 'analytics_id',
            default => null,
        };
        $allowed = $droppedReason === null;

        return $allowed
            ? array_merge($analytics, ['provider' => $provider, 'tracking_id' => $trackingId])
            : array_merge($analytics, ['provider' => null, 'tracking_id' => null]);
    }

    private function removeNonTrialingFeatures(array $data, $simulation = false)
    {
        $this->clean($data, $this->formNonTrialingDefaults);
        return $data;
    }

    private function removeProFeatures(array $data, $simulation = false, ?Workspace $workspace = null)
    {
        $defaults = $this->entitledFormDefaults($workspace);
        $this->cleanForm($data, $simulation, $defaults);

        $this->cleanProperties($data, $simulation, $workspace);

        return $data;
    }

    /**
     * Build the strip-defaults for a workspace's tier: start from the full
     * Pro defaults and drop every key the workspace is entitled to, so only
    * unavailable features are coerced. A null workspace fails closed (strip
    * everything, i.e. Free-equivalent).
     */
    private function entitledFormDefaults(?Workspace $workspace): array
    {
        $defaults = $this->formDefaults;
        if ($workspace === null) {
            return $defaults;
        }
        foreach ($this->formDefaults as $key => $strippedValue) {
            $feature = self::FORM_KEY_FEATURE_MAP[$key] ?? $key;
            if ($workspace->hasFeature($feature)) {
                unset($defaults[$key]);
            }
        }
        return $defaults;
    }

    private function cleanForm(array &$data, $simulation = false, ?array $defaults = null): void
    {
        $this->clean($data, $defaults ?? $this->formDefaults, $simulation);
    }

    private function cleanProperties(array &$data, $simulation = false, ?Workspace $workspace = null): void
    {
        // Safely skip if properties are not present
        if (!isset($data['properties']) || !is_array($data['properties'])) {
            return;
        }

        foreach ($data['properties'] as $key => &$property) {
            /*
            // Remove pro custom blocks
            if (\Str::of($property['type'])->startsWith('nf-')) {
                $this->cleanings[$property['name']][] = 'custom_block';
                if (!$simulation) {
                    unset($data['properties'][$key]);
                }
                continue;
            }

            // Remove logic
            if (($property['logic']['conditions'] ?? null) != null || ($property['logic']['actions'] ?? []) != []) {
                $this->cleanings[$property['name']][] = 'logic';
                if (!$simulation) {
                    unset($data['properties'][$key]['logic']);
                }
            }
            */

            $defaults = $this->fieldDefaults;
            if ($workspace !== null) {
                foreach (self::FIELD_KEY_FEATURE_MAP as $key => $feature) {
                    if ($workspace->hasFeature($feature)) {
                        unset($defaults[$key]);
                    }
                }
            }
            $this->cleanField($property, $defaults, $simulation);
        }
        unset($property);
    }

    private function clean(array &$data, array $defaults, $simulation = false): void
    {
        foreach ($defaults as $key => $value) {

            // Get value from form
            $formVal = Arr::get($data, $key);

            // Transform customkeys values
            $formVal = $this->cleanCustomKeys($key, $formVal);

            // Transform boolean values
            $formVal = (($formVal === 0 || $formVal === '0') ? false : $formVal);
            $formVal = (($formVal === 1 || $formVal === '1') ? true : $formVal);

            if (!is_null($formVal) && $formVal !== $value) {
                if (!isset($this->cleanings['form'])) {
                    $this->cleanings['form'] = [];
                }
                $this->cleanings['form'][] = $key;

                // If not a simulation, do the cleaning
                if (!$simulation) {
                    Arr::set($data, $key, $value);
                }
            }
        }
    }

    private function cleanField(array &$data, array $defaults, $simulation = false): void
    {
        foreach ($defaults as $key => $value) {
            if (isset($data[$key]) && Arr::get($data, $key) !== $value) {
                $cleaning = self::CLEANING_ALIASES[$key] ?? $key;
                if (!in_array($cleaning, $this->cleanings[$data['name']] ?? [], true)) {
                    $this->cleanings[$data['name']][] = $cleaning;
                }
                if (!$simulation) {
                    Arr::set($data, $key, $value);
                }
            }
        }

        // Remove pro types columns
        /*foreach (['files'] as $proType) {
            if ($data['type'] == $proType && (!isset($data['hidden']) || !$data['hidden'])) {
                $this->cleanings[$data['name']][] = $proType;
                if (!$simulation) {
                    $data['hidden'] = true;
                }
            }
        }*/
    }

    // Remove keys those have empty value
    private function cleanCustomKeys($key, $formVal)
    {
        if (in_array($key, $this->customKeys, true) && is_array($formVal)) {
            $newVal = [];
            foreach ($formVal as $k => $val) {
                if ($val) {
                    $newVal[$k] = $val;
                }
            }

            return $newVal;
        }

        return $formVal;
    }
}
