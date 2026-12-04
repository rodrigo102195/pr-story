"""Command line entry point."""
from __future__ import annotations

import argparse
import sys

from notesync.config import load_config
from notesync.local import LocalNotes
from notesync.store import NoteStore
from notesync.sync.engine import sync


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="notesync")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("sync", help="synchronize local notes with the remote store")
    args = parser.parse_args(argv)

    config = load_config()
    if args.command == "sync":
        changed = sync(LocalNotes(config.notes_dir), NoteStore(config.remote_url))
        print(f"{changed} notes synchronized")
    return 0


if __name__ == "__main__":
    sys.exit(main())
