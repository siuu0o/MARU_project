"""Loopback-only S3 transport double; not an AWS permission/signature test.

B's boto3 client and file validators run unchanged. Objects live only in memory.
Never use this unsigned endpoint outside the disposable integration suite.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread, Lock
from urllib.parse import urlsplit, unquote
import os


def start_store():
    objects = {}
    mutex = Lock()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass  # Presigned query strings must not be logged.

        def cors(self):
            self.send_header('Access-Control-Allow-Origin', f"http://127.0.0.1:{int(os.getenv('MARU_TEST_FRONTEND_PORT', '4180'))}")
            self.send_header('Access-Control-Allow-Methods', 'PUT,GET,HEAD,OPTIONS')
            self.send_header('Access-Control-Allow-Headers', 'content-type')

        def do_OPTIONS(self):
            self.send_response(204)
            self.cors()
            self.end_headers()

        def do_PUT(self):
            data = self.rfile.read(int(self.headers['Content-Length']))
            with mutex:
                objects[unquote(urlsplit(self.path).path)] = (data, self.headers.get('Content-Type', 'application/octet-stream'))
            self.send_response(200)
            self.cors()
            self.send_header('Content-Length', '0')
            self.send_header('ETag', '"local-test-only"')
            self.end_headers()

        def read_object(self, head=False):
            with mutex:
                obj = objects.get(unquote(urlsplit(self.path).path))
            if obj is None:
                self.send_error(404)
                return
            data, mime = obj
            requested_range = self.headers.get('Range')
            if requested_range:
                start, end = requested_range.removeprefix('bytes=').split('-')
                start, end = int(start), min(int(end), len(data) - 1)
                self.send_response(206)
                self.send_header('Content-Range', f'bytes {start}-{end}/{len(data)}')
                data = data[start:end + 1]
            else:
                self.send_response(200)
            self.cors()
            self.send_header('Content-Type', mime)
            self.send_header('Content-Length', str(len(data)))
            self.send_header('ETag', '"local-test-only"')
            self.end_headers()
            if not head:
                self.wfile.write(data)

        def do_GET(self):
            self.read_object()

        def do_HEAD(self):
            self.read_object(head=True)

    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    Thread(target=server.serve_forever, daemon=True).start()
    return server
