<?php

namespace App\Http\Requests\Integration;

use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\OAuthProvider;
use App\Integrations\OAuth\OAuthProviderService;
use App\Rules\IntegrationLogicRule;
use App\Service\Forms\FormIntegrationGate;
use App\Service\OAuth\OAuthFlowOrchestrator;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class FormIntegrationsRequest extends FormRequest
{
    public array $integrationRules = [];

    private ?string $integrationClassName = null;
    private ?Form $form = null;

    public function __construct(Request $request)
    {
        $this->form = request()->route('form');
        if ($request->integration_id) {
            // Load integration class, and get rules
            $integration = FormIntegration::getIntegration($request->integration_id);
            if (! is_null($integration) && isset($integration['file_name']) && class_exists(
                'App\Integrations\Handlers\\' . $integration['file_name']
            )) {
                $this->integrationClassName = 'App\Integrations\Handlers\\' . $integration['file_name'];
                $this->loadIntegrationRules();
                return;
            }
        }
        // Unknown ids are left for the validation rule. Throwing here would run
        // before authorize(), letting malformed input distinguish an existing
        // cross-tenant form from a missing one.
    }

    /**
     * Entitlement is decided before field validation.
     *
     * Ownership first, so a stranger never learns anything about the target
     * workspace's plan; then the plan/availability gate, so a workspace that
     * cannot use this integration is told exactly that instead of receiving
     * validation errors for a configuration it will never be allowed to save.
     */
    public function authorize(): bool
    {
        if (!$this->form || !$this->user() || $this->user()->cannot('manageIntegrations', $this->form)) {
            return false;
        }

        if ($this->integrationClassName !== null) {
            FormIntegrationGate::assert($this->form, (string) $this->integration_id);
        }

        return true;
    }

    protected function prepareForValidation(): void
    {
        $data = $this->input('data');
        if ($this->input('integration_id') === 'sms' && is_array($data)
            && is_string($data['recipients'] ?? null)) {
            $data['recipients'] = array_values(array_filter(
                array_map('trim', preg_split('/[,;\r\n]+/u', $data['recipients']) ?: []),
                fn (string $recipient) => $recipient !== '',
            ));
            $this->merge(['data' => $data]);
        }
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array
     */
    public function rules()
    {
        $rules = array_merge([
            'integration_id' => ['required', Rule::in(array_keys(FormIntegration::getAllIntegrations()))],
            'oauth_id' => [
                $this->isOAuthRequired() ? 'required' : 'nullable',
                // `exists` accepts an array and checks each element, so without
                // this an array of ids validates and later resolves to a
                // Collection where a model is expected.
                'integer',
                Rule::exists('oauth_providers', 'id')->where(function ($query) {
                    if ($this->form?->workspace) {
                        $query->whereIn('user_id', $this->form->workspace->users()->select('users.id'));
                        return;
                    }

                    if ($this->user()) {
                        $query->where('user_id', $this->user()->id);
                    }
                }),
            ],
            'data' => [
                'present',
                'array',
            ],
            'status' => ['required', Rule::in([FormIntegration::STATUS_ACTIVE, FormIntegration::STATUS_INACTIVE])],
            'logic' => [new IntegrationLogicRule()],
        ], $this->integrationRules);

        return $rules;
    }

    /**
     * Give the validated fields a better "human-readable" name
     *
     * @return array
     */
    public function attributes()
    {
        $attributes = $this->integrationClassName === null
            ? []
            : $this->integrationClassName::getValidationAttributes();

        $fields = [];
        foreach ($this->rules() as $key => $value) {
            $attributeKey = str_replace('data.', '', $key);
            $translationKey = 'validation.attributes.' . $attributeKey;
            $translatedAttribute = trans($translationKey);

            // `trans()` answers with the key it was given when a line is
            // missing, and this value is interpolated straight into a message
            // the author reads — so an untranslated fallback printed
            // "The selected validation.attributes.integration_setting is
            // invalid." Neither branch is trusted to have a line.
            $fields[$key] = $attributes[$key]
                ?? self::translatedOrNull($translationKey)
                ?? self::translatedOrNull('validation.attributes.integration_setting')
                ?? str_replace('_', ' ', $attributeKey);
        }

        return $fields;
    }

    /**
     * The line for a key, or null when there is no line — never the key itself.
     */
    private static function translatedOrNull(string $key): ?string
    {
        $line = trans($key);

        return $line !== $key && is_string($line) ? $line : null;
    }

    protected function isOAuthRequired(): bool
    {
        return $this->integrationClassName !== null
            && $this->integrationClassName::isOAuthRequired();
    }

    /**
     * An account can be genuinely connected and still be unable to do the work:
     * signing in with Google grants `openid profile email` and nothing more, so
     * a provider row exists with none of the permissions Sheets or Drive need.
     *
     * The editor already hides those accounts, but a stale tab or a direct call
     * would otherwise save an integration that can only fail later, in the
     * background, where nobody is watching. The scopes are read from the driver
     * rather than listed here, so a provider that grows a new requirement is
     * covered without touching this.
     */
    public function withValidator($validator): void
    {
        $validator->after(function ($validator) {
            if ($validator->errors()->has('oauth_id')) {
                return;
            }

            $oauthId = $this->input('oauth_id');

            if (! $oauthId || ! is_scalar($oauthId) || ! $this->integrationClassName) {
                return;
            }

            $provider = OAuthProvider::find($oauthId);

            if (! $provider) {
                return;
            }

            if ($this->integration_id === 'google_sheets' && $provider->provider !== OAuthProviderService::Google) {
                $validator->errors()->add('oauth_id', trans('validation.integration_request.oauth_invalid'));

                return;
            }

            $driver = $provider->provider->getDriver();

            // Only what connecting *for an integration* asks for beyond what
            // signing in asks for. That difference is the whole bug: everything
            // common to both intents was granted whichever way the account
            // arrived, and a provider that draws no such distinction (Stripe,
            // Telegram) has nothing here to be missing.
            $integrationOnly = array_diff(
                $driver->getScopesForIntent(OAuthFlowOrchestrator::INTENT_INTEGRATION),
                $driver->getScopesForIntent(OAuthFlowOrchestrator::INTENT_AUTH)
            );

            $missing = array_diff($integrationOnly, $provider->scopes ?? []);

            if ($missing === []) {
                return;
            }

            $validator->errors()->add(
                'oauth_id',
                trans('validation.integration_request.oauth_missing_scopes', ['email' => $provider->email])
            );
        });
    }

    private function loadIntegrationRules()
    {
        foreach ($this->integrationClassName::getValidationRules($this->form) as $key => $value) {
            $this->integrationRules['data.' . $key] = $value;
        }
    }

    public function toIntegrationData(): array
    {
        return $this->integrationClassName::formatData([
            'status' => $this->validated('status'),
            'integration_id' => $this->validated('integration_id'),
            'data' => $this->validated('data') ?? [],
            'logic' => $this->validated('logic') ?? [],
            'oauth_id' => $this->validated('oauth_id'),
        ]);
    }

    /**
     * Get the error messages for the defined validation rules.
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'oauth_id.required' => trans('validation.integration_request.oauth_required'),
            'oauth_id.exists' => trans('validation.integration_request.oauth_invalid'),
        ];
    }
}
