#!/usr/bin/env python3
"""Record the example bodies of examples/ from a real engine.

Usage: python3 scripts/record_examples.py --glot path/to/glot

Starts `glot engine --stdio`, sends one request per method on a small made-up dataset and writes
`<family>-<method>.params.json`, `.result.json` and `.error.json`. The numbers are synthetic and
are not a performance claim. The other examples are written by hand and left alone.
"""
import argparse
import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

EXAMPLES = Path(__file__).resolve().parent.parent / "examples"

PROGRAM = """glot 1.0

strategy "SMA cross" (overlay = true)

input fast = 3
input slow = 8

let f = ta.sma(close, fast)
let s = ta.sma(close, slow)

if f crosses_over s and position.size == 0 {
    trade.buy(size = risk_pct(1%), sl = dist.price(2), id = "L")
}
if f crosses_under s and position.side == buy {
    trade.close("L")
}
plot(f, "fast")

test "percent of a price" {
    expect(math.abs(200 * 0.02 - 4) < 0.001)
}
test "an expectation that fails" {
    expect_eq(1 + 1, 3)
}
"""
BROKEN = 'glot 1.0\n\nindicator "Broken"\n\nlet = 1\n'
ENDLESS = 'glot 1.0\n\nstrategy "Endless"\n\nvar i = 0\nwhile true {\n    i += 1\n}\n'
PINE = """//@version=6
indicator("EMA cross", overlay = true)
fastLen = input.int(9, "Fast length")
slowLen = input.int(21, "Slow length")
fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)
delta = request.footprint(100, 70)
plot(fast, "Fast", color = color.blue)
plot(slow, "Slow", color = color.orange)
"""
START, HOUR, BARS = 1_704_067_200_000, 3_600_000, 160
RECORDED_AT = 1_798_000_000_000  # `generatedBy.at`, fixed so that a new recording has no noise
ERRORS = {"backtest-run-compile": -33006, "backtest-run-limit": -33007}


def bars_csv() -> str:
    """Synthetic hourly bars: two sine waves and a small drift."""
    rows = ["time,open,high,low,close,volume"]
    price = 100.0
    for i in range(BARS):
        close = 100 + 5 * math.sin(i / 2.5) + 3 * math.sin(i / 23) + i * 0.02
        high, low = max(price, close) + 0.4, min(price, close) - 0.4
        cells = ",".join(f"{v:.2f}" for v in (price, high, low, close))
        rows.append(f"{START + i * HOUR},{cells},{100 + i % 7}")
        price = close
    return "\n".join(rows) + "\n"


class Engine:
    """One `glot engine --stdio` process with Content-Length framing (spec §2)."""

    def __init__(self, glot: str):
        self.next_id = 1
        self.process = subprocess.Popen(
            [glot, "engine", "--stdio"], stdin=subprocess.PIPE, stdout=subprocess.PIPE
        )

    def send(self, message: dict) -> None:
        body = json.dumps({"jsonrpc": "2.0", **message}).encode()
        self.process.stdin.write(b"Content-Length: %d\r\n\r\n" % len(body) + body)
        self.process.stdin.flush()

    def request(self, method: str, params: dict) -> dict:
        self.send({"id": self.next_id, "method": method, "params": params})
        self.next_id += 1
        length = 0
        while line := self.process.stdout.readline().strip():
            name, _, value = line.partition(b":")
            if name.lower() == b"content-length":
                length = int(value)
        return json.loads(self.process.stdout.read(length))


def write(name: str, body: object) -> None:
    text = json.dumps(body, indent=2, ensure_ascii=False)
    (EXAMPLES / name).write_text(text + "\n", encoding="utf-8")


def requests() -> list[tuple[str, str, dict]]:
    """(example name, method, params) in the order they are sent."""
    symbol = "TG:CR:DEMOUSD"
    run = {
        "entry": "src/main.glot",
        "data": {
            "dataset": "demo-h1",
            "symbol": symbol,
            "timeframe": "H1",
            "from": START,
            "to": START + (BARS - 1) * HOUR,
        },
        "inputs": {"slow": 8},
        "split": {"inSamplePct": 70, "outOfSamplePct": 30, "gapBars": 0, "mode": "tail"},
        "seed": 1,
    }
    ranges = {"fast": {"from": 2, "to": 4, "step": 1}}
    pnl = [round(12 * math.sin(i * 1.7) + 1, 2) for i in range(40)]
    lsp = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"capabilities": {}}}
    dap = {"seq": 1, "type": "request", "command": "initialize", "arguments": {"adapterID": "glot"}}
    files = [
        {"path": "src/main.glot", "content": PROGRAM},
        {"path": "src/broken.glot", "content": BROKEN},
        {"path": "src/endless.glot", "content": ENDLESS},
        {"path": "data/demo-h1.csv", "content": bars_csv()},
        {"path": "src/old.glot", "deleted": True},
    ]
    costs = {"commissionPct": "0.05", "spread": "0.02", "slippage": "0.01"}
    profile = {**costs, "capital": "10000", "currency": "USD", "point": "0.01", "qtyStep": "0.01"}
    dataset = {"file": "data/demo-h1.csv", "dataset": "demo-h1", "symbol": symbol}
    return [
        ("workspace-open", "workspace/open", {"root": "mem://demo"}),
        ("workspace-files-changed", "workspace/files.changed", {"changes": files}),
        ("compile-check", "compile/check", {"files": ["src/main.glot", "src/broken.glot"]}),
        ("compile-explain", "compile/explain", {"file": "src/main.glot", "lang": "en"}),
        ("data-import", "data/import", {**dataset, "timeframe": "H1", "profile": profile}),
        ("backtest-run", "backtest/run", run),
        ("backtest-run-compile", "backtest/run", {**run, "entry": "src/broken.glot"}),
        ("backtest-run-limit", "backtest/run", {**run, "entry": "src/endless.glot", "inputs": {}}),
        ("backtest-optimize", "backtest/optimize", {**run, "ranges": ranges, "metric": "netProfit"}),
        (
            "backtest-walk-forward",
            "backtest/walkForward",
            {**run, "windows": 2, "trainBars": 80, "stepBars": 40, "ranges": ranges},
        ),
        ("backtest-monte-carlo", "backtest/monteCarlo", {"pnl": pnl, "capital": "10000", "runs": 500}),
        ("backtest-repaint-check", "backtest/repaintCheck", {**run, "bars": 20}),
        ("profile-run", "profile/run", run),
        ("test-list", "test/list", {"entry": "src/main.glot"}),
        ("test-run", "test/run", {"entry": "src/main.glot"}),
        (
            "package-pack",
            "package/pack",
            {"entry": "src/main.glot", "name": "demo/sma-cross", "version": "1.0.0", "license": "MIT"},
        ),
        ("lsp-message", "lsp/message", {"message": lsp}),
        ("debug-dap", "debug/dap", {"message": dap}),
    ]


def record_engine(glot: str) -> None:
    engine = Engine(glot)
    hello = {
        "protocolVersions": ["1.0"],
        "client": {"name": "record-examples", "version": "1.0.0"},
        "binding": "stdio",
    }
    write("engine-initialize.result.json", engine.request("engine/initialize", hello)["result"])
    engine.send({"method": "engine/initialized", "params": {}})
    for name, method, params in requests():
        reply = engine.request(method, params)
        write(f"{name}.params.json", params)
        if "error" in reply:
            if ERRORS.get(name) != reply["error"]["code"]:
                sys.exit(f"{name}: {reply['error']}")
            write(f"{name}.error.json", reply["error"])
        elif (result := reply["result"]) is not None:
            if "report" in result:
                result["report"]["generatedBy"]["at"] = RECORDED_AT
            write(f"{name}.result.json", result)
    engine.request("engine/shutdown", {})
    engine.send({"method": "engine/exit"})
    engine.process.wait(5)


def record_convert(glot: str) -> None:
    """`convert/pine` is answered by the conversion service; the CLI writes the same report."""
    with tempfile.TemporaryDirectory() as tmp:
        source, report = Path(tmp, "a.pine"), Path(tmp, "a.json")
        source.write_text(PINE, encoding="utf-8")
        command = [glot, "convert", "pine", source, "--out", Path(tmp, "a.glot"), "--report", report]
        subprocess.run(command, check=True, stdout=subprocess.DEVNULL)
        write("convert-pine.params.json", {"source": PINE, "sizeMode": "close_to_original"})
        write("convert-pine.result.json", json.loads(report.read_text(encoding="utf-8")))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--glot", required=True, help="path to the `glot` tool")
    glot = parser.parse_args().glot
    record_engine(glot)
    record_convert(glot)


if __name__ == "__main__":
    main()
