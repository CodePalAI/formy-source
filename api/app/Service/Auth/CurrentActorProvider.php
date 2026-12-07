<?php

namespace App\Service\Auth;

use Illuminate\Http\Request;

interface CurrentActorProvider
{
    public function resolve(Request $request): CurrentActor;
}
