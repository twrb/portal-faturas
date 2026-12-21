import argparse
import json
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path


def prepare_openapi(
    server_url: str = "http://127.0.0.1:8081",
    cors_origin: str = "http://127.0.0.1:8080",
) -> None:
    text = Path("infra/openapi.yaml").read_text(encoding="utf-8")
    replacements = {
        "${project_name}": "portal-faturas",
        "${environment}": "dast",
        "${cognito_user_pool_arn}": "arn:aws:cognito-idp:us-east-1:000000000000:userpool/us-east-1_DastTest",
        "${apigw_sqs_role_arn}": "arn:aws:iam::000000000000:role/dast-role",
        "${sqs_uri}": "arn:aws:apigateway:us-east-1:sqs:path/000000000000/dast-queue",
        "${lambda_invoke_arn}": "arn:aws:apigateway:us-east-1:lambda:path/2015-03-31/functions/arn:aws:lambda:us-east-1:000000000000:function:dast/invocations",
        "${cors_allowed_origin}": cors_origin,
    }
    for key, val in replacements.items():
        text = text.replace(key, val)
    text = text.replace(
        "paths:\n",
        f"servers:\n  - url: {server_url}\npaths:\n",
        1,
    )
    Path("reports").mkdir(parents=True, exist_ok=True)
    Path("reports/openapi-dast.yaml").write_text(text, encoding="utf-8")


class MockHandler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path.split("?")[0] != "/api/faturas":
            self.send_response(404)
            self.end_headers()
            return
        length = int(self.headers.get("Content-Length", 0))
        _ = self.rfile.read(length)
        self.send_response(202)
        self.send_header("Content-Type", "application/json")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(json.dumps({"message": "Enfileirada"}).encode())

    def do_GET(self):
        if self.path.split("?")[0] != "/api/faturas":
            self.send_response(404)
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(json.dumps({"cliente_id": "dast", "count": 0, "faturas": []}).encode())

    def do_OPTIONS(self):
        if self.path.split("?")[0] != "/api/faturas":
            self.send_response(404)
            self.end_headers()
            return
        self.send_response(200)
        self.end_headers()

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Helper para DAST da API OpenAPI.")
    parser.add_argument("action", choices=["prepare", "serve"])
    parser.add_argument("--server-url", default="http://127.0.0.1:8081")
    parser.add_argument("--cors-origin", default="http://127.0.0.1:8080")
    args = parser.parse_args()

    if args.action == "serve":
        HTTPServer(("127.0.0.1", 8081), MockHandler).serve_forever()
    else:
        prepare_openapi(server_url=args.server_url, cors_origin=args.cors_origin)
