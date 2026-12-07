<?php

namespace App\Service\Mcp\Schemas;

final class AccountSchemas
{
    public static function profile(): ValueSchema
    {
        return ValueSchema::object([
            'user_id' => Scalars::id(),
            'name' => ValueSchema::text(255),
            'email' => ValueSchema::text(255, 1),
            'email_verified' => ValueSchema::boolean(),
            'two_factor_enabled' => ValueSchema::boolean(),
            'can_change_email' => ValueSchema::boolean(),
        ]);
    }
}
