<?php

namespace App\Models\Billing;

use App\Models\Traits\TracksNativeEntitlements;
use Laravel\Paddle\Customer as CashierCustomer;

class Customer extends CashierCustomer
{
    use TracksNativeEntitlements;
}
