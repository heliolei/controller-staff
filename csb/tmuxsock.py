"""The main tmux server's socket, named with -S on every tmux call the board makes (#53).
Never found through $TMUX: that is whatever pane `board up` was typed in, and a guard may unset it or point
TMUX_TMPDIR elsewhere for Claude's Bash calls. CS_TMUX_SOCKET overrides; the default is the socket a bare `tmux`
picks when $TMUX is unset (same rule as the controller-staff bin)."""
import os, re
SOCKET = os.environ.get("CS_TMUX_SOCKET") or f"{os.environ.get('TMUX_TMPDIR') or '/tmp'}/tmux-{os.getuid()}/default"
TMUX = ["tmux", "-S", SOCKET]

# A string that is not ours (a folder, a typed message) as one tmux argument. tmux reads two things in it (B345):
#   any argument that ends in ';' ends the command there, and what follows is run as the next one;
#   -c of new-session / new-window / respawn-pane (and -s of new-session) is a format: `#(command)` in it runs.
def tmux_arg(s):
    """s as an argument tmux takes literally: the ';' at its end escaped. Text that may start with '-' also needs a "--" before it."""
    return s[:-1] + "\\;" if s.endswith(";") else s
def tmux_dir(d):
    """a folder for -c: every '#' written twice, except in front of '[', where tmux keeps them all as they stand"""
    return tmux_arg(re.sub(r"#+(\[?)", lambda m: m[0] if m[1] else m[0] * 2, d))
