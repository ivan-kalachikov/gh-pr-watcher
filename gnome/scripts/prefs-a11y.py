#!/usr/bin/env python3
"""Drives the preferences window through AT-SPI for devkit screenshots (never on its own: only
inside devkit.sh's private bus). Widgets are found by role and accessible name.

  prefs-a11y.py wait  <role> <name> [seconds] [selected]   wait until it exists (and is
                                                showing; with `selected`, also selected)
  prefs-a11y.py where <role> <name>             "x y w h" of it, relative to the window
  prefs-a11y.py checked <role> <name>           prints true or false
  prefs-a11y.py tab <name> <window width>       "x y w h" of a page tab of the view switcher
  prefs-a11y.py dump                            the window's tree (role 'name')

<name> matches the whole accessible name, or its start when it ends with '*'; '|' separates
alternatives.
"""
import sys
import time

import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi, GLib  # noqa: E402

APP = "org.gnome.Shell.Extensions"


def app():
    desktop = Atspi.get_desktop(0)
    for i in range(desktop.get_child_count()):
        child = desktop.get_child_at_index(i)
        if child is not None and child.get_name() == APP:
            return child
    return None


def matches(name, pattern):
    return any(name.startswith(one[:-1]) if one.endswith("*") else name == one for one in pattern.split("|"))


def find(role, pattern, selected=False):
    root = app()
    if root is None:
        return None
    stack = [root]
    while stack:
        node = stack.pop()
        try:
            if node.get_role_name() == role and matches(node.get_name() or "", pattern):
                states = node.get_state_set()
                if states.contains(Atspi.StateType.SHOWING) and (not selected or states.contains(Atspi.StateType.SELECTED)):
                    return node
            stack.extend(node.get_child_at_index(i) for i in reversed(range(node.get_child_count())))
        except GLib.Error:
            continue
    return None


def need(role, pattern):
    node = find(role, pattern)
    if node is None:
        sys.exit(f"prefs-a11y: no {role} '{pattern}'")
    return node


def dump(node, depth=0):
    states = node.get_state_set()
    flags = "".join(flag for flag, state in (("S", Atspi.StateType.SHOWING), ("V", Atspi.StateType.VISIBLE), ("F", Atspi.StateType.FOCUSED)) if states.contains(state))
    print("  " * depth + f"{node.get_role_name()} '{node.get_name()}' {flags}")
    for i in range(node.get_child_count()):
        dump(node.get_child_at_index(i), depth + 1)


def main(argv):
    command = argv[0]
    if command == "dump":
        root = app()
        if root is not None:
            dump(root)
        return
    if command == "tab":
        argv = ["tab", "page tab", argv[1], argv[2]]
    role, pattern = argv[1], argv[2]
    if command == "wait":
        deadline = time.monotonic() + float(argv[3] if len(argv) > 3 else 20)
        while time.monotonic() < deadline:
            if find(role, pattern, selected=len(argv) > 4 and argv[4] == "selected") is not None:
                return
            time.sleep(0.2)
        desktop = Atspi.get_desktop(0)
        apps = [desktop.get_child_at_index(i).get_name() for i in range(desktop.get_child_count())]
        sys.exit(f"prefs-a11y: timed out waiting for {role} '{pattern}' (applications: {apps})")
    node = need(role, pattern)
    if command == "where":
        # GTK 4 offers no actions or focus over AT-SPI, but it reports where a widget is; the
        # script clicks there with a virtual pointer in the shell.
        rect = node.get_extents(Atspi.CoordType.WINDOW)
        print(rect.x, rect.y, rect.width, rect.height)
    elif command == "tab":
        # GTK reports the view switcher's tabs offset by its parent's position once too often;
        # the switcher is centred in the header bar, so place it from the window's width.
        rect = node.get_extents(Atspi.CoordType.WINDOW)
        strip = node.get_parent().get_extents(Atspi.CoordType.WINDOW)
        x = rect.x - strip.x + (int(argv[3]) - strip.width) // 2
        print(x, rect.y + 6, rect.width, rect.height)
    elif command == "checked":
        print("true" if node.get_state_set().contains(Atspi.StateType.CHECKED) else "false")
    else:
        sys.exit(f"prefs-a11y: unknown command {command}")


if __name__ == "__main__":
    main(sys.argv[1:])
