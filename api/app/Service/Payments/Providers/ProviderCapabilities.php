<?php

namespace App\Service\Payments\Providers;

final class ProviderCapabilities
{
    /**
     * @param  list<string>  $currencies  ISO 4217 codes the provider can charge
     * @param  list<int>  $testAccounts  shared public test accounts (staff only)
     */
    public function __construct(
        public readonly int $maxInstallments,
        public readonly array $currencies,
        public readonly bool $issuesDocuments,
        public readonly bool $refunds,
        public readonly array $testAccounts,
    ) {
    }
}
