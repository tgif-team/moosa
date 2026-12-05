"""End-to-end check over real HTTPS with a faked Enable Banking. Run: python tests/test_app.py"""
import os, ssl, sys, tempfile, threading
from http.server import ThreadingHTTPServer
from urllib.parse import quote

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import requests, app

os.environ["EB_REDIRECT_URL"] = "https://localhost:48765/callback"
seen = {}

def fake(method, path, **kw):
    if path == "/aspsps":
        return {"aspsps": [{"name": "MBH Test", "maximum_consent_validity": 7776000}, {"name": "OTP"}]}
    if path == "/auth":
        seen["state"] = kw["json"]["state"]
        return {"url": "https://bank.test/login"}
    if method == "DELETE":
        return {}
    if path == "/sessions":
        return {"session_id": "s", "access": {"valid_until": "2999-01-01T00:00:00+00:00"},
                "accounts": [{"uid": "u1", "account_id": {"iban": "HU0012345678"}}]}
    if path.endswith("/balances"):
        return {"balances": [{"balance_type": "CLBD", "balance_amount": {"amount": "500", "currency": "HUF"}}]}
    from datetime import date
    tx = {"booking_date": date.today().isoformat(), "credit_debit_indicator": "DBIT",
          "transaction_amount": {"amount": "100", "currency": "HUF"}, "creditor": {"name": "LIDL 1"}}
    if "continuation_key" not in kw["params"]:
        return {"transactions": [tx], "continuation_key": "k"}
    return {"transactions": [tx]}

app.eb_call = fake
folder = tempfile.mkdtemp()
store = app.Store(folder)
server = ThreadingHTTPServer(("127.0.0.1", 48765), app.make_handler(app.App(store), 48765))
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
cert, key = app.local_certificate(store.folder)
context.load_cert_chain(cert, key)
server.socket = context.wrap_socket(server.socket, server_side=True, do_handshake_on_connect=False)
threading.Thread(target=server.serve_forever, daemon=True).start()

base, H = "https://localhost:48765", {"X-App": "1"}
def req(method, path, headers=H, **kw):
    return requests.request(method, base + path, headers=headers, verify=str(cert), allow_redirects=False, **kw)

assert "Pénz" in req("GET", "/").text
assert req("GET", "/index.html").headers["Content-Type"].startswith("text/html")
for bad in ("/../app.py", "/%2e%2e/app.py", "//etc/hosts", "/missing.js"):
    import http.client
    c = http.client.HTTPSConnection("localhost", 48765, context=ssl.create_default_context(cafile=str(cert)))
    c.request("GET", bad)
    assert c.getresponse().status == 404, bad
assert req("GET", "/api/state", headers={}).status_code == 403
assert req("GET", "/api/state", headers={**H, "Host": "evil.test"}).status_code == 403
assert req("GET", "/api/banks").json() == ["MBH Test", "OTP"]
assert req("POST", "/api/connect", json={"bank": "MBH Test"}).json()["url"].startswith("https://bank.test")
assert req("GET", "/callback?code=x&state=wrong").headers["Location"].startswith("/?error=")
assert req("GET", f"/callback?code=x&state={quote(seen['state'])}", headers={}).headers["Location"] == "/?connected=1"

state = req("POST", "/api/refresh", json={}).json()
assert state["connected"] and state["balances"][0]["amount"] == 500 and state["balances"][0]["last4"] == "5678"
txs = state["transactions"]
assert len(txs) == 2 and txs[0]["id"] != txs[1]["id"] and txs[0]["category"] == "Groceries" and txs[0]["amount"] == -100
again = req("POST", "/api/refresh", json={}).json()["transactions"]
assert len(again) == 2 and {t["id"] for t in again} == {t["id"] for t in txs}, "refresh must not duplicate"
one = req("POST", "/api/category", json={"id": txs[0]["id"], "category": "Fun", "remember": False}).json()
assert sorted(t["category"] for t in one["transactions"]) == ["Fun", "Groceries"]
every = req("POST", "/api/category", json={"id": txs[1]["id"], "category": "Shopping", "remember": True}).json()
assert sorted(t["category"] for t in every["transactions"]) == ["Fun", "Shopping"]
assert req("POST", "/api/category", json={"id": txs[0]["id"], "category": "Salary"}).status_code == 400
assert os.name == "nt" or oct((store.folder / "sessions.json").stat().st_mode)[-3:] == "600"
# second bank sits next to the first
base_fake = app.eb_call
def two(method, path, **kw):
    if path == "/sessions" and method == "POST":
        iban = "HU99OTP0000" if kw["json"]["code"] == "otp" else "HU0012345678"
        return {"session_id": "s-" + kw["json"]["code"], "access": {"valid_until": "2999-01-01T00:00:00+00:00"},
                "accounts": [{"uid": "uid-" + kw["json"]["code"], "account_id": {"iban": iban}}]}
    if "uid-otp" in path and seen.get("fail"):
        raise app.AppError("boom", 502, "EXPIRED_SESSION")
    return base_fake(method, path, **kw)
app.eb_call = two
def link(bank, code):
    req("POST", "/api/connect", json={"bank": bank})
    assert req("GET", f"/callback?code={code}&state={seen['state']}").headers["Location"] == "/?connected=1"
link("OTP", "otp")
s = req("POST", "/api/refresh", json={}).json()
assert [x["bank"] for x in s["banks"]] == ["MBH Test", "OTP"] and len(s["transactions"]) == 4 and s["warnings"] == []
# reconnecting the first bank gets a new uid but must not duplicate history
link("MBH Test", "again")
s = req("POST", "/api/refresh", json={}).json()
assert len(s["banks"]) == 2 and len(s["transactions"]) == 4 and len(s["balances"]) == 2, s
seen["fail"] = True
s = req("POST", "/api/refresh", json={}).json()
assert len(s["warnings"]) == 1 and s["connected"] and len(s["transactions"]) == 4
assert [x["active"] for x in s["banks"] if x["bank"] == "OTP"] == [False]
s = req("POST", "/api/disconnect", json={"bank": "OTP"}).json()
assert len(s["banks"]) == 1 and len(s["transactions"]) == 2 and len(s["balances"]) == 1
assert req("POST", "/api/disconnect", json={"bank": "MBH Test"}).json()["connected"] is False
# one IBAN with two currency accounts must stay two accounts, also after reconnecting
def pockets(method, path, **kw):
    if path == "/sessions" and method == "POST":
        n = kw["json"]["code"]
        return {"session_id": n, "access": {"valid_until": "2999-01-01T00:00:00+00:00"},
                "accounts": [{"uid": f"{c}-{n}", "currency": c, "account_id": {"iban": "LT000001"}}
                             for c in ("HUF", "EUR")]}
    return base_fake(method, path, **kw)
app.eb_call = pockets
for code in ("one", "two"):
    link("OTP", code)
    s = req("POST", "/api/refresh", json={}).json()
    assert len(s["transactions"]) == 4 and len(s["balances"]) == 2, (code, s)
    assert len({x["account"] for x in s["transactions"]}) == 2

# the single-bank file from the first version is carried over
old = app.Store(tempfile.mkdtemp())
old.save("session", {"session_id": "x", "valid_until": "2999-01-01", "accounts": [{"uid": "u9", "iban": "HU1"}]})
migrated = app.App(old).sessions()
assert migrated[0]["accounts"][0]["key"] == "u9" and old.load("session", None) is None

for name, amount, want in [("Albérlet", -1, "Housing"), ("Munkabér", 1, "Salary"), ("dmarket", -1, "Other")]:
    got = app.categorize({"id": "x", "name": name, "note": "", "amount": amount}, {"by_id": {}, "by_merchant": {}})
    assert got == want, (name, got)
server.shutdown()
print("ALL OK")
