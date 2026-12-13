import type { SSE_EVENT } from '@go-wind/admin-react';

// 与 Go 的已发布事件一一对应，依赖更新时由 typecheck 核对。
type PublishedEvents = {
  Notification: 'notification';
  AIChatChunk: 'ai_chat_chunk';
  AIChatTool: 'ai_chat_tool';
  AgentRun: 'ai_agent_run';
};

type CheckEvents<T extends PublishedEvents> = T;
export type CheckedEvents = CheckEvents<typeof SSE_EVENT>;
