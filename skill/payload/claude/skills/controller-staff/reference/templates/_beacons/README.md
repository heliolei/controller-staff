# _beacons/ —— session 交接信标区

三种容器、三种寿命(正本 skill `reference/PROTOCOL.md §3`):

| 文件 | 寿命 | 放什么 |
|---|---|---|
| `controller.md` | 长命 | 总控:contract · on_boot · dispatch_gate · dispatch_queue(三格表)· hazards · debt · pending_rulings · standing_orders · pointer |
| `staff-common.md` | 长命 | 员工共享:⛔铁则 · on_boot · 工作区级 debt/hazards · inbox |
| `<角色>/beacon.md` | 长命 | 线级:身份 · debt · hazards · pending_rulings · inbox · completed |
| `<角色>/assignment.md` | **短命** | 工单;派工时整文件替换,旧份进 `<角色>/archive/` |
| `handoff-YYYY-MM-DD.md` | 一轮 | 总控收工的 delta 快照;旧份进 `archive/` |
| `log-YYYY-MM-DD.md` | 一天 | append-only 流水(派工 / 回执 / 事件);旧份进 `archive/` |
| `roles.tsv` | 长命 | 角色 → 工位目录;首行 `# layout: lines` = 工位在容器目录下;`# lines-dir: _lines` = 容器叫 `_lines/`(没这行 = `lines/`)(skill `reference/workspace-layout.md`) |
| `bin/` | — | `sessions-here` · `beacon-size` · `check-pointers`(symlink 到 skill `reference/bin/`,v4.7.3 起不复制) |

规矩:每份开头声明「⚠️ 快照,进度一律现查」;**科学 / 业务结论不写这里**,归本区正本;信标存命令不存值。
