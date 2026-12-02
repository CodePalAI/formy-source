<?php

use App\Models\User;
use App\Service\PaddleCheckoutContext;

function contextUser(string $customerId): User
{
    $user = new User();
    $user->id = 42;
    $user->setRelation('customer', (object) ['paddle_id' => $customerId]);

    return $user;
}

it('returns a minimal new-subscription context for the owning Formy customer', function () {
    $service = new PaddleCheckoutContext(fn () => [
        'id' => 'txn_' . str_repeat('a', 26),
        'customer_id' => 'ctm_owner',
        'origin' => 'web',
        'status' => 'ready',
        'collection_mode' => 'automatic',
        'custom_data' => [
            'app' => 'formy',
            'user_id' => '42',
            'plan_family' => 'basic',
            'plan' => 'monthly',
        ],
    ], fn () => ['plan_family' => 'basic', 'plan' => 'monthly']);

    expect($service->resolve(contextUser('ctm_owner'), 'txn_' . str_repeat('a', 26)))
        ->toBe([
            'transaction_id' => 'txn_' . str_repeat('a', 26),
            'flow' => 'new_subscription_recovery',
            'plan_family' => 'basic',
            'plan' => 'monthly',
            'trial' => null,
        ]);
});

it('classifies Formy payment maintenance separately from a new subscription', function () {
    $service = new PaddleCheckoutContext(fn () => [
        'id' => 'txn_' . str_repeat('b', 26),
        'customer_id' => 'ctm_owner',
        'origin' => 'subscription_payment_method_change',
        'status' => 'past_due',
        'collection_mode' => 'automatic',
        'custom_data' => ['app' => 'formy'],
    ]);

    expect($service->resolve(contextUser('ctm_owner'), 'txn_' . str_repeat('b', 26)))
        ->toBe([
            'transaction_id' => 'txn_' . str_repeat('b', 26),
            'flow' => 'payment_method_update',
            'plan_family' => null,
            'plan' => null,
        ]);
});

it('rejects a transaction owned by another customer', function () {
    $service = new PaddleCheckoutContext(fn () => [
        'id' => 'txn_' . str_repeat('c', 26),
        'customer_id' => 'ctm_other',
        'origin' => 'web',
        'status' => 'ready',
        'collection_mode' => 'automatic',
        'custom_data' => ['app' => 'formy'],
    ]);

    expect($service->resolve(contextUser('ctm_owner'), 'txn_' . str_repeat('c', 26)))
        ->toBeNull();
});

it('rejects an explicitly branded CodePal transaction', function () {
    $service = new PaddleCheckoutContext(fn () => [
        'id' => 'txn_' . str_repeat('d', 26),
        'customer_id' => 'ctm_owner',
        'origin' => 'web',
        'status' => 'ready',
        'collection_mode' => 'automatic',
        'custom_data' => ['app' => 'codepal', 'plan_family' => 'basic'],
    ]);

    expect($service->resolve(contextUser('ctm_owner'), 'txn_' . str_repeat('d', 26)))
        ->toBeNull();
});

it('rejects a Formy transaction tagged for another Formy user', function () {
    $service = new PaddleCheckoutContext(fn () => [
        'id' => 'txn_' . str_repeat('f', 26),
        'customer_id' => 'ctm_owner',
        'origin' => 'web',
        'status' => 'ready',
        'collection_mode' => 'automatic',
        'custom_data' => [
            'app' => 'formy',
            'user_id' => '99',
            'plan_family' => 'basic',
            'plan' => 'monthly',
        ],
    ]);

    expect($service->resolve(contextUser('ctm_owner'), 'txn_' . str_repeat('f', 26)))
        ->toBeNull();
});

it('rejects purchase metadata that disagrees with the configured Paddle item', function () {
    $service = new PaddleCheckoutContext(fn () => [
        'id' => 'txn_' . str_repeat('g', 26),
        'customer_id' => 'ctm_owner',
        'origin' => 'web',
        'status' => 'ready',
        'collection_mode' => 'automatic',
        'custom_data' => [
            'app' => 'formy',
            'user_id' => '42',
            'plan_family' => 'pro',
            'plan' => 'yearly',
        ],
    ], fn () => ['plan_family' => 'basic', 'plan' => 'monthly']);

    expect($service->resolve(contextUser('ctm_owner'), 'txn_' . str_repeat('g', 26)))
        ->toBeNull();
});

it('rejects completed and malformed transaction identifiers', function () {
    $service = new PaddleCheckoutContext(fn () => [
        'id' => 'txn_' . str_repeat('e', 26),
        'customer_id' => 'ctm_owner',
        'origin' => 'web',
        'status' => 'completed',
        'collection_mode' => 'automatic',
        'custom_data' => ['app' => 'formy'],
    ]);

    expect($service->resolve(contextUser('ctm_owner'), 'bad-id'))->toBeNull()
        ->and($service->resolve(contextUser('ctm_owner'), 'txn_' . str_repeat('e', 26)))->toBeNull();
});
