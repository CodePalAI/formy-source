<?php

it('keeps Meta verification out of final nginx access and upstream error logs', function (string $file, string $upstream) {
    $config = file_get_contents(base_path('../docker/'.$file));

    expect(preg_match('~location\s+\~\s+(\S*webhooks/meta/whatsapp\S*)\s*\{([^}]+)\}~s', $config, $matches))
        ->toBe(1);
    $pattern = '~'.$matches[1].'~';
    $location = $matches[2];

    foreach ([
        '/api/webhooks/meta/whatsapp',
        '/api/webhooks/meta/whatsapp/',
        '/api/webhooks/meta/whatsapp///',
        '/webhooks/meta/whatsapp',
        '/webhooks/meta/whatsapp/',
        '/api/%77ebhooks/meta/whatsapp/',
    ] as $path) {
        expect(preg_match($pattern, rawurldecode($path)))->toBe(1);
    }
    foreach (['/api/healthcheck', '/api/webhooks/meta/whatsapp/other', '/api/webhooks/meta/whatsapp-not'] as $path) {
        expect(preg_match($pattern, $path))->toBe(0);
    }

    expect($location)
        ->toContain('access_log off;')
        ->toContain('error_log /dev/null;')
        ->toContain('fastcgi_pass '.$upstream.';')
        ->toContain('fastcgi_param SCRIPT_FILENAME $document_root/index.php;')
        ->toContain('fastcgi_param SCRIPT_NAME /index.php;')
        ->toContain('fastcgi_param REQUEST_URI /webhooks/meta/whatsapp$is_args$args;')
        ->not->toContain('try_files')
        ->and(strpos($config, $matches[0]))->toBeLessThan(strpos($config, 'location ~ \.php$'));

    if ($file === 'nginx.prod.conf') {
        expect($config)
            ->toContain('access_log /dev/stdout combined_referer_path if=$ordinary_request;')
            ->toContain('access_log /dev/stdout mcp_safe if=$mcp_request;');
    } else {
        expect($config)->toContain('access_log /dev/stdout;');
    }
})->with([
    'production' => ['nginx.prod.conf', '127.0.0.1:9000'],
    'compose' => ['nginx.conf', 'opnform-api:9000'],
    'development' => ['nginx.dev.conf', '$php_upstream'],
]);
