<?php

namespace App\Service\Fireberry\Connector;

use App\Models\Partners\PartnerConnection;
use App\Service\Fireberry\FireberryAvailability;
use Illuminate\Support\Facades\Log;

/**
 * Whether a person joining an organization really belongs to it.
 *
 * Fireberry signs nothing, so the only server-side proof is the connection's
 * own background token: if the organization's token can see a user with the
 * claimed id, and that user's email is the one just proven by a code, the
 * person is a member. Without a token there is no proof, and the joiner
 * waits for the owner's approval instead.
 */
class FireberryMembership
{
    public function verified(PartnerConnection $connection, string $fireberryUserId, string $provenEmail): bool
    {
        if (! FireberryAvailability::isGuid($fireberryUserId)) {
            return false;
        }

        $client = FireberryClient::forConnection($connection);

        if ($client === null) {
            return false;
        }

        try {
            $user = $client->findUser($fireberryUserId);
        } catch (FireberryApiException $exception) {
            Log::info('fireberry.membership.unverifiable', ['connection_id' => $connection->id, 'kind' => $exception->kind]);

            return false;
        }

        if ($user === null) {
            return false;
        }

        $email = strtolower(trim($provenEmail));

        return in_array($email, array_map(
            static fn ($value) => strtolower(trim((string) $value)),
            [$user['emailaddress1'] ?? null, $user['username'] ?? null],
        ), true);
    }
}
