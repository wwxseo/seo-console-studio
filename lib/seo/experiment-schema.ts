import { actions, evidence } from './review-model';
const text = (maxLength: number) => ({ type: 'string', maxLength });
const category = { type: 'string', enum: actions };
export const metric = {
  ...text(80),
  enum: [
    ...new Set([
      ...Object.values(evidence).flat(),
      '点击',
      '展示',
      'CTR',
      '平均排名',
      '会话',
      '互动率',
      '联系率',
      '跨路径率',
      '开始填表',
      '提交表单',
    ]),
  ],
};
export const fields = {
  change_kind: category,
  target_keyword: text(120),
  hypothesis: text(500),
  verification_metric: metric,
  source_action_id: text(2200),
};
export const recordReviewTool = {
  name: 'record_note_review',
  description:
    '保存本站笔记复盘。done 结案，watch 观察14天，later 延期7天，save 保存。实测指标需同时给出前后值。仅限已授权的写操作。',
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['site_url', 'note_id', 'mode', 'kind', 'conclusion'],
    properties: {
      site_url: text(520),
      note_id: { type: 'integer', minimum: 1 },
      mode: { type: 'string', enum: ['done', 'watch', 'later', 'save'] },
      kind: category,
      conclusion: text(1500),
      keyword: text(120),
      measure: { type: 'string', enum: Object.values(evidence).flat() },
      first: { type: 'number', minimum: 0 },
      last: { type: 'number', minimum: 0 },
    },
  },
};
