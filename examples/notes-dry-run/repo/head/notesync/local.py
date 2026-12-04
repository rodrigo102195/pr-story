"""Notes stored as Markdown files in a local directory."""
from __future__ import annotations

from pathlib import Path


class LocalNotes:
    def __init__(self, directory: str) -> None:
        self.directory = Path(directory)

    def index(self) -> dict[str, float]:
        return {path.name: path.stat().st_mtime for path in self.directory.glob("*.md")}

    def read(self, name: str) -> str:
        return (self.directory / name).read_text(encoding="utf-8")

    def write(self, name: str, content: str) -> None:
        (self.directory / name).write_text(content, encoding="utf-8")
