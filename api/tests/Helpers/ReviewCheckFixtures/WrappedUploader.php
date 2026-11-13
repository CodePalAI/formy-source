<?php

namespace Tests\Helpers\ReviewCheckFixtures;

use App\Models\Workspace;
use App\Service\Review\ReviewUploader;
use Illuminate\Http\Request;

/** A service around the uploader: whoever takes it can queue a check. */
class WrappedUploader
{
    public function __construct(private readonly ReviewUploader $uploader)
    {
    }

    public function upload(Request $request, Workspace $workspace): array
    {
        return $this->uploader->store($workspace, $request->user(), $request->file('file'));
    }
}
