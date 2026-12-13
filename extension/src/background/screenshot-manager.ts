import { log } from "@shared/logger";

const logger = log("screenshot");

export interface CaptureOptions {
  format?: "jpeg" | "png";
  quality?: number;
  maxWidth?: number;
}

export class ScreenshotManager {
  async captureTab(tabId: number, options: CaptureOptions = {}): Promise<string> {
    const format = options.format || "jpeg";
    const quality = options.quality ?? 70;
    const dataUrl = await chrome.tabs.captureVisibleTab(undefined, { format, quality });
    if (options.maxWidth) {
      return this.resizeDataUrl(dataUrl, options.maxWidth);
    }
    return dataUrl;
  }

  async captureWindow(windowId: number, options: CaptureOptions = {}): Promise<string> {
    const format = options.format || "jpeg";
    const quality = options.quality ?? 70;
    return chrome.tabs.captureVisibleTab(windowId, { format, quality });
  }

  private resizeDataUrl(dataUrl: string, maxWidth: number): Promise<string> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        if (img.width <= maxWidth) {
          resolve(dataUrl);
          return;
        }
        const scale = maxWidth / img.width;
        const canvas = document.createElement("canvas");
        canvas.width = maxWidth;
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.7));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }
}
