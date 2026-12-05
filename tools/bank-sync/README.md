# Bank sync

Reads **your own** bank accounts (Hungarian banks and Revolut) through
[Enable Banking](https://enablebanking.com/), a licensed PSD2 aggregator, and sends the
purchases to your Moosa account. Read-only: it cannot make payments.

It runs on your computer only. It has no user login, keeps its data unencrypted in `data/`,
and must not be deployed or exposed to a network.

## Try it with made-up data

```sh
cd tools/bank-sync
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python tests/test_app.py     # faked bank, no credentials needed
.venv/bin/python tests/test_moosa.py
.venv/bin/python app.py --demo         # http://localhost:8001
.venv/bin/python moosa.py --demo       # needs the Moosa API running and a Moosa account
```

`moosa.py` does a dry run, shows how many purchases are new, and saves only after you type `y`.

## Your real accounts

1. Sign in at <https://enablebanking.com/sign-in/>.
2. Register an application: environment **Production**, key generated in the browser,
   redirect URL `https://localhost:8000/callback`, plus privacy and terms URLs.
3. The downloaded `<application id>.pem` is the private key; its file name is the id. Keep it
   outside the repository.
4. **Link each bank account** in the control panel. This activates restricted mode: only
   linked accounts return data.
5. `cp .env.example .env` and fill it in.
6. `.venv/bin/python app.py`, accept the browser warning for the self-signed certificate,
   open the Bank tab, connect and approve at the bank. Press Refresh.
7. `.venv/bin/python moosa.py`

Restricted mode is free, for your own accounts and personal, non-commercial use. Other
people's accounts need a contract with Enable Banking. Check their current
[terms](https://enablebanking.com/terms/) and
[linked accounts](https://enablebanking.com/docs/api/linked-accounts/) page.

## What reaches Moosa

Date, merchant or partner name, the payment note, amount, currency and booked/pending state,
for every transaction not marked `Transfer`. No account number or balance column. Moosa's
importer does not keep the file; it stores the purchases and drops income, pending rows and
the transfers it recognises. A payment to a person that it does not recognise as a transfer is
stored with their name.

## Limits

- Banks give dates, not times, so these purchases carry no time of day.
- Two equal payments at the same shop on the same day are imported once.
- The bank gives about 90 days. Refresh is on demand and banks may rate-limit (HTTP 429).
- One connection per bank name. Disconnecting a bank deletes its downloaded history.
- Verified with a faked bank only, apart from one early single-bank login. How well real bank
  fields map to merchants is unchecked.

## Troubleshooting

- Port 8000 busy: `lsof -nP -iTCP:8000 -sTCP:LISTEN`. Another port must also be registered as
  the redirect URL.
- "No accounts came back": the account is not linked in the control panel.
- MBH has several entries in the bank list; pick the one matching the account's origin.

Banks' own PSD2 APIs are only for registered third-party providers with eIDAS certificates;
an account holder cannot call them.
