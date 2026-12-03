<?php

use React\Dns\Model\Message;
use React\Dns\Model\Record;
use React\Dns\Protocol\BinaryDumper;
use React\Dns\Protocol\Parser;

if (PHP_SAPI !== 'cli' || count($argv) !== 3 || ! in_array($argv[1], ['http', 'dns'], true)) {
    exit(1);
}
require dirname(__DIR__, 3).'/vendor/autoload.php';

$mode = $argv[1];
$directory = realpath($argv[2]);
if ($directory === false || ! str_starts_with(basename($directory), 'formy-mcp-metadata-')) {
    exit(1);
}
$context = stream_context_create(['ssl' => [
    'local_cert' => $directory.'/certificate.pem',
    'local_pk' => $directory.'/key.pem',
    'verify_peer' => false,
]]);
$server = stream_socket_server(
    ($mode === 'dns' ? 'udp' : 'tcp').'://127.0.0.1:0',
    $error,
    $message,
    $mode === 'dns' ? STREAM_SERVER_BIND : STREAM_SERVER_BIND | STREAM_SERVER_LISTEN,
    $context
);
if ($server === false) {
    exit(2);
}
$port = (int) substr(strrchr(stream_socket_get_name($server, false), ':'), 1);
// DNS answers on UDP and TCP on one port. The OS picked a free UDP port; on a
// busy machine its TCP twin can already be taken, and the bind warning would
// then reach stdout before the port line. Pick another pair instead.
$tcp = null;
for ($attempt = 0; $mode === 'dns' && $attempt < 50; $attempt++) {
    $tcp = @stream_socket_server('tcp://127.0.0.1:'.$port, $error, $message);
    if ($tcp !== false) {
        break;
    }
    fclose($server);
    $server = stream_socket_server('udp://127.0.0.1:0', $error, $message, STREAM_SERVER_BIND, $context);
    if ($server === false) {
        exit(2);
    }
    $port = (int) substr(strrchr(stream_socket_get_name($server, false), ':'), 1);
}
if ($tcp === false) {
    fclose($server);
    exit(3);
}
echo json_encode(['port' => $port], JSON_THROW_ON_ERROR)."\n";
flush();
$until = microtime(true) + 60;
$dnsCalls = 0;
while (microtime(true) < $until) {
    $read = $tcp === null ? [$server] : [$server, $tcp];
    $write = $except = null;
    if (stream_select($read, $write, $except, 0, 200000) < 1) {
        continue;
    }
    $state = json_decode(file_get_contents($directory.'/state.json'), true, 16, JSON_THROW_ON_ERROR);
    if ($mode === 'dns') {
        $isTcp = reset($read) === $tcp;
        $connection = $isTcp ? stream_socket_accept($tcp, 1) : null;
        if ($isTcp && $connection === false) {
            continue;
        }
        $queriesOnConnection = 0;
        do {
            if ($isTcp) {
                stream_set_timeout($connection, 1);
                $size = fread($connection, 2);
                if (strlen($size) !== 2) {
                    break;
                }
                $length = unpack('n', $size)[1];
                $wire = '';
                while (strlen($wire) < $length && ! feof($connection)) {
                    $wire .= fread($connection, $length - strlen($wire));
                }
            } else {
                $wire = stream_socket_recvfrom($server, 65535, 0, $peer);
            }
            $request = (new Parser())->parseMessage($wire);
            $query = $request->questions[0];
            $dnsCalls++;
            file_put_contents($directory.'/dns.jsonl', json_encode([
                'name' => $query->name, 'type' => $query->type, 'transport' => $isTcp ? 'tcp' : 'udp',
            ], JSON_THROW_ON_ERROR)."\n", FILE_APPEND | LOCK_EX);
            if ($state['dns_silent']) {
                break;
            }
            usleep($state['dns_delay_ms'] * 1000);
            $addresses = $state['dns_rebind'] && $dnsCalls > 2 ? ['127.0.0.2'] : $state['addresses'];
            $records = [];
            foreach ($addresses as $address) {
                $type = str_contains($address, ':') ? Message::TYPE_AAAA : Message::TYPE_A;
                if ($type === $query->type) {
                    $records[] = new Record($query->name, $type, Message::CLASS_IN, 0, $address);
                }
            }
            $response = Message::createResponseWithAnswersForQuery($query, $records);
            $response->id = $request->id;
            $response->rcode = $state['dns_rcode'];
            $response->tc = $state['dns_truncated'] && ! $isTcp;
            $reply = (new BinaryDumper())->toBinary($response);
            if ($isTcp) {
                fwrite($connection, pack('n', strlen($reply)).$reply);
            } else {
                stream_socket_sendto($server, $reply, 0, $peer);
            }
            $queriesOnConnection++;
        } while ($isTcp && $queriesOnConnection < 2 && ! feof($connection));
        if ($connection) {
            fclose($connection);
        }
        continue;
    }
    $connection = stream_socket_accept($server, 1);
    if ($connection === false) {
        continue;
    }
    stream_set_timeout($connection, 2);
    if (! @stream_socket_enable_crypto($connection, true, STREAM_CRYPTO_METHOD_TLS_SERVER)) {
        fclose($connection);
        continue;
    }
    $request = '';
    while (! str_ends_with($request, "\r\n\r\n") && strlen($request) < 16384 && ! feof($connection)) {
        $line = fgets($connection, 4096);
        if ($line === false) {
            break;
        }
        $request .= $line;
    }
    if ($request === '') {
        fclose($connection);
        continue;
    }
    file_put_contents($directory.'/http.jsonl', json_encode(['request' => $request], JSON_THROW_ON_ERROR)."\n", FILE_APPEND | LOCK_EX);
    usleep($state['delay_ms'] * 1000);
    $body = $state['body'];
    $headers = ['Content-Type' => 'application/json', 'Cache-Control' => 'public, max-age=300', ...$state['headers']];
    $headers['Connection'] = 'close';
    if ($state['chunked']) {
        $headers['Transfer-Encoding'] = 'chunked';
    } elseif (! array_key_exists('Content-Length', $headers)) {
        $headers['Content-Length'] = strlen($body);
    }
    $head = 'HTTP/1.1 '.$state['status']." Fixture\r\n";
    foreach ($headers as $name => $value) {
        $head .= $name.': '.$value."\r\n";
    }
    $sent = @fwrite($connection, $head."\r\n");
    if ($sent !== false && $sent !== 0) {
        foreach (str_split($body, 256) as $chunk) {
            $sent = @fwrite($connection, $state['chunked'] ? dechex(strlen($chunk))."\r\n".$chunk."\r\n" : $chunk);
            if ($sent === false || $sent === 0) {
                break;
            }
            usleep($state['chunk_delay_ms'] * 1000);
        }
        if ($state['chunked'] && $sent !== false && $sent !== 0) {
            @fwrite($connection, "0\r\n\r\n");
        }
    }
    fclose($connection);
}
fclose($server);
if ($tcp !== null) {
    fclose($tcp);
}
