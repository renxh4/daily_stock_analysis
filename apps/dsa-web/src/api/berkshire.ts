import apiClient from './index';
import { toCamelCase } from './utils';

export type BerkshireTool = {
  id: string;
  name: string;
  available: boolean;
  description: string;
};

export type BerkshireStatus = {
  available: boolean;
  configured: boolean;
  source: string;
  home: string;
  skillCount: number;
  codexSkillCount: number;
  promptCount: number;
  toolCount: number;
  reportCount: number;
  recommendedSkillCount: number;
  tools: BerkshireTool[];
  warnings: string[];
};

export type BerkshireSkill = {
  id: string;
  name: string;
  summary: string;
  category: string;
  recommended: boolean;
  path: string;
  codexSkillAvailable: boolean;
  promptAvailable: boolean;
};

export type BerkshireIntegrationStage = {
  id: string;
  name: string;
  status: 'ready' | 'next' | 'planned' | string;
  description: string;
};

export type BerkshireOverview = {
  status: BerkshireStatus;
  skills: BerkshireSkill[];
  recommended: BerkshireSkill[];
  integrationStages: BerkshireIntegrationStage[];
};

export type BerkshireResearchDraft = {
  skillId: string;
  skillName: string;
  target: string;
  prompt: string;
  templateSource: string;
  templatePath: string;
  promptChars: number;
  warnings: string[];
};

export type BerkshireSkillRunAccepted = {
  taskId: string;
  traceId: string;
  status: string;
  message: string;
  skillId: string;
  target: string;
};

export type BerkshireSkillRunStatus = {
  taskId: string;
  traceId: string;
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'cancel_requested' | 'cancelled' | string;
  progress: number;
  message?: string | null;
  error?: string | null;
  result?: {
    skillId: string;
    skillName: string;
    target: string;
    output: string;
    backend: string;
    provider: string;
    model: string;
    usage?: Record<string, unknown>;
    templateSource: string;
    templatePath: string;
    prompt: string;
    diagnostics?: Record<string, unknown>;
  } | null;
};

export const berkshireApi = {
  async getOverview(): Promise<BerkshireOverview> {
    const response = await apiClient.get('/api/v1/berkshire/overview');
    return toCamelCase<BerkshireOverview>(response.data);
  },

  async getStatus(): Promise<BerkshireStatus> {
    const response = await apiClient.get('/api/v1/berkshire/status');
    return toCamelCase<BerkshireStatus>(response.data);
  },

  async getSkills(): Promise<{ available: boolean; skills: BerkshireSkill[]; skillCount: number; recommended: BerkshireSkill[] }> {
    const response = await apiClient.get('/api/v1/berkshire/skills');
    return toCamelCase(response.data);
  },

  async createResearchDraft(params: { skillId: string; target: string }): Promise<BerkshireResearchDraft> {
    const response = await apiClient.post('/api/v1/berkshire/research-draft', {
      skill_id: params.skillId,
      target: params.target,
    });
    return toCamelCase<BerkshireResearchDraft>(response.data);
  },

  async startSkillRun(params: { skillId: string; target: string }): Promise<BerkshireSkillRunAccepted> {
    const response = await apiClient.post('/api/v1/berkshire/skill-runs', {
      skill_id: params.skillId,
      target: params.target,
    });
    return toCamelCase<BerkshireSkillRunAccepted>(response.data);
  },

  async getSkillRunStatus(taskId: string): Promise<BerkshireSkillRunStatus> {
    const response = await apiClient.get(`/api/v1/berkshire/skill-runs/${taskId}`);
    return toCamelCase<BerkshireSkillRunStatus>(response.data);
  },
};
