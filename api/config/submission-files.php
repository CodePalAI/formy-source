<?php

return [
    'enabled' => false,
    'backend' => env('SUBMISSION_FILES_BACKEND'),
    'host_id' => env('SUBMISSION_FILES_HOST_ID'),
    'root' => env('SUBMISSION_FILES_ROOT'),
    'limits' => [
        'objects_per_write' => env('SUBMISSION_FILES_OBJECTS_PER_WRITE'),
        'workspace_pending_objects' => env('SUBMISSION_FILES_WORKSPACE_PENDING_OBJECTS'),
        'global_pending_objects' => env('SUBMISSION_FILES_GLOBAL_PENDING_OBJECTS'),
        'global_pending_bytes' => env('SUBMISSION_FILES_GLOBAL_PENDING_BYTES'),
        'object_bytes' => env('SUBMISSION_FILES_OBJECT_BYTES'),
        'adoption_seconds' => env('SUBMISSION_FILES_ADOPTION_SECONDS'),
        'cleanup_seconds' => env('SUBMISSION_FILES_CLEANUP_SECONDS'),
    ],
];
