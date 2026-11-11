<?php

namespace App\Service\Forms\Submissions\Files;

enum CompletionWriteObservation: string
{
    case CallbackNotEntered = 'callback_not_entered';
    case CommitUnconfirmed = 'commit_unconfirmed';
    case CommitObserved = 'commit_observed';
}
