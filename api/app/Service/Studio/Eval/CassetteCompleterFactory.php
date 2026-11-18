<?php

namespace App\Service\Studio\Eval;

use App\Service\OpenAi\GptCompleter;
use App\Service\Studio\StudioCompleterFactory;

/** Hands every studio prompt a completer that answers from the eval's cassette. */
class CassetteCompleterFactory extends StudioCompleterFactory
{
    public function __construct(private StudioEvalCassette $cassette)
    {
    }

    public function make(string $model): GptCompleter
    {
        return new CassetteCompleter($model, $this->cassette);
    }
}
