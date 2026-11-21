<?php

use App\Rules\PropertyValidators\PaymentPropertyValidator;
use App\Models\OAuthProvider;
use App\Models\User;
use App\Models\Workspace;

uses(\Tests\TestCase::class);

beforeEach(function () {
    // The validator now refuses payment blocks outright on a deployment with
    // no Stripe Connect credentials, which is the default in the test env.
    // Every assertion below is about the rules that apply *after* that gate,
    // so give them a configured deployment to run against.
    config()->set('app.self_hosted', false);
    config()->set('services.stripe.client_id', 'ca_test');
    config()->set('services.stripe.client_secret', 'sk_test_secret');
    config()->set('services.stripe.key', 'pk_test_key');
    config()->set('services.stripe.secret', 'sk_test_key');

    $this->user = User::factory()->create();
    $this->workspace = Workspace::factory()->create();
    $this->workspace->users()->attach($this->user->id, ['role' => 'admin']);

    // Create OAuth provider for Stripe
    $this->stripeAccount = OAuthProvider::factory()->for($this->user)->create([
        'provider' => 'stripe',
        'provider_user_id' => 'acct_test123'
    ]);
});

describe('amount validation', function () {
    it('accepts numeric amount greater than or equal to 1', function () {
        $validator = new PaymentPropertyValidator($this->workspace);

        $property = [
            'type' => 'payment',
            'amount' => 99.99,
            'currency' => 'USD',
            'stripe_account_id' => $this->stripeAccount->id
        ];

        $errors = $validator->validate($property, 0, ['properties' => [$property]]);

        expect($errors)->toBeEmpty();
    });

    it('rejects numeric amount less than 1', function () {
        $validator = new PaymentPropertyValidator($this->workspace);

        $property = [
            'type' => 'payment',
            'amount' => 0.5,
            'currency' => 'USD',
            'stripe_account_id' => $this->stripeAccount->id
        ];

        $errors = $validator->validate($property, 0, ['properties' => [$property]]);

        expect($errors)->toHaveKey('amount');
        expect($errors['amount'])->toBe('Amount must be a number of at least 1 or a field reference');
    });

    it('accepts amount with mention field reference', function () {
        $validator = new PaymentPropertyValidator($this->workspace);

        $mentionHtml = '<span mention="true" mention-field-id="field-123">Number Field</span>';
        $property = [
            'type' => 'payment',
            'amount' => $mentionHtml,
            'currency' => 'USD',
            'stripe_account_id' => $this->stripeAccount->id
        ];

        $errors = $validator->validate($property, 0, ['properties' => [$property]]);

        expect($errors)->toBeEmpty();
    });

    it('accepts amount with mention field containing currency symbol', function () {
        $validator = new PaymentPropertyValidator($this->workspace);

        $mentionHtml = '<span mention="true" mention-field-id="field-123">$50.00</span>';
        $property = [
            'type' => 'payment',
            'amount' => $mentionHtml,
            'currency' => 'USD',
            'stripe_account_id' => $this->stripeAccount->id
        ];

        $errors = $validator->validate($property, 0, ['properties' => [$property]]);

        expect($errors)->toBeEmpty();
    });

    it('rejects string amount without mention', function () {
        $validator = new PaymentPropertyValidator($this->workspace);

        $property = [
            'type' => 'payment',
            'amount' => 'invalid amount',
            'currency' => 'USD',
            'stripe_account_id' => $this->stripeAccount->id
        ];

        $errors = $validator->validate($property, 0, ['properties' => [$property]]);

        expect($errors)->toHaveKey('amount');
        expect($errors['amount'])->toBe('Amount must be a number of at least 1 or a field reference');
    });

    it('rejects missing amount', function () {
        $validator = new PaymentPropertyValidator($this->workspace);

        $property = [
            'type' => 'payment',
            'currency' => 'USD',
            'stripe_account_id' => $this->stripeAccount->id
        ];

        $errors = $validator->validate($property, 0, ['properties' => [$property]]);

        expect($errors)->toHaveKey('amount');
    });
});

describe('non-payment blocks', function () {
    it('skips validation for non-payment blocks', function () {
        $validator = new PaymentPropertyValidator($this->workspace);

        $property = [
            'type' => 'text',
            'name' => 'Text Field'
        ];

        $errors = $validator->validate($property, 0, ['properties' => [$property]]);

        expect($errors)->toBeEmpty();
    });
});

describe('deployment gating', function () {
    it('refuses a payment block when the deployment has no Stripe credentials', function () {
        // Not a plan or permission decision: the block is being rejected
        // because nothing downstream of it could succeed. Catching it at save
        // time is the last point where the person who hears about it is the
        // form owner rather than a respondent mid-checkout.
        config()->set('services.stripe.client_id', null);

        $validator = new PaymentPropertyValidator($this->workspace);

        $property = [
            'type' => 'payment',
            'amount' => 99.99,
            'currency' => 'USD',
            'stripe_account_id' => $this->stripeAccount->id,
        ];

        $errors = $validator->validate($property, 0, ['properties' => [$property]]);

        expect($errors)->toHaveKey('type');
    });

    it('still ignores non-payment blocks when Stripe is unconfigured', function () {
        config()->set('services.stripe.client_id', null);

        $validator = new PaymentPropertyValidator($this->workspace);

        $errors = $validator->validate(['type' => 'text'], 0, ['properties' => []]);

        expect($errors)->toBeEmpty();
    });
});
