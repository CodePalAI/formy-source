<?php

namespace Tests\Helpers\ReviewCheckFixtures;

use App\Models\Workspace;
use Illuminate\Http\Request;

/** Takes the wrapping service as a method parameter. */
class WrappedUploadController
{
    public function store(Request $request, Workspace $workspace, WrappedUploader $wrapped): array
    {
        return $wrapped->upload($request, $workspace);
    }
}
