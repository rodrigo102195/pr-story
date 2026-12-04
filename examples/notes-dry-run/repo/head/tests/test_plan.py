from notesync.sync.plan import Direction, Operation, build_plan


def test_copies_missing_notes_both_ways():
    plan = build_plan({"a.md": 1.0}, {"b.md": 1.0})
    assert plan == [
        Operation("a.md", Direction.UPLOAD, "missing remotely"),
        Operation("b.md", Direction.DOWNLOAD, "missing locally"),
    ]


def test_newer_side_wins():
    plan = build_plan({"a.md": 5.0, "b.md": 1.0}, {"a.md": 3.0, "b.md": 2.0})
    assert [(op.name, op.direction) for op in plan] == [
        ("a.md", Direction.UPLOAD),
        ("b.md", Direction.DOWNLOAD),
    ]


def test_equal_times_are_left_alone():
    assert build_plan({"a.md": 2.0}, {"a.md": 2.0}) == []
