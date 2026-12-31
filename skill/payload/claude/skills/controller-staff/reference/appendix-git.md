# 附录 · git / worktree / MR 区专属纪律(只有代码仓实例才读)

> 通用协议在 `PROTOCOL.md`;本文是 git 形态下的具体化。正本是范例实例仓根的 `README-worktrees.md`(现址 `~/workspace/acme/code/appsim-dev/README-worktrees.md`,§一–§四、§四之二/三/四;旧址 `~/workspace/wt/` 已随 10-25 布局 v5 搬走)与该区分区 memory;这里只列**规矩本身 + 指针**,不抄经过。

## 工作区形态
- **一条线 = 一棵 worktree = 一条常驻分支;每个交付物一条短命分支**(`<前缀><slug>`),用完即删。**前缀、以及分支名与工单 `name:` 是否一致,按区填**:写进本区 `_beacons/PROTOCOL.md` 差异表,建区拷 PROTOCOL 时当场填〔用户裁 12-07:「name = 分支名」不推广到范例区之外〕。差异表没写 ⇒ 总控在工单里写明分支名,线照抄、不自起名(12-07 对比赛:单上 `stats-harmean`,线建了 `feat-harmean`)。常驻分支上一个 commit 都不落——它必须始终是 main 的纯指针。⛔ 别把常驻分支改名去开 MR(合完线就没了)。→ README §一
- **收尾用 `git merge --ff-only origin/main`,不用 `reset --hard`**(dirty 时前者当场失败、后者静默吞改动且 reflog 不记模式)。**一次收尾只动自己那棵树**,别写成扫所有 worktree 的循环。→ README §一/§二
- git **不保护「未跟踪但被忽略」的文件**:checkout 会用被跟踪版本无声覆盖磁盘上被忽略的同名文件。→ README §二
- 主目录只读 main,不在那里开发;`git checkout main` 会被拒(已在主目录检出)。

## 交付物流程
- **开工第一命令 `git branch --show-current`**,空输出(上个 MR 合并自动删源分支后停在裸 HEAD)就先建分支再写任何文件。→ memory `start-deliverable-on-a-branch`
- **先推空分支拿到 MR 号,再建按号命名的记录文件**;按预期号命名 ⇒ 并行时撞号(09-07 五份)。→ memory `board-debt-no-assigned-claimant`
- **开 MR 之前 rebase 一次**——CI 测的是分支头不是合并结果,两条分支各自绿、合到一起红没人会告诉你。rebase 节奏:一单一次、尽量晚、一次跨到最新。→ README §三、§四之二⑥
- **两段推送的 MR 挂 `Draft:`(标题前缀,API 参数不生效,建完回读)**,第二推落地才转 ready;ready 前过闸 `merge-base --is-ancestor origin/main HEAD`。→ README §三之二
- **写集不相交才并行**;两单都会改数值输出 ⇒ golden 互相静默覆盖,比文本冲突危险得多;后合的必须 rebase 后**在新 base 上重采基线**再 `--check`(旧 manifest 比没有更糟)。→ README §四之二
- 清树:「祖先关系 ≠ 内容已合入」——patch-id 相同 + 新增行逐行在 main 里,两条都过才删;远端 `gone` 的分支可能是某笔债的唯一载体,删前搜 `outstanding_debt`。→ memory `branch-cleanup-and-relayed-facts`

## 不走 MR 的区:本地合并配方(总控做)

没有 MR / CI 的区,线交付的是一条分支,由总控合进 main。主目录只读 main —— ⛔ 不在主目录 `switch` / `merge`,在临时 worktree 里合,再把 main 快进过去。读 diff 是配方的一步,不是门禁。命令在沙箱仓逐条实跑过(12-07)。
```bash
REPO=<主目录>; BR=<分支>
git -C "$REPO" status --porcelain                 # 必须空;不空 ⇒ 停,报用户
git -C "$REPO" diff --stat main..."$BR"           # 先看规模;大的先读 --stat 再挑文件读
git -C "$REPO" diff main..."$BR"                  # 读完再合;越出工单写集 / 看不懂 ⇒ 不合,回线问
WT=$(mktemp -d)/merge
git -C "$REPO" worktree add --detach "$WT" main   # main 已在主目录检出,临时树只能 --detach
git -C "$WT" merge --no-ff --no-commit "$BR"
#   (本区的测试命令在 "$WT" 里跑)
printf '%s\n' "Merge $BR: <一句>" "" "<正文>" > "$WT.msg"
git -C "$WT" commit -F "$WT.msg"                  # 信息自己写,不留「# Conflicts:」之类模板行
git -C "$REPO" merge --ff-only "$(git -C "$WT" rev-parse HEAD)"
git -C "$REPO" worktree remove "$WT"; rm -f "$WT.msg"
```
失败怎么退(都不碰主目录,临时树删掉即复原):
- **merge 冲突**(退出 1)⇒ `git -C "$WT" merge --abort` → `worktree remove` → 回线让它 rebase 到最新 main 再交;总控不替线解冲突。
- **测试不过** ⇒ 同上 `merge --abort` → `worktree remove` → 回线。
- **快进失败**(`Not possible to fast-forward`:合的这段时间 main 动了)⇒ `worktree remove` → 从读 diff 那步重来。
- 合完当轮删分支(下一节);分支还挂在线的工位上 ⇒ 等线收尾切回常驻分支后再删。

## 分支盘点与清理(只读盘点;删要守规矩)

```bash
git -C "$REPO" worktree list                      # 哪些分支挂着工位(常驻分支 + 正在做的)
git -C "$REPO" branch --merged main               # 已合并 —— ⚠️ 常驻分支是 main 的纯指针,也会列在这里
git -C "$REPO" branch --no-merged main            # 未合并;行首 + = 正被某棵 worktree 检出
git -C "$REPO" for-each-ref --sort=committerdate --format='%(committerdate:short) %(refname:short)' refs/heads/
git -C "$REPO" cherry main <分支>                 # 全是 - ⇒ 内容已在 main(squash / rebase 合的看这个)
```
- **已合并、不是常驻分支、不挂工位** ⇒ `git branch -d <分支>`(`-d` 遇未合并会拒,挂工位的也拒,安全)。
- **未合并不删**。真要删 ⇒ 先 `git tag archive/<分支> <分支>` 再 `git branch -D <分支>`,标签留底可找回;并按上面「清树」一条核过没有挂着债。
- 盘点按需跑(/save 时、或线报分支堆积时);等真实实例报堆积再做脚本。

## 控制器侧
- **控制器不在员工的树上提交**——共享一个 HEAD、没有锁,员工的 `--amend` 会静默改到控制器的提交。→ memory `no-repo-commits-while-subagent-works`
- **`Closes #N` 不写就不会关**,线常忘;控制器每轮现查「已落地但还开着的」并手工关。看板正文只在一处,issue 是索引,绝不双写。→ memory `board-mirrored-to-gitlab-issues`
- 冲突热点文件(看板、CLAUDE.md、成对改的双栈)代码 MR 不碰,合并后单独小 MR 补;看板补账串行、由下一辆车带,不点名。→ README §四
- **门在后台跑的时候那棵树是只读的**(三犯后升级为开工清单);进程清理只杀自己记录的 pid;门死于 SIGTERM 先收集别归因。→ README §四之三/四之四

## GitLab 仓专用工具
- **`bin/issue-titles`**:检查 issue 标题是否以自己的 `#序号` 开头(用户规矩:先建单拿号,再把标题改成「#N · …」;子单「#N · #母单·a · …」)。退出 1 = 有漏号。放进总控 `controller.md` 的 `save_extras`,收尾时自查一次。非 GitLab 实例不复制。
