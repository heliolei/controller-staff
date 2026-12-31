<!-- auto-order.md —— 自派单模板(B143 F-a,2026-11-07)。auto-pick 填 {{…}} 后写 plans/auto/<日>-<B号>.md;本注释行生成时去掉。 -->
<!-- 形态:只改开发头 reference/bin/,不发版;禁区写死,auto-pick 生成后不许手改禁区 / 判据 / 复现。 -->
- **state**: queued
- **title**: {{B}} 自派 · {{TITLE}}
- **name**: {{NAME}}
<!-- name(B148):head 区(根 CLAUDE.md 有「常驻线名字固定」节)= 派给的那条常驻线的固定名(fix1-standby / fix2-standby;auto-pick --line 定),任务名只进 title;实例区 = auto-<b号>-<MMDD>。 -->
- **量法**: 量 {{METRIC}} = `cd {{ROOT}} && REPRO="$(cat {{REPRO_FILE}})" {{BIN}}/metrics --only {{METRIC}}`(即 `REPRO='<复现>' metrics --only M6`;裸 `metrics` 不带 REPRO 时 M6 打 n/a,B147)
- **dispatched_by / 日期**: controller 自派(auto-pick,B143 自动挡)· {{DATE}} · backlog auto-ok@{{AUTO_OK}}
- **主要矛盾**: 修好 {{B}},指标 {{METRIC}} 达标且守恒量不破
- **目的**: 修 backlog {{B}}。指标 {{METRIC}}({{KDESC}})立单时写死,改前 {{METRIC}} = {{MV}}。
- **交付物**: 只改 {{SCOPE}};CHANGELOG 顶部「未发版」节追一行 `auto · {{B}} · <一句>`(不开版本号;**没有「## 未发版(随下次版本带)」节就在第一个 `## v` 版本节上方新开**,B147)
- **范围**: {{SCOPE}}
- **完成判据**:
  - C1 冒烟 · 验:`{{BIN}}/release-smoke head`
  - C2 指标 · 验:`cd {{ROOT}} && REPRO="$(cat {{REPRO_FILE}})" {{BIN}}/metrics --only {{ONLY}} --against {{BEFORE}}`(rc=0 且 {{METRIC}} 行「✓ 改善成立」)
- **禁区**: ⛔ 不发版(release / upgrade / rollback 一律不真跑)· 不跑 `release-smoke --freeze` / `ws-sweep --frozen-accept` · 不碰 reference/frozen.txt 内任何文件(碰到 = 设计错了,停下报总控)· 不碰实例 · 只改「范围」内文件 · 不改 {{REPRO_FILE}} / {{BEFORE}} / 本单 · 不 git commit · 不加定时器 / 轮询
- **退回**: 总控 /save 跑 `{{BIN}}/auto-verify`:C1 / C2 不过或不算改善 ⇒ 从 {{TAR}} 还原范围内文件,ledger 记 rollback;连续两次 rollback ⇒ 自动挡停,等用户
- **档位**: 一次过档
- **智力档位**: 默认
- **硬预算**: ≤1 h · 工具调用 ≤60(估 {{EST}});超了停,回报「部分」
- **回报路由**: 总控 SendMessage;≤15 行先结论,首词 完成 / 部分 / 阻塞 / 放弃 之一;附 C1 C2 两条命令的末行
- **不同意之处**: 回报必写(执行者回报必写不同意 / 不确定之处;觉得指标或复现命令写错 ⇒ 写这里,别改它)
