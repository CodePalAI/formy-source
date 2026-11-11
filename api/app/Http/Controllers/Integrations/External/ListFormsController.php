<?php

namespace App\Http\Controllers\Integrations\External;

use App\Http\Requests\External\ListFormsRequest;
use App\Http\Resources\External\FormResource;
use App\Models\Forms\Form;
use Illuminate\Foundation\Auth\Access\AuthorizesRequests;

class ListFormsController
{
    use AuthorizesRequests;

    public function __invoke(ListFormsRequest $request)
    {
        $workspace = $request->workspace();

        $this->authorize('ownsWorkspace', $workspace);
        $this->authorize('viewAny', Form::class);

        return FormResource::collection(
            $workspace->forms()->get()
        );
    }
}
