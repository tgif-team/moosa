"""Local, read-only money tracker on top of Enable Banking.

    python app.py          # your real account, https://localhost:8000
    python app.py --demo   # made-up data, http://localhost:8001

Settings come from .env or the environment: EB_APP_ID, EB_KEY_PATH, EB_REDIRECT_URL.
Everything is stored in ./data on this computer. The server listens on 127.0.0.1 only.
"""

import hashlib
import ipaddress
import json
import mimetypes
import os
import re
import ssl
import sys
import threading
import time
import uuid
from datetime import date, datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import jwt
import requests

ROOT = Path(__file__).resolve().parent
API = "https://api.enablebanking.com"
HISTORY_DAYS = 89

CATEGORIES = {
    "expense": ["Groceries", "Eating out", "Transport", "Shopping", "Subscriptions", "Bills",
                "Housing", "Health", "Fun", "Cash", "Fees", "Other"],
    "income": ["Salary", "Scholarship", "Gift", "Refund", "Other income"],
    "neutral": ["Transfer"],  # between your own accounts, left out of the totals
}

RULES = [
    ("Groceries", r"tesco|lidl|aldi|spar|interspar|auchan|penny|coop|cba"),
    ("Eating out", r"mcdonald'?s?|burger king|kfc|wolt|foodora|starbucks|étterem|restaurant|bisztró|pizza|kávé\w*|cafe"),
    ("Transport", r"bkk|bkv|máv|mav|volán\w*|mol|omv|shell|bolt|uber"),
    ("Subscriptions", r"spotify|netflix|youtube|apple\.com|google|openai|anthropic|disney"),
    ("Bills", r"mvm|vodafone|telekom|yettel|digi|közüzem\w*|vízművek|főtáv"),
    ("Housing", r"albérlet\w*|lakbér|rent"),
    ("Health", r"dm|rossmann|patika|gyógyszertár|benu"),
    ("Shopping", r"emag|alza|h&m|zara|decathlon|ikea|media ?markt"),
    ("Fun", r"cinema ?city|mozi|steam|ticket\w*|jegy\.hu"),
    ("Cash", r"atm|készpénz\w*"),
    ("Fees", r"díj|jutalék|kezelési költség"),
    ("Salary", r"munkabér|fizetés|salary|bér"),
    ("Scholarship", r"ösztöndíj|scholarship"),
]


class AppError(Exception):
    def __init__(self, message, status=400, code=None):
        super().__init__(message)
        self.status, self.code = status, code


# ---------- storage ----------

class Store:
    def __init__(self, folder):
        self.folder = Path(folder)
        self.folder.mkdir(mode=0o700, exist_ok=True)

    def load(self, name, default):
        path = self.folder / f"{name}.json"
        return json.loads(path.read_text()) if path.exists() else default

    def save(self, name, value):
        path = self.folder / f"{name}.json"
        tmp = path.with_suffix(".tmp")
        with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
            json.dump(value, f, ensure_ascii=False)
        tmp.replace(path)

    def delete(self, name):
        (self.folder / f"{name}.json").unlink(missing_ok=True)


# ---------- Enable Banking ----------

def eb_call(method, path, **kwargs):
    with open(os.path.expanduser(os.environ["EB_KEY_PATH"]), "rb") as f:
        key = f.read()
    now = int(time.time())
    token = jwt.encode(
        {"iss": "enablebanking.com", "aud": "api.enablebanking.com", "iat": now, "exp": now + 600},
        key, algorithm="RS256", headers={"kid": os.environ["EB_APP_ID"]},
    )
    try:
        response = requests.request(method, API + path, timeout=60,
                                    headers={"Authorization": f"Bearer {token}"}, **kwargs)
    except requests.RequestException as error:
        raise AppError(f"Could not reach Enable Banking: {type(error).__name__}", 502)
    if response.ok:
        return response.json()
    try:
        body = response.json()
    except ValueError:
        body = {}
    code = str(body.get("error") or "")
    if response.status_code == 429 or "RATE_LIMIT" in code:
        raise AppError("The bank's request limit is reached. Try again in a few hours.", 429, code)
    raise AppError(f"Enable Banking error {response.status_code}: {body.get('message') or code}", 502, code)


# ---------- transactions ----------

def normalize(raw, account_uid):
    amount = float(raw["transaction_amount"]["amount"])
    outgoing = raw.get("credit_debit_indicator") == "DBIT"
    other = raw.get("creditor" if outgoing else "debtor") or {}
    note = " ".join(raw.get("remittance_information") or []).strip()
    when = raw.get("booking_date") or raw.get("transaction_date") or raw.get("value_date") or date.today().isoformat()
    return {
        "account": account_uid,
        "date": when,
        "amount": -abs(amount) if outgoing else abs(amount),
        "currency": raw["transaction_amount"]["currency"],
        "name": (other.get("name") or note or "Unknown").strip(),
        "note": note,
        "pending": raw.get("status") == "PDNG",
        "ref": raw.get("entry_reference"),
    }


def add_ids(transactions):
    """Give every transaction an id that stays the same between refreshes."""
    seen = {}
    for tx in transactions:
        base = "|".join(str(tx[k]) for k in ("account", "ref") ) if tx["ref"] else \
               "|".join(str(tx[k]) for k in ("account", "date", "amount", "currency", "name", "note"))
        seen[base] = seen.get(base, 0) + 1
        tx["id"] = hashlib.sha256(f"{base}|{seen[base]}".encode()).hexdigest()[:20]
    return transactions


def merge(old, fresh, account_uid, date_from):
    """Replace the fetched window and keep older history the bank no longer returns."""
    kept = [t for t in old if t["account"] != account_uid or t["date"] < date_from]
    return kept + fresh


def merchant_key(name):
    return re.sub(r"[\d\W_]+", " ", name.lower()).strip()


def categorize(tx, choices):
    chosen = choices["by_id"].get(tx["id"]) or choices["by_merchant"].get(merchant_key(tx["name"]))
    kind = "income" if tx["amount"] > 0 else "expense"
    if chosen and chosen in CATEGORIES[kind] + CATEGORIES["neutral"]:
        return chosen
    text = f"{tx['name']} {tx['note']}".lower()
    for category, pattern in RULES:
        if category in CATEGORIES[kind] and re.search(rf"(?<!\w)(?:{pattern})(?!\w)", text):
            return category
    return "Other income" if kind == "income" else "Other"


# ---------- app logic ----------

class App:
    def __init__(self, store, demo=False):
        self.store, self.demo = store, demo
        self.lock = threading.Lock()
        self.pending = None

    def sessions(self):
        """All bank connections. Expired ones are kept so history survives a reconnect."""
        saved = self.store.load("sessions", None)
        if saved is None:
            old = self.store.load("session", None)  # single-bank file from the first version
            saved = [] if not old else [{**old, "bank": "MBH Bank", "accounts": [
                {**a, "key": a["uid"]} for a in old["accounts"]]}]
            if old:
                self.store.save("sessions", saved)
                self.store.delete("session")
        return saved

    @staticmethod
    def active(session):
        return not session.get("expired") and session["valid_until"] > datetime.now(timezone.utc).isoformat()

    def data(self):
        return self.store.load("data", {"transactions": [], "balances": [], "updated": None})

    def state(self):
        sessions = self.sessions()
        data = self.data()
        choices = self.store.load("choices", {"by_id": {}, "by_merchant": {}})
        bank_of = {a["key"]: s["bank"] for s in sessions for a in s["accounts"]}
        transactions = [{**t, "category": categorize(t, choices), "bank": bank_of.get(t["account"], "")}
                        for t in data["transactions"]]
        transactions.sort(key=lambda t: (t["date"], t["pending"]), reverse=True)
        return {
            "demo": self.demo,
            "connected": any(self.active(s) for s in sessions),
            "banks": [{"bank": s["bank"], "valid_until": s["valid_until"], "active": self.active(s)}
                      for s in sessions],
            "accounts": [{"key": a["key"], "bank": s["bank"], "last4": (a.get("iban") or "")[-4:],
                          "currency": a.get("currency")} for s in sessions for a in s["accounts"]],
            "updated": data["updated"],
            "balances": [{**b, "bank": bank_of.get(b["account"], "")} for b in data["balances"]],
            "transactions": transactions,
            "categories": CATEGORIES,
        }

    def aspsps(self):
        return eb_call("GET", "/aspsps", params={"country": "HU", "psu_type": "personal"})["aspsps"]

    def banks(self):
        return sorted((b["name"] for b in self.aspsps()), key=str.lower)

    def connect(self, bank):
        match = next((b for b in self.aspsps() if b["name"] == bank), None)
        if not match:
            raise AppError("Unknown bank name")
        # Ask for as long a consent as the bank allows, at most 90 days.
        seconds = min(match.get("maximum_consent_validity") or 10 * 86400, 90 * 86400)
        valid_until = datetime.now(timezone.utc) + timedelta(seconds=seconds - 60)
        state = str(uuid.uuid4())
        url = eb_call("POST", "/auth", json={
            "access": {"valid_until": valid_until.isoformat()},
            "aspsp": {"name": bank, "country": "HU"},
            "state": state,
            "redirect_url": os.environ["EB_REDIRECT_URL"],
            "psu_type": "personal",
        })["url"]
        self.pending = (state, bank)
        return url

    def callback(self, query):
        if not self.pending or query.get("state") != [self.pending[0]]:
            raise AppError("This login attempt is no longer valid. Press Connect again.")
        bank, self.pending = self.pending[1], None
        if "code" not in query:
            raise AppError("The bank did not approve access: " + query.get("error", ["unknown"])[0])
        session = eb_call("POST", "/sessions", json={"code": query["code"][0]})
        if not session.get("accounts"):
            raise AppError("No accounts came back. Link this bank's account to your application first.")
        sessions = self.sessions()
        # Account ids change with every login, so match by IBAN and currency to avoid duplicate
        # history. Currency matters because one IBAN can hold several currency accounts.
        known = {(a["iban"], a.get("currency")): a["key"]
                 for s in sessions for a in s["accounts"] if a.get("iban")}
        ibans = [(a.get("account_id") or {}).get("iban") for a in session["accounts"]]
        accounts = []
        for a, iban in zip(session["accounts"], ibans):
            currency = a.get("currency")
            shared = ibans.count(iban) > 1
            if iban:
                key = known.get((iban, currency)) or (None if shared else known.get((iban, None))) \
                    or (f"{iban}|{currency or a['uid']}" if shared else iban)
            else:
                key = a.get("identification_hash") or a["uid"]
            accounts.append({"uid": a["uid"], "iban": iban, "currency": currency, "key": key})
        keys = {a["key"] for a in accounts}
        others = [s for s in sessions
                  if s["bank"] not in (bank, "MBH Bank" if bank.startswith("MBH") else bank)
                  and not keys & {a["key"] for a in s["accounts"]}]
        self.store.save("sessions", others + [{
            "bank": bank,
            "session_id": session["session_id"],
            "valid_until": session["access"]["valid_until"],
            "accounts": accounts,
        }])

    def refresh(self):
        """Fetch every connected bank. One failing bank does not stop the others."""
        data = self.data()
        if self.demo:
            data["updated"] = datetime.now(timezone.utc).isoformat()
            self.store.save("data", data)
            return []
        sessions = self.sessions()
        live = [s for s in sessions if self.active(s)]
        if not live:
            raise AppError("Connect your bank first.", 401)
        date_from = (date.today() - timedelta(days=HISTORY_DAYS)).isoformat()
        warnings, succeeded = [], 0
        for session in live:
            try:
                for account in session["accounts"]:
                    self.refresh_account(data, account, date_from)
                succeeded += 1
            except AppError as error:
                if "SESSION" in (error.code or ""):
                    session["expired"] = True
                    warnings.append(f"{session['bank']}: the connection expired. Connect again.")
                else:
                    warnings.append(f"{session['bank']}: {error}")
        if succeeded:
            data["updated"] = datetime.now(timezone.utc).isoformat()
        self.store.save("sessions", sessions)
        self.store.save("data", data)
        return warnings

    def refresh_account(self, data, account, date_from):
        uid, key = account["uid"], account["key"]
        found = eb_call("GET", f"/accounts/{uid}/balances")["balances"]
        order = ["ITAV", "CLAV", "ITBD", "CLBD", "XPCD"]
        found.sort(key=lambda b: order.index(b.get("balance_type")) if b.get("balance_type") in order else 99)
        params, fresh = {"date_from": date_from}, []
        while True:
            page = eb_call("GET", f"/accounts/{uid}/transactions", params=params)
            fresh += [normalize(t, key) for t in page["transactions"]]
            if not page.get("continuation_key"):
                break
            params["continuation_key"] = page["continuation_key"]
        data["transactions"] = merge(data["transactions"], add_ids(fresh), key, date_from)
        if found:
            data["balances"] = [b for b in data["balances"] if b["account"] != key] + [{
                "account": key,
                "last4": (account.get("iban") or "")[-4:],
                "amount": float(found[0]["balance_amount"]["amount"]),
                "currency": found[0]["balance_amount"]["currency"],
            }]

    def set_category(self, tx_id, category, remember):
        tx = next((t for t in self.state()["transactions"] if t["id"] == tx_id), None)
        if not tx:
            raise AppError("Transaction not found", 404)
        allowed = CATEGORIES["income" if tx["amount"] > 0 else "expense"] + CATEGORIES["neutral"]
        if category not in allowed:
            raise AppError("Unknown category")
        choices = self.store.load("choices", {"by_id": {}, "by_merchant": {}})
        key = merchant_key(tx["name"])
        if remember and key:
            choices["by_merchant"][key] = category
            choices["by_id"].pop(tx_id, None)
        else:
            choices["by_id"][tx_id] = category
        self.store.save("choices", choices)

    def disconnect(self, bank):
        """Revoke one bank's access and delete what was downloaded from it."""
        sessions = self.sessions()
        session = next((s for s in sessions if s["bank"] == bank), None)
        if not session:
            raise AppError("That bank is not connected", 404)
        if self.active(session) and not self.demo:
            eb_call("DELETE", f"/sessions/{session['session_id']}")
        keys = {a["key"] for a in session["accounts"]}
        data = self.data()
        for name in ("transactions", "balances"):
            data[name] = [x for x in data[name] if x["account"] not in keys]
        self.store.save("data", data)
        self.store.save("sessions", [s for s in sessions if s is not session])


def make_demo(store):
    today = date.today()
    rows = [  # days ago, amount, name
        (0, -1290, "Starbucks Fővám tér"), (1, -8450, "LIDL Budapest 112"), (2, -3790, "Wolt"),
        (3, -950, "BKK jegy"), (4, 85000, "Ösztöndíj"), (5, -2490, "Spotify"), (7, -15990, "Decathlon"),
        (9, -120000, "Albérlet december"), (11, -6120, "SPAR 214"), (14, 210000, "Munkabér"),
        (18, -7990, "Yettel"), (22, -20000, "ATM készpénzfelvétel"), (27, -4300, "dm drogerie"),
        (33, -9870, "TESCO Expressz"), (35, 85000, "Ösztöndíj"), (39, -120000, "Albérlet november"),
        (44, 205000, "Munkabér"), (52, -11200, "Cinema City"),
    ]
    transactions = [{"account": "demo", "date": (today - timedelta(days=d)).isoformat(), "amount": float(a),
                     "currency": "HUF", "name": n, "note": "", "pending": d == 0, "ref": None}
                    for d, a, n in rows]
    transactions += [{"account": "demo2", "date": (today - timedelta(days=d)).isoformat(), "amount": float(a),
                      "currency": "HUF", "name": n, "note": "", "pending": False, "ref": None}
                     for d, a, n in [(1, -4990, "Netflix"), (2, -12400, "IKEA"), (4, 30000, "Gift"),
                                     (6, -3200, "Bolt"), (36, -5600, "Steam")]]
    store.save("data", {"transactions": add_ids(transactions), "updated": datetime.now(timezone.utc).isoformat(),
                        "balances": [{"account": "demo", "last4": "0000", "amount": 348210.0, "currency": "HUF"},
                                     {"account": "demo2", "last4": "1111", "amount": 52300.0, "currency": "HUF"}]})
    until = (datetime.now(timezone.utc) + timedelta(days=90)).isoformat()
    store.save("sessions", [{"bank": "Demo Bank", "session_id": "demo", "valid_until": until,
                             "accounts": [{"uid": "demo", "key": "demo", "iban": "DEMO0000"}]},
                            {"bank": "Second Demo Bank", "session_id": "demo2", "valid_until": until,
                             "accounts": [{"uid": "demo2", "key": "demo2", "iban": "DEMO1111"}]}])


# ---------- web server ----------

def make_handler(app, port):
    allowed_hosts = {f"localhost:{port}", f"127.0.0.1:{port}"}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass  # URLs carry one-time bank codes, so nothing is logged

        def send(self, status, body, content_type="application/json", extra=()):
            if content_type == "application/json":
                body = json.dumps(body, ensure_ascii=False)
            if isinstance(body, str):
                body = body.encode()
                content_type += "; charset=utf-8"
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("X-Frame-Options", "DENY")
            for name, value in extra:
                self.send_header(name, value)
            self.end_headers()
            self.wfile.write(body)

        def redirect(self, to):
            self.send(302, "", "text/plain", [("Location", to)])

        def send_static(self, path):
            """Serve the frontend from ./static, and nothing outside it."""
            static = (ROOT / "static").resolve()
            file = (static / (path.lstrip("/") or "index.html")).resolve()
            if static not in file.parents or not file.is_file():
                raise AppError("Not found", 404)
            kind = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
            if kind.startswith("text/") or kind.endswith(("javascript", "json")):
                kind += "; charset=utf-8"
            self.send(200, file.read_bytes(), kind)

        def handle_request(self, method):
            url = urlparse(self.path)
            try:
                if self.headers.get("Host") not in allowed_hosts:
                    raise AppError("Wrong host", 403)
                if method == "GET" and url.path != "/callback" and not url.path.startswith("/api/"):
                    return self.send_static(url.path)
                if method == "GET" and url.path == "/callback":
                    try:
                        with app.lock:
                            app.callback(parse_qs(url.query))
                    except AppError as error:
                        return self.redirect("/?error=" + requests.utils.quote(str(error)))
                    return self.redirect("/?connected=1")
                # Other websites cannot set this header, so they cannot call the API.
                if self.headers.get("X-App") != "1":
                    raise AppError("Forbidden", 403)
                length = int(self.headers.get("Content-Length") or 0)
                if length > 10_000:
                    raise AppError("Request too large", 413)
                body = json.loads(self.rfile.read(length) or b"{}")
                with app.lock:
                    if (method, url.path) == ("GET", "/api/state"):
                        return self.send(200, app.state())
                    if (method, url.path) == ("GET", "/api/banks"):
                        return self.send(200, app.banks())
                    if (method, url.path) == ("POST", "/api/connect"):
                        return self.send(200, {"url": app.connect(body["bank"])})
                    warnings = []
                    if (method, url.path) == ("POST", "/api/refresh"):
                        warnings = app.refresh()
                    elif (method, url.path) == ("POST", "/api/category"):
                        app.set_category(body["id"], body["category"], bool(body.get("remember")))
                    elif (method, url.path) == ("POST", "/api/disconnect"):
                        app.disconnect(body["bank"])
                    else:
                        raise AppError("Not found", 404)
                    return self.send(200, {**app.state(), "warnings": warnings})
            except AppError as error:
                self.send(error.status, {"error": str(error)})
            except Exception as error:  # keep the server alive, show only the error type
                print("Error:", type(error).__name__, error, file=sys.stderr)
                self.send(500, {"error": f"Unexpected error: {type(error).__name__}"})

        def do_GET(self):
            self.handle_request("GET")

        def do_POST(self):
            self.handle_request("POST")

    return Handler


def local_certificate(folder):
    """A self-signed certificate for https://localhost, created on first start."""
    cert_path, key_path = folder / "localhost.crt", folder / "localhost.key"
    if not cert_path.exists():
        from cryptography import x509
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import rsa
        from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")])
        now = datetime.now(timezone.utc)
        cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name)
                .public_key(key.public_key()).serial_number(x509.random_serial_number())
                .not_valid_before(now - timedelta(days=1)).not_valid_after(now + timedelta(days=397))
                .add_extension(x509.SubjectAlternativeName(
                    [x509.DNSName("localhost"), x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), False)
                .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), False)
                .sign(key, hashes.SHA256()))
        with open(os.open(key_path, os.O_WRONLY | os.O_CREAT, 0o600), "wb") as f:
            f.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                      serialization.NoEncryption()))
        cert_path.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    return cert_path, key_path


def load_env():
    path = ROOT / ".env"
    if path.exists():
        for line in path.read_text().splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                name, value = line.split("=", 1)
                os.environ.setdefault(name.strip(), value.strip())


def main():
    demo = "--demo" in sys.argv
    load_env()
    store = Store(ROOT / ("data-demo" if demo else "data"))
    if demo:
        port, scheme = 8001, "http"
        make_demo(store)
    else:
        missing = [n for n in ("EB_APP_ID", "EB_KEY_PATH", "EB_REDIRECT_URL") if not os.environ.get(n)]
        if missing:
            sys.exit("Missing settings in .env: " + ", ".join(missing))
        redirect = urlparse(os.environ["EB_REDIRECT_URL"])
        if redirect.hostname != "localhost" or redirect.path != "/callback" or redirect.scheme != "https":
            sys.exit("EB_REDIRECT_URL must look like https://localhost:8000/callback")
        port, scheme = redirect.port or 443, "https"

    server = ThreadingHTTPServer(("127.0.0.1", port), make_handler(App(store, demo), port))
    if scheme == "https":
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(*local_certificate(store.folder))
        server.socket = context.wrap_socket(server.socket, server_side=True, do_handshake_on_connect=False)
    print(f"Open {scheme}://localhost:{port}  (Ctrl+C stops the app)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
