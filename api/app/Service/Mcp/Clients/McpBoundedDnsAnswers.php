<?php

namespace App\Service\Mcp\Clients;

use App\Service\Mcp\Auth\McpOAuthException;
use React\Dns\Model\Message;
use React\Dns\Model\Record;
use React\Dns\Query\ExecutorInterface;
use React\Dns\Query\Query;
use React\Promise\PromiseInterface;

final readonly class McpBoundedDnsAnswers implements ExecutorInterface
{
    public function __construct(private ExecutorInterface $executor)
    {
    }

    public function query(Query $query): PromiseInterface
    {
        return $this->executor->query($query)->then(function (Message $message) use ($query): Message {
            if (! $message->qr || $message->tc || $message->opcode !== 0 || count($message->questions) !== 1
                || count($message->answers) + count($message->authority) + count($message->additional) > 64) {
                throw new McpOAuthException('invalid_client_metadata');
            }
            $question = $message->questions[0];
            if (! $question instanceof Query || strcasecmp($question->name, $query->name) !== 0
                || $question->class !== $query->class || $question->type !== $query->type) {
                throw new McpOAuthException('invalid_client_metadata');
            }
            $aliases = [];
            $addresses = [];
            foreach ($message->answers as $record) {
                if (! $record instanceof Record || $record->class !== Message::CLASS_IN
                    || ! McpClientMetadataUrl::publicHostName(strtolower($record->name))) {
                    throw new McpOAuthException('invalid_client_metadata');
                }
                $name = strtolower($record->name);
                if ($record->type === Message::TYPE_CNAME) {
                    if (! is_string($record->data) || ! McpClientMetadataUrl::publicHostName(strtolower($record->data))
                        || isset($aliases[$name])) {
                        throw new McpOAuthException('invalid_client_metadata');
                    }
                    $aliases[$name] = strtolower($record->data);
                } elseif (in_array($record->type, [Message::TYPE_A, Message::TYPE_AAAA], true)) {
                    if (! is_string($record->data)
                        || ! filter_var($record->data, FILTER_VALIDATE_IP, $record->type === Message::TYPE_A ? FILTER_FLAG_IPV4 : FILTER_FLAG_IPV6)) {
                        throw new McpOAuthException('invalid_client_metadata');
                    }
                    $addresses[$name] = true;
                }
            }
            if (array_intersect_key($aliases, $addresses)) {
                throw new McpOAuthException('invalid_client_metadata');
            }
            // Validate before invoking the maintained resolver's recursive CNAME extraction.
            foreach (array_keys($aliases) as $name) {
                $visited = [];
                while (isset($aliases[$name])) {
                    if (isset($visited[$name]) || count($visited) >= 8) {
                        throw new McpOAuthException('invalid_client_metadata');
                    }
                    $visited[$name] = true;
                    $name = $aliases[$name];
                }
            }

            return $message;
        });
    }
}
