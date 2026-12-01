<?php

namespace App\Models\Billing;

use App\Models\Traits\TracksNativeEntitlements;
use Laravel\Paddle\SubscriptionItem as CashierSubscriptionItem;

class SubscriptionItem extends CashierSubscriptionItem
{
    use TracksNativeEntitlements;
}
