<?php

namespace Database\Factories;

use App\Models\OAuthProvider;
use Illuminate\Database\Eloquent\Factories\Factory;

class OAuthProviderFactory extends Factory
{
    protected $model = OAuthProvider::class;

    public function definition()
    {
        return [
            'provider' => 'google',
            'provider_user_id' => 'u_test',
            'email' => 'user@example.com',
            'name' => 'user',
            'access_token' => 'ac_test',
            'refresh_token' => 're_test',
            // A Google account connected to run an integration always carries
            // this, because that is the consent screen it came from. Leaving it
            // empty produced an account no real flow can create, and tests that
            // passed against a state production never reaches.
            'scopes' => ['openid', 'profile', 'email', 'https://www.googleapis.com/auth/drive.file'],
        ];
    }

    /**
     * The account Google hands back from "sign in with Google": real, usable
     * for logging in, and unable to touch a spreadsheet or a folder.
     */
    public function signInOnly(): static
    {
        return $this->state(fn () => [
            'scopes' => ['openid', 'profile', 'email'],
        ]);
    }
}
