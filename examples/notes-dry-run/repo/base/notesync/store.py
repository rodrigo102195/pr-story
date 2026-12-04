"""HTTP client for the remote note store."""
from __future__ import annotations

import json
import urllib.request


class NoteStore:
    def __init__(self, base_url: str, timeout: float = 10.0) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    def index(self) -> dict[str, float]:
        """Returns note names and their modification times, in seconds since the epoch."""
        with urllib.request.urlopen(f"{self.base_url}/notes", timeout=self.timeout) as response:
            return {item["name"]: item["mtime"] for item in json.load(response)}

    def download(self, name: str) -> str:
        with urllib.request.urlopen(f"{self.base_url}/notes/{name}", timeout=self.timeout) as response:
            return response.read().decode("utf-8")

    def upload(self, name: str, content: str) -> None:
        request = urllib.request.Request(
            f"{self.base_url}/notes/{name}", data=content.encode("utf-8"), method="PUT"
        )
        urllib.request.urlopen(request, timeout=self.timeout).close()
