import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const address = 'http://127.0.0.1:18081';
let starting;
async function ready() {
  try {
    const res = await fetch(address + '/v1/models', { signal: AbortSignal.timeout(1200) });
    return res.ok && (await res.json()).data?.some(m => m.id === 'aiducate-qwen');
  } catch {
    return false;
  }
}
async function start() {
  if (await ready()) return;
  const dir = process.env.AIDUCATE_AI_DIR;
  const child = spawn(join(dir, 'runtime', 'llama-server.exe'), [
    '-m', join(dir, 'qwen.gguf'), '--alias', 'aiducate-qwen',
    '--host', '127.0.0.1', '--port', '18081', '-c', '8192', '-np', '1',
    '--device', 'Vulkan1', '-ngl', '99', '--jinja', '--reasoning', 'off', '--no-webui'
  ], { detached: true, windowsHide: true, stdio: 'ignore' });
  let failed = false;
  child.once('error', () => { failed = true; });
  child.unref();
  for (let n = 0; n < 150; n++) {
    await delay(500);
    if (failed || child.exitCode !== null) throw Error('Local AI startup failed');
    if (await ready()) return;
  }
  child.kill();
  throw Error('Local AI startup timeout');
}
export async function localChat({system,messages,maxTokens,json}) {
  starting ??= start().finally(() => { starting = undefined; });
  await starting;
  const quiz = json && system.includes('answerText');
  const schema = {type:'object',required:['questions'],properties:{
    questions:{type:'array',items:{type:'object',required:['prompt','options','answerText'],properties:{
      prompt:{type:'string'},options:{type:'array',minItems:4,maxItems:4,items:{type:'string'}},answerText:{type:'string'}
    },additionalProperties:false}}
  },additionalProperties:false};
  const response = await fetch(address + '/v1/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(100000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'aiducate-qwen', messages: quiz ? [{role:'user',content:messages.at(-1).content + '\n' + system + '\n' + messages.at(-1).content.slice(0,230) + '\n/no_think'}] : [{role:'system',content:system + '\n/no_think'},...messages],
      temperature: json ? 0.25 : 0.6, max_tokens: maxTokens,
      ...(json ? { response_format: quiz ? {type:'json_schema',json_schema:{name:'quiz',strict:true,schema}} : { type: 'json_object' } } : {})
    })
  });
  if (!response.ok) throw Error('Local model status ' + response.status);
  const text = (await response.json()).choices?.[0]?.message?.content?.trim();
  if (!text) throw Error('No local model output');
  if (json) JSON.parse(text);
  return {text,usedAi:true,model:'Qwen3-4B'};
}


