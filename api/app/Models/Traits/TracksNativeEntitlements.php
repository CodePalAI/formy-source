<?php

namespace App\Models\Traits;

use App\Service\Plans\NativeEntitlementChanges;

trait TracksNativeEntitlements
{
    public function save(array $options = [])
    {
        return app(NativeEntitlementChanges::class)->record($this, fn () => parent::save($options));
    }

    public function delete()
    {
        return app(NativeEntitlementChanges::class)->record($this, fn () => parent::delete());
    }
}
