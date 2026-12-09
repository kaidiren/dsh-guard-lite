# dsh-guard-lite

只做一件事：拦住绕出当前工作区的全局 `find`/`grep`/`rg` 扫描，以及对工作区外绝对路径的递归强删（`rm -rf`/`rm -fr`）。工作区内（含相对路径、`../` 逃逸判定后仍在界内）、`~/.dsh`、`/tmp`、`/var/folders`、`/dev/null` 等有界目录的只读访问照常放行。

判定只依赖官方 `sandboxPolicy.resolve({ session }).workspaceRoot`（跟 Host 的目录切换走），不再维护可编辑规则、状态文件、审计回放或壳命令归一化。注入点是官方 `ctx.tools.guard()`，单调拒绝。

## 界面

输入框右侧徽章显示当前拦截次数，点击展开最近拦截详情；设置页只有启停开关与最近拦截列表。开关只在当前进程内生效，重启恢复开启。

## 接口

- `GET /api/guard-lite/status` → `{ ok, enabled, blocked, recent }`
- `POST /api/guard-lite/toggle` `{ enabled: boolean }`

## 测试

```bash
npm test
```
