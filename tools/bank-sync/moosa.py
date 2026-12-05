"""Send the downloaded bank transactions to your Moosa account.

    python moosa.py          # your real data in ./data
    python moosa.py --demo   # the made-up data

It uses Moosa's CSV import: a dry run first, then asks before saving.
Settings (.env or environment): MOOSA_API_URL, MOOSA_EMAIL.
"""

import csv
import getpass
import io
import os
import sys
from urllib.parse import urlparse

import requests

import app

LOCAL = ("localhost", "127.0.0.1")


def to_csv(transactions):
    """The columns Moosa's importer recognises. Money you marked as a transfer stays here."""
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["Date", "Merchant", "Memo", "Amount", "Currency", "Status"])
    for tx in transactions:
        if tx["category"] == "Transfer":
            continue
        writer.writerow([tx["date"], tx["name"], tx["note"], f"{tx['amount']:.2f}", tx["currency"],
                         "pending" if tx["pending"] else "booked"])
    return out.getvalue()


def api_url(value):
    """Bank data and a password only travel over https, or stay on this computer."""
    url = urlparse(value)
    if url.scheme != "https" and not (url.scheme == "http" and url.hostname in LOCAL):
        sys.exit("MOOSA_API_URL must be https, or http://localhost")
    return value.rstrip("/")


def call(session, url, **kwargs):
    try:
        response = session.post(url, timeout=60, allow_redirects=False, **kwargs)
    except requests.RequestException as error:
        sys.exit(f"Could not reach Moosa: {type(error).__name__}")
    if response.status_code not in (200, 201):
        try:
            body = response.json()
            message = body.get("error") or body.get("message")
        except ValueError:
            message = None
        sys.exit(f"Moosa answered {response.status_code}: {message or 'no details'}")
    return response.json()


def send(base, email, password, content, confirm):
    """Dry run, show what would happen, save only if confirm() says yes."""
    session = requests.Session()
    call(session, f"{base}/api/auth/sign-in/email", json={"email": email, "password": password})
    upload = {"filename": "bank-sync.csv", "content": content}
    preview = call(session, f"{base}/api/import/transactions?dryRun=true", json=upload)
    skipped = preview["skipped"]
    print(f"New purchases: {preview['imported']}, already in Moosa: {preview['duplicates']}")
    print("Left out: " + ", ".join(f"{count} {name}" for name, count in skipped.items()))
    if not preview["imported"] or not confirm():
        print("Nothing saved.")
        return preview
    saved = call(session, f"{base}/api/import/transactions", json=upload)
    print(f"Saved {saved['imported']} purchases.")
    return saved


def main():
    demo = "--demo" in sys.argv
    app.load_env()
    store = app.Store(app.ROOT / ("data-demo" if demo else "data"))
    if demo:
        app.make_demo(store)
    transactions = app.App(store, demo).state()["transactions"]
    if not transactions:
        sys.exit("No transactions yet. Run app.py, connect your bank and press Refresh.")
    base = api_url(os.environ.get("MOOSA_API_URL") or "http://localhost:3001")
    print(f"Sending to {base}")
    email = os.environ.get("MOOSA_EMAIL") or input("Moosa email: ")
    send(base, email, getpass.getpass("Moosa password: "), to_csv(transactions),
         lambda: input("Save these to Moosa? [y/N] ").strip().lower() == "y")


if __name__ == "__main__":
    main()
