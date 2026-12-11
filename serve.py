#!/usr/bin/env python3
"""ActionEditor R6 server: unique port range, cache disabled."""
from __future__ import annotations
import argparse
import functools
import threading
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent

class NoCacheHandler(SimpleHTTPRequestHandler):
    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

def main() -> None:
    parser = argparse.ArgumentParser(description="Run ActionEditor R6")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    handler = functools.partial(NoCacheHandler, directory=str(ROOT))
    server = None
    selected_port = None
    last_error = None
    for candidate_port in range(args.port, args.port + 100):
        try:
            server = ThreadingHTTPServer((args.host, candidate_port), handler)
            selected_port = candidate_port
            break
        except OSError as error:
            last_error = error
    if server is None or selected_port is None:
        raise SystemExit(f"空きポートが見つかりません ({args.port}-{args.port + 99}): {last_error}")
    host = "127.0.0.1" if args.host in ("0.0.0.0", "") else args.host
    url = f"http://{host}:{selected_port}/?build=ActionEditor-R6"
    print("=" * 62, flush=True)
    print("ActionEditor R6 - ステージ管理・連続プレイ", flush=True)
    print(f"起動フォルダー: {ROOT}", flush=True)
    if selected_port != args.port:
        print(f"ポート {args.port} は使用中のため {selected_port} を使用します。", flush=True)
    print(f"今回開くURL: {url}", flush=True)
    print("Use the browser tab opened by this window (R6).", flush=True)
    print("この黒い画面はエディタ使用中は閉じないでください。", flush=True)
    print("終了するときだけ Ctrl+C を押してください。", flush=True)
    print("=" * 62, flush=True)
    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url, new=2)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nActionEditor R6 を終了しました。", flush=True)
    finally:
        server.server_close()

if __name__ == "__main__":
    main()
