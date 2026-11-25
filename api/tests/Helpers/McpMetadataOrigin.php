<?php

namespace Tests\Helpers;

use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Clients\McpClientAddressPolicy;
use App\Service\Mcp\Clients\McpClientMetadataFetcher;
use App\Service\Mcp\Clients\McpClientMetadataLimits;
use App\Service\Mcp\Clients\McpClientMetadataUrl;
use App\Service\Mcp\Clients\McpClientProfile;
use App\Service\Mcp\Clients\McpClientProfiles;
use App\Service\Mcp\Clients\McpClientsRegistration;
use App\Service\Mcp\Clients\McpPinnedMetadataHttp;
use App\Service\Mcp\Clients\McpPublicClientAddresses;
use App\Service\Mcp\Clients\McpReactClientDnsResolver;
use RuntimeException;
use Illuminate\Cache\DatabaseStore;
use Illuminate\Cache\Repository;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Symfony\Component\Process\Process;

final class McpMetadataOrigin
{
    private string $directory;

    private array $processes = [];

    public readonly int $port;

    public readonly int $dnsPort;

    public readonly string $caBundle;

    public function __construct()
    {
        $this->directory = sys_get_temp_dir().'/formy-mcp-metadata-'.bin2hex(random_bytes(8));
        if (! mkdir($this->directory, 0700)) {
            throw new RuntimeException('Cannot create isolated metadata fixture.');
        }
        try {
            $this->certificate();
            $this->state([]);
            $this->port = $this->start('http');
            $this->dnsPort = $this->start('dns');
            $this->state([]);
        } catch (\Throwable $error) {
            $this->close();
            throw $error;
        }
    }

    public function url(string $host = 'client.example.com'): McpClientMetadataUrl
    {
        return McpClientMetadataUrl::from('https://'.$host.':'.$this->port.'/client.json');
    }

    public function profile(): McpClientProfile
    {
        return new McpClientProfile(
            'local-metadata-fixture',
            'web',
            ['https://client.example.com/callback'],
            cimdIdentifiers: [$this->url()->value],
            maxClients: 20
        );
    }

    public function metadata(array $changes = []): array
    {
        return [
            'client_id' => $this->url()->value,
            'client_name' => 'Isolated metadata fixture',
            'redirect_uris' => ['https://client.example.com/callback'],
            'token_endpoint_auth_method' => 'none',
            'grant_types' => ['authorization_code', 'refresh_token'],
            'response_types' => ['code'],
            ...$changes,
        ];
    }

    public function install(): void
    {
        if (! Schema::hasTable('cache')) {
            Schema::create('cache', function (Blueprint $table): void {
                $table->string('key')->primary();
                $table->text('value');
                $table->integer('expiration');
            });
            Schema::create('cache_locks', function (Blueprint $table): void {
                $table->string('key')->primary();
                $table->string('owner');
                $table->integer('expiration');
            });
        }
        $limits = new McpClientMetadataLimits();
        McpClientsRegistration::register(
            app(),
            new McpClientProfiles([$this->profile()]),
            $limits,
            new Repository(new DatabaseStore(DB::connection(), 'cache', 'metadata-qualification:')),
            '127.0.0.1:'.$this->dnsPort,
        );
        // The exact isolated TLS origin is the only test-only address/trust substitution.
        app()->instance(McpClientMetadataFetcher::class, $this->fetcher($limits));
        McpOAuth::publishProfiles();
    }

    public function state(array $changes): void
    {
        $body = isset($this->port) ? json_encode($this->metadata(), JSON_THROW_ON_ERROR) : '{}';
        file_put_contents($this->directory.'/state.next', json_encode([
            'body' => $body, 'status' => 200, 'headers' => [],
            'chunked' => false, 'delay_ms' => 0, 'chunk_delay_ms' => 0,
            'addresses' => ['127.0.0.1'], 'dns_delay_ms' => 0, 'dns_rcode' => 0,
            'dns_truncated' => false, 'dns_rebind' => false, 'dns_silent' => false,
            ...$changes,
        ], JSON_THROW_ON_ERROR), LOCK_EX);
        rename($this->directory.'/state.next', $this->directory.'/state.json');
    }

    public function requests(string $kind = 'http'): array
    {
        $path = $this->directory.'/'.$kind.'.jsonl';
        if (! is_file($path)) {
            return [];
        }

        return array_map(
            static fn (string $line): array => json_decode($line, true, 16, JSON_THROW_ON_ERROR),
            file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES),
        );
    }

    public function fetcher(?McpClientMetadataLimits $limits = null, bool $productionAddresses = false): McpClientMetadataFetcher
    {
        $limits ??= new McpClientMetadataLimits();
        $addresses = $productionAddresses ? new McpPublicClientAddresses() : new class ($this->url()->origin()) implements McpClientAddressPolicy {
            public function __construct(private string $origin)
            {
            }

            public function assertAllowed(McpClientMetadataUrl $url, array $addresses): void
            {
                if ($url->origin() !== $this->origin || $addresses !== ['127.0.0.1']) {
                    throw new McpOAuthException('invalid_client_metadata');
                }
            }
        };

        return new McpClientMetadataFetcher(
            new McpReactClientDnsResolver('127.0.0.1:'.$this->dnsPort, $limits),
            $addresses,
            new McpPinnedMetadataHttp($limits, $this->caBundle),
            $limits,
        );
    }

    public function close(): void
    {
        foreach ($this->processes as $process) {
            $process->stop(0.1);
        }
        $this->processes = [];
        foreach (['certificate.pem', 'key.pem', 'openssl.cnf', 'state.json', 'state.next', 'http.jsonl', 'dns.jsonl'] as $name) {
            $path = $this->directory.'/'.$name;
            if (is_file($path)) {
                unlink($path);
            }
        }
        if (is_dir($this->directory)) {
            rmdir($this->directory);
        }
    }

    private function start(string $mode): int
    {
        $process = new Process([
            PHP_BINARY, dirname(__DIR__).'/fixtures/McpClients/metadata-origin.php',
            $mode, $this->directory,
        ]);
        $process->setTimeout(5);
        $this->processes[] = $process;
        $process->start();
        $ready = McpWorkerOutput::waitFor($process, '/\n/');
        if (! $ready || ! $process->isRunning()) {
            throw new RuntimeException('Isolated metadata fixture did not start: '.$process->getErrorOutput());
        }
        $status = json_decode(trim($process->getOutput()), true, 4, JSON_THROW_ON_ERROR);

        return $status['port'];
    }

    private function certificate(): void
    {
        $config = $this->directory.'/openssl.cnf';
        file_put_contents($config, "[req]\ndistinguished_name=dn\n[dn]\n[v3]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,digitalSignature,keyEncipherment,keyCertSign\nsubjectAltName=DNS:client.example.com\n");
        $key = openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_RSA, 'private_key_bits' => 2048, 'config' => $config]);
        $csr = openssl_csr_new(['commonName' => 'client.example.com'], $key, ['config' => $config, 'digest_alg' => 'sha256']);
        $certificate = openssl_csr_sign($csr, null, $key, 1, ['config' => $config, 'x509_extensions' => 'v3', 'digest_alg' => 'sha256']);
        if (! $key || ! $csr || ! $certificate
            || ! openssl_pkey_export($key, $private, null, ['config' => $config])
            || ! openssl_x509_export($certificate, $public)) {
            throw new RuntimeException('Cannot create isolated TLS fixture credentials.');
        }
        $this->caBundle = $this->directory.'/certificate.pem';
        file_put_contents($this->caBundle, $public);
        file_put_contents($this->directory.'/key.pem', $private);
        chmod($this->directory.'/key.pem', 0600);
    }
}
