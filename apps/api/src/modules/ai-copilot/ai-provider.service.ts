import { Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma.service';
import { resolveAiConfig, type AiConfig } from '../../common/config/ai-config';

@Injectable()
export class AiProviderService {
  constructor(@Optional() private readonly prisma?: PrismaService) {}

  async getConfig(): Promise<Required<Pick<AiConfig, 'provider' | 'enabledForSeo' | 'enabledForSearch'>> & AiConfig> {
    return resolveAiConfig(this.prisma?.setting);
  }

  isExternalConfigured(config: AiConfig): boolean {
    return Boolean(config.provider && config.provider !== 'local' && config.apiKey);
  }

  /** Generate completion via configured LLM provider (OpenAI / OpenAI-compatible / Gemini).
   * Returns null when local mode or request fails, so callers fall back cleanly. */
  async complete(
    prompt: string,
    options?: { systemPrompt?: string; jsonMode?: boolean; timeoutMs?: number },
  ): Promise<{ text: string; source: 'ai' | 'local'; model?: string } | null> {
    const config = await this.getConfig();
    if (!this.isExternalConfigured(config)) return null;
    const timeoutMs = options?.timeoutMs ?? 12_000;
    const systemPrompt =
      options?.systemPrompt ??
      'تو دستیار تخصصی فروشگاه لوازم یدکی خودرو سلیم وند هستی. همیشه فارسی روان، دقیق، کوتاه و حرفه‌ای پاسخ بده.';

    try {
      if (config.provider === 'gemini') {
        const model = config.model || 'gemini-1.5-flash';
        const baseUrl = (config.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
        const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.apiKey!)}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\n${prompt}` }] }],
              generationConfig: {
                temperature: 0.4,
                maxOutputTokens: 800,
                ...(options?.jsonMode ? { responseMimeType: 'application/json' } : {}),
              },
            }),
          });
          if (!response.ok) return null;
          const body = (await response.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
          return text ? { text, source: 'ai', model } : null;
        } finally {
          clearTimeout(timer);
        }
      }

      // OpenAI or OpenAI-compatible (e.g. AvalAI / Liara / Groq / OpenRouter / local vLLM)
      const baseUrl = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
      const model = config.model || 'gpt-4o-mini';
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.apiKey}`,
          },
          signal: controller.signal,
          body: JSON.stringify({
            model,
            temperature: 0.4,
            max_tokens: 800,
            ...(options?.jsonMode ? { response_format: { type: 'json_object' } } : {}),
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: prompt },
            ],
          }),
        });
        if (!response.ok) return null;
        const body = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = body.choices?.[0]?.message?.content?.trim();
        return text ? { text, source: 'ai', model } : null;
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return null;
    }
  }

  /** Probe the configured AI provider from Settings so the operator gets instant feedback. */
  async testConnection(): Promise<{
    ok: boolean;
    provider: string;
    mode: 'ai' | 'local';
    model?: string;
    reply: string;
  }> {
    const config = await this.getConfig();
    if (!this.isExternalConfigured(config)) {
      return {
        ok: true,
        provider: 'local',
        mode: 'local',
        reply: 'موتور هوشمند داخلی فارسی فعال و آماده است (بدون نیاز به کلید خارجی).',
      };
    }
    const res = await this.complete('فقط بنویس: اتصال موفق', {
      timeoutMs: 8_000,
      systemPrompt: 'یک کلمه فارسی کوتاه در پاسخ به تست اتصال بنویس.',
    });
    if (!res) {
      return {
        ok: false,
        provider: config.provider ?? 'local',
        mode: 'local',
        model: config.model,
        reply: 'ارتباط با سرویس هوش مصنوعی برقرار نشد؛ کلید API و آدرس سرویس را بررسی کنید (سیستم همچنان با موتور داخلی فعال است).',
      };
    }
    return {
      ok: true,
      provider: config.provider ?? 'openai',
      mode: 'ai',
      model: res.model,
      reply: `اتصال با موفقیت برقرار شد (${res.model ?? config.provider}). پاسخ آزمایشی: ${res.text.slice(0, 80)}`,
    };
  }
}
