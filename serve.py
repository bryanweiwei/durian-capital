#!/usr/bin/env python3
"""
Durian Capital launcher.

Why not just `python -m http.server`?
On Windows, http.server derives MIME types from the registry, where `.js`
is frequently registered as `text/plain`. Browsers enforce strict MIME
checking for ES modules and will refuse to run a module served as text/plain
(blank page + a console error). This subclass pins the correct types so the
app loads identically on every machine.

Usage:
    python serve.py            # serves on http://localhost:8000
    python serve.py 5500       # custom port
"""
import http.server
import socketserver
import sys
import webbrowser

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".css": "text/css",
        ".html": "text/html",
        ".json": "application/json",
        ".svg": "image/svg+xml",
    }

    def end_headers(self):
        # never cache during local dev so edits show up on refresh
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass  # keep the console quiet


def main():
    url = f"http://localhost:{PORT}/"
    with socketserver.TCPServer(("", PORT), Handler) as httpd:
        print("\n  DURIAN CAPITAL")
        print(f"  running at  {url}")
        print("  press Ctrl+C to stop\n")
        try:
            webbrowser.open(url)
        except Exception:
            pass
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n  stopped.\n")


if __name__ == "__main__":
    main()
