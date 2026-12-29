# Changelog

本文件用于记录面向版本发布的关键变化。  
更细的开发过程、回滚说明和影响范围请查看 `operateLog.md`。

格式参考 Keep a Changelog，版本号遵循 SemVer 风格。

## [0.7.1] - 2026-12-29

### Fixed
- HTML 转 Word：上传文件前提前校验 10 MB 限额；二次导入空或失败内容时恢复预览状态栏文案；重复挂载时先清理旧全局监听
- HTML 转 Word：修复隐藏 `<tbody>` 行被导出、表格 `thead/tbody/tfoot` 顺序、直属 `Apple-tab-span` 保留、非 base64 SVG `data:image/svg+xml` 栅格化与解码失败告警
- HTML 转 Word：规范中文排版下西文严格使用 `Calibri`、中文使用 `微软雅黑`；行内 `\n` 拆分为 `<w:br/>`；表格列宽余数精确补齐至 A4 内容区宽度；合并多段拆分的段首 `&nbsp;` 并跳过居中/带前导 tab 段落
- HTML 转 Word：收紧 HTML 源码识别与纯空白粘贴的 10 MB 校验；预览同步段落上下间距；`tablist` 支持左右方向键与 Home/End 切换

### Changed
- 抽离 `downloadBlob` 至 `src/shared/file-download.js` 供图片压缩与 HTML 转 Word 共用；从 `dom-extractor.js` 拆出 `style-utils.js`

## [0.7.0] - 2026-12-29

### Added
- 新增「HTML 转 Word（`.docx`）」本地工具：支持在网页全选复制后直接富文本粘贴、拖拽/上传本地 `.html` / `.htm` 文件（自动识别 UTF-8 与 GBK/GB18030）以及编辑 HTML 源码
- 通过无脚本隔离沙箱提取网页真实计算样式（含 `<style>` 类规则、居中标题、法务加粗条款、列表、合并单元格表格、超链接、内嵌图片与内联 SVG），零新增第三方大依赖生成微软 Word / WPS / Apple Pages 通用的标准 OOXML `.docx`
- 右侧提供白底 A4 实时纸面预览与转换诊断提示（自动跳过 `display: none` 隐藏节点、降级无效 `javascript:` 链接、标记无法本地打包的外链图片），支持页边距预设与「规范中文排版」无损开关

### Changed
- 抽离纯 JS ZIP 打包模块到 `src/shared/zip.js`，由图片压缩与 HTML 转 Word 共用

## [0.6.14] - 2026-11-07

### Added
- 深色模式：侧栏底部新增外观按钮，可在「跟随系统 / 浅色 / 深色」之间切换，选择会记住；页面打开前就应用，不会先闪一下白色
- 文本比对、状态标签、链接等带颜色的文字都准备了深色下更易读的版本

### Changed
- 统一按钮外观：工作台和 6 个工具的按钮使用同一套圆角、底色、边框和悬停效果（悬停时变为橙色描边和文字）
- 页面里写死的黑白颜色改为主题变量，以后调整配色只需改一处

## [0.6.13] - 2026-11-07

### Fixed
- 文本比对的操作提示改为底部浮动小条，几秒后自动消失（以前文字会一直留在页面上）
- 文本比对结果里的「内容差异 / 排版差异」显示为彩色小标签
- Markdown 沉浸模式真正铺满全屏，不再被左侧菜单盖住；「退出沉浸」不再压住其他按钮
- 各工具首次打开时的淡入动画恢复生效
- 键盘 Tab 选中按钮时，焦点框统一为主题橙色
- 各工具主按钮悬停颜色统一

### Changed
- 手机、平板等触屏设备上，PDF 排序/移除、二维码历史删除、图片压缩小按钮、文本比对上下切换按钮放大到便于手指点按

### Added
- 支持发布到 Cloudflare（`toolmap.sherone.app`）：新增 `wrangler.jsonc`、`_headers` 和 `npm run deploy:cf`

## [0.6.12] - 2026-11-07

### Fixed
- 切换工具不再清空输入：工具切走后只隐藏，回来时内容还在；从「最近」打开当前工具的记录也能正常恢复
- PDF 水印支持中文：文字先画成图片再贴到页面，并按水印中心旋转
- PDF 合并在已选文件后仍可继续点击或拖入添加
- Markdown 草稿：新建、切换、导入、离开工具或切到后台前，会先保存还没写入的修改；只改标题也会自动保存；导入文件改为新建草稿，不再覆盖当前稿
- Markdown 草稿满 40 份时删除「最久没编辑」的那份（以前误删最早创建的），并提示删了哪份
- 「最近」里二维码记录显示真实内容，不再都是「二维码」
- 图片压缩保留原图时，预览不再是坏图
- 图片压缩重复点「开始压缩」时，已按同样设置压缩过的图片会跳过，不再重复写历史

## [0.6.11] - 2026-11-06

### Fixed
- 手机菜单改为不透明，遮罩不再盖住菜单本身，避免抽屉发灰
- 雾纹画布在样式加载前就固定在背景层，避免把页面内容往下顶
- 主按钮阴影改由各工具自己的样式使用，不再把工具私有类名写进全局样式
- 「清空本地存储」的红色图标改为明确标记，不再依赖它排在最后

## [0.6.10] - 2026-11-05

### Changed
- 接回「树园雾纹」背景，并统一侧栏、首页、空状态、按钮和工具页标题的层次
- 首页常用工具在宽屏改为三列；图片压缩设置标题不再被说明文字挤断；窄屏页脚改为上下排列

## [Unreleased]

### Security
- CSP 的 `script-src` 移除 `'unsafe-inline'`：`index.html` 内联脚本拆为 `src/boot/early.js`、`src/boot/main.js`、`src/boot/register-sw.js`
- 修复「最近使用」与工作台卡片的 `data-tool` / `data-record-id` 属性未转义的问题（备份导入的记录 ID 可能含引号）
- 修复应用启动失败提示未转义 `err.message` 的问题；新增默认转义的 `html` 模板标签（`src/shared/html.js`），应用于 `app.js` 与数据管理页

### Performance
- Service Worker 安装期只预缓存应用壳层与 `src` 的 JS/CSS；`vendor/` 大文件（pdf-lib、jsqr）改为首次使用时缓存到独立的 `toolmap-vendor-v1`，跨版本保留
- 缓存名由 `版本号 + 预缓存内容哈希` 构建时生成，发版自动清理旧缓存
- 工具专属 CSS 改为首次挂载该工具时按需注入（注册表新增 `cssPath`），不再在首屏同步加载 6 份样式
- 构建时向 `dist/index.html` 注入首屏关键模块的 `modulepreload`，缓解动态 import 瀑布
- `/vendor/*` 增加 `max-age=86400, stale-while-revalidate=604800` 缓存头（`/src`、`/assets` 因内部 import 不带版本号，仍保持 `must-revalidate`）

### Changed
- 各工具 HTML 模板拆分到 `template.js`（`index.js` 继续导出 `getXxxTemplate`，对外接口不变）
- 新增 `src/shared/store-configs.js`，统一四个工具 IndexedDB 的库名/store 名/条数上限，工具存储层与 `recent-index` 共用
- `jsconfig.json` 开启 `noImplicitAny`、`strictNullChecks`、`noImplicitThis`、`alwaysStrict`、`strictBindCallApply`、`strictFunctionTypes`，并修复相应类型问题
- 构建前会清空 `dist/`、校验 `package.json` 与 `app-meta.js` 版本一致，并在产物中自动写入 `BUILD_LABEL` 构建日期
- 源码 `sw.js` 改为最小模板，完整预缓存列表仅在构建产物中生成

## [0.6.9] - 2026-09-28

### Fixed
- Markdown 超链接统一使用 `#3240FC` 蓝色，导出与预览反转义多余标点，并提供“清理转义”工具
- 移除程序化聚焦标题时浏览器默认描边（a11y 回归）

## [0.6.8] - 2026-09-24

### Fixed
- 修复 `[hidden]` 契约、Blob 备份导入导出往返、移动端横向溢出、搜索弹窗可访问性与视觉一致性问题

## [0.6.7] - 2026-09-24

### Fixed
- 修复文本比对缺失 `statNavIndex` 节点导致的报错，以及搜索弹窗布局泄漏

## [0.6.6] - 2026-09-24

### Fixed
- 修复全局 CSS 变量 `--pad-lg` 与 `--r2` 缺失导致的 5 个工具面板内容贴边与直角化问题
- 修复本地数据管理页（Data Manage）样式类名错位，对齐卡片、表头与横向滚动样式
- 修复最近使用卡片删除按钮 `.btn--danger-subtle` 类名书写错误
- 修复 `html-import.js` 中的 TypeScript 类型推断错误
- 修复各老工具写死 `Poppins` 字体问题，全站统一继承系统无衬线字体栈
- 修复 Markdown 草稿恢复机制，支持按 `restoreId` 恢复指定文档
- 移除各工具标题的“在线”前缀，补齐面包屑导航，统一“本地工作台”品牌定位
- 修正 `index.html` 与 `manifest.json` 的 SEO 描述与图标配置

## [0.4.1] - 2026-05-03

### Fixed
- 修正 Vercel 静态资源缓存策略：`assets/` 继续长期缓存，`src/` 模块改为 `must-revalidate`，避免内部未带版本号的 ES module import 长期命中旧代码

### Added
- 补充 `tests/vercel-config.test.mjs`
- README 增加 `vercel.json` 说明与本地开发 → Vercel 发布 SOP
- 新增 `vercel.json`

## [0.4.0] - 2026-05-03

### Added
- 新增统一版本配置：`src/config/app-meta.js`
- 新增统一工具注册表：`src/tool-registry.js`
- 新增统一 app shell 渲染：`src/app-shell.js`
- 新增统一 debug flag：`src/debug.js`
- 新增工程化测试：
  - `tests/tool-registry.test.mjs`
  - `tests/debug-flags.test.mjs`
  - `tests/app-smoke.test.mjs`

### Changed
- `src/app.js` 改为通过 registry 动态挂载工具
- 工具切换按钮与挂载区改为运行时生成
- 三个工具入口补充模板导出，便于 smoke test

## [0.3.9] - 2026-05-03

### Changed
- 移除字符统计中的「填入示例」按钮与相关逻辑
- 保留“输入即实时统计”的主流程

## [0.3.8] - 2026-05-03

### Added
- 文本比对新增统一规则提示
- 文本比对新增定位自动纠偏提示
- 文本比对新增开发态行号偏差告警
- 新增 `tests/text-diff-diagnostics.test.mjs`

## [0.3.7] - 2026-05-03

### Fixed
- 优化字符统计对 CRLF / CR 换行的统计口径

## [0.3.6] - 2026-05-03

### Added
- 新增第三个独立工具「在线字符统计」
- 支持字符、UTF-8 字节、JavaScript 字符长度实时统计

## [0.3.5] - 2026-05-02

### Changed
- 提升图片压缩在 JPG 场景下的默认压缩感知
- 智能推荐模式增强 WebP 压缩策略

## [0.3.4] - 2026-05-01

### Added
- 文本比对增加浏览器本地历史记录

## [0.3.3] - 2026-05-01

### Added
- 图片压缩增加浏览器本地历史记录

## [0.3.2] - 2026-05-01

### Changed
- 优化图片压缩默认策略以更符合“明显减小体积”的预期

## [0.3.1] - 2026-05-01

### Fixed
- 修复图片压缩工具首轮联调问题与挂载/显示问题

## [0.3.0] - 2026-05-01

### Added
- 新增第二个独立工具「在线图片压缩」

## [0.2.0] - 2026-04-30

### Changed
- 完成发布前打磨：更新首屏文案、标题、结果说明与缓存版本策略

## [0.1.0] - 2026-04-29

### Added
- 初始 MVP：新增「树园工具导航」与在线文本差异比对能力
