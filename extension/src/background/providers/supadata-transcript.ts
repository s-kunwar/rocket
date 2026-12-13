import type { TranscriptProvider } from "@shared/providers";
import type { VideoChapter } from "@shared/types";
import { log } from "@shared/logger";

const logger = log("supadata-transcript");

export class SupadataTranscriptProvider implements TranscriptProvider {
  readonly name = "supadata-transcript";
  private apiKey = "";

  constructor(apiKey?: string) {
    this.apiKey = apiKey || "";
  }

  async getTranscript(videoUrl: string): Promise<{ transcript: string; chapters: VideoChapter[] } | null> {
    if (!this.apiKey) return null;

    const videoId = this.extractYouTubeId(videoUrl);
    if (!videoId) return null;

    try {
      const res = await fetch(
        `https://api.supadata.ai/v1/youtube/transcript?videoId=${videoId}&text=true`,
        { headers: { "x-api-key": this.apiKey } }
      );
      if (!res.ok) {
        logger.warn("Supadata transcript failed", { status: res.status });
        return null;
      }
      const data = await res.json();
      const transcript = typeof data.content === "string" ? data.content : JSON.stringify(data.content || "");
      return { transcript, chapters: [] };
    } catch (e) {
      logger.warn("Supadata transcript error", { error: e instanceof Error ? e.message : String(e) });
      return null;
    }
  }

  private extractYouTubeId(url: string): string | null {
    const m = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([\w-]{11})/);
    return m?.[1] ?? null;
  }
}
