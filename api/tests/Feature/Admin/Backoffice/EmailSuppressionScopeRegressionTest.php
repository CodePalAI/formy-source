<?php

use App\Models\Email\EmailSuppression;
use App\Models\User;

beforeEach(function () {
    $admin = User::factory()->create(['email' => 'scope-admin@example.test']);
    config()->set('opnform.admin_emails', [$admin->email]);
    $this->actingAs($admin);
});

it('uses omission for an unfiltered list and matches every supplied scope literally', function () {
    EmailSuppression::factory()->create(['scope' => 'all', 'email' => 'all@example.test']);
    EmailSuppression::factory()->create(['scope' => 'optional', 'email' => 'optional@example.test']);
    EmailSuppression::factory()->create(['scope' => 'marketing', 'email' => 'marketing@example.test']);

    $this->getJson('/admin/email-suppressions')->assertOk()->assertJsonCount(3, 'data');

    foreach (['all', 'optional', 'marketing'] as $scope) {
        $this->getJson('/admin/email-suppressions?scope='.$scope)
            ->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.scope', $scope)
            ->assertJsonPath('data.0.email', $scope.'@example.test');
    }
});

it('rejects a supplied empty or unknown scope rather than treating it as unfiltered', function (string $scope) {
    $this->getJson('/admin/email-suppressions?scope='.$scope)
        ->assertUnprocessable()->assertJsonValidationErrors('scope');
})->with(['', 'everything']);
