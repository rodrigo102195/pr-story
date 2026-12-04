"""Synchronizes a local notes directory with the remote store."""
from __future__ import annotations

from notesync.local import LocalNotes
from notesync.store import NoteStore
from notesync.sync.plan import Direction, Operation, build_plan


def sync(local: LocalNotes, remote: NoteStore, dry_run: bool = False) -> list[Operation]:
    """Brings both sides up to date and returns the operations performed.

    With dry_run=True nothing is uploaded or downloaded; the planned operations are returned.
    """
    plan = build_plan(local.index(), remote.index())
    if dry_run:
        return plan
    for operation in plan:
        execute(operation, local, remote)
    return plan


def execute(operation: Operation, local: LocalNotes, remote: NoteStore) -> None:
    if operation.direction is Direction.UPLOAD:
        remote.upload(operation.name, local.read(operation.name))
    else:
        local.write(operation.name, remote.download(operation.name))
