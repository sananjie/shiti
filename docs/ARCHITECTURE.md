# 拾题架构地图

[项目记忆首页](PROJECT_OVERVIEW.md) · [业务规则](BUSINESS_RULES.md) · [协作手册](COLLABORATION.md)

## 1. 运行时和目录

| 位置 | 职责 | 修改提示 |
| --- | --- | --- |
| `web/index.html`、`web/main.ts` | HTML 入口，加载 CSS，创建 Vue 应用并挂载到 `#app` | Vite 的项目根是 `web/`，npm 命令从仓库根运行。 |
| `web/App.vue` | 导航、弹窗、连接状态、全局数据快照、筛选、启动或恢复轮次 | 这里也有业务。没有依赖 Vue Router 或 Pinia，应用通过响应式状态切换页面。 |
| `web/*.vue` | Vue 3、TypeScript、Composition API、局部样式和事件 | 部分组件直接读写 Dexie。排查行为时需要追踪组件，不能只查 `db.ts`。 |
| `web/*.ts` | 数据模型、解析、存储、学习记录、提示词、绘制等 | 文件名含 layout 也可能处理文档识别。 |
| `web/styles.css`、`web/review.css`、`web/themes.css` | 通用布局、导入校对、主题和样本，按此顺序引入 | 还要考虑组件内 scoped 规则、尺寸变量、断点和选择器优先级。 |
| `package.json`、`package-lock.json`、`tsconfig.json` | 依赖、脚本与类型配置 | 已使用 Node.js 24。依赖按锁文件安装。 |
| `vite.config.mjs` | 本地开发、Vue 插件、PDF 字符映射、OCR worker 和语言包、构建路径 | 配置 `base: './'`，输出到根目录 `dist/`，保留旧产物。以最新 `dist/index.html` 引用的资源为准。 |
| `local.mjs`、`启动拾题.cmd` | Windows 使用入口，Node 静态服务及可选的本机资料目录读取 | 仅监听 127.0.0.1 的 5186 端口。双击时若构建已存在会复用。 |
| `web/readerStatus.ts` | 本机 PDF 导入连接检查、读取错误提示 | 仅稳定版地址在确认处理 PDF 前无缓存请求站点图标。PDF.js 从站点相对路径读取字符映射与标准字体。 |
| `demoPages.mjs`、`web/GuideStart.vue`、`web/DemoGuide.vue`、`web/sample.ts` | 原卷预渲染、指南、体验步骤、示例卷组装 | Vite 只从 `output/pdf/` 读取三个指定的原创文件。构建和开发预览时由 Node 端 PDF.js 生成 `assets/demo/layout.json` 和各题目页 PNG。本机静态服务按文件名放行。 |
| `.github/workflows/pages.yml` | 推送到 `main` 自动构建并部署，也可手动重发 `main` | 仅上传新构建的 `dist/`。线上页面没有本机目录接口，浏览器题库按来源隔离。 |
| `pack-local.mjs`、`release/` | 构建 Windows 本机 ZIP，带运行时、页面资源和启动文件 | 包内没有个人题库。程序 ZIP 与数据备份 ZIP 用途完全不同。 |
| `tests/*.test.mjs` | Node 内置测试、内存 IndexedDB、jsdom 页面流程 | 部分页面测试读取已构建文件。UI 改动后先构建。 |
| `.local/`、`dist/`、`node_modules/`、`release/` | 本机辅助文件、输出和依赖 | 均被忽略。新 worktree 不会自动拥有它们，业务不能依赖某个私有脚本或卷子才能运行。 |

`local.mjs` 提供页面、OCR/PDF 资源，以及 `/local-materials` 与 `/local-file` 的受限 GET 入口。后两者只用于可选的本机资料快捷读取，结合站点来源、专用请求头与目录清单检查。Vite 开发预览不提供这套接口。题库的增删改查不走 Node HTTP 服务。直接打开 HTML 文件不能等价代替本机服务。

## 2. 从页面追到逻辑

`?demo=1` 在创建数据库前选定独立内存工作区，即使同时传入 `storage=files` 也不打开备用题库。示例模式的偏好存在内存，跳过文件持久化与未保存提醒。

`DemoGuide.vue` 控制八步导览，监听选择、提交结果和标记。演示操作通过 `Practice.vue` 的 `tourAction` 调用现有练习逻辑。`App.vue` 的 `visitTour` 复用同一轮练习和阅读，阅读时选中该轮存档。`useTourSpotlight.ts` 根据页面元素的位置控制高亮和说明卡，在滚动、尺寸变化和题图载入后更新位置。调整题库、题面、批注或阅读布局时，同步检查导览的目标选择器。第 4 题的圈画示范依赖当前速度图的裁切范围。

示例体验优先读取预渲染的题目页和切题坐标，失败时尝试现场解析 PDF。主动加入个人题库时顺序相反，以便能保留完整 PDF。两条路径均核对 TXT 的题号、题型与选项数，两者都失败才使用纯文字。图片版沿用 PDF 的卷和题目 ID，各题的 `originalId` 指向实际保存的 PNG。切题区仍按原卷页码标注。浏览器不支持 `createImageBitmap` 时，题图和原页改用普通图片元素解码。此预渲染只处理固定示例卷，不读取用户资料。

`App.vue` 挂载后调用 `refresh()`。首次连接通过 `connect()` 打开指定存储，必要时启动备用工作区，再由 `snapshot()` 取出试卷、题目、历史、各轮进度和学习存档。页面使用 `shallowRef<Snapshot>` 持有视图快照。部分写操作后会重新取快照，翻题等高频操作会局部更新。用户正在看的轮次由 key 保持，不能随便换成另一条最新进度。

| 页面或事件 | 主要文件及调用路径 |
| --- | --- |
| 题库、错题本、收藏与存疑 | `App.vue` 的 `inSet / available / cards` 先按学习范围和搜索筛选，`LibraryShelf.vue` 再排序、分页、切视图。`SubjectBatch.vue` 管批量选择。 |
| 开始与续练 | `ModePicker.vue`、`RandomPicker.vue` → App 的 `start / launch / move` → `db.remember`。`RunList.vue` 区分当前进度和存档，`StudyAction.vue` 负责快照或导出选层。 |
| 即时答题、沉浸考试 | `Practice.vue` 的 `pick / enterFill / persist / send / handIn` → `db.saveDraft / submit / submitSheet`。暂停与退出看 `leaveExam`，答题卡位置看 `remember`。 |
| 阅读与交卷回顾 | `Reading.vue` 处理整卷、筛选、跳转和对照。`TraceView.vue` 按选择的图层回显。`StudyExtras.vue` 管题目笔记和自评。 |
| 题图、草稿与手写 | `QuestionStem.vue` 根据 `regions` 和 `originalId` 选择文字或 `Fragment.vue`，后者通过 `pageCanvas.ts` 取原页切片。`InkPad.vue` 做笔迹叠加，`ScratchPad.vue` 管文字、手写与批注。`writing.ts` 更新本轮痕迹。 |
| 复习与错题 | `MistakeAction.vue`、`mistakes.ts`、`db.ts` 的 `updateMistake` 管收录。`ProgressPanel.vue` 从历史计算到期时间与统计，`ReviewPrompts.vue` 提供复习提示词。 |
| 资料库 | `Materials.vue` 查询材料和试卷关联，`PaperOriginal.vue` 与试卷入口共用，`OriginalReader.vue` 看原页和页批注。可回到关联卷或经 `ImportPanel.fromLibrary` 重新出卷。 |
| 答案与解析 | `Answers.vue`、`AnswerFile.vue`、`BatchAI.vue`、`ExplanationEditor.vue`。单卷按题号匹配看 `answerKey.ts`，模型单批看 `model.ts`，跨卷文件看 `aiFiles.ts`，最终提交看 `db.accept`。 |
| 备份、清除、启动错误 | `StoragePanel.vue`、`backup.ts`、`db.ts`、`workspace.ts`、`fileWorkspace.ts`、`storageError.ts`。导入写入失败的草稿入口另在 `ImportPanel.vue`。 |

## 3. 八个对象仓库及关键字段

默认库名 `shiti-local`，Dexie schema 当前到版本 4。模型定义主要在 `web/model.ts`、`web/study.ts` 和 `web/materials.ts`。下表是实体关系，不是 SQL 表结构。

| 仓库 | 主键与索引 | 业务意义 |
| --- | --- | --- |
| `papers` | 主键 `id`，索引 `subject` | 卷名、科目、原文件名、加入时间、置顶、最近阅读与练习、原件 ID 列表、预期数量和残题。 |
| `questions` | 主键 `id`，索引 `paperId` | 归属试卷、全卷题号、分节原题号、题型、题面、标准答案及来源、标记、长期笔记和可选原图区域。 |
| `sessions` | 主键 `key` | 一轮可恢复的状态。`run` 表示这次学习，`ids` 是确定的题序，`index` 从 0 开始。保留模式、草稿及计时信息。 |
| `attempts` | 主键 `id`，索引 `qid`、`time` | 一次正式提交。`given` 为作答，`key` 为当时的参考答案，`result` 可为真、假或未知，`rating` 为自评。 |
| `materials` | 主键 `id`，索引 `subject`、`added` | 本地材料元数据、链接、标签、定位、页笔记、高亮、回收状态等。 |
| `contents` | 主键 `id` | 原件字节。文件与材料共享内容指纹，链接无需二进制。主快照不装载全部原件。 |
| `studies` | 主键 `id`，索引 `updated` | 一轮可回看的存档。来源为自动、快照或导入，记录名称、模式与题序。 |
| `traces` | 联合主键 `[run+qid]`，索引 `run`、`qid` | 存档里的逐题作答、批注、文字草稿、墨迹、题图留白与纸面类型。此处 `run` 指向存档 ID。 |

### 排查时最容易混淆的字段

- `Question.no` 是试卷内题号，`sourceNo` 是分节原题号，`Session.index` 是本轮数组下标，`qid` 是关联 ID。随机抽题、跨卷合练或小题重新编号时，它们可能完全不同。
- 新学习轮次通常令 `session.key` 与 `session.run` 使用同一 UUID。旧数据可能使用 `current` 作 key。提交主键为 `run + ':' + index`，不会把不同轮次的同题合并。
- 自动存档 ID 复用本轮 `run`，快照和导入另建 ID。一个进行中记录可以尚无任何痕迹，也可能同时出现在「学习存档」。结束进度后，存档可以独立存在。
- `Question.note` 是识别提醒，`Question.memo` 是长期笔记，`Trace.note` 是本轮批注，`Material.notes` 属于原件页面。勿将四者合并到一个字段。
- `Question.history / score` 属于导入源文件的原考信息，`Attempt` 才是本机正式作答。`Trace.given` 还可能只是未提交答案。
- 版本 2 清理历史识别提示，版本 3 加入原件存储，版本 4 增加存档与痕迹并迁移可恢复轮次。`checkBackup` 也负责旧格式兼容。新增持久字段时同步检查备份验证、旧库升级、导出、恢复和删除路径。

## 4. 文件导入的两条主路径

`ImportPanel.vue` 组织整个步骤。`formats.ts` 定义扩展名及上限，`drop.ts` 处理拖入，`folders.ts` 收集、排序和分发。混合一批文件时，PDF 处理选择只作用于 PDF。单文件一般上限 40 MiB。TXT、MD 可读 UTF-8 和 GB18030，DOCX、PPTX 看 `office.ts`，XLSX、CSV 看 `table.ts`。旧版 Office 格式先转新版。JPG、JPEG、PNG、WebP 可进入图片识题。保存一般材料和把材料解析成题目是两种能力。

### 原图切题

1. `layout.ts / detectLayout` 读取 PDF.js 文字项及页面坐标。`pageLines` 组行，`splitLayout` 根据题号、分节和位置产生切题建议。`snapRegions` 尝试在图像上对齐切边。自动定位对规则单栏文档更可靠。
2. 浏览器的像素对齐、截图框检测和扫描卷定位目前限于 80 页以内。文字路径没有切出题且每页正文文字极少时，优先用 `screenLayout.ts / screenFrame` 定位手机截图卷，只识别短题头。全卷未命中截图框时，`scanLayout.ts` 按行间距、左侧题号位置和得分框定位单栏题目。`layout.ts / applyScans` 处理重度彩色笔迹提示、题号顺序和未匹配页。扫描题面保留原像素。
3. `CutEditor.vue` 让用户调整边界、重框、拆分、合并及追加跨页。`layoutScan` 生成题目。原卷 ID 使用 `page-` 加文件指纹前 24 位。以 `originalId` 和归一化 `Region[]` 保存位置，区域含页码、横纵位置和宽高。题目可以由多块区域组成。
4. `pageCanvas.ts` 按需渲染原页并复用近期结果，`cropPage` 裁出所需区域。避免将每一整页都常驻为大位图。题图层和笔迹层应共享坐标基准。

### 可编辑文字与截图识别

1. `pdf.ts` 提取文字或逐页提供图片。常规文字模式缺少文字层时可进入 OCR，手机一页一题模式针对截图布局整理。混合文本层或图文页面仍需核对。
2. `ocr.ts` 用 Tesseract.js 和本地中英文模型。当前 `laneCount` 在任务至少 4 个、核心数至少 4 且可获知内存不少于 4 GB 或未知时选 2 个通道，否则 1 个。并行处理仍需保留页序。性能调查区分首次引擎启动、PDF 渲染、OCR、文字后处理和最终入库。
3. `recognition.ts` 处理页面证据、状态栏与导航、选项顺序、合并疑点、缺失或重复题号及告警。`questionText.ts` 分节分题，`parse.ts` 形成 `Scan`。纯文字卷 ID 取规范化文本指纹前 24 位，带题图的 Word 卷优先取文件指纹，无原件时合并文本与图片计算指纹。卷名不参与去重。
4. 两条路径最终都走勾选预览和校对。`ReviewPanel.vue` 编辑，`review.ts` 校验及计算状态。`prepareScans` 先处理附件，`saveScans` 再用同一事务写入试卷、题目和所选原件。失败时保留预览，可导出导入草稿。

### Word 题图

`office.ts` 读取 DOCX 正文引用的 `word/media/` 内嵌图片。`wordFigures.ts` 支持 PNG、JPEG、GIF、WebP 和部分旧版公式的 WMF 预览，不执行嵌入对象或请求外链。正文以 `〔图1〕` 等标记引用图片。`parse.ts` 只把每题用到的图放到题目或残题的可选 `figures` 字段中，`InlineFigures.vue` 校验后显示。无需新增对象仓库。

## 5. 存储、备份和可恢复性

| 入口 | 实际实现 | 应告诉用户的边界 |
| --- | --- | --- |
| 默认地址 | 浏览器 IndexedDB，Dexie 封装 | 同一浏览器配置、协议、主机、端口才对应同一站点存储。 |
| `?storage=files` | 内存数据库处理操作，OPFS 独立存储。`fileWorkspace.ts` 用浏览器锁和 revision 检查，先写新增原件，再更新 `library.json` 索引。 | 主动打开才使用，等待保存完成。其他页修改导致冲突时先保留当前工作。清站点也会影响这些文件。 |
| `?storage=temporary` | 独立内存数据库 | 刷新或关闭后丢失，必要时先导出。相同站点的 localStorage 偏好仍可能共享。 |
| `preferences.ts` | `shiti.` 前缀的 localStorage 键 | 主题、排版等偏好不随整库 ZIP 迁移。 |

`backup.ts` 采用 fflate。整库用 `database.json`，导入草稿用 `draft.json`，单轮学习存档用 `study.json`。原件以 `files/<id>` 保存。当前包读取逻辑只选择预期名称和存储方式的条目，先校验格式、关系及文件大小和指纹，随后才进入对应的写入路径。不要在外部工具里随意重压缩再假设可恢复。

`db.restore` 在事务内替换当前库，和普通试卷导入或学习存档导入的含义完全不同。遇到数据故障，先区分连接失败、写入失败、读到不同源、OPFS 未刷盘和应用构建过旧。详见 [业务规则](BUSINESS_RULES.md) 与 [协作手册](COLLABORATION.md)。
