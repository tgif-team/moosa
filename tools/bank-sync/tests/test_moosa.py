"""CSV shape and URL guard for moosa.py. Run: python tests/test_moosa.py"""
import os, sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import moosa

tx = {"date": "2026-01-02", "name": 'Shop, "A"', "note": "", "amount": -1290.0,
      "currency": "HUF", "pending": False, "category": "Groceries"}
rows = moosa.to_csv([tx, {**tx, "category": "Transfer"}, {**tx, "pending": True}]).splitlines()
assert rows == ["Date,Merchant,Memo,Amount,Currency,Status",
                '2026-01-02,"Shop, ""A""",,-1290.00,HUF,booked',
                '2026-01-02,"Shop, ""A""",,-1290.00,HUF,pending'], rows

assert moosa.api_url("https://example.test/") == "https://example.test"
assert moosa.api_url("http://localhost:3001") == "http://localhost:3001"
for bad in ("http://example.test", "ftp://localhost", "localhost:3001"):
    try:
        moosa.api_url(bad)
        raise AssertionError(bad)
    except SystemExit:
        pass
print("ALL OK")
