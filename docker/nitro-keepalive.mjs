// Preloaded before Nitro's node-server entry (see docker/Dockerfile.client).
//
// Node's HTTP server closes idle keep-alive connections after 5s
// (server.keepAliveTimeout default) and Nitro's node preset never raises
// it. The ALB in front of the client keeps its pooled connections open for
// idle_timeout = 120s (infra/terraform/alb.tf), so it regularly reuses a
// socket that Node has just decided to close. The FIN and the next request
// cross on the wire and the ALB reports the failed request as a
// 502 Bad Gateway — which is what intermittently reddens the post-deploy
// indexability smoke and hits real visitors between deploys.
//
// AWS's guidance is to make the target's keep-alive timeout strictly larger
// than the load balancer's idle timeout so the ALB is always the side that
// closes an idle connection. Nitro exposes no hook onto the http.Server it
// builds, so we patch listen() on the prototype before the entry runs.
import { Server as HttpServer } from 'node:http'
import { Server as HttpsServer } from 'node:https'

const keepAliveTimeout = Number(process.env.SERVER_KEEP_ALIVE_TIMEOUT_MS || 125_000)
// headersTimeout must stay above keepAliveTimeout, otherwise Node can abort a
// connection while it is still legitimately waiting for the next request.
const headersTimeout = Number(process.env.SERVER_HEADERS_TIMEOUT_MS || keepAliveTimeout + 5_000)

for (const ServerClass of [HttpServer, HttpsServer]) {
    const listen = ServerClass.prototype.listen
    ServerClass.prototype.listen = function patchedListen(...args) {
        this.keepAliveTimeout = keepAliveTimeout
        this.headersTimeout = headersTimeout
        return listen.apply(this, args)
    }
}
