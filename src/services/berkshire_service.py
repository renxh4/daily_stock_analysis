# -*- coding: utf-8 -*-
"""Read-only AI Berkshire integration metadata service."""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from src.config import get_config
from src.llm.backend_registry import CODEX_CLI_BACKEND_ID
from src.llm.generation_backend import GenerationError
from src.llm.local_cli_backend import LocalCliGenerationBackend

AI_BERKSHIRE_HOME_ENV = "AI_BERKSHIRE_HOME"
_REPO_DIR_NAME = "ai-berkshire"
_MAX_SKILL_SCAN_LINES = 120

_RECOMMENDED_SKILLS = {
    "investment-checklist",
    "investment-research",
    "financial-data",
    "portfolio-review",
}

_SKILL_CATEGORIES = {
    "investment-checklist": "checklist",
    "investment-research": "research",
    "investment-team": "research",
    "deep-company-series": "research",
    "management-deep-dive": "research",
    "private-company-research": "research",
    "earnings-review": "earnings",
    "earnings-team": "earnings",
    "financial-data": "data_quality",
    "industry-research": "industry",
    "industry-funnel": "industry",
    "quality-screen": "screening",
    "bottleneck-hunter": "industry",
    "portfolio-review": "portfolio",
    "thesis-tracker": "portfolio",
    "news-pulse": "news",
    "dyp-ask": "thinking",
    "wechat-article": "publishing",
}

_TOOL_DESCRIPTIONS = {
    "financial_rigor.py": "财务数据验算、估值指标校验和多来源误差检查",
    "report_audit.py": "投研报告结构、证据和结论一致性审查",
    "stock_screener.py": "价值投资口径的公司筛选辅助工具",
    "ashare_data.py": "A 股基础数据辅助获取",
}

_SKILL_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,79}$")
_MAX_TEMPLATE_BYTES = 512_000


class BerkshireService:
    """Expose AI Berkshire repository capabilities without executing them."""

    def __init__(self, repo_root: Optional[Path] = None) -> None:
        self._repo_root = repo_root or Path(__file__).resolve().parents[2]

    def status(self) -> Dict[str, Any]:
        root, source = self._resolve_home()
        available = self._is_available(root)
        warnings: List[str] = []

        if root is None:
            warnings.append(f"{AI_BERKSHIRE_HOME_ENV} 未配置，且未发现同级 {_REPO_DIR_NAME} 仓库")
        elif not available:
            warnings.append("已定位 AI Berkshire 目录，但缺少 skills/codex-skills/tools 等核心目录")

        paths = self._build_paths(root)
        tools = self._tool_status(root)
        return {
            "available": available,
            "configured": bool(root),
            "source": source,
            "home": str(root) if root else "",
            "skill_count": self._count_files(paths.get("skills"), "*.md"),
            "codex_skill_count": self._count_files(paths.get("codex_skills"), "*/SKILL.md"),
            "prompt_count": self._count_files(paths.get("codex_prompts"), "*.md"),
            "tool_count": self._count_files(paths.get("tools"), "*.py"),
            "report_count": self._count_files(paths.get("reports"), "*.md"),
            "recommended_skill_count": len(_RECOMMENDED_SKILLS),
            "tools": tools,
            "warnings": warnings,
        }

    def skills(self) -> Dict[str, Any]:
        root, _source = self._resolve_home()
        items: List[Dict[str, Any]] = []
        if self._is_available(root):
            skills_dir = root / "skills"  # type: ignore[operator]
            items = [self._parse_skill(path) for path in sorted(skills_dir.glob("*.md"))]

        return {
            "available": self._is_available(root),
            "skills": items,
            "skill_count": len(items),
            "recommended": [item for item in items if item["recommended"]],
        }

    def overview(self) -> Dict[str, Any]:
        skill_payload = self.skills()
        return {
            "status": self.status(),
            "skills": skill_payload["skills"],
            "recommended": skill_payload["recommended"],
            "integration_stages": [
                {
                    "id": "catalog",
                    "name": "能力目录",
                    "status": "ready",
                    "description": "在 Web 内展示 AI Berkshire skill、prompt 与工具清单。",
                },
                {
                    "id": "research_draft",
                    "name": "研究任务草稿",
                    "status": "ready",
                    "description": "按标的生成可复制的 AI Berkshire 研究 prompt，不直接执行外部脚本。",
                },
                {
                    "id": "checklist_overlay",
                    "name": "研究清单增强",
                    "status": "next",
                    "description": "把 investment-checklist 与 financial-data 作为个股报告复核层。",
                },
                {
                    "id": "portfolio_review",
                    "name": "组合复盘增强",
                    "status": "planned",
                    "description": "把 portfolio-review 与 thesis-tracker 接到持仓风险复盘。",
                },
            ],
        }

    def research_draft(self, skill_id: str, target: str) -> Dict[str, Any]:
        normalized_skill_id = self._normalize_skill_id(skill_id)
        normalized_target = self._normalize_target(target)
        root, _source = self._resolve_home()
        if not self._is_available(root):
            raise ValueError("AI Berkshire 仓库未就绪，无法生成研究任务草稿")

        assert root is not None
        template_path, template_source = self._resolve_template_path(root, normalized_skill_id)
        if template_path is None:
            raise ValueError(f"未找到 skill 模板: {normalized_skill_id}")

        template = self._read_template(template_path)
        prompt = self._render_template(template, normalized_target)
        skill_meta = self._parse_skill(root / "skills" / f"{normalized_skill_id}.md")
        return {
            "skill_id": normalized_skill_id,
            "skill_name": skill_meta["name"],
            "target": normalized_target,
            "prompt": prompt,
            "template_source": template_source,
            "template_path": str(template_path),
            "prompt_chars": len(prompt),
            "warnings": [
                "该草稿只生成 prompt，不会自动执行 LLM、外部脚本或写入报告。"
            ],
        }

    def run_skill(
        self,
        skill_id: str,
        target: str,
        *,
        progress_callback: Optional[Callable[[int, str], None]] = None,
    ) -> Dict[str, Any]:
        draft = self.research_draft(skill_id=skill_id, target=target)
        self._emit_progress(progress_callback, 20, "已生成 AI Berkshire skill prompt")

        config = get_config()
        backend = LocalCliGenerationBackend(config, preset_id=CODEX_CLI_BACKEND_ID)
        config_error = backend.get_config_error()
        if config_error is not None:
            raise RuntimeError(self._format_generation_error(config_error))

        self._emit_progress(progress_callback, 30, "正在调用 Codex CLI 运行 skill")
        try:
            result = backend.generate(
                draft["prompt"],
                {},
                stream=True,
                stream_progress_callback=lambda stage: self._emit_cli_progress(
                    progress_callback,
                    stage,
                ),
                audit_context={
                    "source": "berkshire_skill_run",
                    "skill_id": draft["skill_id"],
                    "target": draft["target"],
                },
            )
        except GenerationError as exc:
            raise RuntimeError(self._format_generation_error(exc)) from exc

        self._emit_progress(progress_callback, 95, "AI Berkshire skill 运行完成，正在整理结果")
        return {
            "skill_id": draft["skill_id"],
            "skill_name": draft["skill_name"],
            "target": draft["target"],
            "output": result.text,
            "backend": result.backend,
            "provider": result.provider,
            "model": result.model,
            "usage": result.usage,
            "template_source": draft["template_source"],
            "template_path": draft["template_path"],
            "prompt": draft["prompt"],
            "diagnostics": self._public_generation_diagnostics(result.diagnostics),
        }

    def _resolve_home(self) -> Tuple[Optional[Path], str]:
        configured = os.getenv(AI_BERKSHIRE_HOME_ENV, "").strip()
        if configured:
            return Path(configured).expanduser(), "env"

        sibling = self._repo_root.parent / _REPO_DIR_NAME
        if sibling.exists():
            return sibling, "sibling"
        return None, "not_configured"

    @staticmethod
    def _emit_progress(
        progress_callback: Optional[Callable[[int, str], None]],
        progress: int,
        message: str,
    ) -> None:
        if progress_callback is None:
            return
        progress_callback(progress, message)

    @classmethod
    def _emit_cli_progress(
        cls,
        progress_callback: Optional[Callable[[int, str], None]],
        stage: int,
    ) -> None:
        if stage <= 0:
            cls._emit_progress(progress_callback, 35, "Codex CLI 已准备运行环境")
        elif stage == 1:
            cls._emit_progress(progress_callback, 55, "Codex CLI 正在执行 skill")
        else:
            cls._emit_progress(progress_callback, 90, "Codex CLI 已返回最终消息")

    @staticmethod
    def _format_generation_error(error: GenerationError) -> str:
        reason = error.details.get("reason") if isinstance(error.details, dict) else None
        if reason:
            return f"Codex CLI 运行失败: {error.error_code.value} ({reason})"
        return f"Codex CLI 运行失败: {error.error_code.value}"

    @staticmethod
    def _public_generation_diagnostics(diagnostics: Dict[str, Any]) -> Dict[str, Any]:
        allowed_keys = {
            "preset_id",
            "executable",
            "contract_args",
            "stream_degraded",
            "timeout_seconds",
            "max_output_bytes",
            "concurrency_limit",
            "cwd_kind",
            "output_source",
            "runtime_argv_contract_checked",
            "prompt_transport",
        }
        return {key: diagnostics[key] for key in allowed_keys if key in diagnostics}

    @staticmethod
    def _normalize_skill_id(skill_id: str) -> str:
        normalized = (skill_id or "").strip().lower()
        if not _SKILL_ID_RE.fullmatch(normalized):
            raise ValueError("skill_id 只能包含小写字母、数字、下划线或连字符")
        return normalized

    @staticmethod
    def _normalize_target(target: str) -> str:
        normalized = re.sub(r"\s+", " ", (target or "").strip())
        if not normalized:
            raise ValueError("请输入研究标的")
        if len(normalized) > 120:
            raise ValueError("研究标的不能超过 120 个字符")
        return normalized

    @staticmethod
    def _is_available(root: Optional[Path]) -> bool:
        if root is None:
            return False
        return all((root / name).is_dir() for name in ("skills", "codex-skills", "tools"))

    @staticmethod
    def _build_paths(root: Optional[Path]) -> Dict[str, Optional[Path]]:
        if root is None:
            return {}
        return {
            "skills": root / "skills",
            "codex_skills": root / "codex-skills",
            "codex_prompts": root / "codex-prompts",
            "tools": root / "tools",
            "reports": root / "reports",
        }

    @staticmethod
    def _count_files(directory: Optional[Path], pattern: str) -> int:
        if directory is None or not directory.is_dir():
            return 0
        return sum(1 for path in directory.glob(pattern) if path.is_file())

    def _tool_status(self, root: Optional[Path]) -> List[Dict[str, Any]]:
        tools_dir = root / "tools" if root else None
        tools: List[Dict[str, Any]] = []
        for filename, description in _TOOL_DESCRIPTIONS.items():
            path = tools_dir / filename if tools_dir else None
            tools.append(
                {
                    "id": filename.removesuffix(".py"),
                    "name": filename,
                    "available": bool(path and path.is_file()),
                    "description": description,
                }
            )
        return tools

    @staticmethod
    def _resolve_template_path(root: Path, skill_id: str) -> Tuple[Optional[Path], str]:
        candidates = [
            (root / "codex-prompts" / f"{skill_id}.md", "codex_prompt"),
            (root / "skills" / f"{skill_id}.md", "skill"),
        ]
        for path, source in candidates:
            if path.is_file():
                return path, source
        return None, ""

    @staticmethod
    def _read_template(path: Path) -> str:
        if path.stat().st_size > _MAX_TEMPLATE_BYTES:
            raise ValueError("模板文件过大，拒绝生成草稿")
        return path.read_text(encoding="utf-8")

    @staticmethod
    def _render_template(template: str, target: str) -> str:
        if "$ARGUMENTS" in template:
            return template.replace("$ARGUMENTS", target).strip()
        return f"研究标的：{target}\n\n{template.strip()}".strip()

    def _parse_skill(self, path: Path) -> Dict[str, Any]:
        skill_id = path.stem
        title = skill_id
        summary = ""

        try:
            lines = path.read_text(encoding="utf-8").splitlines()[:_MAX_SKILL_SCAN_LINES]
        except OSError:
            lines = []

        for line in lines:
            text = line.strip()
            if not text:
                continue
            if text.startswith("#"):
                title = re.sub(r"^#+\s*", "", text).strip() or title
                continue
            if not summary and not text.startswith(("---", "|", "- ", "* ", "```")):
                summary = self._clean_summary(text)
                if summary:
                    break

        return {
            "id": skill_id,
            "name": title,
            "summary": summary,
            "category": _SKILL_CATEGORIES.get(skill_id, "other"),
            "recommended": skill_id in _RECOMMENDED_SKILLS,
            "path": str(path),
            "codex_skill_available": (path.parents[1] / "codex-skills" / skill_id / "SKILL.md").is_file(),
            "prompt_available": (path.parents[1] / "codex-prompts" / f"{skill_id}.md").is_file(),
        }

    @staticmethod
    def _clean_summary(value: str) -> str:
        text = re.sub(r"\*\*(.*?)\*\*", r"\1", value)
        text = text.replace("$ARGUMENTS", "输入标的")
        return text[:180]
