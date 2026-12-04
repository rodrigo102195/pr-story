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
    sync_parser = commands.add_parser("sync", help="synchronize local notes with the remote store")
    sync_parser.add_argument(
        "--dry-run",
        action="store_true",
        help="show what would change without uploading or downloading anything",
    )
    args = parser.parse_args(argv)

    config = load_config()
    if args.command == "sync":
        operations = sync(LocalNotes(config.notes_dir), NoteStore(config.remote_url), dry_run=args.dry_run)
        for operation in operations:
            print(f"{operation.direction.value:>8}  {operation.name}  ({operation.reason})")
        verb = "would change" if args.dry_run else "changed"
        print(f"{len(operations)} notes {verb}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
