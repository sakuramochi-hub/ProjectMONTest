#!/usr/bin/env python3
"""ActionEditor R8.6 server: UTF-8 response headers, fixed port, cache disabled."""
from __future__ import annotations
import argparse
import functools
import threading
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent

class NoCacheHandler(SimpleHTTPRequestHandler):
    def guess_type(self, path: str) -> str:
        content_type = super().guess_type(path)
        textual_types = {
            "application/json",
            "application/javascript",
            "image/svg+xml",
        }
        if content_type.startswith("text/") or content_type in textual_types:
            if "charset=" not in content_type.lower():
                return f"{content_type}; charset=utf-8"
        return content_type

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

def main() -> None:
    parser = argparse.ArgumentParser(description="Run ActionEditor R8.6")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    handler = functools.partial(NoCacheHandler, directory=str(ROOT))
    try:
        server = ThreadingHTTPServer((args.host, args.port), handler)
    except OSError as error:
        raise SystemExit(
            f"Port {args.port} is unavailable: {ascii(error)}\n"
            "Stop the previous ActionEditor server with Ctrl+C, then launch this version again.\n"
            "The port is intentionally fixed so browser-saved projects remain available."
        )
    selected_port = args.port
    host = "127.0.0.1" if args.host in ("0.0.0.0", "") else args.host
    url = f"http://{host}:{selected_port}/?build=ActionEditor-R8.6"
    print("=" * 62, flush=True)
    print("ActionEditor R8.6 - UTF-8 edition", flush=True)
    print(f"Project folder: {ascii(ROOT)}", flush=True)
    print(f"Editor URL: {url}", flush=True)
    print("Use the browser tab opened by this window (R8.6).", flush=True)
    print("Keep this window open while using the editor.", flush=True)
    print("Press Ctrl+C only when you want to exit.", flush=True)
    print("=" * 62, flush=True)
    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url, new=2)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nActionEditor server stopped.", flush=True)
    finally:
        server.server_close()

if __name__ == "__main__":
    main()
