import type { VisionProvider } from "@shared/providers";
import type { InkJudgement, NotebookReading, VisionProviderConfig } from "@shared/types";
import { log } from "@shared/logger";

const logger = log("gemini-vision");

export class GeminiVisionProvider implements VisionProvider {
  readonly name = "gemini-vision";
  private config: VisionProviderConfig | null = null;

  constructor(config?: VisionProviderConfig) {
    this.config = config || null;
  }

  private async callGemini(prompt: string, imageDataUrl?: string, taskImage?: string): Promise<string> {
    const apiKey = this.config?.apiKey || "";
    const model = this.config?.model || "gemini-3.8-flash";
    if (!apiKey) throw new Error("GEMINI_API_KEY is not configured.");

    const parts: Array<Record<string, unknown>> = [{ text: prompt }];
    const addImage = (dataUrl?: string) => {
      if (!dataUrl) return;
      const match = dataUrl.match(/^data:image\/(\w+);base64,(.*)$/);
      if (match) parts.push({ inline_data: { mime_type: `image/${match[1]}`, data: match[2] } });
    };
    addImage(imageDataUrl);
    addImage(taskImage);

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 2048 },
        }),
      }
    );

    if (!res.ok) {
      throw new Error(`Gemini ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
    }

    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Empty Gemini response");
    return text;
  }

  async judgeInk(input: { frame: string; taskImage?: string; taskTitle?: string; taskUrl?: string; previousLines: string[]; reason: string; seq: number }): Promise<InkJudgement> {
    const prompt = `You are judging handwritten student work on a drawing board.
Task: ${input.taskTitle || "unknown"} (${input.taskUrl || ""})
Reason for check: ${input.reason}
Previous lines read: ${input.previousLines.join(" | ")}

Read the handwriting in the board image. Return ONLY JSON:
{"lines": string[], "status": "correct"|"incorrect"|"partial"|"unclear", "confidence": 0-1, "wrongLineBoxes": [{"x":0,"y":0,"width":0,"height":0}], "exactMarkBoxes": [{"x":0,"y":0,"width":0,"height":0}], "solved": boolean, "analogousNote": string?}
Boxes are normalized 0-1 relative to image. Do NOT state the correction or final answer. analogousNote is a safe stall note only.`;
    try {
      const raw = await this.callGemini(prompt, input.frame, input.taskImage);
      const json = raw.match(/\{[\s\S]*\}/)?.[0] || raw;
      const parsed = JSON.parse(json);
      return {
        lines: parsed.lines || [],
        status: parsed.status || "unclear",
        confidence: parsed.confidence || 0,
        wrongLineBoxes: parsed.wrongLineBoxes || [],
        exactMarkBoxes: parsed.exactMarkBoxes || [],
        solved: !!parsed.solved,
        analogousNote: parsed.analogousNote,
      };
    } catch (e) {
      logger.warn("Ink judge failed, returning mock", { error: e instanceof Error ? e.message : String(e) });
      return { lines: input.previousLines, status: "unclear", confidence: 0, wrongLineBoxes: [], exactMarkBoxes: [], solved: false };
    }
  }

  async readNotebook(input: { frame: string; previousLines: string[] }): Promise<NotebookReading> {
    const prompt = `Read handwriting from this webcam photo of a paper notebook. Return ONLY JSON:
{"lines": string[], "paperBounds": {"x":0,"y":0,"width":0,"height":0}, "lineBoxes": [{"x":0,"y":0,"width":0,"height":0}]}
Coordinates normalized 0-1. Previous lines: ${input.previousLines.join(" | ")}`;
    try {
      const raw = await this.callGemini(prompt, input.frame);
      const json = raw.match(/\{[\s\S]*\}/)?.[0] || raw;
      const parsed = JSON.parse(json);
      return {
        lines: parsed.lines || [],
        paperBounds: parsed.paperBounds || { x: 0, y: 0, width: 1, height: 1 },
        lineBoxes: parsed.lineBoxes || [],
      };
    } catch (e) {
      logger.warn("Notebook read failed, returning mock", { error: e instanceof Error ? e.message : String(e) });
      return { lines: input.previousLines, paperBounds: { x: 0, y: 0, width: 1, height: 1 }, lineBoxes: [] };
    }
  }

  async nameCharacterRegions(input: { numberedImage: string; regions: Array<{ id: number; size: number }>; photo?: string; hint?: string }): Promise<Record<number, { name: string; color: string }>> {
    const prompt = `Name and color each numbered region in this image. Regions: ${input.regions.map((r) => r.id).join(", ")}. ${input.hint || ""}
Return ONLY JSON: {"1": {"name": "ear", "color": "#ff0000"}, ...}`;
    try {
      const raw = await this.callGemini(prompt, input.numberedImage, input.photo);
      const json = raw.match(/\{[\s\S]*\}/)?.[0] || raw;
      const parsed = JSON.parse(json);
      const out: Record<number, { name: string; color: string }> = {};
      for (const [k, v] of Object.entries(parsed)) {
        out[Number(k)] = v as { name: string; color: string };
      }
      return out;
    } catch (e) {
      logger.warn("Character naming failed", { error: e instanceof Error ? e.message : String(e) });
      return {};
    }
  }
}
