<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;
use InvalidArgumentException;
use React\Dns\Config\Config;
use React\Dns\Model\Message;
use React\Dns\Query\CancellationException;
use React\Dns\Query\SelectiveTransportExecutor;
use React\Dns\Query\TcpTransportExecutor;
use React\Dns\Query\TimeoutExecutor;
use React\Dns\Query\TimeoutException;
use React\Dns\Query\UdpTransportExecutor;
use React\Dns\RecordNotFoundException;
use React\Dns\Resolver\Resolver;
use React\EventLoop\StreamSelectLoop;
use RuntimeException;
use Throwable;

final readonly class McpReactClientDnsResolver implements McpClientDnsResolver
{
    public function __construct(private string $nameserver, private McpClientMetadataLimits $limits)
    {
        $parts = parse_url('udp://'.$nameserver);
        if (! is_array($parts) || ! filter_var(trim($parts['host'] ?? '', '[]'), FILTER_VALIDATE_IP)
            || array_intersect(array_keys($parts), ['user', 'pass', 'path', 'query', 'fragment'])
            || ($parts['port'] ?? 53) < 1) {
            throw new InvalidArgumentException('A numeric MCP metadata DNS server is required.');
        }
    }

    public static function system(McpClientMetadataLimits $limits): self
    {
        $config = Config::loadSystemConfigBlocking();
        if ($config->nameservers === []) {
            throw new McpOAuthException('server_error', 503);
        }
        $server = $config->nameservers[0];
        if (filter_var($server, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
            $server = '['.$server.']';
        }

        return new self($server, $limits);
    }

    public function resolve(McpClientMetadataUrl $url, McpMetadataDeadline $deadline): array
    {
        $loop = new StreamSelectLoop();
        $transport = new SelectiveTransportExecutor(
            new UdpTransportExecutor($this->nameserver, $loop),
            new TcpTransportExecutor($this->nameserver, $loop),
        );
        $resolver = new Resolver(new McpBoundedDnsAnswers(new TimeoutExecutor(
            $transport,
            $deadline->remainingMilliseconds($this->limits->dnsMilliseconds) / 1000,
            $loop
        )));
        $addresses = [];
        $failure = null;
        foreach ([Message::TYPE_A, Message::TYPE_AAAA] as $type) {
            $resolver->resolveAll($url->host, $type)->then(
                function (array $values) use (&$addresses): void {
                    $addresses = [...$addresses, ...$values];
                },
                function (Throwable $error) use (&$failure): void {
                    if ($error instanceof RecordNotFoundException && $error->getCode() === Message::RCODE_OK) {
                        return;
                    }
                    $failure ??= match (true) {
                        $error instanceof McpOAuthException => $error,
                        $error instanceof RecordNotFoundException => new McpOAuthException('invalid_client_metadata'),
                        $error instanceof TimeoutException, $error instanceof CancellationException => new McpOAuthException('server_error', 503),
                        $error instanceof RuntimeException => new McpOAuthException('server_error', 503),
                        default => $error,
                    };
                }
            );
        }
        $loop->run();
        $deadline->remainingMilliseconds();
        if ($failure !== null) {
            throw $failure;
        }
        if ($addresses === [] || count($addresses) > $this->limits->maxAddresses) {
            throw new McpOAuthException('invalid_client_metadata');
        }
        foreach ($addresses as $address) {
            if (! is_string($address) || ! filter_var($address, FILTER_VALIDATE_IP)) {
                throw new McpOAuthException('invalid_client_metadata');
            }
        }
        $addresses = array_values(array_unique($addresses));
        sort($addresses, SORT_STRING);

        return $addresses;
    }
}
