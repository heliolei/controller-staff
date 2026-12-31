# 骨架与正本级参考

## 示例实例(说明用的三个虚构工作区;真实例由各机器自己的 `releases/instances.tsv` 登记)

| 实例 | 路径 | 形态 | 去这里学什么 |
|---|---|---|---|
| **web-app** | `~/workspace/web-app/` | 总控 + 3 线(fix · tests · docs),git 仓,员工线各用一个 git worktree | git 区纪律(`appendix-git.md`);多 session 派工;工单 → 回报 → 验收一条链 |
| **paper-draft** | `~/workspace/paper-draft/` | 总控 + 3 线(survey · writing · figures),永不 git | 文档类多 session 区的样子;tex–lyx 二重结构;交付物带图注 |
| **data-pipeline** | `~/workspace/data-pipeline/` | 总控 + 3 线(ingest · analysis · report),有长跑作业 | 作业在飞时目录两侧只读;待裁带天数与建议;日报类交付 |

## 实例个性化登记(内容留在实例;通用层只登记「哪个实例有什么、在哪」)

> 规则(用户 2026-09-11):实例可以有自己的格式 / 口径文件(MR 描述格式、回报格式、命名规则……),**正本留在实例的 `_beacons/` 里,通用层不抄内容,只在这张表登记路径**。迁移 / 热补丁**永不整文件覆盖**登记过的文件,也不碰实例信标里指向它们的键。工单的 **回报路由** 若实例登记了格式文件,必须指向它(见 PROTOCOL §5.1)。新实例有了个性化文件 ⇒ 来这里加一行。

| 实例 | 个性化文件 | 是什么 | 登记日 |
|---|---|---|---|
| web-app | `~/workspace/web-app/_beacons/report-format.md` | 回报格式(首词 done / partial / blocked;带 `check:` 结果行);各线工单的 `回报路由` 指向它 | 示例 |
| paper-draft | (暂无) | — | — |

---

## 模板文件(`reference/templates/`,复制后按六问裁剪;`<…>` 是要填的格)

```
templates/
├── CLAUDE.md                          单 / 多 session 共用;末节二选一
└── _beacons/
    ├── README.md                      三容器三寿命一览(可原样放进实例)
    ├── PROTOCOL.md                    ⚠️ 实例里只放这个:指针 + 本区差异表,不抄正本
    ├── controller.md                  总控长命信标(多 session 用 dispatch_queue;单 session 用 program_board)
    ├── staff-common.md                员工共享(多 session 才建)
    ├── _role-template/beacon.md       线级长命(多 session 才建;每线 cp 一份到 _beacons/<角色>/)
    ├── _role-template/assignment.md   工单模板(短命,整文件替换)
    ├── handoff-YYYY-MM-DD.md          delta 快照(含「校准」节)
    ├── handoff-first-run.md           首次开机清单(promote 把它写成新区第一份 handoff;总控先问用途再填占位,B190-①b)
    ├── log-YYYY-MM-DD.md              流水(append-only)
    ├── roles.tsv.lines                lines 布局的表头(promote 缺省用它建 roles.tsv;说明 ../workspace-layout.md)
    ├── roles.tsv.example              只有 worktree 形态才改名启用
    ├── bin/README.md                  工具 = symlink 到 reference/bin/(v4.7.3 起,不再复制)
    └── archive/
```

**单 session 建这些**:`CLAUDE.md` · `_beacons/{README,controller,handoff}.md` + `bin/{beacon-size,check-pointers}` + `_beacons/roles.tsv`(B218:布局出生即定;`lines/` 第一次开线才建)。⛔ 不建 PROTOCOL / staff-common / 角色目录 / log。
**多 session 加**:`_beacons/PROTOCOL.md`(指针文件)· `staff-common.md` · 每线 `_beacons/<角色>/{beacon,assignment}.md` · `log-*.md` · `bin/sessions-here`;线目录不在根下 ⇒ `roles.tsv`。

## 裁剪时每个文件要动的格

| 文件 | 必填 | 常见错 |
|---|---|---|
| `CLAUDE.md` | 一句话范围与排除;⛔ 正本规则;git 红线;本区最危险的一条;3–5 个坑(过「不做也不报错」判据);开工自检那一条命令;末节二选一 | 照抄母本的 git 红线;坑列表塞通用建议 |
| `controller.md` | contract 的 never_does(真发生过的);on_boot 只写 `/boot` 不知道的本区现查项(门禁 · 读数 · 内联 · 盘面它已做);dispatch_gate 只加本区差异(≤1.2 KB,退出码由 dispatch 自己打印下一步);报盘面必带项;时间轴锚点;`standing_orders` 起始为空但节要在 | 存值不存命令;`dispatch_queue` 写成段落 |
| `PROTOCOL.md`(实例) | 差异表每行;附录适用与否 | 把正本抄进来 |
| `staff-common.md` | 铁则 1–6 的 <本区> 格;on_boot 第 1 条的根分区 slug;共享资产清单 | 员工目录里的 memory 分区是空的,忘了 2b |
| `assignment.md` | 档位 / 智力档位 / 硬预算三件套(`bin/dispatch` 缺则拒收);事实 ≤3 条带 provenance,多了给卷宗指针;回执行;「此前交付」口径 | 写「你做过 X」;转述当事实;不写档位(执行者默认最重);把卷宗抄进单里(>6 KB) |
| `handoff` | §5 校准节哪怕为空也保留 | 写成流水(流水去 log) |

---

## 多 session 才加的东西

单 session 一律不建。清单在上面「模板文件」节的「多 session 加」一行;规则正本是 `PROTOCOL.md`(目录在开头,按 § 查),本文不再摘要 —— 摘要就是第三份正本,会漂。
