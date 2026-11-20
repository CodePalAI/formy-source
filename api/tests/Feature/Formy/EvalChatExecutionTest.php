<?php

use App\Console\Commands\Formy\EvalChatCommand;
use Symfony\Component\Console\Input\ArrayInput;
use Symfony\Component\Console\Output\BufferedOutput;

function runChatExecutionEval(array $answer): array
{
    $command = new class ($answer) extends EvalChatCommand {
        public function __construct(private array $answer)
        {
            parent::__construct();
        }

        protected function generateAnswer(array $turn, array $blocksByRef): array
        {
            expect($blocksByRef)->toHaveKey('b1')
                ->and($blocksByRef['b1']['id'])->toBe('eval-field-1');

            return array_replace([
                'intent' => 'edit', 'summary' => 'הכול בוצע.',
                'answer' => null, 'limitations' => [], 'operations' => [],
                'needs_conditional_logic' => false, 'form_title' => null,
                'form_operations' => [], 'follow_ups' => [],
            ], $this->answer);
        }
    };
    $command->setLaravel(app());
    $output = new BufferedOutput();
    $exit = $command->run(new ArrayInput([
        'turn' => json_encode([
            'message' => 'שנו את השם', 'title' => 'טופס',
            'blocks' => [['type' => 'text', 'name' => 'שם']],
        ]),
    ], $command->getDefinition()), $output);
    expect($exit)->toBe(0);

    return json_decode($output->fetch(), true, 512, JSON_THROW_ON_ERROR);
}

it('scores a retained edit and reads the actual resulting form', function () {
    $output = runChatExecutionEval(['operations' => [[
        'action' => 'update', 'ref' => 'b1', 'changed_keys' => ['name'],
        'block' => ['type' => 'text', 'name' => 'שם מלא'],
    ]]]);

    expect($output['operation_count'])->toBe(1)
        ->and($output['properties'][0])->toMatchArray(['id' => 'eval-field-1', 'name' => 'שם מלא'])
        ->and($output['execution']['status'])->toBe('changed');
});

it('does not score a raw operation that was rejected as a successful edit', function () {
    $output = runChatExecutionEval(['operations' => [['action' => 'delete', 'ref' => 'missing']]]);

    expect($output['attempted_operation_count'])->toBe(1)
        ->and($output['operation_count'])->toBe(0)
        ->and($output['execution']['status'])->toBe('blocked')
        ->and($output['properties'][0]['name'])->toBe('שם');
});
