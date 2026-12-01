<?php

namespace App\Events\Forms;

use App\Models\Forms\Form;
use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class FormSubmitted
{
    use Dispatchable;
    use InteractsWithSockets;
    use SerializesModels;

    public $form;

    public $data;

    /**
     * Persisted submission `meta` (campaign attribution, IP when tracked).
     *
     * Defaulted on the property itself, not just the constructor: a listener
     * payload queued before this field existed is unserialized without calling
     * the constructor, and an uninitialized typed property would fatal on read
     * for the whole deploy window.
     */
    public array $meta = [];

    /** Server-owned runner bindings; property default also covers old queued events. */
    public array $deliveryContext = [];

    /**
     * True when this edited a response that had already been completed, so a
     * receiver can update the record it made rather than add another. Same
     * property default as above, for events queued before it existed.
     */
    public bool $isEdit = false;

    /**
     * True when a respondent's new submission was saved onto an existing
     * response because the form updates the record that matches it
     * (`database_fields_update`) instead of adding one. `isEdit` is true as
     * well when that record was complete, but nobody edited anything: the
     * form was sent again, so a trigger promising new submissions still fires.
     * Same property default as above, for events queued before it existed.
     */
    public bool $matchedExisting = false;

    /**
     * Create a new event instance.
     *
     * @return void
     */
    public function __construct(Form $form, array $data, array $meta = [], array $deliveryContext = [], bool $isEdit = false, bool $matchedExisting = false)
    {
        $this->form = $form;
        $this->data = $data;
        $this->meta = $meta;
        $this->deliveryContext = $deliveryContext;
        $this->isEdit = $isEdit;
        $this->matchedExisting = $matchedExisting;
    }
}
