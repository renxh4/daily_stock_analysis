import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  Check,
  BrainCircuit,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Database,
  FileText,
  GitBranch,
  Play,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  berkshireApi,
  type BerkshireIntegrationStage,
  type BerkshireOverview,
  type BerkshireResearchDraft,
  type BerkshireSkillRunStatus,
  type BerkshireSkill,
} from '../api/berkshire';
import { getParsedApiError, type ParsedApiError } from '../api/error';
import { ApiErrorAlert, AppPage, Button, Card, EmptyState, InlineAlert, PageHeader, StatCard } from '../components/common';
import { cn } from '../utils/cn';

const DEFAULT_RESEARCH_SKILL_ID = 'investment-checklist';

const CATEGORY_LABELS: Record<string, string> = {
  checklist: '清单复核',
  research: '深度研究',
  data_quality: '数据校验',
  earnings: '财报解读',
  industry: '行业研究',
  screening: '质量筛选',
  portfolio: '组合管理',
  news: '新闻归因',
  thinking: '投资思维',
  publishing: '发布写作',
  other: '其他',
};

const STAGE_LABELS: Record<string, string> = {
  ready: '已接入',
  next: '下一步',
  planned: '规划中',
};

const STAGE_CLASSNAMES: Record<string, string> = {
  ready: 'border-success/30 bg-success/10 text-success',
  next: 'border-cyan/30 bg-cyan/10 text-cyan',
  planned: 'border-border bg-surface-2 text-secondary-text',
};

function formatSource(source: string): string {
  if (source === 'env') {
    return '环境变量';
  }
  if (source === 'sibling') {
    return '同级仓库';
  }
  return '未配置';
}

function skillGroups(skills: BerkshireSkill[]): Array<[string, BerkshireSkill[]]> {
  const groups = new Map<string, BerkshireSkill[]>();
  skills.forEach((skill) => {
    const label = CATEGORY_LABELS[skill.category] ?? CATEGORY_LABELS.other;
    groups.set(label, [...(groups.get(label) ?? []), skill]);
  });
  return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b, 'zh-CN'));
}

const StagePill: React.FC<{ stage: BerkshireIntegrationStage }> = ({ stage }) => (
  <span className={cn(
    'inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-xs font-medium',
    STAGE_CLASSNAMES[stage.status] ?? STAGE_CLASSNAMES.planned,
  )}>
    {STAGE_LABELS[stage.status] ?? stage.status}
  </span>
);

const SkillRow: React.FC<{ skill: BerkshireSkill }> = ({ skill }) => (
  <div className="rounded-lg border border-border/70 bg-card/65 p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold text-foreground">{skill.name}</h3>
          {skill.recommended ? (
            <span className="rounded-full border border-cyan/30 bg-cyan/10 px-2 py-0.5 text-xs font-medium text-cyan">
              推荐
            </span>
          ) : null}
        </div>
        <p className="mt-2 text-sm leading-6 text-secondary-text">{skill.summary || '暂无摘要'}</p>
      </div>
      <span className="rounded-full border border-border/70 bg-surface-2 px-2.5 py-1 text-xs text-secondary-text">
        {CATEGORY_LABELS[skill.category] ?? CATEGORY_LABELS.other}
      </span>
    </div>
    <div className="mt-3 flex flex-wrap gap-2 text-xs">
      <span className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-1',
        skill.codexSkillAvailable ? 'border-success/30 bg-success/10 text-success' : 'border-border text-secondary-text',
      )}>
        <BookOpenCheck className="h-3.5 w-3.5" />
        Codex skill
      </span>
      <span className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-1',
        skill.promptAvailable ? 'border-success/30 bg-success/10 text-success' : 'border-border text-secondary-text',
      )}>
        <FileText className="h-3.5 w-3.5" />
        Prompt
      </span>
    </div>
  </div>
);

const BerkshirePage: React.FC = () => {
  const navigate = useNavigate();
  const [overview, setOverview] = useState<BerkshireOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ParsedApiError | null>(null);
  const [selectedSkillId, setSelectedSkillId] = useState(DEFAULT_RESEARCH_SKILL_ID);
  const [researchTarget, setResearchTarget] = useState('');
  const [draft, setDraft] = useState<BerkshireResearchDraft | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftError, setDraftError] = useState<ParsedApiError | null>(null);
  const [copied, setCopied] = useState(false);
  const [skillRun, setSkillRun] = useState<BerkshireSkillRunStatus | null>(null);
  const [skillRunSubmitting, setSkillRunSubmitting] = useState(false);
  const [skillRunError, setSkillRunError] = useState<ParsedApiError | null>(null);
  const [copiedResult, setCopiedResult] = useState(false);
  const requestSeqRef = useRef(0);
  const copyResetTimerRef = useRef<number | null>(null);
  const resultCopyResetTimerRef = useRef<number | null>(null);
  const skillRunPollTimerRef = useRef<number | null>(null);

  const loadOverview = useCallback(async () => {
    const requestSeq = requestSeqRef.current + 1;
    requestSeqRef.current = requestSeq;
    setLoading(true);
    setError(null);
    try {
      const data = await berkshireApi.getOverview();
      if (requestSeq === requestSeqRef.current) {
        setOverview(data);
      }
    } catch (err) {
      if (requestSeq === requestSeqRef.current) {
        setError(getParsedApiError(err));
      }
    } finally {
      if (requestSeq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadOverview();
    return () => {
      requestSeqRef.current += 1;
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
      if (resultCopyResetTimerRef.current !== null) {
        window.clearTimeout(resultCopyResetTimerRef.current);
      }
      if (skillRunPollTimerRef.current !== null) {
        window.clearTimeout(skillRunPollTimerRef.current);
      }
    };
  }, [loadOverview]);

  useEffect(() => {
    if (!overview?.skills.length) {
      return;
    }
    if (overview.skills.some((skill) => skill.id === selectedSkillId)) {
      return;
    }
    setSelectedSkillId(overview.recommended[0]?.id ?? overview.skills[0].id);
  }, [overview, selectedSkillId]);

  const handleCreateDraft = useCallback(async () => {
    const target = researchTarget.trim();
    if (!target) {
      setDraftError({
        title: '研究标的为空',
        message: '请输入股票代码、公司名称或组合名称。',
        rawMessage: 'empty target',
        category: 'missing_params',
      });
      return;
    }
    setDraftLoading(true);
    setDraftError(null);
    setCopied(false);
    try {
      const data = await berkshireApi.createResearchDraft({
        skillId: selectedSkillId,
        target,
      });
      setDraft(data);
    } catch (err) {
      setDraftError(getParsedApiError(err));
    } finally {
      setDraftLoading(false);
    }
  }, [researchTarget, selectedSkillId]);

  const clearSkillRunPollTimer = useCallback(() => {
    if (skillRunPollTimerRef.current !== null) {
      window.clearTimeout(skillRunPollTimerRef.current);
      skillRunPollTimerRef.current = null;
    }
  }, []);

  const pollSkillRun = useCallback(async (taskId: string) => {
    clearSkillRunPollTimer();
    try {
      const status = await berkshireApi.getSkillRunStatus(taskId);
      setSkillRun(status);
      if (status.status === 'pending' || status.status === 'processing') {
        skillRunPollTimerRef.current = window.setTimeout(() => {
          void pollSkillRun(taskId);
        }, 2000);
      }
    } catch (err) {
      setSkillRunError(getParsedApiError(err));
    }
  }, [clearSkillRunPollTimer]);

  const handleRunSkill = useCallback(async () => {
    const target = researchTarget.trim();
    if (!target) {
      setSkillRunError({
        title: '研究标的为空',
        message: '请输入股票代码、公司名称或组合名称。',
        rawMessage: 'empty target',
        category: 'missing_params',
      });
      return;
    }
    clearSkillRunPollTimer();
    setSkillRunSubmitting(true);
    setSkillRunError(null);
    setCopiedResult(false);
    try {
      const accepted = await berkshireApi.startSkillRun({
        skillId: selectedSkillId,
        target,
      });
      setSkillRun({
        taskId: accepted.taskId,
        traceId: accepted.traceId,
        status: accepted.status,
        progress: 0,
        message: accepted.message,
        result: null,
      });
      void pollSkillRun(accepted.taskId);
    } catch (err) {
      setSkillRunError(getParsedApiError(err));
    } finally {
      setSkillRunSubmitting(false);
    }
  }, [clearSkillRunPollTimer, pollSkillRun, researchTarget, selectedSkillId]);

  const copyDraft = useCallback(async () => {
    if (!draft?.prompt || !navigator.clipboard?.writeText) {
      return false;
    }
    await navigator.clipboard.writeText(draft.prompt);
    setCopied(true);
    if (copyResetTimerRef.current !== null) {
      window.clearTimeout(copyResetTimerRef.current);
    }
    copyResetTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyResetTimerRef.current = null;
    }, 1800);
    return true;
  }, [draft]);

  const copyAndOpenChat = useCallback(async () => {
    const ok = await copyDraft();
    if (ok) {
      navigate('/chat');
    }
  }, [copyDraft, navigate]);

  const copySkillResult = useCallback(async () => {
    const output = skillRun?.result?.output;
    if (!output || !navigator.clipboard?.writeText) {
      return;
    }
    await navigator.clipboard.writeText(output);
    setCopiedResult(true);
    if (resultCopyResetTimerRef.current !== null) {
      window.clearTimeout(resultCopyResetTimerRef.current);
    }
    resultCopyResetTimerRef.current = window.setTimeout(() => {
      setCopiedResult(false);
      resultCopyResetTimerRef.current = null;
    }, 1800);
  }, [skillRun]);

  const groupedSkills = useMemo(() => skillGroups(overview?.skills ?? []), [overview?.skills]);
  const researchSkillOptions = overview?.skills.filter((skill) => skill.promptAvailable || skill.codexSkillAvailable) ?? [];
  const status = overview?.status;

  return (
    <AppPage>
      <div className="space-y-5">
        <PageHeader
          eyebrow="AI Berkshire"
          title="投研工作台"
          description="把价值投资 skill pack 作为 DSA 的研究增强层，当前页面只读取能力目录和本地工具状态。"
          actions={(
            <button
              type="button"
              className="btn-secondary inline-flex items-center gap-2"
              onClick={() => void loadOverview()}
              disabled={loading}
            >
              <RefreshCw className={cn('h-4 w-4', loading ? 'animate-spin' : '')} />
              刷新
            </button>
          )}
        />

        {error ? <ApiErrorAlert error={error} actionLabel="重试" onAction={() => void loadOverview()} /> : null}

        {loading && !overview ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="h-28 animate-pulse rounded-2xl border border-border/70 bg-card/60" />
            ))}
          </div>
        ) : null}

        {overview ? (
          <>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <StatCard
                label="集成状态"
                value={status?.available ? '可用' : '未就绪'}
                hint={formatSource(status?.source ?? '')}
                icon={status?.available ? <CheckCircle2 className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
                tone={status?.available ? 'success' : 'warning'}
              />
              <StatCard
                label="Skills"
                value={status?.skillCount ?? 0}
                hint={`推荐 ${status?.recommendedSkillCount ?? 0} 个`}
                icon={<BrainCircuit className="h-5 w-5" />}
                tone="primary"
              />
              <StatCard
                label="Prompts"
                value={status?.promptCount ?? 0}
                hint={`Codex skills ${status?.codexSkillCount ?? 0}`}
                icon={<ClipboardCheck className="h-5 w-5" />}
              />
              <StatCard
                label="Tools"
                value={status?.toolCount ?? 0}
                hint={`Reports ${status?.reportCount ?? 0}`}
                icon={<Wrench className="h-5 w-5" />}
              />
            </div>

            {status?.warnings?.length ? (
              <InlineAlert
                variant="warning"
                title="AI Berkshire 未完全就绪"
                message={status.warnings.join('；')}
              />
            ) : (
              <InlineAlert
                variant="success"
                title="只读目录已就绪"
                message="该模块不会执行外部脚本，也不会修改现有选股、报告或持仓数据。"
              />
            )}

            <section className="rounded-2xl border border-border/70 bg-card/75 p-5 shadow-soft-card">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
                <div className="min-w-0 flex-1">
                  <span className="label-uppercase">Draft</span>
                  <h2 className="mt-1 text-lg font-semibold text-foreground">研究任务草稿</h2>
                  <p className="mt-1 text-sm text-secondary-text">选择 AI Berkshire skill，输入标的后生成可复制的研究 prompt。</p>
                </div>
                <form
                  className="grid min-w-0 flex-[1.35] gap-3 md:grid-cols-[minmax(180px,0.75fr)_minmax(180px,1fr)_auto_auto]"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void handleCreateDraft();
                  }}
                >
                  <label className="min-w-0">
                    <span className="text-xs font-medium text-secondary-text">研究类型</span>
                    <select
                      className="mt-1 h-11 w-full rounded-xl border border-border/70 bg-background px-3 text-sm text-foreground outline-none transition-colors focus:border-cyan/60"
                      value={selectedSkillId}
                      onChange={(event) => {
                        setSelectedSkillId(event.target.value);
                        setDraft(null);
                        setDraftError(null);
                        setSkillRun(null);
                        setSkillRunError(null);
                      }}
                    >
                      {researchSkillOptions.map((skill) => (
                        <option key={skill.id} value={skill.id}>{skill.name}</option>
                      ))}
                    </select>
                  </label>
                  <label className="min-w-0">
                    <span className="text-xs font-medium text-secondary-text">标的</span>
                    <input
                      className="mt-1 h-11 w-full rounded-xl border border-border/70 bg-background px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-text focus:border-cyan/60"
                      value={researchTarget}
                      onChange={(event) => {
                        setResearchTarget(event.target.value);
                        setDraftError(null);
                        setSkillRunError(null);
                      }}
                      placeholder="例如 雅克科技 002409"
                      maxLength={120}
                    />
                  </label>
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    className="mt-5 md:mt-[22px]"
                    isLoading={draftLoading}
                    disabled={!status?.available || !researchSkillOptions.length}
                  >
                    生成草稿
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    className="mt-5 md:mt-[22px]"
                    isLoading={skillRunSubmitting}
                    disabled={!status?.available || !researchSkillOptions.length}
                    onClick={() => void handleRunSkill()}
                  >
                    <Play className="h-4 w-4" />
                    运行 skill
                  </Button>
                </form>
              </div>

              {draftError ? (
                <div className="mt-4">
                  <ApiErrorAlert error={draftError} />
                </div>
              ) : null}

              {skillRunError ? (
                <div className="mt-4">
                  <ApiErrorAlert error={skillRunError} />
                </div>
              ) : null}

              {skillRun ? (
                <div className="mt-5 rounded-xl border border-border/70 bg-background/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-foreground">Skill 运行结果</p>
                      <p className="mt-1 text-xs text-secondary-text">
                        任务 {skillRun.taskId.slice(0, 8)} · {skillRun.status} · {skillRun.message || '-'}
                      </p>
                    </div>
                    {skillRun.result?.output ? (
                      <Button variant="secondary" size="sm" onClick={() => void copySkillResult()}>
                        {copiedResult ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                        {copiedResult ? '已复制' : '复制结果'}
                      </Button>
                    ) : null}
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-border/70">
                    <div
                      className={cn(
                        'h-full rounded-full transition-all',
                        skillRun.status === 'failed' ? 'bg-danger' : 'bg-cyan',
                      )}
                      style={{ width: `${Math.max(3, Math.min(100, skillRun.progress || 0))}%` }}
                    />
                  </div>
                  {skillRun.error ? (
                    <p className="mt-3 text-sm text-danger">{skillRun.error}</p>
                  ) : null}
                  {skillRun.result?.output ? (
                    <article className="mt-4 max-h-[640px] overflow-auto rounded-xl border border-border/70 bg-card/75 p-4 text-sm leading-7 text-foreground whitespace-pre-wrap">
                      {skillRun.result.output}
                    </article>
                  ) : (
                    <p className="mt-4 text-sm text-secondary-text">运行完成后，结果会显示在这里。</p>
                  )}
                  {skillRun.result?.diagnostics ? (
                    <p className="mt-3 text-xs text-secondary-text">
                      Backend: {skillRun.result.backend} · Template: {skillRun.result.templateSource}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {draft ? (
                <div className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1fr)_auto]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium text-foreground">{draft.skillName}</span>
                      <span className="rounded-full border border-cyan/25 bg-cyan/10 px-2 py-0.5 text-xs text-cyan">
                        {draft.templateSource === 'codex_prompt' ? 'Codex prompt' : 'Skill'}
                      </span>
                      <span className="text-secondary-text">{draft.promptChars} chars</span>
                    </div>
                    <textarea
                      className="mt-3 h-80 w-full resize-y rounded-xl border border-border/70 bg-background p-4 font-mono text-xs leading-5 text-foreground outline-none focus:border-cyan/60"
                      value={draft.prompt}
                      readOnly
                    />
                    {draft.warnings.length ? (
                      <p className="mt-2 text-xs text-secondary-text">{draft.warnings.join('；')}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-start gap-2 xl:w-40 xl:flex-col">
                    <Button variant="secondary" size="md" className="w-full" onClick={() => void copyDraft()}>
                      {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      {copied ? '已复制' : '复制'}
                    </Button>
                    <Button variant="outline" size="md" className="w-full" onClick={() => void copyAndOpenChat()}>
                      复制并打开问股
                    </Button>
                  </div>
                </div>
              ) : null}
            </section>

            <section className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(360px,0.8fr)]">
              <div className="space-y-5">
                <section className="space-y-4">
                  <div>
                    <span className="label-uppercase">Focus</span>
                    <h2 className="mt-1 text-lg font-semibold text-foreground">推荐研究能力</h2>
                  </div>
                  {overview.recommended.length ? (
                    <div className="grid gap-3">
                      {overview.recommended.map((skill) => <SkillRow key={skill.id} skill={skill} />)}
                    </div>
                  ) : (
                    <EmptyState title="暂无可展示 skill" description="配置 AI_BERKSHIRE_HOME 后可读取外部仓库能力目录。" />
                  )}
                </section>

                <section className="space-y-4">
                  <div>
                    <h2 className="text-lg font-semibold text-foreground">完整 Skill 目录</h2>
                    <p className="mt-1 text-sm text-secondary-text">按研究用途分组，仅展示元数据。</p>
                  </div>
                  {groupedSkills.length ? (
                    groupedSkills.map(([category, skills]) => (
                      <section key={category} className="space-y-3">
                        <div className="flex items-center justify-between gap-3">
                          <h3 className="text-base font-semibold text-foreground">{category}</h3>
                          <span className="text-sm text-secondary-text">{skills.length}</span>
                        </div>
                        <div className="grid gap-3">
                          {skills.map((skill) => <SkillRow key={skill.id} skill={skill} />)}
                        </div>
                      </section>
                    ))
                  ) : (
                    <EmptyState title="暂无 skill 目录" description="未发现 AI Berkshire 仓库或核心目录不完整。" />
                  )}
                </section>
              </div>

              <aside className="space-y-5">
                <section className="space-y-3">
                  <div>
                    <span className="label-uppercase">Roadmap</span>
                    <h2 className="mt-1 text-lg font-semibold text-foreground">整合阶段</h2>
                  </div>
                  <div className="space-y-3">
                    {overview.integrationStages.map((stage) => (
                      <div key={stage.id} className="rounded-lg border border-border/70 bg-surface-2/50 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="font-semibold text-foreground">{stage.name}</h3>
                          <StagePill stage={stage} />
                        </div>
                        <p className="mt-2 text-sm leading-6 text-secondary-text">{stage.description}</p>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="space-y-3">
                  <div>
                    <span className="label-uppercase">Toolkit</span>
                    <h2 className="mt-1 text-lg font-semibold text-foreground">本地工具</h2>
                  </div>
                  <div className="space-y-3">
                    {status?.tools.map((tool) => (
                      <div key={tool.id} className="flex gap-3 rounded-lg border border-border/70 bg-surface-2/50 p-3">
                        <div className={cn(
                          'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                          tool.available ? 'border-success/30 bg-success/10 text-success' : 'border-border text-secondary-text',
                        )}>
                          {tool.available ? <ShieldCheck className="h-4 w-4" /> : <Wrench className="h-4 w-4" />}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">{tool.name}</p>
                          <p className="mt-1 text-xs leading-5 text-secondary-text">{tool.description}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <Card title="仓库来源" subtitle="Source" className="rounded-lg">
                  <div className="space-y-3 text-sm">
                    <div className="flex items-start gap-3">
                      <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-cyan" />
                      <div className="min-w-0">
                        <p className="font-medium text-foreground">{formatSource(status?.source ?? '')}</p>
                        <p className="mt-1 break-all text-secondary-text">{status?.home || 'AI_BERKSHIRE_HOME 未配置'}</p>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <Database className="mt-0.5 h-4 w-4 shrink-0 text-cyan" />
                      <p className="text-secondary-text">DSA 仅读取目录和 Markdown 摘要，不读取密钥文件。</p>
                    </div>
                  </div>
                </Card>
              </aside>
            </section>
          </>
        ) : null}
      </div>
    </AppPage>
  );
};

export default BerkshirePage;
