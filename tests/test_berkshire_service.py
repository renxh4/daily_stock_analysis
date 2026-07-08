# -*- coding: utf-8 -*-
from pathlib import Path
from unittest.mock import Mock, patch

import pytest

from src.llm.generation_backend import GenerationResult
from src.services.berkshire_service import AI_BERKSHIRE_HOME_ENV, BerkshireService


def _make_berkshire_repo(root: Path) -> Path:
    (root / "skills").mkdir(parents=True)
    (root / "codex-skills" / "investment-checklist").mkdir(parents=True)
    (root / "codex-prompts").mkdir(parents=True)
    (root / "tools").mkdir(parents=True)
    (root / "reports").mkdir(parents=True)
    (root / "skills" / "investment-checklist.md").write_text(
        "# 巴菲特价值投资买入前 Checklist\n\n对 $ARGUMENTS 执行买入前 Checklist 分析。\n",
        encoding="utf-8",
    )
    (root / "codex-skills" / "investment-checklist" / "SKILL.md").write_text(
        "# skill\n",
        encoding="utf-8",
    )
    (root / "codex-prompts" / "investment-checklist.md").write_text(
        "# prompt\n\n对 $ARGUMENTS 做买入前检查。\n",
        encoding="utf-8",
    )
    (root / "tools" / "financial_rigor.py").write_text("# tool\n", encoding="utf-8")
    (root / "reports" / "sample.md").write_text("# report\n", encoding="utf-8")
    return root


def test_berkshire_status_auto_discovers_sibling_repo(tmp_path, monkeypatch):
    monkeypatch.delenv(AI_BERKSHIRE_HOME_ENV, raising=False)
    dsa_root = tmp_path / "daily_stock_analysis"
    dsa_root.mkdir()
    berkshire_root = _make_berkshire_repo(tmp_path / "ai-berkshire")

    status = BerkshireService(repo_root=dsa_root).status()

    assert status["available"] is True
    assert status["source"] == "sibling"
    assert status["home"] == str(berkshire_root)
    assert status["skill_count"] == 1
    assert status["prompt_count"] == 1
    assert status["tool_count"] == 1
    assert status["report_count"] == 1
    assert status["warnings"] == []


def test_berkshire_env_path_takes_precedence(tmp_path, monkeypatch):
    dsa_root = tmp_path / "daily_stock_analysis"
    dsa_root.mkdir()
    _make_berkshire_repo(tmp_path / "ai-berkshire")
    configured_root = _make_berkshire_repo(tmp_path / "custom-berkshire")
    monkeypatch.setenv(AI_BERKSHIRE_HOME_ENV, str(configured_root))

    overview = BerkshireService(repo_root=dsa_root).overview()

    assert overview["status"]["available"] is True
    assert overview["status"]["source"] == "env"
    assert overview["status"]["home"] == str(configured_root)
    assert overview["recommended"][0]["id"] == "investment-checklist"
    assert overview["recommended"][0]["summary"] == "对 输入标的 执行买入前 Checklist 分析。"


def test_berkshire_status_reports_missing_repo(tmp_path, monkeypatch):
    monkeypatch.delenv(AI_BERKSHIRE_HOME_ENV, raising=False)
    dsa_root = tmp_path / "daily_stock_analysis"
    dsa_root.mkdir()

    status = BerkshireService(repo_root=dsa_root).status()

    assert status["available"] is False
    assert status["configured"] is False
    assert status["source"] == "not_configured"
    assert status["skill_count"] == 0
    assert status["warnings"]


def test_berkshire_research_draft_uses_codex_prompt(tmp_path, monkeypatch):
    dsa_root = tmp_path / "daily_stock_analysis"
    dsa_root.mkdir()
    configured_root = _make_berkshire_repo(tmp_path / "custom-berkshire")
    monkeypatch.setenv(AI_BERKSHIRE_HOME_ENV, str(configured_root))

    draft = BerkshireService(repo_root=dsa_root).research_draft(
        skill_id="investment-checklist",
        target="雅克科技 002409",
    )

    assert draft["skill_id"] == "investment-checklist"
    assert draft["skill_name"] == "巴菲特价值投资买入前 Checklist"
    assert draft["target"] == "雅克科技 002409"
    assert draft["template_source"] == "codex_prompt"
    assert "对 雅克科技 002409 做买入前检查" in draft["prompt"]
    assert "$ARGUMENTS" not in draft["prompt"]
    assert draft["warnings"]


def test_berkshire_research_draft_falls_back_to_skill_template(tmp_path, monkeypatch):
    dsa_root = tmp_path / "daily_stock_analysis"
    dsa_root.mkdir()
    configured_root = _make_berkshire_repo(tmp_path / "custom-berkshire")
    (configured_root / "codex-prompts" / "investment-checklist.md").unlink()
    monkeypatch.setenv(AI_BERKSHIRE_HOME_ENV, str(configured_root))

    draft = BerkshireService(repo_root=dsa_root).research_draft(
        skill_id="investment-checklist",
        target="腾讯",
    )

    assert draft["template_source"] == "skill"
    assert "对 腾讯 执行买入前 Checklist 分析" in draft["prompt"]


def test_berkshire_research_draft_rejects_invalid_skill_id(tmp_path, monkeypatch):
    dsa_root = tmp_path / "daily_stock_analysis"
    dsa_root.mkdir()
    configured_root = _make_berkshire_repo(tmp_path / "custom-berkshire")
    monkeypatch.setenv(AI_BERKSHIRE_HOME_ENV, str(configured_root))

    with pytest.raises(ValueError, match="skill_id"):
        BerkshireService(repo_root=dsa_root).research_draft(
            skill_id="../investment-checklist",
            target="腾讯",
        )


def test_berkshire_run_skill_uses_codex_cli_backend(tmp_path, monkeypatch):
    dsa_root = tmp_path / "daily_stock_analysis"
    dsa_root.mkdir()
    configured_root = _make_berkshire_repo(tmp_path / "custom-berkshire")
    monkeypatch.setenv(AI_BERKSHIRE_HOME_ENV, str(configured_root))
    progress_events = []
    backend_instance = Mock()
    backend_instance.get_config_error.return_value = None
    backend_instance.generate.return_value = GenerationResult(
        text="# 研究结论\n\n可以继续跟踪。",
        model="codex_cli",
        provider="codex_cli",
        backend="codex_cli",
        usage={"usage_available": False},
        diagnostics={"preset_id": "codex_cli", "output_source": "output_last_message"},
    )

    with patch("src.services.berkshire_service.get_config", return_value=object()), \
            patch("src.services.berkshire_service.LocalCliGenerationBackend", return_value=backend_instance):
        result = BerkshireService(repo_root=dsa_root).run_skill(
            skill_id="investment-checklist",
            target="雅克科技 002409",
            progress_callback=lambda progress, message: progress_events.append((progress, message)),
        )

    backend_instance.generate.assert_called_once()
    prompt_arg = backend_instance.generate.call_args.args[0]
    assert "雅克科技 002409" in prompt_arg
    assert result["output"] == "# 研究结论\n\n可以继续跟踪。"
    assert result["backend"] == "codex_cli"
    assert result["diagnostics"] == {"preset_id": "codex_cli", "output_source": "output_last_message"}
    assert progress_events[0][0] == 20
    assert progress_events[-1][0] == 95
