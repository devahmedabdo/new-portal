#!/usr/bin/env python3
"""
Put the factory ERP behind TLS on one origin.

Runs ON the server (it is uploaded and executed there by setup-https.sh):

    sudo python3 setup-https.py --host 45.240.11.86
    sudo python3 setup-https.py --host 45.240.11.86 --domain erp.example.com

Standard library only — the server has python3 and nothing else installed for
it, and a deployment script that needs `pip install` first is a deployment
script that fails on a fresh machine.

WHAT IT BUILDS
--------------

nginx server blocks that each carry the whole application:

    /            the built Angular app, with the SPA fallback
    /api/        proxied to the ERP on 5002, prefix stripped
    /socket.io/  proxied to the ERP on 5002, WITH the upgrade headers

On 443 there is one block for the bare IP with a self-signed certificate, and
one more for every domain that holds a Let's Encrypt certificate. A domain is
ADDED beside the IP rather than replacing it: every device that has already
accepted the self-signed certificate keeps working, and a later run for the IP
alone keeps every domain, because the domains are read back from
/etc/letsencrypt/live rather than from the command line.

Port 80 on the IP is left serving the same app over plain HTTP rather than
redirected. That is deliberate for a self-signed certificate: some mobile
browsers refuse a self-signed cert outright with no way to continue, and a hard
redirect would leave those devices with no route into the application at all.
The frontend reads `location.protocol` and picks its endpoints to match, so one
build serves both. A domain has a trusted certificate and no such excuse, so its
port 80 redirects to https.

WHY /socket.io/ NEEDS ITS OWN BLOCK
-----------------------------------

A WebSocket starts life as an HTTP request carrying `Upgrade: websocket`. nginx
does not forward that hop-by-hop header unless it is told to, and the failure is
invisible: the proxy answers 200, the browser reports only "WebSocket connection
failed", and the notification bell silently stops updating while every other
request keeps working. `proxy_http_version 1.1` plus the two Upgrade headers are
what make it work, and the long `proxy_read_timeout` is what stops nginx cutting
an idle socket every 60 seconds.

THE CERTIFICATES
----------------

For a bare IP there is no other option than self-signed: Let's Encrypt issues
for domain names only. The certificate is generated with the IP in
`subjectAltName` as an `IP:` entry — a browser ignores the Common Name entirely
and will not match a certificate to an address without that SAN, so leaving it
out produces a cert that fails validation for a second, more confusing reason on
top of being untrusted.

A domain gets a certificate from certbot, validated over port 80 out of a
webroot of its own (/var/www/acme). Not the app's directory: a deploy swaps
/var/www/factory wholesale, and a renewal must not depend on what a deploy left
there.

certbot's timer renews the certificate, but nginx holds the old one in memory
until it is reloaded, so a deploy hook reloads it. Without that hook the renewal
succeeds, nothing is logged as wrong, and the site still goes dark with an
expired certificate on day 90.
"""

from __future__ import annotations

import argparse
import os
import ssl
import subprocess
import sys
from pathlib import Path

CERT_DIR = Path("/etc/ssl/factory")
CERT = CERT_DIR / "server.crt"
KEY = CERT_DIR / "server.key"

LETSENCRYPT_LIVE = Path("/etc/letsencrypt/live")
RENEW_HOOK = Path("/etc/letsencrypt/renewal-hooks/deploy/reload-nginx")

NGINX_SITE = Path("/etc/nginx/sites-available/factory")
NGINX_ENABLED = Path("/etc/nginx/sites-enabled/factory")
UPGRADE_MAP = Path("/etc/nginx/conf.d/websocket-upgrade.conf")

WEB_ROOT = "/var/www/factory"
ACME_ROOT = "/var/www/acme"


# ── output ───────────────────────────────────────────────────────────────────

def step(message: str) -> None:
    print(f"\n\033[1;36m▸ {message}\033[0m", flush=True)


def ok(message: str) -> None:
    print(f"  \033[32m✓\033[0m {message}", flush=True)


def info(message: str) -> None:
    print(f"  {message}", flush=True)


def die(message: str) -> "None":
    print(f"\n\033[31m✗ {message}\033[0m", file=sys.stderr, flush=True)
    raise SystemExit(1)


def run(*command: str, check: bool = True) -> subprocess.CompletedProcess:
    """A command, with its stderr surfaced when it fails rather than swallowed."""
    result = subprocess.run(command, capture_output=True, text=True)
    if check and result.returncode != 0:
        die(f"{' '.join(command)}\n{result.stderr.strip() or result.stdout.strip()}")
    return result


def shutil_which(name: str) -> str | None:
    from shutil import which
    return which(name)


# ── certificates ─────────────────────────────────────────────────────────────

def make_self_signed(host: str) -> None:
    step("Certificate for the IP (self-signed)")

    if CERT.exists() and KEY.exists():
        # Re-issuing would change the fingerprint, and every browser that had
        # been told to trust the old one would start warning again.
        ok("already present — left alone (delete /etc/ssl/factory to reissue)")
        return

    CERT_DIR.mkdir(parents=True, exist_ok=True)

    # `subjectAltName` is not optional. Browsers stopped reading Common Name
    # years ago, and for an address the SAN entry must be `IP:`, not `DNS:`.
    is_ip = all(part.isdigit() for part in host.split(".")) and host.count(".") == 3
    san = f"IP:{host}" if is_ip else f"DNS:{host}"

    run(
        "openssl", "req", "-x509", "-nodes",
        "-newkey", "rsa:2048",
        "-days", "3650",
        "-keyout", str(KEY),
        "-out", str(CERT),
        "-subj", f"/CN={host}",
        "-addext", f"subjectAltName={san}",
    )
    os.chmod(KEY, 0o600)
    ok(f"issued for {san}, valid 10 years")
    info("browsers will warn: the certificate is not signed by a known authority")


def trusted_domains() -> list[str]:
    """
    Every domain certbot holds a certificate for, each of which gets its own
    server block. Read from disk so that a run for the IP alone cannot drop a
    domain added earlier. `--cert-name` pins each directory to the domain's own
    name, which is what makes the directory name usable as `server_name`.
    """
    if not LETSENCRYPT_LIVE.is_dir():
        return []
    return sorted(
        entry.name
        for entry in LETSENCRYPT_LIVE.iterdir()
        if (entry / "fullchain.pem").exists()
    )


def make_letsencrypt(domain: str) -> None:
    step(f"Certificate for {domain} (Let's Encrypt)")

    if not shutil_which("certbot"):
        info("installing certbot")
        os.environ["DEBIAN_FRONTEND"] = "noninteractive"
        run("apt-get", "update", "-qq")
        run("apt-get", "install", "-y", "-qq", "certbot")

    # webroot rather than the nginx plugin: the site is written by this script,
    # and the plugin rewrites it in ways that are hard to predict.
    # --keep-until-expiring makes a re-run a no-op instead of a reissue, which
    # matters because Let's Encrypt rate-limits duplicate certificates.
    run(
        "certbot", "certonly", "--webroot",
        "-w", ACME_ROOT,
        "-d", domain,
        "--cert-name", domain,
        "--keep-until-expiring",
        "--non-interactive", "--agree-tos",
        "--register-unsafely-without-email",
    )
    if not (LETSENCRYPT_LIVE / domain / "fullchain.pem").exists():
        die(f"certbot reported success but {LETSENCRYPT_LIVE / domain}/fullchain.pem is missing")
    ok(f"issued for {domain}")

    RENEW_HOOK.parent.mkdir(parents=True, exist_ok=True)
    RENEW_HOOK.write_text(
        "#!/bin/sh\n"
        "# Written by tools/setup-https.py. nginx keeps serving the certificate it\n"
        "# loaded until it is reloaded, so a renewal without this is not applied.\n"
        "systemctl reload nginx\n"
    )
    os.chmod(RENEW_HOOK, 0o755)

    timer = run("systemctl", "is-enabled", "certbot.timer", check=False).stdout.strip()
    if timer == "enabled":
        ok("renews automatically (certbot.timer), nginx reloaded after each renewal")
    else:
        die(f"certbot.timer is '{timer or 'missing'}' — the certificate would never renew")


# ── nginx ────────────────────────────────────────────────────────────────────

def nginx_version() -> tuple[int, int, int]:
    """The running nginx's version, as a comparable tuple."""
    result = run("nginx", "-v", check=False)
    # nginx prints its version banner on stderr, not stdout.
    text = (result.stderr or result.stdout).strip()
    raw = text.rsplit("/", 1)[-1] if "/" in text else "0.0.0"
    parts = (raw.split()[0] + ".0.0").split(".")[:3]
    try:
        return tuple(int(part) for part in parts)  # type: ignore[return-value]
    except ValueError:
        return (0, 0, 0)


def http2_directives(version: tuple[int, int, int]) -> tuple[str, str]:
    """
    How to ask for HTTP/2, which changed spelling in nginx 1.25.1.

    Before then it was a `listen` parameter; from 1.25.1 that form is deprecated
    in favour of a standalone `http2` directive, and — the part that matters —
    the standalone form is a hard "unknown directive" error on anything older,
    which stops nginx from starting at all. Ubuntu 24.04 ships 1.24, so writing
    the modern spelling unconditionally leaves a server that survives until its
    next restart and then does not come back.

    Returns the parameters for `listen 443 …` and the extra line, if any.
    """
    if version >= (1, 25, 1):
        return "ssl", "    http2 on;\n"
    return "ssl http2", ""


def render_site(api_port: int, domains: list[str], version: tuple[int, int, int]) -> str:
    proxy_common = """
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    """.rstrip()

    static_rules = f"""
    root {WEB_ROOT};
    index index.html;

    # Angular owns the routing. Without this, every deep link and every refresh
    # away from "/" is a 404 from nginx before Angular ever loads.
    location / {{
        try_files $uri $uri/ /index.html;
    }}

    # Build assets carry a content hash: same name, same bytes, cache hard.
    location ~* \\.(?:js|css|woff2?|svg|png|jpg|jpeg|gif|ico)$ {{
        expires 1y;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }}

    # index.html names those hashed chunks, so a cached copy asks for files the
    # current deploy no longer has.
    location = /index.html {{
        add_header Cache-Control "no-store";
    }}

    # The API, with the /api prefix stripped by the trailing slash on
    # proxy_pass: /api/auth/login reaches the ERP as /auth/login.
    location /api/ {{
        proxy_pass http://127.0.0.1:{api_port}/;{proxy_common}
    }}

    # The notification socket. The two Upgrade lines are the whole reason this
    # block exists — without them nginx answers the handshake with a plain 200
    # and the WebSocket never opens, silently.
    location /socket.io/ {{
        proxy_pass http://127.0.0.1:{api_port};{proxy_common}
        proxy_set_header Upgrade    $http_upgrade;
        proxy_set_header Connection $connection_upgrade;

        # A notification socket is idle for hours by design. nginx's default
        # 60s read timeout would close it repeatedly, and each close costs a
        # reconnect and a full inbox refetch.
        proxy_read_timeout 7d;
        proxy_send_timeout 7d;
    }}

    client_max_body_size 25m;
"""

    # `^~` so no regex location can claim a challenge path first.
    acme_challenge = f"""
    location ^~ /.well-known/acme-challenge/ {{
        root {ACME_ROOT};
        default_type text/plain;
    }}
"""

    tls_common = """
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_ciphers         HIGH:!aNULL:!MD5;
    ssl_session_cache   shared:SSL:10m;
    ssl_session_timeout 1d;
"""

    listen_443, http2_line = http2_directives(version)

    site = f"""# Managed by tools/setup-https.py — edits here are overwritten.

# The IP, and any name without a block of its own: the self-signed certificate.
server {{
    listen 443 {listen_443} default_server;
{http2_line}    server_name _;

    ssl_certificate     {CERT};
    ssl_certificate_key {KEY};
{tls_common}{static_rules}}}

# Port 80 on the IP is NOT redirected to 443, deliberately.
#
# The certificate is self-signed, and some mobile browsers refuse one outright
# with no "continue anyway". A redirect would leave those devices unable to
# reach the application at all. The frontend reads location.protocol and picks
# matching endpoints, so this route stays fully working. The challenge location
# is here too because certbot validates a domain before it has a block below.
server {{
    listen 80 default_server;
    server_name _;
{acme_challenge}{static_rules}}}
"""

    for domain in domains:
        live = LETSENCRYPT_LIVE / domain
        site += f"""
# {domain}: a trusted certificate, from Let's Encrypt.
server {{
    listen 443 {listen_443};
{http2_line}    server_name {domain};

    ssl_certificate     {live / "fullchain.pem"};
    ssl_certificate_key {live / "privkey.pem"};
{tls_common}{static_rules}}}

# {domain} over plain HTTP: renewals, and a redirect for everything else.
server {{
    listen 80;
    server_name {domain};
{acme_challenge}
    location / {{
        return 301 https://$host$request_uri;
    }}
}}
"""

    return site


def write_nginx(api_port: int) -> None:
    step("nginx")

    # A map in the http context, which is where nginx wants it. Translates the
    # client's Upgrade header into the Connection value the backend expects, and
    # crucially yields "close" — not "upgrade" — for ordinary requests.
    UPGRADE_MAP.write_text(
        "map $http_upgrade $connection_upgrade {\n"
        "    default upgrade;\n"
        "    ''      close;\n"
        "}\n"
    )

    Path(ACME_ROOT).mkdir(parents=True, exist_ok=True)

    version = nginx_version()
    domains = trusted_domains()
    info(f"nginx {'.'.join(str(part) for part in version)}")
    info(f"domains: {', '.join(domains) or 'none yet'}")

    # A config that fails `nginx -t` is put back before anything is reloaded.
    # Left in place it does no harm until the next restart, when nginx refuses
    # to start and the whole application goes down with it.
    previous = NGINX_SITE.read_text() if NGINX_SITE.exists() else None
    NGINX_SITE.write_text(render_site(api_port, domains, version))

    if not NGINX_ENABLED.exists():
        NGINX_ENABLED.symlink_to(NGINX_SITE)

    default_site = Path("/etc/nginx/sites-enabled/default")
    if default_site.exists():
        default_site.unlink()

    test = run("nginx", "-t", check=False)
    if test.returncode != 0:
        if previous is not None:
            NGINX_SITE.write_text(previous)
        die(f"nginx -t rejected the new config, previous one restored\n{test.stderr.strip()}")

    run("systemctl", "reload", "nginx")
    ok("config valid, nginx reloaded")


def open_firewall() -> None:
    step("Firewall")
    if not shutil_which("ufw"):
        info("ufw not installed — nothing to open")
        return
    # 80 as well: a domain's certificate is validated, and renewed, over it.
    run("ufw", "allow", "80/tcp", check=False)
    run("ufw", "allow", "443/tcp", check=False)
    ok("80 and 443 open")


# ── verification ─────────────────────────────────────────────────────────────

def verify(host: str, context: ssl.SSLContext, *, plain_http: str) -> None:
    """
    The app, a deep link, the API and the socket, all over TLS on `host`, then
    what port 80 does: `serves` the app (the IP) or `redirects` to https (a
    domain).
    """
    import urllib.error
    import urllib.request

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):  # type: ignore[override]
            return None

    opener = urllib.request.build_opener(
        urllib.request.HTTPSHandler(context=context), NoRedirect
    )

    def fetch(url: str, data: bytes | None = None) -> tuple[int, bytes, str]:
        request = urllib.request.Request(
            url,
            data=data,
            headers={"Content-Type": "application/json"} if data else {},
            method="POST" if data else "GET",
        )
        try:
            with opener.open(request, timeout=15) as response:
                return response.status, response.read(), ""
        except urllib.error.HTTPError as error:
            return error.code, error.read(), error.headers.get("Location", "")
        except urllib.error.URLError as error:
            die(f"{url} did not answer: {error.reason}")

    status, _, _ = fetch(f"https://{host}/")
    ok("app over TLS (200)") if status == 200 else die(f"app returned {status} over TLS")

    status, _, _ = fetch(f"https://{host}/notifications")
    ok("deep links work over TLS") if status == 200 else die(f"deep link returned {status}")

    # An empty login is a 422 from the ERP's validation. Reaching it at all
    # proves the /api prefix is being stripped correctly — a misconfigured
    # proxy answers 404 from nginx instead.
    status, _, _ = fetch(f"https://{host}/api/auth/login", data=b"{}")
    ok("API proxied at /api (422 on empty login)") if status == 422 else die(
        f"API through /api returned {status}, expected 422 — is the prefix being stripped?"
    )

    status, body, _ = fetch(f"https://{host}/socket.io/?EIO=4&transport=polling")
    if status == 200 and b'"sid"' in body:
        ok("socket.io proxied on 443")
    else:
        die(f"socket.io through nginx returned {status} — live notifications will not work")

    status, _, location = fetch(f"http://{host}/notifications")
    if plain_http == "serves":
        # The fallback for any browser that will not accept the certificate.
        ok("plain HTTP still serving (fallback route)") if status == 200 else die(
            f"port 80 returned {status}"
        )
    elif status == 301 and location == f"https://{host}/notifications":
        ok("plain HTTP redirects to https")
    else:
        die(f"port 80 answered {status} {location!r}, expected a 301 to https")


# ── main ─────────────────────────────────────────────────────────────────────

def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__ and __doc__.split("\n")[1])
    parser.add_argument("--host", required=True, help="the server's IP address")
    parser.add_argument("--api-port", type=int, default=5002)
    parser.add_argument(
        "--domain",
        help="also serve this domain, with a Let's Encrypt certificate; its DNS must already point here",
    )
    args = parser.parse_args()

    if os.geteuid() != 0:
        die("must run as root (sudo python3 setup-https.py ...)")

    # The IP block is the default on 443, so its certificate must exist even on
    # a run that is only adding a domain.
    make_self_signed(args.host)

    if args.domain:
        # certbot validates over port 80, so the challenge location has to be
        # live before it asks.
        write_nginx(args.api_port)
        make_letsencrypt(args.domain)

    write_nginx(args.api_port)
    open_firewall()

    step(f"Verifying https://{args.host}")
    # The certificate is self-signed on purpose, so verification is disabled
    # HERE, in a check whose job is to prove the plumbing works. This says
    # nothing about how a browser will treat it.
    unverified = ssl.create_default_context()
    unverified.check_hostname = False
    unverified.verify_mode = ssl.CERT_NONE
    verify(args.host, unverified, plain_http="serves")

    # A domain is checked with full verification: a trusted certificate is the
    # whole point of it.
    for domain in trusted_domains():
        step(f"Verifying https://{domain}")
        verify(domain, ssl.create_default_context(), plain_http="redirects")

    step("Done")
    info(f"https://{args.host}")
    for domain in trusted_domains():
        info(f"https://{domain}")
    info("the IP's certificate is self-signed: a browser warns once per device")
    info("there, which is not a fault. The domains carry trusted certificates.")


if __name__ == "__main__":
    main()
