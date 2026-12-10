<?php

namespace App\Http\Middleware;

use Illuminate\Http\Middleware\TrustProxies as Middleware;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\IpUtils;

class TrustProxies extends Middleware
{
    /**
     * Sent by Formy's own CloudFront distribution to the origin, and only by it.
     */
    public const EDGE_SECRET_HEADER = 'X-Formy-Edge-Secret';

    /**
     * The trusted proxies for this application.
     *
     * In production the API runs on ECS Fargate behind an AWS Application Load
     * Balancer, and the task security group only accepts ingress from the ALB
     * security group (see infra/terraform/security_groups.tf). The ALB's
     * private ENIs use dynamic addresses, so we trust all proxies and rely on
     * the network boundary rather than a static CIDR list. Without this,
     * `$request->ip()` resolves to the ALB's IP instead of the real client,
     * which collapses every IP-keyed rate limiter (e.g. the verify/resend
     * `throttle:6,1`) into a single bucket shared by all users.
     *
     * `'*'` trusts only the calling address, the ALB. See
     * setTrustedProxyIpAddresses() for the CDN in front of it.
     *
     * @var array|string|null
     */
    protected $proxies = '*';

    /**
     * The headers that should be used to detect proxies.
     *
     * X-Forwarded-Host is deliberately not trusted. Neither CloudFront nor the
     * ALB sets or overwrites it, so whatever a visitor sends arrives intact and
     * would become the host of every URL Laravel builds for that request
     * (signed links included). CloudFront forwards the viewer's Host, which it
     * only accepts for Formy's own aliases, and the server-side Nuxt calls the
     * API by its internal name without the header.
     *
     * @var int
     */
    protected $headers =
        Request::HEADER_X_FORWARDED_FOR |
        Request::HEADER_X_FORWARDED_PORT |
        Request::HEADER_X_FORWARDED_PROTO |
        Request::HEADER_X_FORWARDED_AWS_ELB;

    /**
     * Trust the ALB, plus exactly one CloudFront hop when the request provably
     * came through Formy's own distribution.
     *
     * formy.co.il can be served through CloudFront (infra/terraform/site_cdn.tf).
     * CloudFront appends the visitor's address to X-Forwarded-For and the ALB
     * then appends CloudFront's, so the right-most entry is CloudFront's edge
     * rather than the visitor. Trusting the ALB alone would make every visitor
     * an edge server for rate limits, ipinfo, reCAPTCHA and signing evidence.
     *
     * Trusting CloudFront's address ranges is not enough on its own: anyone can
     * point their own distribution at this origin and rewrite X-Forwarded-For
     * with Lambda@Edge before it arrives from a CloudFront address. So the hop
     * is trusted only when the request carries the secret Formy's distribution
     * adds as an origin header (CloudFront overwrites any viewer copy), and
     * only that single hop, and only if it is a CloudFront address. Whatever
     * stands left of the visitor CloudFront appended stays untrusted, and
     * without the secret everything resolves exactly as it did behind the ALB.
     */
    protected function setTrustedProxyIpAddresses(Request $request)
    {
        $edgeHop = $this->verifiedEdgeHop($request);

        // Nothing downstream needs the secret, and it must never reach a log
        // or an error report.
        $request->headers->remove(self::EDGE_SECRET_HEADER);
        $request->server->remove('HTTP_'.strtoupper(str_replace('-', '_', self::EDGE_SECRET_HEADER)));

        if ($edgeHop === null) {
            return parent::setTrustedProxyIpAddresses($request);
        }

        $request->setTrustedProxies(
            [$request->server->get('REMOTE_ADDR'), $edgeHop],
            $this->getTrustedHeaderNames(),
        );
    }

    /**
     * The CloudFront address the ALB appended, when the request carries Formy's
     * edge secret; otherwise null.
     */
    private function verifiedEdgeHop(Request $request): ?string
    {
        $secret = config('trustedproxy.edge_secret');
        $ranges = config('trustedproxy.edge_proxies');
        $presented = $request->headers->get(self::EDGE_SECRET_HEADER);

        if (! is_string($secret) || $secret === '' || ! is_array($ranges) || $ranges === []
            || ! is_string($presented) || ! hash_equals($secret, $presented)) {
            return null;
        }

        $chain = explode(',', (string) $request->headers->get('X-Forwarded-For', ''));
        $hop = trim((string) end($chain));

        return filter_var($hop, FILTER_VALIDATE_IP) !== false && IpUtils::checkIp($hop, $ranges)
            ? $hop
            : null;
    }
}
