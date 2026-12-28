"""Unit tests for the zero-dependency Humza Meme Python SDK."""

from __future__ import annotations

import io
import json
import unittest
import urllib.error
import urllib.parse
import urllib.request

from humza_meme import DEFAULT_BASE_URL, MemeApiError, MemeClient


class _FakeResponse:
    def __init__(self, status: int, body: object) -> None:
        self.status = status
        raw = body if isinstance(body, (bytes, bytearray)) else json.dumps(body).encode("utf-8")
        self._buf = io.BytesIO(raw)
        self.closed = False

    def read(self) -> bytes:
        return self._buf.read()

    def getcode(self) -> int:
        return self.status

    def close(self) -> None:
        self.closed = True


class _MockOpener:
    def __init__(self, responses: list[object]) -> None:
        self.responses = list(responses)
        self.requests: list[urllib.request.Request] = []

    def __call__(self, req: urllib.request.Request) -> object:
        self.requests.append(req)
        item = self.responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


class MemeClientTests(unittest.TestCase):
    def test_default_base_url_and_health(self) -> None:
        opener = _MockOpener([_FakeResponse(200, {"ok": True, "service": "meme-api"})])
        client = MemeClient(urlopen=opener)

        result = client.health()

        self.assertEqual(client.base_url, DEFAULT_BASE_URL)
        self.assertEqual(result, {"ok": True, "service": "meme-api"})
        self.assertEqual(len(opener.requests), 1)
        req = opener.requests[0]
        self.assertEqual(req.full_url, f"{DEFAULT_BASE_URL}/api/v1/health")
        self.assertEqual(req.get_method(), "GET")
        self.assertIsNone(req.get_header("Authorization"))

    def test_auth_header_attached_and_trailing_slash_stripped(self) -> None:
        opener = _MockOpener([_FakeResponse(200, {"ok": True, "id": "m1", "slug": "test-slug"})])
        client = MemeClient(
            base_url="https://example.test///",
            api_key="mk_secret_123",
            urlopen=opener,
        )

        doc = {"schemaVersion": 1, "templateId": "drake", "width": 1080, "height": 1080, "layers": []}
        result = client.create_meme(doc)

        self.assertEqual(result["slug"], "test-slug")
        req = opener.requests[0]
        self.assertEqual(req.full_url, "https://example.test/api/v1/memes")
        self.assertEqual(req.get_method(), "POST")
        self.assertEqual(req.get_header("Authorization"), "Bearer mk_secret_123")
        self.assertEqual(req.get_header("Content-type"), "application/json")
        self.assertEqual(json.loads(req.data.decode("utf-8")), doc)

    def test_query_params_for_templates_and_memes(self) -> None:
        opener = _MockOpener(
            [
                _FakeResponse(200, {"templates": [], "total": 0}),
                _FakeResponse(200, {"templates": [], "total": 0}),
                _FakeResponse(200, {"memes": [], "total": 0}),
                _FakeResponse(200, {"id": "1", "slug": "my meme/1"}),
            ]
        )
        client = MemeClient(urlopen=opener)

        client.list_templates()
        client.list_templates(category="classic", q="lore drop")
        client.list_memes(limit=5)
        client.get_meme("my meme/1")

        self.assertEqual(opener.requests[0].full_url, f"{DEFAULT_BASE_URL}/api/v1/templates")

        parsed = urllib.parse.urlsplit(opener.requests[1].full_url)
        self.assertEqual(parsed.path, "/api/v1/templates")
        self.assertEqual(
            urllib.parse.parse_qs(parsed.query),
            {"category": ["classic"], "q": ["lore drop"]},
        )

        self.assertEqual(opener.requests[2].full_url, f"{DEFAULT_BASE_URL}/api/v1/memes?limit=5")
        self.assertEqual(
            opener.requests[3].full_url,
            f"{DEFAULT_BASE_URL}/api/v1/memes/my%20meme%2F1",
        )

    def test_check_caption_and_estimate_ai_cost(self) -> None:
        opener = _MockOpener(
            [
                _FakeResponse(200, {"ok": True, "violations": []}),
                _FakeResponse(200, {"kind": "ai-caption", "count": 3, "estimatedTotalUsd": 0.03}),
            ]
        )
        client = MemeClient(urlopen=opener)

        cap = client.check_caption("Quick lore drop")
        cost = client.estimate_ai_cost("ai-caption", count=3)

        self.assertTrue(cap["ok"])
        self.assertEqual(cost["count"], 3)

        cap_req, cost_req = opener.requests
        self.assertEqual(cap_req.full_url, f"{DEFAULT_BASE_URL}/api/v1/captions/check")
        self.assertEqual(
            json.loads(cap_req.data.decode("utf-8")),
            {"caption": "Quick lore drop", "account": "@unsolicited.lore.drops"},
        )
        self.assertEqual(cost_req.full_url, f"{DEFAULT_BASE_URL}/api/v1/ai/estimate")
        self.assertEqual(
            json.loads(cost_req.data.decode("utf-8")),
            {"kind": "ai-caption", "count": 3},
        )

    def test_mcp_tools_and_json_rpc_framing(self) -> None:
        opener = _MockOpener(
            [
                _FakeResponse(200, {"server": "meme-mcp", "protocol": "2024-11-05", "tools": []}),
                _FakeResponse(200, {"jsonrpc": "2.0", "id": 1, "result": {"tools": []}}),
                _FakeResponse(200, {"jsonrpc": "2.0", "id": 2, "result": {"ok": True}}),
            ]
        )
        client = MemeClient(api_key="mk_mcp", urlopen=opener)

        tools = client.list_mcp_tools()
        r1 = client.mcp_call("tools/list")
        r2 = client.mcp_call("tools/call", {"name": "meme_health", "arguments": {}})

        self.assertEqual(tools["server"], "meme-mcp")
        self.assertEqual(r1["id"], 1)
        self.assertEqual(r2["id"], 2)

        self.assertEqual(opener.requests[0].full_url, f"{DEFAULT_BASE_URL}/api/v1/mcp/tools")
        self.assertEqual(opener.requests[0].get_method(), "GET")

        rpc1 = json.loads(opener.requests[1].data.decode("utf-8"))
        self.assertEqual(rpc1, {"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        self.assertEqual(opener.requests[1].get_header("Authorization"), "Bearer mk_mcp")

        rpc2 = json.loads(opener.requests[2].data.decode("utf-8"))
        self.assertEqual(
            rpc2,
            {
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {"name": "meme_health", "arguments": {}},
            },
        )

    def test_raises_meme_api_error_on_402_and_429(self) -> None:
        err_402_body = {"error": "Payment required", "code": "SPEND_CAP_EXCEEDED"}
        err_429_body = {"error": "Rate limit exceeded", "retryAfterSeconds": 60}
        http_402 = urllib.error.HTTPError(
            url=f"{DEFAULT_BASE_URL}/api/v1/ai/estimate",
            code=402,
            msg="Payment Required",
            hdrs={},
            fp=io.BytesIO(json.dumps(err_402_body).encode("utf-8")),
        )
        opener = _MockOpener([http_402, _FakeResponse(429, err_429_body)])
        client = MemeClient(urlopen=opener)

        with self.assertRaises(MemeApiError) as ctx_402:
            client.estimate_ai_cost("ai-image-hd", count=5)
        self.assertEqual(ctx_402.exception.status, 402)
        self.assertEqual(ctx_402.exception.body, err_402_body)
        self.assertIn("402", str(ctx_402.exception))
        self.assertIn("Payment required", str(ctx_402.exception))

        with self.assertRaises(MemeApiError) as ctx_429:
            client.list_memes()
        self.assertEqual(ctx_429.exception.status, 429)
        self.assertEqual(ctx_429.exception.body, err_429_body)
        self.assertIn("429", str(ctx_429.exception))
        self.assertIn("Rate limit exceeded", str(ctx_429.exception))


if __name__ == "__main__":
    unittest.main()
