"""Check the released panel using separate QA logins and a controlled mailbox."""
import http.cookiejar
import json
import os
import re
import socket
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

ORIGIN = "https://panel.white-gloss.de"
ROLES = {
    "ADMIN": ("/auth/password/login", "/api/team", "/auth/logout"),
    "STAFF": ("/api/team-login", "/api/team-work/session", "/api/team-work/logout"),
    "CUSTOMER": ("/auth/customer/login", "/api/portal/me", "/auth/logout"),
    "ADVISOR": ("/api/advisor/login", "/api/advisor/session", "/api/advisor/logout"),
}


class CheckFailed(Exception):
    """Contains only diagnostic strings created by this script."""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def session():
    return urllib.request.build_opener(
        NoRedirect(), urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
    )


def request(client, path, *, body=None, expected=(200,), read_json=False):
    data = None if body is None else json.dumps(body).encode()
    headers = {"Cache-Control": "no-store"}
    if data is not None:
        headers.update({"Origin": ORIGIN, "Content-Type": "application/json"})
    req = urllib.request.Request(ORIGIN + path, data=data, headers=headers)
    try:
        response = client.open(req, timeout=40)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        if response.status not in expected:
            raise CheckFailed(f"{path.split('?')[0]} HTTP {response.status}")
        if read_json:
            return json.load(response)
        return response.headers


def require(condition, message):
    if not condition:
        raise CheckFailed(message)


def public_release(commit):
    require(re.fullmatch("[0-9a-f]{40}", commit), "Gültiger erwarteter Release-Commit fehlt.")
    client = session()
    headers = request(client, "/healthz?release=" + commit)
    require(headers.get("X-Panel-Commit") == commit, "Live-Commit stimmt nicht mit main überein.")
    for page in ["/auth/login", "/auth/customer", "/kanzlei", "/mitarbeiter"]:
        require(request(client, page).get_content_type() == "text/html", "Anmeldeseite fehlt.")
    for _, scope, _ in ROLES.values():
        request(client, scope, expected=(401, 403))
    print("OK Release, vier Anmeldeseiten und anonyme Zugriffssperren", flush=True)


def provider_tls(host, port, greeting):
    # Only the public TLS greeting is read. No mailbox credentials are sent from the runner.
    with socket.create_connection((host, port), timeout=12) as sock:
        with ssl.create_default_context().wrap_socket(sock, server_hostname=host) as stream:
            with stream.makefile("rb") as reader:
                require(reader.readline(1024).startswith(greeting), "Protokollbegrüßung fehlt.")
            print(f"OK {host}:{port} Zertifikat und Protokollbegrüßung", flush=True)


def check_mail(client, email, commit):
    require(email and "@" in email, "PANEL_TEST_MAILBOX_EMAIL fehlt.")
    # Reuse the same send request across retries of this GitHub run.
    run_id = os.environ.get("GITHUB_RUN_ID", "manual")
    marker = str(uuid.uuid5(uuid.NAMESPACE_URL, f"{ORIGIN}/{commit}/{run_id}/{email.casefold()}"))
    subject = "White Gloss · Zustelltest " + marker
    view = request(client, "/api/mailbox?limit=1&q=" + marker, read_json=True)
    matches = [a["id"] for a in view.get("accounts", []) if a["email"].casefold() == email.casefold()]
    require(len(matches) == 1, "Freigegebenes Testpostfach ist nicht eindeutig im Panel angebunden.")
    account = matches[0]
    for protocol in ["imap", "smtp"]:
        result = request(client, "/api/mailbox/check", body={"kind": protocol, "accountId": account}, read_json=True)
        require(result.get("ok") is True, "Postfachanmeldung fehlgeschlagen.")
        print("OK Panel-Verbindung " + protocol.upper(), flush=True)
    delivery = request(client, "/api/mailbox/send", body={
        "accountId": account, "requestId": marker, "to": email, "subject": subject,
        "text": "Automatischer Live-Test an dieses Testpostfach.", "confirmed": True,
    }, read_json=True)
    require(delivery.get("ok") is True, "SMTP-Versand unbestätigt.")
    params = urllib.parse.urlencode({"accountId": account, "q": marker, "folder": "INBOX", "limit": 5})
    for wait in [3, 10, 20, 30]:
        time.sleep(wait)
        request(client, "/api/mailbox/sync", body={"accountId": account})
        inbox = request(client, "/api/mailbox?" + params, read_json=True)
        if any(m.get("subject") == subject and m.get("direction") == "INBOUND" and m.get("accountId") == account for m in inbox.get("messages", [])):
            print("OK Testmail über Panel-SMTP gesendet und über Panel-IMAP empfangen", flush=True)
            return
    raise CheckFailed("Kein Empfangsnachweis für die versendete Testmail.")


def check_role(role, commit):
    login, scope, logout = ROLES[role]
    keys = [f"PANEL_TEST_{role}_EMAIL", f"PANEL_TEST_{role}_PASSWORD"]
    missing = [k for k in keys if not os.environ.get(k)]
    require(not missing, "Secret fehlt: " + ", ".join(missing))
    email = os.environ[keys[0]].strip()
    client = session()
    request(client, login, body={"email": email, "password": os.environ[keys[1]]})
    try:
        if role == "ADMIN":
            request(client, scope)
            identity = request(client, "/api/workflow-mail", read_json=True)["email"]
        else:
            data = request(client, scope, read_json=True)
            if role == "CUSTOMER":
                require(data.get("preview") is False, "Eigener Kundenzugang fehlt.")
                identity = data["customer"]["email"]
            else:
                identity = data["email"]
            request(client, "/api/team", expected=(401, 403))
            if role == "STAFF":
                for module in ["orders", "appointments", "customers"]:
                    allowed = module + ".read" in data["permissions"]
                    request(client, "/api/team-work/" + module, expected=(200,) if allowed else (403,))
            if role == "ADVISOR":
                require(data.get("isOwner") is False, "Eigener Kanzleizugang fehlt.")
                request(client, "/api/advisor/documents?limit=1")
                request(client, "/api/advisor/accounts", expected=(403,))
        require(identity.casefold() == email.casefold(), "Angemeldete Identität stimmt nicht überein.")
        print("OK " + role + " Anmeldung und Rechte", flush=True)
        if role == "ADMIN":
            check_mail(client, os.environ.get("PANEL_TEST_MAILBOX_EMAIL", "").strip(), commit)
    finally:
        request(client, logout, body={})
        request(client, scope, expected=(401, 403))
        print("OK " + role + " Abmeldung", flush=True)


def main():
    commit = os.environ.get("EXPECTED_PANEL_COMMIT", "")
    public_release(commit)
    failed = False
    for host, port, greeting in [("imap.hostinger.com", 993, b"* OK"), ("smtp.hostinger.com", 465, b"220")]:
        try:
            provider_tls(host, port, greeting)
        except (OSError, CheckFailed) as error:
            print(f"FEHLER {host}:{port} {type(error).__name__}", flush=True)
            failed = True
    if not os.environ.get("PANEL_TEST_MAILBOX_EMAIL", "").strip():
        print("FEHLER POSTFACH: Secret fehlt: PANEL_TEST_MAILBOX_EMAIL", flush=True)
        failed = True
    for role in ROLES:
        try:
            check_role(role, commit)
        except Exception as error:
            # Provider bodies, cookie values, addresses and credentials never enter the run log.
            detail = str(error) if isinstance(error, CheckFailed) else type(error).__name__
            print(f"FEHLER {role}: {detail}", flush=True)
            failed = True
    return int(failed)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        print(str(error) if isinstance(error, CheckFailed) else type(error).__name__, file=sys.stderr)
        sys.exit(1)
