<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Service\Journey\JourneyReader;
use Illuminate\Http\Request;

class JourneyController extends Controller
{
    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(Request $request, User $user, JourneyReader $reader)
    {
        $data = $request->validate(['days' => ['sometimes', 'integer', 'in:7,30,90'], 'page' => ['sometimes', 'integer', 'min:1', 'max:10000']]);

        return response()->json($reader->read($user, (int) ($data['days'] ?? 7), (int) ($data['page'] ?? 1)))
            ->header('Cache-Control', 'private, no-store');
    }

    public function replay(User $user, string $segment, JourneyReader $reader)
    {
        return response()->json($reader->replay($user, $segment))->header('Cache-Control', 'private, no-store');
    }
}
