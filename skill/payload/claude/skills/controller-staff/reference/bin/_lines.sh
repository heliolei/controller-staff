# _lines.sh — 员工线工位的容器目录叫什么(B222,2026-11-21)。由 bin 脚本 source,不单独执行;bash 3.2(macOS 自带)能跑。
# 容器名的正本只在这里(python 那份是 branch-line 的 lines_name(),规矩逐字相同):
#   <根>/_beacons/roles.tsv 里有 `# lines-dir: <名>` ⇒ 容器 = <根>/<名>;
#   没有这行(v4.70 及以前开的区)⇒ CS_LINES_OLD(lines),行为与 v4.70 逐项相同;
#   新区(promote、lines-layout --enable)写 `# lines-dir: $CS_LINES_NEW`;老区整区换名用 lines-layout --rename-container。
#   名字只收 [A-Za-z0-9_][A-Za-z0-9._-]*、不收 _beacons;不合 ⇒ 当没写(lines)并在 stderr 说一句。
#   下划线 = 平台管,不等于可清:清理工具(ws-sweep、beacon-size)只认 _beacons 这个名字,不按前缀。
# 开关行 `# layout: lines` 与本行无关:开没开 lines 布局仍只看开关行。
CS_LINES_OLD=lines
CS_LINES_NEW=_lines
# 只供冒烟:CS_LINES_SMOKE_NEW=lines ⇒ 新区也不写 lines-dir(= v4.70 行为),拿旧冒烟(B214 / B218 / B220)对拍老区形态用;别的值不认
[[ ${CS_LINES_SMOKE_NEW:-} == "$CS_LINES_OLD" ]] && CS_LINES_NEW=$CS_LINES_OLD
cs_lines_name() {  # <roles.tsv 路径> → 容器目录名(表不在 / 读不了 / 没写 ⇒ lines)
  local v=
  [[ -f $1 ]] && v=$(sed -n 's/^#[[:space:]]*lines-dir:[[:space:]]*\([^[:space:]]*\)[[:space:]]*$/\1/p' "$1" 2>/dev/null | head -1)
  if [[ -z $v ]]; then echo "$CS_LINES_OLD"
  elif [[ $v =~ ^[A-Za-z0-9_][A-Za-z0-9._-]*$ && $v != _beacons ]]; then echo "$v"
  else echo "_lines.sh: $1 的「# lines-dir: $v」不合(只收 [A-Za-z0-9_][A-Za-z0-9._-]*,不收 _beacons)⇒ 按 $CS_LINES_OLD" >&2; echo "$CS_LINES_OLD"; fi; }
cs_lines_dir() {  # <根> → <根>/<容器名>
  echo "$1/$(cs_lines_name "$1/_beacons/roles.tsv")"; }
cs_lines_probe() {  # <某一版的 sessions-here> → 0 = 它认 `# lines-dir:`(v4.71 起)。判法 = 对一张临时表现跑 --new-dir,不看版本号。
  # 用处:新区 / 换名要写这行之前,先问该区钉的那一版认不认 —— 不认还写,该区的工具会静默去 lines/ 找工位。
  local td got
  td=$(mktemp -d "${TMPDIR:-/tmp}/lines-probe.XXXXXX") || return 1
  mkdir "$td/_beacons" && printf '# layout: lines\n# lines-dir: %s\n' "$CS_LINES_NEW" > "$td/_beacons/roles.tsv"
  got=$("$1" --root "$td" --new-dir probe 2>/dev/null)
  rm -f "$td/_beacons/roles.tsv"; rmdir "$td/_beacons" "$td" 2>/dev/null
  [[ $got == "$td/$CS_LINES_NEW/probe" ]]; }
# B219-②(2026-11-21):新线角色名的规矩只在这里 —— promote --role 与 lines-layout --add 共用,两边同样许、同样拒。
#   小写字母开头,只许 a-z 0-9 -,≤24 字(角色名 = 目录名 = 地址,要中性稳定);保留字 controller archive bin story lines。
#   **以 line 开头的许**:真区的角色本来就叫 line1 … line5(appsim-dev 等);「不以 line 开头」是会话名(工单 name:)的规矩,由 dispatch 管,不管角色名。
cs_role_ok() {  # <角色名> → 0 合规;否则 stdout 打一句为什么、返回 1
  ( LC_ALL=C; [[ $1 =~ ^[a-z][a-z0-9-]{0,23}$ ]] ) || { echo "角色名「$1」不合规:小写字母开头,只许 a-z 0-9 -,≤24 字(角色名 = 目录名,要中性稳定,不用当前题目命名)"; return 1; }
  case $1 in controller|archive|bin|story|lines) echo "角色名「$1」是保留字"; return 1 ;; esac
  return 0; }
