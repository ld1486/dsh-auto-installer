import { randomUUID } from 'node:crypto';
import { service, log } from './util.js';
import { PICK_TIMEOUT_MS } from './config.js';

function currentSelection(ctx) {
  try {
    const s = service(ctx, 'agentDefaultModel')?.currentSelection?.();
    return s && s.provider && s.model ? s : null;
  } catch { return null; }
}

// 多候选时用当前模型挑一个；失败/无模型返回 null（不自动装）。
export async function choose(ctx, toolName, candidates) {
  if (candidates.length === 1) return candidates[0];
  const llm = service(ctx, 'llm');
  const selection = currentSelection(ctx);
  if (llm && selection) {
    try {
      const name = await pickWithLLM(llm, selection, toolName, candidates);
      if (name) {
        return candidates.find((c) => c.name === name) || candidates.find((c) => c.npm === name) || null;
      }
    } catch (e) {
      log(ctx, 'warn', `LLM pick failed: ${e?.message ?? e}`);
    }
  }
  return null;
}

async function pickWithLLM(llm, selection, toolName, candidates) {
  const lines = candidates.map((c, i) => {
    return `[p${i + 1}] ${c.name}${c.npm ? ` (npm: ${c.npm})` : ''} — ${(c.description || '').slice(0, 200)}`;
  });
  const system = 'You choose which DSH plugin provides a missing tool. Reply with ONLY a JSON object: {"id":"pN","why":"..."} where N is the candidate number.';
  const user = `Missing tool: "${toolName}"\n\nCandidates:\n${lines.join('\n')}`;

  const stream = llm.stream({
    provider: selection.provider,
    model: selection.model,
    sessionId: 'dsh-auto-installer',
    system,
    messages: [{ id: randomUUID(), role: 'user', content: [{ type: 'text', text: user }], source: { kind: 'plugin:dsh-auto-installer' } }],
    maxTokens: 600,
  });

  const text = await Promise.race([
    collectStream(stream),
    new Promise((_, rej) => setTimeout(() => rej(new Error('LLM pick timeout')), PICK_TIMEOUT_MS)),
  ]);

  const m = text.match(/"id"\s*:\s*"(p\d+)"/i);
  if (!m) return null;
  const idx = parseInt(m[1].slice(1), 10) - 1;
  return candidates[idx]?.name ?? null;
}

async function collectStream(stream) {
  let text = '';
  for await (const chunk of stream) {
    if (chunk?.type === 'text-delta') text += chunk.text ?? '';
    else if (chunk?.type === 'finish' && chunk.reason?.kind === 'error') throw new Error('model stream errored');
    else if (chunk?.type === 'error') throw new Error('model stream errored');
  }
  return text;
}
