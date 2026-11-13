<?php

namespace App\Service\CashCow\Api;

use LogicException;

final class CashCowApiFactory
{
    public static function make(): CashCowApi
    {
        if (config('cashcow.driver') === 'fake') {
            if (app()->environment('production')) {
                throw new LogicException('CASHCOW_DRIVER=fake is refused in production.');
            }

            return new FakeCashCowApi();
        }

        return HttpCashCowApi::fromConfig();
    }
}
