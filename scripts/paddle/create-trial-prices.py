#!/usr/bin/env python3
"""Create the free-trial copies of Formy's Paddle plan prices.

Formy offers a first-time buyer a free trial at checkout. Paddle attaches a
trial to a *price*, so every plan price (Lite, Basic and Pro, monthly and
yearly) needs a twin: same product, same amount, same billing cycle, plus a
`trial_period` of N days with a card required and nothing charged during it.

What it does
  1. Reads the six live plan prices from Paddle (their ids come from
     infra/terraform/service_common.tf for --env live, or from --base).
  2. Checks each one is an active, recurring price with no trial of its own.
  3. Looks for a trial twin it made before (it tags them in custom_data), so
     running it twice never creates duplicates.
  4. Creates the missing twins, only with --apply.
  5. Prints the six ids as lines to paste back.

It never changes or archives an existing price, and nothing it creates is
used by Formy until those ids are configured.

Usage
  export PADDLE_API_KEY=pdl_live_apikey_...        # see --help-key
  python3 scripts/paddle/create-trial-prices.py --env live            # dry run
  python3 scripts/paddle/create-trial-prices.py --env live --apply    # create

  Sandbox: --env sandbox with a sandbox key, and the six sandbox price ids as
  --base lite-monthly=pri_... --base lite-yearly=pri_... (and so on).

Standard library only; Python 3.8+.
"""

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request

API = {
    "live": os.environ.get("PADDLE_API_BASE_LIVE", "https://api.paddle.com"),
    "sandbox": os.environ.get("PADDLE_API_BASE_SANDBOX", "https://sandbox-api.paddle.com"),
}
FAMILIES = ("lite", "basic", "pro")
INTERVALS = ("monthly", "yearly")
TAG = "formy_trial_of"
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TERRAFORM_ENV = os.path.join(REPO_ROOT, "infra", "terraform", "service_common.tf")

KEY_HELP = """\
The script needs one Paddle API key that can read products and read and write
prices. To make one:

  1. Sign in to Paddle (vendors.paddle.com for live, sandbox-vendors.paddle.com
     for the sandbox).
  2. Developer tools -> Authentication -> API keys -> New API key.
  3. Name it, e.g. "Formy trial prices", and give it a short expiry (a day).
  4. Permissions: Products "Read" and Prices "Write" (write includes read).
     Nothing else.
  5. Save, copy the key (it starts with pdl_live_apikey_ or pdl_sdbx_apikey_),
     and in the same terminal run:
         export PADDLE_API_KEY='<the key>'
  6. Once the script has printed the ids, revoke the key on the same screen.

Use a new key rather than Formy's own: Formy's key lives in AWS and is not
meant to be copied onto a laptop.
"""


def fail(message):
    print(f"\nError: {message}", file=sys.stderr)
    sys.exit(1)


class Paddle:
    def __init__(self, env, key):
        self.base = API[env].rstrip("/")
        self.key = key

    def request(self, method, path, body=None):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(
            self.base + path,
            data=data,
            method=method,
            headers={
                "Authorization": f"Bearer {self.key}",
                "Content-Type": "application/json",
                "Accept": "application/json",
                "Paddle-Version": "1",
                "User-Agent": "formy-create-trial-prices/1",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as res:
                return json.loads(res.read().decode() or "{}")
        except urllib.error.HTTPError as err:
            detail = err.read().decode(errors="replace")
            try:
                parsed = json.loads(detail).get("error", {})
                detail = f"{parsed.get('code', '')}: {parsed.get('detail', detail)}"
            except (ValueError, AttributeError):
                pass
            if err.code in (401, 403):
                fail(
                    f"Paddle refused the key ({err.code} {detail}).\n"
                    "Check that it is Active, is for this environment (live or sandbox), and has\n"
                    "Products: Read and Prices: Write. Run with --help-key for the steps."
                )
            fail(f"{method} {path} failed ({err.code} {detail})")
        except urllib.error.URLError as err:
            fail(f"could not reach Paddle ({err.reason})")

    def price(self, price_id):
        return self.request("GET", f"/prices/{price_id}")["data"]

    def prices_of(self, product_id):
        found, after = [], None
        while True:
            query = f"/prices?product_id={product_id}&status=active&per_page=200"
            if after:
                query += f"&after={after}"
            page = self.request("GET", query)
            batch = page.get("data", [])
            found.extend(batch)
            if not batch or not page.get("meta", {}).get("pagination", {}).get("has_more"):
                return found
            after = batch[-1]["id"]

    def create(self, body):
        return self.request("POST", "/prices", body)["data"]


def base_ids_from_terraform():
    try:
        with open(TERRAFORM_ENV, encoding="utf-8") as handle:
            text = handle.read()
    except OSError:
        fail(f"cannot read {TERRAFORM_ENV}; pass the six ids with --base")
    ids = {}
    for family in FAMILIES:
        for interval in INTERVALS:
            name = f"PADDLE_PROD_{family.upper()}_PRICE_{interval.upper()}"
            match = re.search(r'name\s*=\s*"' + name + r'"\s*,\s*value\s*=\s*"(pri_[a-z0-9]+)"', text)
            if not match:
                fail(f"{name} is not in {TERRAFORM_ENV}; pass it with --base")
            ids[(family, interval)] = match.group(1)
    return ids


def base_ids_from_args(values):
    ids = {}
    for value in values:
        match = re.fullmatch(r"(lite|basic|pro)-(monthly|yearly)=(pri_[a-z0-9]+)", value.strip())
        if not match:
            fail(f"--base {value!r} should look like lite-monthly=pri_...")
        ids[(match.group(1), match.group(2))] = match.group(3)
    missing = [f"{f}-{i}" for f in FAMILIES for i in INTERVALS if (f, i) not in ids]
    if missing:
        fail("missing --base for: " + ", ".join(missing))
    return ids


def check_base(price, family, interval):
    cycle = price.get("billing_cycle") or {}
    expected = {"monthly": "month", "yearly": "year"}[interval]
    problems = []
    if price.get("status") != "active":
        problems.append(f"is {price.get('status')}, not active")
    if cycle.get("interval") != expected or int(cycle.get("frequency") or 0) != 1:
        problems.append(f"renews every {cycle.get('frequency')} {cycle.get('interval')}, expected 1 {expected}")
    if price.get("trial_period"):
        problems.append("already has a trial period, so it is not the plain plan price")
    if problems:
        fail(f"{family} {interval} ({price.get('id')}) " + "; ".join(problems))


def twin_body(base, family, interval, days):
    body = {
        "product_id": base["product_id"],
        "description": f"{base.get('description') or family.title() + ' ' + interval} ({days}-day free trial)",
        "billing_cycle": base["billing_cycle"],
        "trial_period": {"interval": "day", "frequency": days},
        "unit_price": base["unit_price"],
        "tax_mode": base.get("tax_mode") or "account_setting",
        "custom_data": {
            TAG: base["id"],
            "formy_family": family,
            "formy_interval": interval,
            "formy_trial_days": str(days),
        },
    }
    # The name is what checkout shows beside the product; keep the plan's own.
    if base.get("name"):
        body["name"] = base["name"]
    if base.get("unit_price_overrides"):
        body["unit_price_overrides"] = base["unit_price_overrides"]
    if base.get("quantity"):
        body["quantity"] = base["quantity"]
    return body


def existing_twin(prices, base_id, days):
    for price in prices:
        data = price.get("custom_data") or {}
        trial = price.get("trial_period") or {}
        if (data.get(TAG) == base_id and trial.get("interval") == "day"
                and int(trial.get("frequency") or 0) == days):
            return price
    return None


def money(price):
    unit = price.get("unit_price") or {}
    try:
        return f"{int(unit.get('amount', 0)) / 100:,.2f} {unit.get('currency_code', '')}"
    except (TypeError, ValueError):
        return "?"


def main():
    parser = argparse.ArgumentParser(description="Create free-trial copies of Formy's Paddle plan prices.")
    parser.add_argument("--env", choices=sorted(API), default="sandbox", help="Paddle environment (default: sandbox)")
    parser.add_argument("--apply", action="store_true", help="create the missing prices (default: dry run)")
    parser.add_argument("--days", type=int, default=14, help="trial length in days (default: 14)")
    parser.add_argument("--base", action="append", default=[], metavar="FAMILY-INTERVAL=PRICE_ID",
                        help="a plan price to copy; needed six times for --env sandbox")
    parser.add_argument("--help-key", action="store_true", help="how to create the API key this needs")
    args = parser.parse_args()

    if args.help_key:
        print(KEY_HELP)
        return
    if not 1 <= args.days <= 90:
        fail("--days must be between 1 and 90")
    key = os.environ.get("PADDLE_API_KEY", "").strip()
    if not key:
        fail("set PADDLE_API_KEY first (run with --help-key for how to create one)")
    if args.env == "live" and "_sdbx_" in key:
        fail("that is a sandbox key; --env live needs a live key")
    if args.env == "sandbox" and "_live_" in key:
        fail("that is a live key; use --env live, or a sandbox key for the sandbox")

    if args.base:
        ids = base_ids_from_args(args.base)
    elif args.env == "live":
        ids = base_ids_from_terraform()
    else:
        fail("--env sandbox needs the six sandbox plan prices, as --base lite-monthly=pri_... and so on")

    paddle = Paddle(args.env, key)
    prefix = "PADDLE_PROD" if args.env == "live" else "PADDLE_TEST"
    print(f"Paddle {args.env}: {args.days}-day free trial, card required, nothing charged during it.\n", flush=True)

    results, by_product = {}, {}
    for family in FAMILIES:
        for interval in INTERVALS:
            base = paddle.price(ids[(family, interval)])
            check_base(base, family, interval)
            if base["product_id"] not in by_product:
                by_product[base["product_id"]] = paddle.prices_of(base["product_id"])
            twin = existing_twin(by_product[base["product_id"]], base["id"], args.days)
            label = f"{family:<5} {interval:<7}"
            if twin:
                print(f"  {label}  {money(base):>14}  already has {twin['id']}")
                results[(family, interval)] = twin["id"]
            elif args.apply:
                created = paddle.create(twin_body(base, family, interval, args.days))
                print(f"  {label}  {money(base):>14}  created {created['id']}")
                results[(family, interval)] = created["id"]
            else:
                print(f"  {label}  {money(base):>14}  would copy {base['id']}")

    if len(results) < len(FAMILIES) * len(INTERVALS):
        print("\nDry run: nothing was created. Run it again with --apply to create them.")
        return

    print("\nDone. Paste these six lines back to Copilot:\n")
    for family in FAMILIES:
        for interval in INTERVALS:
            print(f"{prefix}_{family.upper()}_PRICE_{interval.upper()}_TRIAL={results[(family, interval)]}")
    print("\nThen revoke the API key in Paddle; it is not needed again.")


if __name__ == "__main__":
    main()
