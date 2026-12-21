import { randomUUID } from 'node:crypto';
import { prop } from './util.js';

// 把一个提示作为「系统外带提醒」注入会话，通知模型（不当作用户输入）。
export function injectText(exec, text) {
  const agent = prop(exec, 'agent');
  if (!agent) return;
  // dsh-session 要求消息带非空 id，否则整条日志在重开时被拒（dsh-remote issue #75）。
  // 用 <system-reminder> 包裹，让模型把它识别为系统外带提示而非用户输入（dsh-remote 同款做法）。
  const msg = {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: `<system-reminder>${text}</system-reminder>` }],
    source: { kind: 'dsh-auto-installer' },
  };
  if (prop(agent, 'inbox') && typeof agent.inbox.prepend === 'function') {
    try { agent.inbox.prepend('next-step', msg); return; } catch {}
  }
  if (typeof agent.followup === 'function') { try { agent.followup(msg); return; } catch {} }
  if (typeof agent.inject === 'function') { try { agent.inject(msg); } catch {} }
}
