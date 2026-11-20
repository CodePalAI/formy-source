<?php

namespace App\Service\Plans;

enum EntitlementFailure: string
{
    case InvalidWitness = 'Invalid native entitlement witness.';
    case InvalidReadSet = 'Invalid native entitlement read set.';
    case Unavailable = 'Native entitlement generation is unavailable.';
    case LimitExceeded = 'Native entitlement root limit exceeded.';
    case IncompatiblePrefix = 'Incompatible native entitlement lock prefix.';
    case PrefixChanged = 'Native entitlement roots changed.';
    case UndeclaredRead = 'Native entitlement read is outside the declared scope.';
    case HistoryChanged = 'Native entitlement history changed.';
    case Expired = 'Native entitlement time boundary expired.';
}
