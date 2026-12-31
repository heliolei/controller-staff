# symlink 到 skill reference/bin/(v4.7.3 B18 起;旧做法逐字节复制会静默漂)
# 建:`ln -s ~/.claude/skills/controller-staff/reference/bin/<件> .`;已有副本换链接:`ln -sfn <正本> .<件>.tmp && mv -T .<件>.tmp <件>`(原子,在跑的线不受影响)。
# 工具按 `cd "$(dirname "$0")" && pwd`(逻辑路径)认工作区,链接下 $0 仍是实例路径,行为与副本一致。
- `dispatch` —— 派工事务(判闸 → 验单 → 归档 → 装单 → 开线 → 地址 + log)
- `sessions-here` —— 花名册 / 寻址 / 自认 / 空壳自清
- `beacon-size` —— 信标体积预算
- `check-pointers` —— 失效路径审计
- `beacon_write.py` —— 只有 JSON 信标的实例需要(写回 + 往返比对)。推荐 `set_key` / `update`(原子写,失败原件不动;命令行 `python3 -I beacon_write.py set-key <fn> <key> <json值>`);手写时 `open(fn, encoding='utf-8')` 读 str、先 detect 再打开写,⛔ 不把 `open(fn,'w'/'wb').write(...)` 写成一个表达式(参数求值前文件已截断,B99)
- `issue-titles` —— 只有 GitLab 仓实例需要(issue 标题编号自查,见 appendix-git.md)
- `boot-report` **不复制**:`/boot`、`/save` 从 skill 路径直接调用它(非工作区目录里没有实例 bin,门禁必须能在任何目录运行)
