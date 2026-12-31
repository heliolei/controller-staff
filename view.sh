#!/bin/bash
# Usage: view.sh <session>:<window>[.<pane id>]
# Opens one tmux window for ttyd (interactive when ttyd runs with -W). With a pane id (%N), the window is the one
# that pane is in now, whatever index the target was built with (#28).
# A throwaway grouped session is created per viewer so the original session's current window is untouched;
# it is destroyed when the viewer disconnects.
# The main server by its socket, never through $TMUX (#53); same rule as tmuxsock.py.
S="${CS_TMUX_SOCKET:-${TMUX_TMPDIR:-/tmp}/tmux-$(id -u)/default}"
t="$1"; s="${t%%:*}"; w="${t#*:}"; p=""; v="view-$$"
# #168: an ended session is refused here. tmux 3.5 does not fail `new-session -t <missing>`: it starts a new group with a
# fresh shell (in ttyd's directory, the repo), which the tab then showed as an empty prompt; and an unanchored name may
# join another session it is a prefix of (fix1 -> fix1-standby). So: the session (or a group of that name, kept by a -NN
# alias) must be there first, and once created the viewer must have joined it; a pane id that is gone is refused too,
# instead of falling back to whatever window has that index now. The board drops an ended session's tab (/api/health).
gone(){ printf '\r\n  This session is not there any more (%s): it ended, or was renamed.\r\n  The board updates this tab within a few seconds.\r\n' "$1"; sleep 3; exit 1; }
tmux -S "$S" has-session -t "=$s" 2>/dev/null || tmux -S "$S" list-sessions -F '#{session_group}' 2>/dev/null | grep -qxF -- "$s" || gone "tmux session $s"
case "$w" in *.*) p="${w#*.}"; w="${w%%.*}"; i="$(tmux -S "$S" display -p -t "$p" '#I' 2>/dev/null)" && [ -n "$i" ] || gone "pane $p"; w="$i";; esac
want="$(tmux -S "$S" display -p -t "=$s:" '#{session_group}' 2>/dev/null)"
tmux -S "$S" new-session -d -t "$s" -s "$v" || gone "tmux session $s"
IFS='|' read -r g n < <(tmux -S "$S" display -p -t "=$v:" '#{session_group}|#{session_group_size}' 2>/dev/null)
if [ "${n:-0}" -lt 2 ] || { [ "$g" != "$s" ] && [ "$g" != "$want" ]; }; then
  TMUX_GUARD_ALLOW=1 tmux -S "$S" kill-session -t "=$v" 2>/dev/null; gone "tmux session $s"; fi
tmux -S "$S" select-window -t "$v:$w" 2>/dev/null
# The pane is not selected here: the active pane belongs to the window, shared by every grouped session, so a
# hidden tab reconnecting would take it from the shown one. The page selects it (/api/focus) when a tab is shown
# or its terminal gets focus.
# The board page already shows the tabs: hide the tmux status line in this viewer session only (session-level option)
tmux -S "$S" set-option -t "$v" status off
trap 'TMUX_GUARD_ALLOW=1 tmux -S "$S" kill-session -t "=$v" 2>/dev/null' EXIT HUP TERM INT   # exact name; let through tmux-guard (#94)
# Window size (#29): a tmux window has one size, shared by every client showing it, so the client with the most recent
# activity sets it (window-size latest). Make that hold for every window this viewer can show, without clipping the other side
# for good: no fixed size (a `manual` window never fits the browser), only clients that are actually showing the window count
# (aggressive-resize; otherwise a Konsole parked on another window of the group still sizes this one), and focusing a terminal
# counts as activity (focus-events), so clicking into Konsole or into the browser hands the size to that side.
tmux -S "$S" set -s focus-events on
for i in $(tmux -S "$S" list-windows -t "$v" -F '#{window_id}'); do tmux -S "$S" set -w -t "$i" window-size latest \; set -w -t "$i" aggressive-resize on; done
# Nudge the terminal size once after attaching: the SIGWINCH makes this client the "latest" one,
# so with window-size=latest the shared window is laid out for the browser. Skipped when the window already has this
# viewer's size: the nudge shows as the picture jumping up one row and back, and the session redraws twice (#42).
( sleep 0.8; read r c < <(stty size </dev/tty 2>/dev/null); [ -n "$r" ] || exit
  [ "$(tmux -S "$S" display -p -t "$v:" '#{window_width} #{window_height}' 2>/dev/null)" = "$c $r" ] && exit
  stty rows $((r-1)) </dev/tty; sleep 0.2; stty rows "$r" </dev/tty ) >/dev/null 2>&1 &
tmux -S "$S" attach-session -t "$v"
