"""Decides what a sync would change, without touching either side."""
from __future__ import annotations

from dataclasses import dataclass
from enum import Enum


class Direction(Enum):
    UPLOAD = "upload"
    DOWNLOAD = "download"


@dataclass(frozen=True)
class Operation:
    name: str
    direction: Direction
    reason: str


def build_plan(local_index: dict[str, float], remote_index: dict[str, float]) -> list[Operation]:
    """Returns the operations that bring both sides up to date, sorted by note name.

    A note is copied from the side where it is newer. Notes with equal modification
    times are left alone, so planning again from the same indexes yields nothing new.
    """
    plan: list[Operation] = []
    for name in sorted(set(local_index) | set(remote_index)):
        local_mtime = local_index.get(name)
        remote_mtime = remote_index.get(name)
        if remote_mtime is None:
            plan.append(Operation(name, Direction.UPLOAD, "missing remotely"))
        elif local_mtime is None:
            plan.append(Operation(name, Direction.DOWNLOAD, "missing locally"))
        elif local_mtime > remote_mtime:
            plan.append(Operation(name, Direction.UPLOAD, "newer locally"))
        elif remote_mtime > local_mtime:
            plan.append(Operation(name, Direction.DOWNLOAD, "newer remotely"))
    return plan
