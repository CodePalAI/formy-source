<?php

namespace Tests\Helpers;

use stdClass;

final class NativeEntitlements
{
    public static function witnessValue(): stdClass
    {
        return (object) [
            'format_version' => 1,
            'profile' => 'form_definition.full',
            'profile_version' => 1,
            'writer_generation' => 1,
            'operator_revision' => 3,
            'global_flag_revision' => 4,
            'workspaces' => [(object) [
                'id' => 11,
                'entitlement_revision' => 8,
                'owners' => [(object) [
                    'user_id' => 7,
                    'membership_id' => 19,
                    'authorization_revision' => 2,
                ]],
            ]],
            'owners' => [(object) ['user_id' => 7, 'entitlement_revision' => 9]],
            'valid_until' => '2026-09-25T01:02:03.000004Z',
        ];
    }
}
