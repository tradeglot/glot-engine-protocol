# One command an agent runs before reporting done. Other base: just BASE=origin/dev check
set shell := ["bash", "-euo", "pipefail", "-c"]

BASE := env_var_or_default("BASE", "origin/main")

check: fmt lint typecheck test-changed hygiene

fmt:
    @pnpm -s prettier --check --log-level warn .

lint:
    @pnpm -s eslint --quiet .

typecheck:
    @pnpm -s -r typecheck 2>&1 | grep -E "error" || true

# Changed packages under packages/ (by folder name).
test-changed:
    @changed=$(git diff --name-only {{BASE}}...HEAD; git diff --name-only); \
    pkgs=$(echo "$changed" | sed -n 's#^packages/\([^/]*\)/.*#\1#p' | sort -u); \
    for p in $pkgs; do echo "test $p"; pnpm -s --filter "@tradeglot/$p" test 2>&1 | tail -n 30; done; \
    if [ -z "$pkgs" ]; then echo "no package changed"; fi

hygiene:
    @python3 scripts/check_repo_hygiene.py
    @if [ -f scripts/check_public.py ]; then python3 scripts/check_public.py | tail -n 20; fi

test-all:
    @pnpm -s -r test
