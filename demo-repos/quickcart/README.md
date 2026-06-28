# QuickCart

> A fast-growing e-commerce API. Ships features daily. The codebase has... opinions.

QuickCart is a Python e-commerce backend that started as a weekend prototype and
became the company's revenue engine. It handles users, carts, checkout, payments,
inventory and shipping.

## Architecture

![QuickCart architecture](architecture.png)

The system is organized as a web frontend, an API router, a central
`QuickCartCore` application object, a services layer for external integrations,
an auth module, and a thin database layer talking to Postgres.

```
Web Frontend → API Router → QuickCartCore → { Auth, DB, Services } → Postgres
                                   ↑__________________│  (services imports core)
```

## Running

```bash
pip install -r requirements.txt
python -m app.main
```

## Modules

- `app/core.py` — the central application object (handles everything)
- `app/routes/*` — feature route modules
- `app/services.py` — payments, email, shipping integrations
- `app/db.py` — database access
- `app/auth.py` — authentication & tokens
- `app/utils.py` — pricing, config loading, helpers

## TODO

- Rotate the production credentials at some point
- Figure out why `core.py` is impossible to test
- Upgrade dependencies (something keeps breaking)
- Remove the circular import between core and services
