<?php

namespace App\Service\Mcp\Schemas;

enum ViolationCode: string
{
    case Type = 'wrong_type';
    case Missing = 'required';
    case Unknown = 'unknown_property';
    case Constraint = 'invalid_value';
    case Limit = 'limit_exceeded';
    case Duplicate = 'duplicate';
    case Field = 'field_not_allowed';
    case Scope = 'scope_mismatch';
    case Unsupported = 'unsupported_value';
    case Inconsistent = 'inconsistent_result';
}
