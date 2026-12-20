# 拾题业务工作区接手 Prompt

在 Codex 中打开 `D:\codingapps\ai\chatgpt\shiti-business` 作为项目，建立新对话。复制下面整段。若已有具体需求，在末尾追加本次任务和复现步骤。

```text
你接手的是「拾题」原项目，请用中文和我沟通。先在当前默认终端执行下面三条只读命令，不要预先切换目录。

git rev-parse --show-toplevel
git branch --show-current
git status --short --branch

期望目录为 D:\codingapps\ai\chatgpt\shiti-business，分支为 feature/business。如不一致，请说明实际结果，先不要改文件。不要重新建仓库或工作树。

先读 AGENTS.md、docs/PROJECT_OVERVIEW.md 和 docs/CHANGELOG.md，再根据本轮需求查阅 docs/ARCHITECTURE.md、docs/BUSINESS_RULES.md、docs/DECISIONS.md、docs/ROADMAP.md 和 docs/COLLABORATION.md。用源码核对要改的部分。以我最新的明确决定为准，不用让我重述整个项目。

我们处于个人本地版阶段。Codex 负责业务、解析、存储和必要的 Vue 功能接线，使用 5188。Antigravity 在 feature/ui 负责视觉，使用 5187。main 的 5186 留给我日常学习。不要碰其他工作区、真实浏览器题库或个人原件，不要自动合并、推送、发布或引入后端。

保留独立资料库、题内笔记、PDF 原图切题、文字与手写、练习续答和存档对照。独立笔记库和看板娘已暂停。已完成的功能不用重写。Git 命令和提交信息用英文，验证聚焦相关路径。

若我附了明确开发需求，核实后直接实施并验证。若我要求先讨论，就先讨论。如果这条消息没有附具体任务，请用几句话说明你核实的工作区和接手状态，推荐一个能独立验收的业务改进，等我选定再写代码。不要把路线图整批当作开发任务。
```

旧聊天可供回查。新对话需要某张截图、某次报错或未入库的样例时，只补充那一项即可。
