<?php

namespace App\Service\Forms\Submissions\Files;

enum SubmissionFilePrincipalKind: string
{
    case OwnerCreate = 'owner_create';
    case OwnerUpdate = 'owner_update';
    case PublicAnswer = 'public_answer';
}
