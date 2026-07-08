# AI Berkshire 投研工作台集成说明

DSA Web 新增“投研”模块，用于展示本机 AI Berkshire skill pack 的能力目录，生成研究任务 prompt 草稿，并可直接通过本机 Codex CLI 运行对应 Codex skill。当前版本只读取外部仓库的 `skills/`、`codex-skills/`、`codex-prompts/`、`tools/` 和 `reports/` 元数据或模板内容；运行 skill 时通过 DSA 已封装的本地 CLI 后端执行 `codex exec --sandbox read-only --ephemeral`，不写入外部仓库，也不改变现有选股、报告、持仓或通知流程。

## 配置

默认情况下，后端会尝试发现与 DSA 仓库同级的 `ai-berkshire` 目录。例如：

```text
project/
  daily_stock_analysis/
  ai-berkshire/
```

如果 AI Berkshire 放在其他位置，可以在 `.env` 中显式配置：

```bash
AI_BERKSHIRE_HOME=/path/to/ai-berkshire
```

修改后重启后端服务，Web 侧刷新“投研”页面即可看到状态。

## 当前展示内容

- 集成状态：是否发现仓库、来源、skill/prompt/tool/report 数量。
- 研究任务草稿：选择 skill 并输入股票、公司或组合名称，生成替换 `$ARGUMENTS` 后的 prompt，可复制后用于问股或其他本地投研入口。
- 直接运行 skill：选择 skill 并输入标的后启动后台任务，任务会调用本机 Codex CLI 按对应 `codex-prompts/{skill}.md` 执行，并在页面展示运行状态和最终结果。
- 推荐研究能力：`investment-checklist`、`investment-research`、`financial-data`、`portfolio-review`。
- 完整 skill 目录：按研究用途分组展示标题、摘要、Codex skill 和 prompt 是否存在。
- 本地工具状态：展示 `financial_rigor.py`、`report_audit.py`、`stock_screener.py`、`ashare_data.py` 是否可用。
- 整合阶段：展示当前只读目录、后续研究清单增强、组合复盘增强的状态。

## 边界

- 不会读取或提交 AI Berkshire 的密钥、日志和报告正文。
- 只会运行 `codex-prompts/{skill}.md` 对应的 Codex skill prompt，不会直接执行 AI Berkshire 的 `tools/*.py`。
- 不会把 AI Berkshire 的报告复制进 DSA。
- 不会影响 AlphaSift 选股、DSA 个股分析、问股 Agent、持仓页和通知链路。
- 需要本机已安装并登录 Codex CLI；运行会消耗本机 Codex CLI 额度。

## 后续可整合方向

1. 个股报告复核：把 `investment-checklist` 和 `financial-data` 的运行结果保存为报告复核记录。
2. 财务严谨性增强：将 `financial_rigor.py` 包装成 DSA 后端内部校验工具，统一输入输出。
3. 持仓复盘增强：把 `portfolio-review`、`thesis-tracker` 接入持仓页，输出组合层观察项。
4. 新闻归因增强：把 `news-pulse` 作为现有新闻搜索后的归因模板，而不是替换现有新闻源。
