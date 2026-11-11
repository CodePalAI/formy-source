<?php

header('Content-Type: application/json');
header('Cache-Control: public, max-age=86400');
header('Pragma: public');
header('Expires: Wed, 01 Jan 2031 00:00:00 GMT');

$body = file_get_contents('php://input');

echo json_encode([
    'uri' => $_SERVER['REQUEST_URI'],
    'method' => $_SERVER['REQUEST_METHOD'],
    'authorization' => $_SERVER['HTTP_AUTHORIZATION'] ?? null,
    'protocol' => $_SERVER['HTTP_MCP_PROTOCOL_VERSION'] ?? null,
    'body_bytes' => strlen($body),
    'body_hash' => hash('sha256', $body),
    'cgi_content_length' => $_SERVER['CONTENT_LENGTH'] ?? null,
    'transfer_encoding_present' => isset($_SERVER['HTTP_TRANSFER_ENCODING']),
], JSON_THROW_ON_ERROR);
