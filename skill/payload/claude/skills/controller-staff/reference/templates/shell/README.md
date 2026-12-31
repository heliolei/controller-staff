# templates/shell —— 壳仓模板(v4.27;规则正文在 `reference/PROTOCOL.md` §4「壳包代码,不用 submodule」)

由 `reference/bin/shell-init <根> [--repo <仓>]… [--git] [--dry-run]` 装进壳,不手抄。缺省只装 `gitignore.fragment`(不 git init、不装钩子、不提交;git 可选,备份不靠它,v4.81);`--git` 才装钩子并提交:

| 文件 | 装到 | 作用 |
|---|---|---|
| `gitignore.fragment` | `<根>/.gitignore` 的 `# >>> shell-init` 块(`@REPO@` 按每个 `--repo` 展开) | 忽略代码仓 / `line*` worktree / `issues/` |
| `githooks/pre-commit` | `<根>/.githooks/pre-commit`(`core.hooksPath .githooks`) | 拒 gitlink、拒单文件 > 10 MB |
