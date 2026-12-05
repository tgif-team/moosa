# Bank sync: rules for agents

See README.md for what this is.

- Never put the `.pem` key, `.env`, or anything from `data/` in git, a zip, a log, a chat or an
  issue. Account `key` values can contain a full IBAN.
- Do not read the owner's real data. Develop against `--demo`, and ask before looking at `data/`.
- The owner does bank logins, account sign-ups and terms acceptance themselves.
- Read-only: no payment initiation unless the owner asks for it explicitly.
- Keep the server on `127.0.0.1`; it has no user login.
- Keep the `Host` check, the `X-App` header check, the OAuth `state` check, and rendering bank
  text as text, never as HTML.
- Run `tests/test_app.py` and `tests/test_moosa.py` after changes.
