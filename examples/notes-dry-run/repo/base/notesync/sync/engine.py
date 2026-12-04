"""Synchronizes a local notes directory with the remote store."""
from __future__ import annotations

from notesync.local import LocalNotes
from notesync.store import NoteStore


def sync(local: LocalNotes, remote: NoteStore) -> int:
    """Copies newer notes in both directions. Returns the number of notes changed."""
    changed = 0
    local_index = local.index()
    remote_index = remote.index()

    for name, local_mtime in local_index.items():
        remote_mtime = remote_index.get(name)
        if remote_mtime is None or local_mtime > remote_mtime:
            remote.upload(name, local.read(name))
            changed += 1

    for name, remote_mtime in remote_index.items():
        local_mtime = local_index.get(name)
        if local_mtime is None or remote_mtime > local_mtime:
            local.write(name, remote.download(name))
            changed += 1

    return changed
