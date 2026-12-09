# dsh-guard-lite

只拦一件事：**范围无界的扫描**，加上**工作区外的递归强删**。

## 判据：看目标广度，不看它在不在工作区

| 扫描目标 | 判定 |
|---|---|
| 工作区内（含绝对路径） | 放行 |
| 有界目录：`/tmp`、`~/.dsh`、`$DSH_HOME`、`/var/folders`、`/dev/*` | 放行 |
| 其他项目目录：`/Users/rkd/code/xxx` | 放行 |
| 具体文件：`.../agent.ts`、`/etc/passwd` | 放行 |
| 广度根：`/`、`~`、`/Users`、`/etc`、`/root`、`/usr`、`/var`、`/opt`、`/private`、`/System`、`/Library`、`/Applications`、`/bin`、`/sbin`、`/Volumes` | **拦** |

广度根只做**精确匹配**：`find /` 拦，`find /etc` 拦，但 `find /etc/passwd` 是读一个文件，放行。

`rm -rf` 走另一条判据：目标在工作区外就拦（相对路径如 `rm -rf node_modules` 放行，`rm -rf ~/.dsh` 拦）。

## 判定来源

工作区根取自官方 `sandboxPolicy.resolve({ session }).workspaceRoot`（跟随 Host 的目录切换），依次回退 `workingDirectory.get`、`session.header.cwd`、进程 cwd。注入点是官方 `ctx.tools.guard()`，单调拒绝，无规则状态、无审计文件。

覆盖的扫描命令头：`find`、`grep`、`egrep`、`fgrep`、`rg`、`ag`、`fd`。防绕过：去引号、`$HOME`/`$PWD`/`~` 展开、剥 `sudo`/`env`/`timeout` 等透明前缀、跟进 `bash -c`/`eval` 内层命令、跟踪 `cd`。

## 界面

输入框右侧徽章显示当前拦截次数，点击展开最近拦截详情（完整命令 + 原因 + 时间）；设置页只有启停开关与列表。开关只在当前进程内生效。

## 接口

- `GET /api/guard-lite/status` → `{ ok, enabled, blocked, recent }`
- `POST /api/guard-lite/toggle` `{ enabled: boolean }`

## 测试

```bash
npm test
```

## 已知边界

判定是同步的文本启发式（`ToolGuard` 不能做文件系统查询），不做完整 shell 解析。路径经变量拼接、命令替换等方式动态构造时，不保证覆盖。
