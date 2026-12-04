<?php

namespace Tests;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Forms\FormSubmissionDataFactory;
use Database\Factories\FormFactory;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;

trait TestHelpers
{
    /**
     * Creates a workspace for a user
     */
    public function createUserWorkspace(User $user)
    {
        if (!$user) {
            return null;
        }

        $workspace = Workspace::create([
            'name' => 'Form Testing',
            'icon' => '🧪',
        ]);

        $user->workspaces()->sync([
            $workspace->id => [
                'role' => 'admin',
            ],
        ], false);

        return $workspace;
    }

    /**
     * Creates a form model instance without saving it to the database
     *
     * @param User $user The user who owns the form
     * @param Workspace $workspace The workspace the form belongs to
     * @param array $data Additional data for the form
     * @return Form The form model instance
     */
    public function makeForm(User $user, Workspace $workspace, array $data = [])
    {
        $dbProperties = [
            [
                'name' => 'Name',
                'type' => 'text',
                'hidden' => false,
                'required' => false,
            ],
            [
                'name' => 'Message',
                'type' => 'text',
                'hidden' => false,
                'required' => false,
                'multi_lines' => true,
            ],
            [
                'name' => 'Number',
                'type' => 'number',
                'hidden' => false,
                'required' => false,
            ],
            [
                'name' => 'Rating',
                'type' => 'rating',
                'hidden' => false,
                'required' => false,
                'rating_max_value' => 5
            ],
            [
                'name' => 'Scale',
                'type' => 'scale',
                'hidden' => false,
                'required' => false,
                'scale_min_value' => 1,
                'scale_max_value' => 10,
                'scale_step_value' => 1,
            ],
            [
                'name' => 'Slider',
                'type' => 'slider',
                'hidden' => false,
                'required' => false,
                'slider_min_value' => 1,
                'slider_max_value' => 100,
                'slider_step_value' => 1,
            ],
            [
                'name' => 'Select',
                'type' => 'select',
                'hidden' => false,
                'required' => false,
                'allow_creation' => false,
                'select' => [
                    'options' => [['id' => 'First', 'name' => 'First'], ['id' => 'Second', 'name' => 'Second']],
                ],
            ],
            [
                'name' => 'Multi Select',
                'type' => 'multi_select',
                'hidden' => false,
                'required' => false,
                'allow_creation' => false,
                'multi_select' => [
                    'options' => [['id' => 'One', 'name' => 'One'], ['id' => 'Two', 'name' => 'Two'], ['id' => 'Three', 'name' => 'Three']],
                ],
            ],
            [
                'name' => 'Date',
                'type' => 'date',
                'hidden' => false,
                'required' => false,
            ],
            [
                'name' => 'Checkbox',
                'type' => 'checkbox',
                'hidden' => false,
                'required' => false,
            ],
            [
                'name' => 'URL',
                'type' => 'url',
                'hidden' => false,
                'required' => false,
            ],
            [
                'name' => 'Email',
                'type' => 'email',
                'hidden' => false,
                'required' => false,
            ],
            [
                'name' => 'Phone Number',
                'type' => 'phone_number',
                'hidden' => false,
                'required' => false,
            ],
            [
                'name' => 'Files',
                'type' => 'files',
                'hidden' => false,
                'required' => false,
            ],
        ];

        return Form::factory()
            ->withProperties(FormFactory::formatProperties($dbProperties))
            ->forWorkspace($workspace)
            ->createdBy($user)
            // General-purpose fixtures retain the legacy opt-out ceremony.
            // Default-behaviour tests construct a Form or omit these API keys.
            ->make(array_replace([
                'require_signer_identity_verification' => false,
                'pdf_settings' => ['include_signature_certificate' => false],
            ], $data));
    }

    /**
     * Creates a form with the given data
     *
     * @param User $user The user who owns the form
     * @param Workspace $workspace The workspace the form belongs to
     * @param array $data Additional data for the form
     * @return Form The created form
     */
    public function createForm(User $user, Workspace $workspace, array $data = [])
    {
        $form = $this->makeForm($user, $workspace, $data);
        $form->save();

        return $form;
    }

    public function createUser(array $data = [])
    {
        return \App\Models\User::factory()->create($data);
    }

    public function createProUser()
    {
        $user = $this->createUser();

        $subscription = $user->subscriptions()->create([
            'type' => 'default',
            'paddle_id' => Str::random(),
            'status' => 'active',
        ]);
        $subscription->items()->create([
            'product_id' => Str::random(),
            'price_id' => Str::random(),
            'status' => 'active',
            'quantity' => 1,
        ]);

        return $user;
    }

    /**
     * Create a user subscribed to a specific self-serve paid tier
     * (lite / basic / pro). Pins the family's Paddle product id in the test
     * config and attaches a matching active `default` subscription so the
     * tier resolver maps the workspace to exactly that tier — unlike
     * {@see createProUser()}, whose random product id grandfathers to the
     * Unlimited tier.
     */
    public function createUserOnTier(string $tier, ?User $user = null): User
    {
        $user = $user ?: $this->createUser();

        $productId = 'prod_test_' . $tier;
        config(["pricing.test.$tier.product_id" => $productId]);

        $subscription = $user->subscriptions()->create([
            'type' => 'default',
            'paddle_id' => Str::random(),
            'status' => 'active',
        ]);
        $subscription->items()->create([
            'product_id' => $productId,
            'price_id' => Str::random(),
            'status' => 'active',
            'quantity' => 1,
        ]);

        $user->flush();

        return $user;
    }

    /**
     * Start the signature-form trial for a user the way production does: by
     * publishing a form that collects signatures. Runs the real
     * PlanTrialService, so the grant, its tracking offer and the
     * `plan.trial_started` audit row are exactly what it writes.
     *
     * Pinned to the `auto` start mode, where publishing starts the trial and
     * nothing offers it. The default `hybrid` mode starts it the same way;
     * from an offer the owner's start writes the same offer row and audit
     * entry.
     *
     * Queued listeners are faked for the same reason PlanTrialTest fakes
     * them: the sync queue would run HandleSubscriptionCreated inside the
     * entitlement write that created the grant, which that write refuses.
     */
    public function startSignatureTrial(User $user, ?Workspace $workspace = null): \App\Models\Billing\ProGrantOffer
    {
        config([
            'formy.plan_trial.enabled' => true,
            'formy.plan_trial.tier' => 'basic',
            'formy.plan_trial.days' => 14,
            'formy.plan_trial.start' => 'auto',
        ]);
        \Illuminate\Support\Facades\Mail::fake();
        \Illuminate\Support\Facades\Queue::fake([\Illuminate\Events\CallQueuedListener::class]);

        $this->createForm($user, $workspace ?? $this->createUserWorkspace($user), [
            'visibility' => 'public',
            'properties' => [
                ['id' => 'sig_1', 'name' => 'Signature', 'type' => 'signature', 'required' => true, 'hidden' => false],
            ],
        ]);

        config(['formy.plan_trial.enabled' => false]);
        $user->flush();

        return \App\Models\Billing\ProGrantOffer::query()
            ->where('user_id', $user->id)
            ->where('source', \App\Models\Billing\ProGrantOffer::SOURCE_TRIAL)
            ->firstOrFail();
    }

    public function actingAsTierUser(string $tier, ?User $user = null): User
    {
        return $this->actingAsUser($this->createUserOnTier($tier, $user));
    }

    public function createBusinessUser(?User $user = null): User
    {
        return $this->createUserOnTier('basic', $user);
    }

    public function actingAsBusinessUser(?User $user = null): User
    {
        return $this->actingAsUser($this->createBusinessUser($user));
    }

    public function createEnterpriseUser(?User $user = null): User
    {
        $user = $user ?: $this->createUser();
        $user->subscriptions()->create([
            'type' => 'enterprise',
            'paddle_id' => Str::random(),
            'status' => 'active',
        ]);
        $user->flush();

        return $user;
    }

    public function actingAsEnterpriseUser(?User $user = null): User
    {
        return $this->actingAsUser($this->createEnterpriseUser($user));
    }

    public function createAppSumoLicensedUser(int $tier = 1): User
    {
        $user = $this->createUser();
        $user->licenses()->create([
            'license_key' => Str::random(32),
            'license_provider' => 'appsumo',
            'status' => \App\Models\License::STATUS_ACTIVE,
            'meta' => ['tier' => $tier],
        ]);
        $user->flush();

        return $user;
    }

    public function createTrialingUser()
    {
        $user = $this->createUser();
        $subscription = $user->subscriptions()->create([
            'type' => 'default',
            'paddle_id' => Str::random(),
            'status' => 'trialing',
            'trial_ends_at' => now()->addDays(5),
        ]);
        $subscription->items()->create([
            'product_id' => Str::random(),
            'price_id' => Str::random(),
            'status' => 'trialing',
            'quantity' => 1,
        ]);

        return $user;
    }

    public function actingAsUser(?User $user = null)
    {
        if ($user == null) {
            $user = $this->createUser();
        }

        $this->postJson('/login', [
            'email' => $user->email,
            'password' => 'Abcd@1234',
        ])->assertSuccessful();

        return $user;
    }

    /**
     * Creates a user with a Pro subscription
     *
     * @return User|\Illuminate\Database\Eloquent\Collection|\Illuminate\Database\Eloquent\Model|null
     */
    public function actingAsProUser(?User $user = null)
    {
        if ($user == null) {
            $user = $this->createProUser();
        }

        return $this->actingAsUser($user);
    }

    public function actingAsTrialingUser(?User $user = null)
    {
        if ($user == null) {
            $user = $this->createTrialingUser();
        }

        return $this->actingAsUser($user);
    }

    public function actingAsGuest($guard = null)
    {
        if (Auth::check()) {
            Auth::logout();
        }
        $this->assertGuest();

        return $this;
    }

    public function actingAsAdmin(?User $user = null)
    {
        if ($user == null) {
            // Create admin user by setting email in admin config
            $adminEmail = 'admin@test.com';
            config(['opnform.admin_emails' => [$adminEmail]]);
            $user = $this->createUser(['email' => $adminEmail]);
        }

        return $this->actingAsUser($user);
    }

    public function createFormIntegration($integrationId, $formId, $settings = [])
    {
        $data = [
            'status' => 'active',
            'integration_id' => $integrationId,
            'logic' => null,
            'data' => $settings
        ];

        $response = $this->postJson(route('open.forms.integrations.create', $formId), $data)
            ->assertSuccessful()
            ->assertJson([
                'type' => 'success',
                'message' => 'Form Integration was created.'
            ]);

        return (object) $response->json('form_integration.data');
    }

    /**
     * Generates fake form submission data for testing
     *
     * @param Form $form The form to generate data for
     * @param array $data Additional data to merge with the generated data
     * @param bool $asFormSubmissionData If true, formats data as stored in FormSubmission
     * @return array The generated submission data
     */
    public function generateFormSubmissionData(Form $form, array $data = [], bool $asFormSubmissionData = false)
    {
        $factory = new FormSubmissionDataFactory($form);

        if ($asFormSubmissionData) {
            $factory->asFormSubmissionData();
        }

        $payload = $factory->createSubmissionData($data);

        return $asFormSubmissionData
            ? $payload
            : $payload + ['expected_form_revision' => $form->definition_revision];
    }
}
