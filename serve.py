#!/usr/bin/env python3
"""ActionEditor R7 server: unique port range, cache disabled."""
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
    parser = argparse.ArgumentParser(description="Run ActionEditor R7")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    handler = functools.partial(NoCacheHandler, directory=str(ROOT))
    try:
        server = ThreadingHTTPServer((args.host, args.port), handler)
    except OSError as error:
        raise SystemExit(
            f"ポート {args.port} を使用できません: {error}\n"
            "前のActionEditorが起動中なら、その黒い画面で Ctrl+C を押して終了してから、もう一度起動してください。\n"
            "別ポートで起動するとブラウザー保存データが分離され、編集内容が見えなくなります。"
        )
    selected_port = args.port
    host = "127.0.0.1" if args.host in ("0.0.0.0", "") else args.host
    url = f"http://{host}:{selected_port}/?build=ActionEditor-R7"
    print("=" * 62, flush=True)
    print("ActionEditor R7 - ステージ管理・連続プレイ", flush=True)
    print(f"起動フォルダー: {ROOT}", flush=True)
    print(f"今回開くURL: {url}", flush=True)
    print("Use the browser tab opened by this window (R7).", flush=True)
    print("この黒い画面はエディタ使用中は閉じないでください。", flush=True)
    print("終了するときだけ Ctrl+C を押してください。", flush=True)
    print("=" * 62, flush=True)
    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url, new=2)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nActionEditor R7 を終了しました。", flush=True)
    finally:
        server.server_close()

if __name__ == "__main__":
    main()
