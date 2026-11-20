<?php

namespace Tests\Helpers\ReviewCheckFixtures;

use App\Models\Workspace;
use App\Service\Review\ReviewUploader;
use Illuminate\Http\Request;

/** Holds the uploader from its constructor, so only the property's type names it. */
class ConstructorUploadController
{
    public function __construct(private readonly ReviewUploader $uploader)
    {
    }

    public function store(Request $request, Workspace $workspace): array
    {
        return $this->uploader->store($workspace, $request->user(), $request->file('file'));
    }
}
