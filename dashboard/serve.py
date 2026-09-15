#!/usr/bin/env python3
"""Serves the dashboard + results directory over HTTP (needed because
browsers block fetch() over file:// for local JSON/CSV).

    python3 dashboard/serve.py
    open http://localhost:8765/dashboard/
"""
import http.server
import os
import socketserver

PORT = 8765
ROOT = os.path.join(os.path.dirname(__file__), "..")

os.chdir(ROOT)
handler = http.server.SimpleHTTPRequestHandler
with socketserver.TCPServer(("", PORT), handler) as httpd:
    print(f"Serving {ROOT} at http://localhost:{PORT}/dashboard/")
    httpd.serve_forever()
