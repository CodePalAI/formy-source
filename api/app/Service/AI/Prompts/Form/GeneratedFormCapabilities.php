<?php

namespace App\Service\AI\Prompts\Form;

use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\RepeaterSchema;
use App\Service\Plans\PlanPolicy;
use Illuminate\Container\Container;

/**
 * Which of the paid capabilities the AI form pipeline can author are actually
 * available on the requesting account's plan.
 *
 * The generator used to author whatever suited the form and leave the save path
 * to sort it out. `FormCleaner` then stripped the paid values and reported each
 * one as a capability that could not be kept, so an author who asked for "a
 * contact form" was told, seconds later and in a toast they had to dismiss,
 * that their SEO settings had not been saved on this plan. They had never asked
 * for SEO settings — the model volunteered them, because the prompt told it to.
 *
 * Announcing a strip is right when the *author* chose the setting; it is only
 * noise when the product chose it for them and then took it away again. So the
 * generator is told what the plan allows and writes nothing it cannot keep.
 *
 * Entitlements travel inside `generation_params`, the same route `field_limit`
 * takes and for the same reason: they decide what the model may produce, and a
 * value the caller could name for itself would not be a limit. Absent params
 * mean "no plan context" and allow everything, which is what the eval command
 * and the unit tests want — the save-time gates remain the authority regardless.
 */
final class GeneratedFormCapabilities
{
    /**
     * Where the resolved entitlements ride inside `generation_params`.
     */
    public const PARAM_KEY = 'plan_features';

    /**
     * Blueprint form-level key => the `config/plans.php` feature gating it.
     *
     * A subset of `FormCleaner::FORM_KEY_FEATURE_MAP`, covering the paid
     * settings that appear in an AI schema. `GeneratedFormPlanCapabilitiesTest`
     * holds the two in agreement, so a paid setting added to the generator's
     * schema without an entry here fails a test rather than surfacing as a
     * mystery strip warning in production.
     *
     * @var array<string, string>
     */
    public const FORM_SETTING_FEATURES = [
        'seo_meta' => 'seo_meta',
        'redirect_url' => 'redirect_url',
        'database_fields_update' => 'database_fields_update',

        // Paid settings the chat assistant can change on an existing form. They
        // are not in the generation schema — a form being created has nothing
        // to brand yet — but they are gated by the same features and belong in
        // the same map, so `featureKeys()` resolves them for every AI entry
        // point rather than leaving the chat editor to fail open.
        'no_branding' => 'remove_branding',
        'enable_partial_submissions' => 'partial_submissions',
        'enable_ip_tracking' => 'ip_tracking',
        'editable_submissions' => 'editable_submissions',

        // Not a form setting at all, but the gate on who a notification may be
        // addressed to. It lives here because `featureKeys()` is what decides
        // which entitlements are resolved for a turn, and `allows()` fails open
        // on a key it was never given — so a feature omitted from this map is a
        // paid feature silently granted to everyone.
        'email_advanced_recipients' => 'email_advanced_recipients',
        'auto_increment_next' => 'generated_ids',
    ];

    /**
     * Blueprint field-level flag => the feature gating it. Mirrors
     * `FormCleaner::FIELD_KEY_FEATURE_MAP`.
     *
     * @var array<string, string>
     */
    public const FIELD_FLAG_FEATURES = [
        'secret_input' => 'secret_input',
        'file_upload' => 'file_upload',
        'generates_uuid' => 'generated_ids',
        'generates_auto_increment_id' => 'generated_ids',
        'auto_increment_prefix' => 'generated_ids',
        'auto_increment_min_digits' => 'generated_ids',
        'signature_stamp' => 'file_upload',
    ];

    /**
     * Field flags that are a choice rather than a switch, with the value that
     * means "off". Every other flag is on when it is truthy.
     *
     * @var array<string, string>
     */
    private const FLAG_OFF_VALUES = [
        'signature_stamp' => 'off',
    ];

    /** Whether `$value` turns the paid field flag `$flag` on. */
    public static function enablesFieldFlag(string $flag, mixed $value): bool
    {
        if (array_key_exists($flag, self::FLAG_OFF_VALUES)) {
            return is_string($value) && $value !== '' && $value !== self::FLAG_OFF_VALUES[$flag];
        }

        return ! empty($value);
    }

    /** Whether `$value` explicitly turns the paid field flag `$flag` off. */
    public static function disablesFieldFlag(string $flag, mixed $value): bool
    {
        if (array_key_exists($flag, self::FLAG_OFF_VALUES)) {
            return $value === self::FLAG_OFF_VALUES[$flag];
        }

        return $value === false;
    }

    /**
     * Block `type` => the feature gating it.
     *
     * A type differs from a flag in what its absence costs. A blocked flag is
     * dropped and the field survives; a blocked type has no fallback the
     * generator could pick that means the same thing, so the type has to be
     * withheld from the schema rather than stripped after the fact. Offering
     * it anyway produces a form whose central question silently disappears
     * between the preview and the save.
     *
     * @var array<string, string>
     */
    public const FIELD_TYPE_FEATURES = [
        RepeaterSchema::TYPE => RepeaterSchema::FEATURE,
    ];

    /**
     * Features the assistant can only describe, never configure.
     *
     * Nothing generated depends on them, so they gate nothing above. They are
     * resolved anyway because whether the assistant *mentions* one is the
     * decision: an owner on Free, or on a trial that withholds it, who is told
     * to use the bulk send screen finds an upgrade notice where an answer was
     * promised.
     *
     * @var array<int, string>
     */
    public const DISCLOSED_FEATURES = ['bulk_send'];

    /**
     * Features behind changes the assistant requests and the owner confirms —
     * a signing round, a Slack or Discord connection. Resolved so a request
     * the plan cannot carry is refused before a card offers it.
     *
     * @var array<int, string>
     */
    public const CONFIRMED_FEATURES = ['signing_flows', 'pro_integrations'];

    /**
     * @param array<string, bool> $features feature key => available
     */
    private function __construct(private readonly array $features)
    {
    }

    /**
     * No plan context: everything is allowed. Used by callers that have no user
     * to resolve — the eval command, and the sanitizer's own unit tests.
     */
    public static function unrestricted(): self
    {
        return new self([]);
    }

    public static function fromParams(array $params): self
    {
        $features = $params[self::PARAM_KEY] ?? null;

        if (! is_array($features)) {
            return self::unrestricted();
        }

        $resolved = [];
        foreach ($features as $feature => $available) {
            if (is_string($feature)) {
                $resolved[$feature] = (bool) $available;
            }
        }

        return new self($resolved);
    }

    /**
     * The entitlement map for `$user`, ready to store under `PARAM_KEY`.
     *
     * Resolved from the user rather than a workspace because generation happens
     * before the author has picked where the form will live, and read through
     * `PlanPolicy::userHasFeature()` so an account granted a capability by an
     * admin flag is not refused it here while the save path would have allowed
     * it.
     *
     * @return array<string, bool>
     */
    public static function forUser(?User $user): array
    {
        $features = [];

        foreach (self::featureKeys() as $feature) {
            $features[$feature] = $user === null
                ? false
                : PlanPolicy::userHasFeature($user, $feature)
                    // `userHasFeature` reads the trial's own tier, which
                    // includes what the trial withholds; the workspace check
                    // the bulk send screen applies does not.
                    && ! (in_array($feature, PlanPolicy::TRIAL_WITHHELD_FEATURES, true) && $user->isOnPlanTrial());
        }

        return $features;
    }

    public static function forWorkspace(Workspace $workspace): array
    {
        $features = [];
        foreach (self::featureKeys() as $feature) {
            $features[$feature] = PlanPolicy::workspaceHasFeature($workspace, $feature);
        }

        return $features;
    }

    /**
     * What a tier itself includes, for generation with no account behind it:
     * a guest's conversion is built for the free tier, the plan it lands on
     * when they sign up and claim it.
     *
     * @return array<string, bool>
     */
    public static function forTier(string $tier): array
    {
        $features = [];
        foreach (self::featureKeys() as $feature) {
            $features[$feature] = PlanPolicy::feature($tier, $feature);
        }

        return $features;
    }

    public function promptConstraints(): string
    {
        $blockedTypes = array_values(array_filter(
            array_keys(self::FIELD_TYPE_FEATURES),
            fn (string $type): bool => ! $this->allowsFieldType($type),
        ));

        return implode("\n", [
            'Account capabilities are authoritative, not suggestions.',
            'Unavailable new block types: ' . (implode(', ', $blockedTypes) ?: 'none') . '.',
            'Unavailable field settings: ' . (implode(', ', $this->blockedFieldFlags()) ?: 'none') . '.',
            'Never promise an unavailable capability or simulate it with a misleading label.',
            'An unavailable field flag may still be explicitly disabled; never enable it.',
            'Existing blocks may be kept; do not replace or remove them because of these limits.',
            'If a requested capability is unavailable, explain the limit and use an honest supported alternative only when it still collects the requested information.',
        ]);
    }

    /**
     * Every distinct plan feature this class gates something on.
     *
     * Includes every feature a knowledge entry in the capability manifest is
     * gated on (`ProductKnowledge::features()`): the assistant describes those
     * by plan, and a feature missing from the resolved map reads as available.
     *
     * @return array<int, string>
     */
    public static function featureKeys(): array
    {
        return array_values(array_unique(array_merge(
            array_values(self::FORM_SETTING_FEATURES),
            array_values(self::FIELD_FLAG_FEATURES),
            array_values(self::FIELD_TYPE_FEATURES),
            self::DISCLOSED_FEATURES,
            self::CONFIRMED_FEATURES,
            \App\Service\AI\FormChat\ProductKnowledge::features(),
        )));
    }

    public function allowsFormSetting(string $key): bool
    {
        return $this->allows(self::FORM_SETTING_FEATURES[$key] ?? null);
    }

    /**
     * Whether the account holds a named plan feature.
     *
     * The lookup above resolves a *payload key* through this class's own map,
     * which is right for the generator's blueprint. The chat settings catalog
     * names its gate directly, because one feature can gate several of its keys
     * — both halves of the social preview are `seo_meta` — and a per-key map
     * would have to repeat the fact in two places to say it once.
     */
    public function allowsFeature(string $feature): bool
    {
        return $this->allows($feature);
    }

    public function allowsFieldFlag(string $key): bool
    {
        return $this->allows(self::FIELD_FLAG_FEATURES[$key] ?? null);
    }

    /**
     * Whether the generator may author this block type at all.
     *
     * The deployment switch is checked here as well as the plan, because an
     * install that does not ship the block has no editor to open the result in
     * — a generated form referencing it would be unopenable, not merely
     * downgraded.
     */
    public function allowsFieldType(string $type): bool
    {
        if ($type === RepeaterSchema::TYPE && ! self::blockIsDeployed()) {
            return false;
        }

        return $this->allows(self::FIELD_TYPE_FEATURES[$type] ?? null);
    }

    /**
     * The deployment switch, read only where there is an application to read
     * it from. Prompt schemas are also built in plain unit tests with no
     * container booted, and a switch that cannot be read there is not the same
     * as a block that is switched off.
     */
    private static function blockIsDeployed(): bool
    {
        $container = Container::getInstance();

        return $container->bound('config')
            ? RepeaterSchema::deploymentEnabled()
            : true;
    }

    /**
     * `$types`, less anything this plan or install cannot author.
     *
     * @param  array<int, string>  $types
     * @return array<int, string>
     */
    public function allowedFieldTypes(array $types): array
    {
        return array_values(array_filter(
            $types,
            fn (string $type): bool => $this->allowsFieldType($type),
        ));
    }

    /**
     * The form-level keys the generator must not write on this plan.
     *
     * @return array<int, string>
     */
    public function blockedFormSettings(): array
    {
        return array_values(array_filter(
            array_keys(self::FORM_SETTING_FEATURES),
            fn (string $key): bool => ! $this->allowsFormSetting($key),
        ));
    }

    /**
     * The field-level flags the generator must not set on this plan.
     *
     * @return array<int, string>
     */
    public function blockedFieldFlags(): array
    {
        return array_values(array_filter(
            array_keys(self::FIELD_FLAG_FEATURES),
            fn (string $key): bool => ! $this->allowsFieldFlag($key),
        ));
    }

    /**
     * A key nobody gated, or a plan nobody resolved, is allowed. Failing open
     * keeps the generator's behaviour unchanged wherever entitlements were not
     * supplied; the save path still strips anything the plan cannot hold.
     */
    private function allows(?string $feature): bool
    {
        if ($feature === null || ! array_key_exists($feature, $this->features)) {
            return true;
        }

        return $this->features[$feature];
    }
}
