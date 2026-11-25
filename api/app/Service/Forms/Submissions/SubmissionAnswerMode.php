<?php

namespace App\Service\Forms\Submissions;

enum SubmissionAnswerMode: string
{
    case Complete = 'complete';
    case Partial = 'partial';
}
