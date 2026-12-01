<?php

namespace App\Events\Models;

use App\Models\Forms\Form;
use App\Service\Forms\NativeFormCreationContext;
use App\Service\Forms\NativeFormInitialization;
use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class FormCreated
{
    use Dispatchable;
    use InteractsWithSockets;
    use SerializesModels;

    public readonly ?NativeFormCreationContext $creationContext;

    /**
     * Create a new event instance.
     *
     * @return void
     */
    public function __construct(public Form $form)
    {
        $this->creationContext = app()->bound(NativeFormInitialization::class)
            ? app(NativeFormInitialization::class)->eventContext($form) : null;
    }

    public function suppressesOptionalCreationEffects(): bool
    {
        return ($this->creationContext ?? null)?->suppressesOptionalEffects($this->form) ?? false;
    }
}
