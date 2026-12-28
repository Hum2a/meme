"""Zero-dependency Python SDK client for the Humza Meme API."""

from __future__ import annotations

from dataclasses import dataclass, field
import json
from typing import Any, Callable, Optional
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_BASE_URL = "https://meme.humza.website"


class MemeApiError(Exception):
    """Raised when the Humza Meme API returns a non-2xx HTTP response."""

    def __init__(self, status: int, body: Any, message: Optional[str] = None) -> None:
        self.status = status
        self.body = body
        super().__init__(message if message is not None else self._format_message(status, body))

    @staticmethod
    def _format_message(status: int, body: Any) -> str:
        if isinstance(body, dict):
            if isinstance(body.get("error"), str):
                return f"Meme API error ({status}): {body['error']}"
            if isinstance(body.get("message"), str):
                return f"Meme API error ({status}): {body['message']}"
        if isinstance(body, str) and body.strip():
            return f"Meme API error ({status}): {body.strip()}"
        return f"Meme API error ({status})"


def _parse_body(raw: bytes) -> Any:
    if not raw:
        return None
    text = raw.decode("utf-8", errors="replace")
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return text


def _get_status(response: Any) -> int:
    status = getattr(response, "status", None)
    if isinstance(status, int):
        return status
    getcode = getattr(response, "getcode", None)
    if callable(getcode):
        code = getcode()
        if isinstance(code, int):
            return code
    return 200


@dataclass
class MemeClient:
    """Zero-dependency client using Python stdlib ``urllib.request``."""

    base_url: str = DEFAULT_BASE_URL
    api_key: Optional[str] = None
    urlopen: Optional[Callable[..., Any]] = None
    _next_rpc_id: int = field(default=1, init=False, repr=False)

    def __post_init__(self) -> None:
        self.base_url = self.base_url.rstrip("/")
        if self.urlopen is None:
            self.urlopen = urllib.request.urlopen

    def _request(
        self,
        method: str,
        path: str,
        body: Optional[dict[str, Any]] = None,
    ) -> Any:
        headers: dict[str, str] = {"Accept": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"

        data: Optional[bytes] = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode("utf-8")

        req = urllib.request.Request(
            f"{self.base_url}{path}",
            data=data,
            headers=headers,
            method=method,
        )

        opener = self.urlopen or urllib.request.urlopen
        try:
            response = opener(req)
        except urllib.error.HTTPError as exc:
            raw = exc.read()
            raise MemeApiError(exc.code, _parse_body(raw)) from exc

        try:
            status = _get_status(response)
            raw = response.read()
        finally:
            close = getattr(response, "close", None)
            if callable(close):
                close()

        parsed = _parse_body(raw)
        if not (200 <= status < 300):
            raise MemeApiError(status, parsed)
        return parsed

    def health(self) -> dict[str, Any]:
        """Check API health status."""
        return self._request("GET", "/api/v1/health")

    def list_templates(
        self,
        category: Optional[str] = None,
        q: Optional[str] = None,
    ) -> dict[str, Any]:
        """List meme templates, optionally filtered by category or search query."""
        params: dict[str, str] = {}
        if category is not None:
            params["category"] = category
        if q is not None:
            params["q"] = q
        qs = urllib.parse.urlencode(params)
        return self._request("GET", f"/api/v1/templates?{qs}" if qs else "/api/v1/templates")

    def get_meme(self, slug: str) -> dict[str, Any]:
        """Fetch a single meme by slug."""
        encoded = urllib.parse.quote(slug, safe="")
        return self._request("GET", f"/api/v1/memes/{encoded}")

    def list_memes(self, limit: int = 20) -> dict[str, Any]:
        """List recent memes."""
        qs = urllib.parse.urlencode({"limit": str(limit)})
        return self._request("GET", f"/api/v1/memes?{qs}")

    def create_meme(self, doc: dict[str, Any]) -> dict[str, Any]:
        """Create a meme from a meme document dictionary."""
        return self._request("POST", "/api/v1/memes", body=doc)

    def check_caption(
        self,
        caption: str,
        account: str = "@unsolicited.lore.drops",
    ) -> dict[str, Any]:
        """Check a caption against account rules."""
        return self._request(
            "POST",
            "/api/v1/captions/check",
            body={"caption": caption, "account": account},
        )

    def estimate_ai_cost(self, kind: str, count: int = 1) -> dict[str, Any]:
        """Estimate the cost of an AI generation request."""
        return self._request(
            "POST",
            "/api/v1/ai/estimate",
            body={"kind": kind, "count": count},
        )

    def list_mcp_tools(self) -> dict[str, Any]:
        """List available MCP tools."""
        return self._request("GET", "/api/v1/mcp/tools")

    def mcp_call(
        self,
        method: str,
        params: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        """Invoke an MCP JSON-RPC 2.0 method."""
        payload: dict[str, Any] = {
            "jsonrpc": "2.0",
            "id": self._next_rpc_id,
            "method": method,
        }
        self._next_rpc_id += 1
        if params is not None:
            payload["params"] = params
        return self._request("POST", "/api/v1/mcp", body=payload)
