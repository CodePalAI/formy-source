<?php

namespace App\Models\Traits;

use App\Service\Forms\FormIntegrationParentLock;

trait LocksFormIntegrationParent
{
    public function save(array $options = [])
    {
        return app(FormIntegrationParentLock::class)->persist($this, fn () => parent::save($options));
    }

    public function restore()
    {
        return app(FormIntegrationParentLock::class)->persist($this, fn () => $this->restoreWithoutParentLock(), restoring: true);
    }
}
