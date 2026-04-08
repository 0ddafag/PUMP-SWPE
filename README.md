# PUMP SWPE Dashboard

This is the `$PUMP` version of the HYPE SWPE dashboard.

It keeps the same lightweight stack:

- static frontend
- CoinGecko for price and supply
- DefiLlama for daily holders revenue
- optional CSV overrides for better historical accuracy

## What changed vs HYPE

HYPE used staking-adjusted float.

`$PUMP` uses buyback-adjusted float instead:

- `Circulating` supply view
- `Net After Bought-Back PUMP` supply view

That second view subtracts cumulative bought-back tokens from circulating supply, using this fallback order:

1. Uploaded or local CSV with `bought_back_pump` or `buybacks_native`
2. Official [fees.pump.fun](https://fees.pump.fun/) purchases page
3. Community Dune / onchain wallet tracking
4. Free in-app estimate = daily buyback revenue / daily CoinGecko price

## Run locally

```bash
python3 -m http.server 8000
```

Then open:

```text
http://127.0.0.1:8000
```

## Live free sources used by default

- CoinGecko `pump-fun` coin + market chart endpoints
- DefiLlama `pump.fun` daily holders revenue

The page can work without any build step. If you deploy to Vercel, the local `api/` functions keep those requests same-origin.

## Optional CSV columns

The app accepts any subset of:

- `date`
- `buybacks`
- `revenue`
- `buyback_fee_allocation`
- `fees`
- `price`
- `circulating_supply_native`
- `bought_back_pump`
- `buybacks_native`

Recommended for best accuracy:

- `date`
- `buybacks` or `revenue`
- `circulating_supply_native`
- `bought_back_pump` or `buybacks_native`

## Local history file

If present, the app auto-loads:

```text
data/pump-history.csv
```

There is also an example file at:

```text
data/pump-history.example.csv
```

## Vercel

Optional environment variable:

- `COINGECKO_DEMO_API_KEY`

Without it, the app still tries the public CoinGecko endpoint first.
