# 开发协作与本机运行

[记忆首页](PROJECT_OVERVIEW.md) · [接手 Prompt](NEXT_CHAT.md) · [阶段记录](CHANGELOG.md)

## 1. 这台 Windows 电脑的工作区

目前三个文件夹位于 `D:\codingapps\ai\chatgpt` 下，表中为相对该父目录的名字。其他电脑以实际 `git worktree list` 为准。

| 工作目录 | 分支 | 约定端口 | 任务 |
| --- | --- | --- | --- |
| 雨课堂网站 | `main` | 5186 | 稳定使用，验收通过后的集成与本机打包 |
| `shiti-business` | `feature/business` | 5188 | Codex 的业务逻辑、解析、数据一致性和必要的功能接线 |
| `shiti-ui` | `feature/ui` | 5187 | Antigravity 的 UI、主题、布局与交互 |

这是同一个 Git 仓库的三个 worktree。各自拥有工作文件、暂存区、检出的分支以及本地构建目录，共享提交历史和分支引用。新提交不会自动改写另一个工作目录。另一个 worktree 的依赖、未跟踪文件和浏览器内容也不会通过 Git 自动过来。

### 每次开新对话的第一分钟

先在新对话的默认终端执行，不要预先指定路径。

```powershell
Get-Location
git rev-parse --show-toplevel
git branch --show-current
git status --short --branch
git -c core.quotepath=false worktree list
git log -3 --oneline
```

业务目录应以 `shiti-business` 结尾，分支应为 `feature/business`。曾出现对话已提示关联成功，但下一轮默认终端仍显示主目录的情况。进入子命令时临时指定正确路径只能验证目录本身，不说明对话已经迁移。如果不符，先打开目标目录作为项目，再交接上下文。已有工作树不需要再创建一次，不要在同一目录里让两个 AI 同时改文件。

新对话不会靠 Git 自动获得所有历史聊天。给它 [接手 Prompt](NEXT_CHAT.md)，附上这次要修的具体现象或最新截图。若新消息与旧文档不一致，优先听用户最近一次明确的纠正。

## 2. 启动、构建与检查

以下 PowerShell 命令中的路径相对各自项目根目录。先确认端口归属。已有依赖就不必重复安装。新目录缺少依赖时再运行 `npm.cmd ci`。

**业务预览**使用项目内的 Vite，显式指定端口，避免使用仓库脚本默认的 5186。

```powershell
.\node_modules\.bin\vite.cmd --host 127.0.0.1 --port 5188 --strictPort
```

**视觉预览**仅在 UI 工作区运行。

```powershell
.\node_modules\.bin\vite.cmd --host 127.0.0.1 --port 5187 --strictPort
```

业务侧打开 `http://127.0.0.1:5188/`。需要一次性试验时可用 `http://127.0.0.1:5188/?storage=temporary`。**不要因新端口没有原数据就初始化或清除 5186。** 新端口换了站点源。独立浏览器配置加合成题库更适合做删除、导入和恢复验证。

**稳定版**使用原主目录里的启动脚本，或在需要更新构建时执行下面的命令。已有 5186 服务运行时，前端构建后刷新即可，修改服务本身才需要重启。`npm start` 即 `node local.mjs`，服务固定在 5186，不能当成业务端口启动器。

```powershell
npm.cmd run build
npm.cmd start
```

**验证选择。** 业务 TS 的小改动优先跑相关已有测试。改页面或流程时先生成新的构建。不要把旧的 `dist` 结果当作刚改的源代码。

```powershell
node --experimental-strip-types --test tests/business.test.mjs tests/progress.test.mjs
npm.cmd run build
node --experimental-strip-types --test tests/ui.test.mjs
npm.cmd test
```

| 修改范围 | 现有检查 |
| --- | --- |
| 归一化、判分、草稿、幂等与旧轮次 | `core.test.mjs`、`business.test.mjs`、`progress.test.mjs` |
| 文档与表格导入、截图、修正、答案文件 | `formats.test.mjs`、`screen.test.mjs`、`review.test.mjs`、`keys.test.mjs` |
| 批量删除、跨页面操作 | `deletion.test.mjs`、`flows.test.mjs`、`import.test.mjs`、`ui.test.mjs` |

所有测试位于 `tests/`。有些用例缺少 `dist/index.html` 或个人样本时会跳过。jsdom 能检查事件和文本，不会证明 PDF 画布、真实设备触控、视觉对齐或浏览器实际持久化一定正常。避免为简单改动增加大量低价值样例。需要回归时，先复现再选一两个关键路径。输出包含实测结果、未测边界和可供用户复核的入口。

只有需要刷新 Windows 使用包时才运行 `npm.cmd run pack:local`，生成 `release/拾题-本机使用包.zip`。已有 `node_modules` 与 `dist` 不会因合并源码自动更新。切换分支后的旧页面、旧静态文件、端口指错都可能造成“改了没反应”。

## 3. 协作分工与合并

- 用户负责方向和验收。Codex 优先处理业务，Antigravity 主要改视觉。保留清晰的入口和数据规则，前端设计路线由用户与搭档另行确认。
- 通常业务侧动 `model.ts`、`db.ts`、导入、识别、备份、判分、存档及相关组件的逻辑。UI 侧重点为 CSS、局部样式及模板。`App.vue`、`Practice.vue`、`Reading.vue`、`ImportPanel.vue`、`RunList.vue` 是潜在冲突文件。工作树解决同时覆盖，合并时仍要检查同一组件的模板、事件、状态和样式是否相容。
- 做同一个功能时，先约定 props、emits、插槽、状态值与可访问名称。业务侧提供最小可体验界面，视觉侧继续打磨。不要借机批量重排无关 Vue 文件，不要在对方工作区执行格式化、回退或删除。
- 独立完成一块，留下可运行的结果。使用英文分支名与提交信息。暂存时列出真实改动文件，检查差异。不要把另一个人的未提交工作、个人文件、测试导出、备份、密钥或本机运行时混进提交。

```powershell
git status --short --branch
git diff --stat
git diff --check
git diff --cached --stat
git log --oneline --decorate --graph --all -12
```

真正合并之前，可在稳定目录只读比较以下差异。

```powershell
git diff --stat main...feature/business
git diff --stat main...feature/ui
git log --oneline main..feature/business
git log --oneline main..feature/ui
```

按用户安排做集成。工作区干净、分支提交齐全后，再逐个合并与验证。出现冲突时先看祖先和两边的意图，保留双方功能，不要整文件任选一方。合并或同步后检查 Git 状态、编译、核心场景和页面。日常工作不自动推送、打标签、上线或删工作树。

如两条分支只差一个计划同步的文档提交，可先确认目标分支没有独有提交，再从目标目录运行 `git merge --ff-only <commit>`。若发生分叉，停下来比较提交，仅带入所需文档。不要重置别人的分支。

## 4. 报障顺序

1. **网址打不开。** 先看哪个目录、哪种运行方式、监听哪个端口。确认进程、地址和构建入口。源文件在磁盘上不代表本地静态服务正在工作。
2. **题库看起来空了。** 先确认相同浏览器、用户配置、协议、主机、端口、备用或临时参数。确认已实际读取成功。不要先清缓存、清站点、删库或覆盖恢复。
3. **读取有问题。** 区分打开库失败、升级被其他标签页阻塞和快照读失败。等待超过 1.5 秒显示替代入口不代表系统已切库。记录错误名、步骤和耗时，保留用户当前未保存页面。
4. **题目预览正常却保存失败。** 先用当前预览导出草稿，区分浏览器拒绝连接、配额、重复主键、事务失败和备用工作区写盘问题。不要用重新 OCR 代替修复存储。
5. **识别错误。** 记录处理模式、文字层情况、受影响页码、分节、题号及人工预期。先看原页与切片，再看提取文字、分题、警告和提交后的内容。尽量用自制样例复现，勿将用户原件上传给外部工具。

## 5. 每轮交接建议

向用户简短说明完成事项、改动文件、用户如何看到变化、验证结果及未测范围。需要下一轮继续时留下当前分支、相关提交、已验证事实、尚未解决的具体问题和下一步最小动作。持久业务规则写进 [业务规则](BUSINESS_RULES.md)，设计取舍写进 [决策记录](DECISIONS.md)，不要把聊天逐字复制进仓库。
