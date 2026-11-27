/**
 * The AI assistants Formy recognises as an acquisition source — the client's
 * one mirror of `App\Service\Acquisition\AiAssistantSources`, where every entry
 * is sourced and the matching rules live (hosts on domain-label boundaries,
 * aliases and app packages exactly). Classification happens on the server;
 * reports use these labels to decide which first-touch sources they may show,
 * and anything on the site that reacts to an assistant visit should read this
 * list rather than start another.
 *
 * `test/unit/ai-assistant-sources-wiring.test.ts` fails if this file and the
 * PHP class drift apart.
 */

export const AI_ASSISTANT_HOSTS = [
  'chatgpt.com', 'chat.openai.com', 'labs.openai.com',
  'perplexity.ai',
  'gemini.google.com', 'bard.google.com', 'notebooklm.google.com',
  'copilot.microsoft.com',
  'claude.ai',
  'chat.deepseek.com',
  'grok.com',
  'meta.ai',
  'chat.mistral.ai',
  'chat.qwen.ai',
  'chatglm.cn',
  'yiyan.baidu.com', 'ai.baidu.com',
  'you.com',
  'duck.ai',
  'iask.ai',
  'app.jasper.ai',
  'app.writesonic.com',
  'chatplus.com', 'chat-gpt.org',
  'doubao.com',
  'kimi.com', 'kimi.moonshot.cn',
  'yuanbao.tencent.com',
]

export const AI_ASSISTANT_SOURCE_ALIASES = [
  'chatgpt', 'openai', 'perplexity', 'gemini', 'copilot', 'claude', 'grok', 'deepseek',
]

export const AI_ASSISTANT_APP_PACKAGES = [
  'com.openai.chatgpt',
  'ai.perplexity.app.android',
  'com.anthropic.claude',
  'com.google.android.apps.bard',
  'com.deepseek.chat',
  'ai.x.grok',
  'ai.mistral.chat',
  'com.facebook.stella',
]

/** Every assistant label a report may show as a source: `AiAssistantSources::publicSources()`. */
export const AI_ASSISTANT_SOURCES = [
  ...AI_ASSISTANT_SOURCE_ALIASES,
  ...AI_ASSISTANT_HOSTS,
  ...AI_ASSISTANT_APP_PACKAGES,
]
