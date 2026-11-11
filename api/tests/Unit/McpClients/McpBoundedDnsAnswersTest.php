<?php

use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Clients\McpBoundedDnsAnswers;
use React\Dns\Model\Message;
use React\Dns\Model\Record;
use React\Dns\Query\ExecutorInterface;
use React\Dns\Query\Query;
use React\Dns\Resolver\Resolver;

function boundedDnsResult(array $records, ?Query $returnedQuestion = null): array
{
    $query = new Query('metadata.example.com', Message::TYPE_A, Message::CLASS_IN);
    $response = Message::createResponseWithAnswersForQuery($returnedQuestion ?? $query, $records);
    $executor = new class ($response) implements ExecutorInterface {
        public function __construct(private Message $response)
        {
        }

        public function query(Query $query)
        {
            return React\Promise\resolve($this->response);
        }
    };
    $result = $error = null;
    (new Resolver(new McpBoundedDnsAnswers($executor)))->resolveAll($query->name, $query->type)->then(
        function ($value) use (&$result) {
            $result = $value;
        },
        function ($value) use (&$error) {
            $error = $value;
        }
    );

    return [$result, $error];
}

it('delegates valid bounded CNAME extraction to the maintained resolver', function () {
    [$result, $error] = boundedDnsResult([
        new Record('metadata.example.com', Message::TYPE_CNAME, Message::CLASS_IN, 60, 'edge.example.com'),
        new Record('edge.example.com', Message::TYPE_A, Message::CLASS_IN, 60, '1.1.1.1'),
        new Record('edge.example.com', Message::TYPE_A, Message::CLASS_IN, 60, '8.8.8.8'),
    ]);
    expect($result)->toBe(['1.1.1.1', '8.8.8.8'])->and($error)->toBeNull();
});

it('rejects cyclic duplicate contradictory and oversized DNS answer graphs before extraction', function (array $records) {
    [$result, $error] = boundedDnsResult($records);
    expect($result)->toBeNull()->and($error)->toBeInstanceOf(McpOAuthException::class);
})->with([
    [[new Record('metadata.example.com', Message::TYPE_CNAME, Message::CLASS_IN, 60, 'metadata.example.com')]],
    [[
        new Record('metadata.example.com', Message::TYPE_CNAME, Message::CLASS_IN, 60, 'edge.example.com'),
        new Record('edge.example.com', Message::TYPE_CNAME, Message::CLASS_IN, 60, 'metadata.example.com'),
    ]],
    [[
        new Record('metadata.example.com', Message::TYPE_CNAME, Message::CLASS_IN, 60, 'edge.example.com'),
        new Record('metadata.example.com', Message::TYPE_A, Message::CLASS_IN, 60, '1.1.1.1'),
    ]],
    [[
        new Record('metadata.example.com', Message::TYPE_CNAME, Message::CLASS_IN, 60, 'edge.example.com'),
        new Record('metadata.example.com', Message::TYPE_CNAME, Message::CLASS_IN, 60, 'other.example.com'),
    ]],
    [array_fill(0, 65, new Record('metadata.example.com', Message::TYPE_A, Message::CLASS_IN, 60, '1.1.1.1'))],
]);

it('bounds CNAME depth and rejects a response bound to another question', function () {
    $records = [];
    $current = 'metadata.example.com';
    for ($index = 0; $index < 9; $index++) {
        $next = 'edge'.$index.'.example.com';
        $records[] = new Record($current, Message::TYPE_CNAME, Message::CLASS_IN, 60, $next);
        $current = $next;
    }
    $records[] = new Record($current, Message::TYPE_A, Message::CLASS_IN, 60, '1.1.1.1');
    expect(boundedDnsResult($records)[1])->toBeInstanceOf(McpOAuthException::class);
    expect(boundedDnsResult([], new Query('other.example.com', Message::TYPE_A, Message::CLASS_IN))[1])
        ->toBeInstanceOf(McpOAuthException::class);
});
