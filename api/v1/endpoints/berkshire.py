# -*- coding: utf-8 -*-
"""AI Berkshire read-only integration routes."""

from __future__ import annotations

import uuid
from typing import Any, Dict

from fastapi import APIRouter
from pydantic import BaseModel, Field

from api.v1.errors import api_error

from src.services.berkshire_service import BerkshireService
from src.services.task_queue import TaskStatus as QueueTaskStatus
from src.services.task_queue import get_task_queue

router = APIRouter()


class BerkshireResearchDraftRequest(BaseModel):
    skill_id: str = Field(..., min_length=1, max_length=80)
    target: str = Field(..., min_length=1, max_length=120)


class BerkshireSkillRunAccepted(BaseModel):
    task_id: str
    trace_id: str
    status: str = "pending"
    message: str
    skill_id: str
    target: str


class BerkshireSkillRunStatus(BaseModel):
    task_id: str
    trace_id: str
    status: str
    progress: int = 0
    message: str | None = None
    error: str | None = None
    result: Dict[str, Any] | None = None


def _service() -> BerkshireService:
    return BerkshireService()


def _skill_run_not_found(task_id: str):
    return api_error(
        404,
        "berkshire_skill_run_not_found",
        f"AI Berkshire skill 运行任务 {task_id} 不存在或已过期",
    )


@router.get("/status")
def berkshire_status() -> Dict[str, Any]:
    return _service().status()


@router.get("/skills")
def berkshire_skills() -> Dict[str, Any]:
    return _service().skills()


@router.get("/overview")
def berkshire_overview() -> Dict[str, Any]:
    return _service().overview()


@router.post("/research-draft")
def berkshire_research_draft(request: BerkshireResearchDraftRequest) -> Dict[str, Any]:
    try:
        return _service().research_draft(skill_id=request.skill_id, target=request.target)
    except ValueError as exc:
        raise api_error(400, "berkshire_research_draft_invalid", str(exc)) from exc


@router.post("/skill-runs", status_code=202, response_model=BerkshireSkillRunAccepted)
def berkshire_start_skill_run(request: BerkshireResearchDraftRequest) -> BerkshireSkillRunAccepted:
    service = _service()
    try:
        draft = service.research_draft(skill_id=request.skill_id, target=request.target)
    except ValueError as exc:
        raise api_error(400, "berkshire_skill_run_invalid", str(exc)) from exc

    task_queue = get_task_queue()
    task_id = uuid.uuid4().hex

    def run_skill() -> Dict[str, Any]:
        return service.run_skill(
            skill_id=draft["skill_id"],
            target=draft["target"],
            progress_callback=lambda progress, message: task_queue.update_task_progress(
                task_id,
                progress,
                message,
            ),
        )

    task = task_queue.submit_background_task(
        run_skill,
        stock_code="berkshire_skill",
        stock_name=f"{draft['skill_name']} / {draft['target']}",
        report_type="berkshire_skill_run",
        message="AI Berkshire skill 运行任务已提交",
        task_id=task_id,
        trace_id=task_id,
    )
    return BerkshireSkillRunAccepted(
        task_id=task.task_id,
        trace_id=task.trace_id or task.task_id,
        status=task.status.value if isinstance(task.status, QueueTaskStatus) else str(task.status),
        message=task.message or "AI Berkshire skill 运行任务已提交",
        skill_id=draft["skill_id"],
        target=draft["target"],
    )


@router.get("/skill-runs/{task_id}", response_model=BerkshireSkillRunStatus)
def berkshire_skill_run_status(task_id: str) -> BerkshireSkillRunStatus:
    task = get_task_queue().get_task(task_id)
    if task is None or task.report_type != "berkshire_skill_run":
        raise _skill_run_not_found(task_id)

    result = task.result if task.status == QueueTaskStatus.COMPLETED and isinstance(task.result, dict) else None
    return BerkshireSkillRunStatus(
        task_id=task.task_id,
        trace_id=task.trace_id or task.task_id,
        status=task.status.value if isinstance(task.status, QueueTaskStatus) else str(task.status),
        progress=task.progress,
        message=task.message,
        error=task.error,
        result=result,
    )
