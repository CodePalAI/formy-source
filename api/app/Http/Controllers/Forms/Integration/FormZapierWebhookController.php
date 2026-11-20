<?php

namespace App\Http\Controllers\Forms\Integration;

use App\Http\Controllers\Controller;
use App\Http\Requests\Integration\Zapier\StoreFormZapierWebhookRequest;
use App\Models\Forms\Form;
use App\Models\Integration\FormZapierWebhook;
use App\Service\Forms\FormDefinitionOperations;

class FormZapierWebhookController extends Controller
{
    /**
     * Controller for Zappier webhook subscriptions.
     */
    public function __construct()
    {
        $this->middleware('auth');
    }

    public function store(StoreFormZapierWebhookRequest $request)
    {
        $hook = $request->instanciateHook();
        $this->authorize('store', $hook);

        app(FormDefinitionOperations::class)->withLiveForm(
            $request->user(), $hook->form,
            function (Form $locked) use ($hook): void {
                $hook->setRelation('form', $locked);
                $this->authorize('store', $hook);
                $hook->save();
            },
            'update',
        );

        return $this->success([
            'message' => trans('messages.integration.webhook_created'),
            'hook' => $hook,
        ]);
    }

    public function delete($id)
    {
        $hook = FormZapierWebhook::findOrFail($id);
        $this->authorize('delete', $hook);

        $hook->delete();

        return $this->success([
            'message' => trans('messages.integration.webhook_deleted'),
        ]);
    }
}
