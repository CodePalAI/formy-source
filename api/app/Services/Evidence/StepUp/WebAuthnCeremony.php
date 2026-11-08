<?php

declare(strict_types=1);

namespace App\Services\Evidence\StepUp;

use Cose\Algorithm\Manager;
use Cose\Algorithm\Signature\ECDSA\ES256;
use Cose\Algorithm\Signature\EdDSA\EdDSA;
use Cose\Algorithm\Signature\RSA\RS256;
use Symfony\Component\Serializer\SerializerInterface;
use Webauthn\AttestationStatement\AttestationStatementSupportManager;
use Webauthn\AttestationStatement\NoneAttestationStatementSupport;
use Webauthn\AttestationStatement\PackedAttestationStatementSupport;
use Webauthn\CeremonyStep\CeremonyStepManagerFactory;
use Webauthn\Denormalizer\WebauthnSerializerFactory;

final class WebAuthnCeremony
{
    public function serializer(): SerializerInterface
    {
        return (new WebauthnSerializerFactory($this->attestationSupport()))->create();
    }

    public function factory(): CeremonyStepManagerFactory
    {
        $factory = new CeremonyStepManagerFactory();
        $factory->setAllowedOrigins(array_values((array) config('evidence.webauthn.allowed_origins', [])), false);
        $factory->setAlgorithmManager($this->algorithmManager());
        $factory->setAttestationStatementSupportManager($this->attestationSupport());

        return $factory;
    }

    public function algorithmManager(): Manager
    {
        $manager = Manager::create()->add(ES256::create(), RS256::create());
        if (EdDSA::isSupported()) {
            $manager->add(new EdDSA());
        }

        return $manager;
    }

    private function attestationSupport(): AttestationStatementSupportManager
    {
        return new AttestationStatementSupportManager([
            new NoneAttestationStatementSupport(),
            PackedAttestationStatementSupport::create($this->algorithmManager()),
        ]);
    }
}
