# _platform.sh — 平台小层(B173 第 1 期 a,2026-11-14)。由 bin 脚本 source,不单独执行;bash 3.2(macOS 自带)能跑。
# 规矩:
#   · Linux 分支 = 各脚本原来的写法,一字不变(改它 = 改 7 个在用实例的行为,要走回归);
#   · Darwin 分支 = 探针证实过的替代写法(the maintainers' macOS probe notes §2 §3 §4);
#   · 只收已接入脚本实际用到的函数(现接入:sessions-here、boot-report;第 1 期 b 加 dispatch、line-hold;第 1 期 d 加 line-clear、line-close),不预先写全;
#   · 函数不吞 stderr、不改退出码,要不要 2>/dev/null 由调用处决定(和原写法同)。
# 接入方式(实例 bin 是逐文件 symlink ⇒ 先解链再找本文件):见 sessions-here 开头;boot-report 用 $SKILL_BIN。
PLAT=$(uname -s)

case $PLAT in
Darwin)
  plat_stat_size()    { stat -f %z "$@"; }                                   # <文件…> → 字节数
  plat_stat_mtime()   { stat -f %m "$@"; }                                   # <文件…> → mtime(epoch 秒)
  plat_date_epoch()   { local t=${1%%.*}; t=${t%Z}; date -j -u -f '%Y-%m-%dT%H:%M:%S' "$t" +%s; }   # <ISO UTC 时刻,transcript 的 …T…(.mmm)Z> → epoch
  plat_tac()          { tail -r "$@"; }
  plat_loadavg1()     { sysctl -n vm.loadavg | awk '{print $2}'; }           # "{ 1.23 1.10 1.05 }" → 1 分钟负载
  plat_ncpu()         { sysctl -n hw.ncpu; }
  plat_socks_default() { echo /tmp/cc-socks; }                               # 只是兜底;正路是读注册表 messagingSocketPath
  plat_proc_exists()  { ps -p "$1" >/dev/null 2>&1; }                        # 不用 kill -0:别的用户的祖先进程会 EPERM
  plat_proc_cmdline() { ps -o args= -p "$1"; }                               # argv 拼成一行
  plat_proc_argv0()   { ps -o args= -p "$1" | tr ' \n' '\0\0'; }             # argv,NUL 分隔(macOS 拿不到原始分界,按空格切;只用来找 flag)
  plat_proc_ppid()    { ps -o ppid= -p "$1" | tr -d ' '; }
  # ---- 第 1 期 b(boot-report 余项 · dispatch · line-hold)----
  plat_timeout()      { local s=$1; shift; perl -e 'alarm shift; exec @ARGV or exit 127' "$s" "$@"; }   # <秒> <命令…>;到点 SIGALRM(rc 142,不是 GNU 的 124),调用处只看有没有输出
  plat_date()         { python3 -c '
import sys, re, datetime as D
s = sys.argv[1].strip(); add = 0
m = re.search(r"\s+(\d+) minutes?$", s)
if m: add = int(m.group(1)); s = s[:m.start()]
s = re.sub(r"Z$", "+00:00", s); s = re.sub(r"([+-]\d\d)(\d\d)$", r"\1:\2", s)
try: t = D.datetime.fromisoformat(s)
except ValueError: sys.exit(1)
if t.tzinfo: t = t.astimezone()
t += D.timedelta(minutes=add)
f = sys.argv[2].lstrip("+")
print(int(t.timestamp()) if f == "%s" else t.strftime(f))' "$1" "$2"; }       # <时刻串[ N minute]> <+格式>;无时区 = 本地时间(同 date -d);只认 ISO 样式
  plat_lower()        { printf '%s\n' "$1" | tr '[:upper:]' '[:lower:]'; }
  plat_proc_env_ok()  { ps -p "$1" >/dev/null 2>&1; }
  plat_proc_environ() { ps eww -o command= -p "$1" | tr ' ' '\n'; }          # 一行一个 KEY=VALUE(前面混着 argv;值里有空格的会被切开,只用来找 TMUX / TMUX_PANE / CLAUDE_CODE_CHILD_SESSION)
  plat_proc_comm()    { ps -o comm= -p "$1" | sed 's#.*/##'; }               # macOS 的 comm 是可执行文件全路径 ⇒ 取末段
  plat_proc_cwd()     { lsof -a -p "$1" -d cwd -Fn | sed -n 's/^n//p'; }
  plat_proc_tty()     { local t; t=$(ps -o tty= -p "$1" | tr -d ' '); [[ -n $t && $t != '??' ]] && echo "/dev/$t"; }
  plat_stty_a()       { stty -f "$1" -a; }
  plat_children()     { pgrep -P "$1"; }
  plat_ps_tree()      { ps -A -o pid=,ppid=,comm= | awk '{c=$3; for(i=4;i<=NF;i++) c=c" "$i; sub(/.*\//,"",c); sub(/ .*/,"",c); print $1, $2, c}'; }   # 全机 pid ppid comm(comm 取末段)
  plat_top3()         { ps -A -r -o pid=,pcpu=,comm= | head -3 | awk '{c=$3; sub(/.*\//,"",c); print $1, $2, c}'; }   # CPU 前三:pid %cpu comm(ps 的 %cpu 是近期衰减均值,不是 0.5 s 瞬时值)
  plat_find_recent()  { find . \( -path ./_beacons -o -name .git -o -name __pycache__ \) -prune -o -type f -mtime "-$1" -exec stat -f '%Sm  %N' -t '%Y-%m-%d %H:%M' {} +; }   # <天数>;在当前目录下
  # ---- 第 1 期 d(line-clear · line-close)----
  plat_tmux_bin()     { local t; for t in /opt/homebrew/bin/tmux /usr/local/bin/tmux; do [[ -x $t ]] && { echo "$t"; return 0; }; done; type -P tmux; }   # 真 tmux(ssh 进来的 PATH 里没有 homebrew)
  plat_is_claude()    { [[ $(ps -o comm= -p "$1" 2>/dev/null | sed 's#.*/##') == claude ]]; }   # <pid> 活着且是 claude
  plat_in_subtree()   { local p=$2 n=0; while [[ $p =~ ^[0-9]+$ ]] && (( p > 1 && n++ < 64 )); do [[ $p == "$1" ]] && return 0; p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' '); done; return 1; }   # <根 pid> <pid>:pid 在根的进程子树里?(macOS 没有 pstree ⇒ 沿父链上溯)
  ;;
*)
  plat_stat_size()    { stat -c %s "$@"; }
  plat_stat_mtime()   { stat -c %Y "$@"; }
  plat_date_epoch()   { date -d "$1" +%s; }
  plat_tac()          { tac "$@"; }
  plat_loadavg1()     { cut -d' ' -f1 /proc/loadavg; }
  plat_ncpu()         { nproc; }
  plat_socks_default() { echo "/run/user/$(id -u)/cc-socks"; }
  plat_proc_exists()  { [[ -r /proc/$1/stat ]]; }
  plat_proc_cmdline() { tr '\0' ' ' < "/proc/$1/cmdline"; }
  plat_proc_argv0()   { cat "/proc/$1/cmdline"; }
  plat_proc_ppid()    { sed 's/^.*) //' "/proc/$1/stat" | awk '{print $2}'; }
  # ---- 第 1 期 b ----
  plat_timeout()      { timeout "$@"; }
  plat_date()         { date -d "$1" "$2"; }
  plat_lower()        { printf '%s\n' "${1,,}"; }
  plat_proc_env_ok()  { [[ -r /proc/$1/environ ]]; }
  plat_proc_environ() { tr '\0' '\n' < "/proc/$1/environ"; }
  plat_proc_comm()    { cat "/proc/$1/comm"; }
  plat_proc_cwd()     { readlink "/proc/$1/cwd"; }
  plat_proc_tty()     { readlink "/proc/$1/fd/0"; }
  plat_stty_a()       { stty -F "$1" -a; }
  plat_children()     { ps -o pid= --ppid "$1"; }
  plat_ps_tree()      { ps -e -o pid=,ppid=,comm=; }
  plat_top3()         { top -bn2 -d0.5 -o %CPU -w 200 | awk '/^top -/{f++} f==2 && $1 ~ /^[0-9]+$/ {print $1, $9, $12; if (++k == 3) exit}'; }
  plat_find_recent()  { find . \( -path ./_beacons -o -name .git -o -name __pycache__ \) -prune -o -type f -mtime "-$1" -printf '%TY-%Tm-%Td %TH:%TM  %p\n'; }
  # ---- 第 1 期 d ----
  plat_tmux_bin()     { echo /usr/bin/tmux; }
  plat_is_claude()    { [[ -d /proc/$1 && $(cat /proc/$1/comm 2>/dev/null) == claude ]]; }
  plat_in_subtree()   { pstree -p "$1" 2>/dev/null | grep -q "($2)"; }
  ;;
esac

# plat_proc_same <pid> <注册表 procStart> <注册表 pidDomain> —— 防 pid 复用:该 pid 现在的进程起点 == 注册表记的那个?
# 按注册表的 pidDomain 分(不按本机):linux(及旧版无此字段)= /proc/<pid>/stat 第 22 列 jiffies;
# darwin = 字符串「Sat Nov 14 15:09:37 2026」,注册表写的是 UTC、ps 给本地时间 ⇒ TZ=UTC 再比,两边压掉多余空格(日期个位数时 ps 补两个空格)。
plat_proc_same() {
  case $3 in
    darwin*) [[ $(awk '{$1=$1; print}' <<<"$2") == "$(TZ=UTC ps -o lstart= -p "$1" 2>/dev/null | awk '{$1=$1; print}')" ]] ;;
    *)       [[ $2 == "$(sed 's/^.*) //' "/proc/$1/stat" | awk '{print $20}')" ]] ;;
  esac
}
# v4.121(B345):目录 / 名字交给 tmux 前的转义。tmux 把 new-session / new-window / respawn-pane 的 -c、-s、-n 与 rename-session 的新名当格式串
# 展开(`#(命令)` 会真的执行),又把任何参数末尾的 `;` 当命令分隔符。cs_tmux_fmt <串> → # 翻倍(紧挨 [ 的一串 # tmux 原样保留,不翻)、末尾 ; 转义;
# cs_tmux_arg <串> → 只转义末尾 ;(send-keys -l 这类不展开的参数)。同一规则也在看板 csb/tmuxsock.py、start-controller、cs-restore,改一处就改全部。
cs_tmux_arg() { case $1 in *\;) printf '%s\\;' "${1%;}" ;; *) printf '%s' "$1" ;; esac; }
cs_tmux_fmt() {
  local d=$1 o='' r
  while [[ $d == *'#'* ]]; do
    o+=${d%%'#'*}; d="#${d#*'#'}"; r=${d%%[!#]*}; d=${d:${#r}}
    [[ $d == '['* ]] && o+=$r || o+=$r$r
  done
  cs_tmux_arg "$o$d"
}
# B270(2026-12-09):会话的对话记录路径。Claude Code 的分区名 = cwd 里每个非 [A-Za-z0-9] 字符(撇号、空格、点、中文逐字;实测
# `O'Brien-lab/04_笔记` → `O-Brien-lab-04---`)都换成 `-`;此前各处只换 `/` `_`,带撇号 / 中文 / 空格 / 点的区读不到记录。
# 字母表写全不写 A-Z(bash 3.2 的区间随 locale 走);C locale 下多字节字符会按字节换、推错 ⇒ 推出的文件不在时用 sid 在各分区里找兜底
# (也兜住 Claude Code 对超长路径截断加哈希的情形)。cs_transcript_of <cwd> <sid> [<projects 目录>] → 打印路径(找不到也打印推算值,调用处自己 -f)。
cs_transcript_of() {
  local pj=${3:-$HOME/.claude/projects} f g
  f="$pj/${1//[^ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789]/-}/$2.jsonl"
  if [[ -n $2 && ! -f $f ]]; then for g in "$pj"/*/"$2.jsonl"; do [[ -f $g ]] && { f=$g; break; }; done; fi
  printf '%s\n' "$f"
}
