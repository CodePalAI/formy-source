<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Default Filesystem Disk
    |--------------------------------------------------------------------------
    |
    | Here you may specify the default filesystem disk that should be used
    | by the framework. The "local" disk, as well as a variety of cloud
    | based disks are available to your application. Just store away!
    |
    */

    'default' => env('FILESYSTEM_DRIVER', 'local'),

    /*
    |--------------------------------------------------------------------------
    | Default Cloud Filesystem Disk
    |--------------------------------------------------------------------------
    |
    | Many applications store files both locally and in the cloud. For this
    | reason, you may specify a default "cloud" driver here. This driver
    | will be bound as the Cloud disk implementation in the container.
    |
    */

    'cloud' => env('FILESYSTEM_CLOUD', 's3'),

    /*
    |--------------------------------------------------------------------------
    | Filesystem Disks
    |--------------------------------------------------------------------------
    |
    | Here you may configure as many filesystem "disks" as you wish, and you
    | may even configure multiple disks of the same driver. Defaults have
    | been setup for each driver as an example of the required options.
    |
    | Supported Drivers: "local", "ftp", "sftp", "s3"
    |
    */

    'disks' => [

        'mcp-private' => [
            'driver' => 'local',
            'root' => storage_path('mcp-private'),
            'visibility' => 'private',
            'directory_visibility' => 'private',
            'serve' => false,
            'throw' => true,
            'permissions' => [
                'file' => ['private' => 0600],
                'dir' => ['private' => 0700],
            ],
        ],

        'journey' => [
            'driver' => env('JOURNEY_STORAGE_DRIVER', 'local'),
            'root' => env('JOURNEY_STORAGE_DRIVER', 'local') === 's3' ? 'journey-private' : storage_path('journey-private'),
            'visibility' => 'private',
            'directory_visibility' => 'private',
            'serve' => false,
            'throw' => true,
            'key' => env('AWS_ACCESS_KEY_ID'),
            'secret' => env('AWS_SECRET_ACCESS_KEY'),
            'region' => env('AWS_DEFAULT_REGION'),
            'bucket' => env('JOURNEY_AWS_BUCKET', env('AWS_BUCKET')),
            'endpoint' => env('AWS_ENDPOINT'),
            'use_path_style_endpoint' => env('AWS_USE_PATH_STYLE_ENDPOINT', true),
        ],

        'local' => [
            'driver' => 'local',
            'root' => storage_path('app'),
            'visibility' => env('LOCAL_FILESYSTEM_VISIBILITY', 'private'),
            'directory_visibility' => env('LOCAL_FILESYSTEM_VISIBILITY', 'private'),
            'serve' => true,
        ],

        'public' => [
            'driver' => 'local',
            'root' => storage_path('app/public'),
            'url' => env('APP_URL') . '/storage',
            'visibility' => 'public',
        ],

        's3' => [
            'driver' => 's3',
            'key' => env('AWS_ACCESS_KEY_ID'),
            'secret' => env('AWS_SECRET_ACCESS_KEY'),
            'region' => env('AWS_DEFAULT_REGION'),
            'bucket' => env('AWS_BUCKET'),
            'url' => env('AWS_URL'),
            'endpoint' => env('AWS_ENDPOINT'),
            // Custom endpoints (including R2) use API ingestion unless their
            // operator explicitly enables S3 browser POST-policy support.
            'use_post_uploads' => env('AWS_USE_POST_UPLOADS'),
            'use_path_style_endpoint' => env('AWS_USE_PATH_STYLE_ENDPOINT', true),
            'temporary_url_rewrites' => json_decode(env('AWS_TEMPORARY_URL_REWRITES', '{}'), true),
            // Flysystem otherwise issues a GetObjectAcl on every copy/move to carry the
            // source visibility over. Buckets with ACLs disabled (S3 Object Ownership =
            // BucketOwnerEnforced, which ours uses) have no per-object ACL to read, and the
            // task role is not granted s3:GetObjectAcl, so the lookup fails and takes the
            // whole move down with it. All access here is via signed URLs, so there is no
            // visibility to retain. Laravel applies the same override for Cloudflare R2.
            'retain_visibility' => env('AWS_RETAIN_VISIBILITY', false),
        ],

    ],

    /*
    |--------------------------------------------------------------------------
    | Symbolic Links
    |--------------------------------------------------------------------------
    |
    | Here you may configure the symbolic links that will be created when the
    | `storage:link` Artisan command is executed. The array keys should be
    | the locations of the links and the values should be their targets.
    |
    */

    'links' => [
        public_path('storage') => storage_path('app/public'),
    ],

];
