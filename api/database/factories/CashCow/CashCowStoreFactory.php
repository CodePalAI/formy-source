<?php

namespace Database\Factories\CashCow;

use App\Models\CashCow\CashCowStore;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<CashCowStore>
 */
class CashCowStoreFactory extends Factory
{
    protected $model = CashCowStore::class;

    public function definition(): array
    {
        $token = 'XX-'.$this->faker->regexify('[A-Za-z0-9]{40}').'==';

        return [
            'cashcow_store_id' => $this->faker->unique()->numberBetween(1000, 999999),
            'cashcow_account_id' => (string) $this->faker->numberBetween(1000, 999999),
            'name' => 'החנות של '.$this->faker->firstName(),
            'owner_name' => $this->faker->name(),
            'owner_email' => $this->faker->unique()->safeEmail(),
            'store_urls' => ['https://www.'.$this->faker->unique()->domainWord().'.co.il'],
            'account_token' => $token,
            'account_token_fingerprint' => hash('sha256', 'cashcow-account-token:'.$token),
            'permissions' => 'info,orders',
            'status' => CashCowStore::STATUS_ACTIVE,
            'last_launch_at' => now(),
            'account_refreshed_at' => now(),
        ];
    }

    public function linkedTo(Workspace $workspace, ?User $by = null): static
    {
        return $this->state(fn () => [
            'workspace_id' => $workspace->id,
            'linked_by' => $by?->id,
            'linked_at' => now(),
        ]);
    }
}
