<?php

namespace App\Http\Controllers\Forms\Integration;

use App\Http\Controllers\Controller;
use App\Http\Resources\FormIntegrationsEventResource;
use App\Models\Forms\Form;

class FormIntegrationsEventController extends Controller
{
    public function __construct()
    {
        $this->middleware('auth');
    }

    /**
     * Enough history to see a pattern, few enough to render.
     */
    private const MAX_EVENTS = 50;

    public function index(Form $form, string $integrationid)
    {
        $this->authorize('manageIntegrations', $form);
        $formIntegration = $form->integrations()->findOrFail((int) $integrationid);

        // One row is written per submission per integration and nothing prunes
        // them, so an unbounded read shipped a form's entire history to the
        // browser — worst on exactly the busy forms whose owner is most likely
        // to be looking.
        return FormIntegrationsEventResource::collection(
            $formIntegration->events()
                ->orderByDesc('created_at')
                ->limit(self::MAX_EVENTS)
                ->get()
        );
    }
}
