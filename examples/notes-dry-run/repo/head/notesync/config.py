"""Reads ~/.notesync.toml."""
from __future__ import annotations

import tomllib
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Config:
    notes_dir: str
    remote_url: str


def load_config(path: Path = Path.home() / ".notesync.toml") -> Config:
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    return Config(notes_dir=data["notes_dir"], remote_url=data["remote_url"])
