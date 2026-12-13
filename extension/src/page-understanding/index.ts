import type { PageSummary, ElementInfo, Rect, Point, ElementState } from "@shared/types";
import { log } from "@shared/logger";

const logger = log("page-understanding");

const MAX_ELEMENTS = 120;
const MAX_TEXT_LENGTH = 120000;

export class PageUnderstanding {
  private observer: MutationObserver | null = null;
  private registry = new Map<string, { element: Element; lastSeen: number }>();
  private idCounter = 0;
  private changeCallback: ((page: PageSummary) => void) | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSignature = "";
  private running = false;

  onChange(cb: (page: PageSummary) => void): void {
    this.changeCallback = cb;
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    await this.extractAndNotify();
    this.observer = new MutationObserver((mutations) => {
      const significant = mutations.some(
        (m) =>
          (m.type === "childList" && (m.addedNodes.length > 0 || m.removedNodes.length > 0)) ||
          (m.type === "attributes" && !["style"].includes(m.attributeName || "") && !(m.attributeName || "").startsWith("data-"))
      );
      if (significant) this.schedule();
    });
    this.observer.observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["id", "class", "hidden", "disabled", "checked", "selected", "aria-expanded", "aria-hidden", "value"],
      characterData: true,
    });
    window.addEventListener("scroll", () => this.schedule(), { passive: true });
    window.addEventListener("resize", () => this.schedule());
    logger.info("Page understanding started");
  }

  stop(): void {
    this.running = false;
    this.observer?.disconnect();
    this.observer = null;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
  }

  private schedule(): void {
    if (this.debounceTimer) return;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.extractAndNotify();
    }, 300);
  }

  private async extractAndNotify(): Promise<void> {
    if (!this.running) return;
    try {
      const page = await this.extractPage();
      const sig = `${page.url}|${page.title}|${page.headings.join(",")}|${page.elements.length}`;
      if (sig === this.lastSignature) return;
      this.lastSignature = sig;
      this.changeCallback?.(page);
    } catch (e) {
      logger.warn("Extraction failed", { error: e instanceof Error ? e.message : String(e) });
    }
  }

  async extractPage(): Promise<PageSummary> {
    this.cleanup();
    return {
      url: location.href,
      title: document.title,
      headings: this.extractHeadings(),
      text: this.extractText().slice(0, MAX_TEXT_LENGTH),
      elements: this.extractElements().slice(0, MAX_ELEMENTS),
      forms: this.extractForms(),
      dialogs: this.extractDialogs(),
      errors: this.extractErrors(),
      successes: this.extractSuccesses(),
      selection: (window.getSelection()?.toString().trim() || "").slice(0, 500),
      viewport: { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight },
      scroll: { x: window.scrollX, y: window.scrollY },
      isQuiz: this.detectQuiz(),
      isPdf: this.detectPdf(),
      video: this.extractVideo(),
      timestamp: Date.now(),
    };
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [id, entry] of this.registry.entries()) {
      if (!document.contains(entry.element) || now - entry.lastSeen > 30000) this.registry.delete(id);
    }
  }

  private getOrCreateId(element: Element): string {
    for (const [id, entry] of this.registry.entries()) {
      if (entry.element === element) {
        entry.lastSeen = Date.now();
        return id;
      }
    }
    const id = `el-${++this.idCounter}`;
    this.registry.set(id, { element, lastSeen: Date.now() });
    return id;
  }

  getElementById(id: string): Element | undefined {
    return this.registry.get(id)?.element;
  }

  private extractHeadings(): string[] {
    const out: string[] = [];
    for (const h of document.querySelectorAll("h1, h2, h3, h4, h5, h6, [role=heading]")) {
      const t = h.textContent?.trim();
      if (t && t.length > 0 && t.length < 200) out.push(t);
    }
    return out.slice(0, 20);
  }

  private extractText(): string {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (parent.closest("#rocket-companion-host, script, style, noscript, iframe")) return NodeFilter.FILTER_REJECT;
        const style = getComputedStyle(parent);
        if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const texts: string[] = [];
    while (walker.nextNode()) {
      const t = walker.currentNode.textContent?.trim();
      if (t && t.length > 1) texts.push(t);
    }
    return texts.join(" ");
  }

  private extractElements(): ElementInfo[] {
    const selectors = [
      "a[href]", "button", "input", "select", "textarea",
      "[role=button]", "[role=link]", "[role=menuitem]", "[role=tab]",
      "[role=checkbox]", "[role=radio]", "[role=switch]", "[role=slider]",
      "[role=textbox]", "[role=searchbox]", "[role=combobox]",
      "[contenteditable=true]", "[tabindex]:not([tabindex='-1'])",
    ];
    const out: ElementInfo[] = [];
    for (const el of document.querySelectorAll(selectors.join(", "))) {
      if (out.length >= MAX_ELEMENTS) break;
      if (el.closest("#rocket-companion-host")) continue;
      if (!this.isVisible(el)) continue;
      const rect = this.getRect(el);
      if (rect.width === 0 && rect.height === 0) continue;
      out.push({
        id: this.getOrCreateId(el),
        tag: el.tagName.toLowerCase(),
        role: el.getAttribute("role") || undefined,
        name: this.getAccessibleName(el),
        text: this.getText(el),
        rect,
        states: this.getStates(el),
        sensitive: this.isSensitive(el),
      });
    }
    return out;
  }

  private isVisible(el: Element): boolean {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
  }

  private getRect(el: Element): Rect {
    const r = el.getBoundingClientRect();
    return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
  }

  private getAccessibleName(el: Element): string | undefined {
    const aria = el.getAttribute("aria-label");
    if (aria) return aria;
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      const labelEl = document.getElementById(labelledBy);
      if (labelEl) return labelEl.textContent?.trim() || undefined;
    }
    if (el.tagName === "INPUT") {
      const label = document.querySelector(`label[for="${el.id}"]`);
      if (label) return label.textContent?.trim() || undefined;
      const parentLabel = el.closest("label");
      if (parentLabel) return parentLabel.textContent?.trim() || undefined;
    }
    if (["BUTTON", "A", "INPUT"].includes(el.tagName)) {
      const t = el.textContent?.trim();
      if (t) return t.slice(0, 100);
    }
    return el.getAttribute("title") || el.getAttribute("placeholder") || undefined;
  }

  private getText(el: Element): string | undefined {
    const t = el.textContent?.trim();
    return t && t.length > 0 && t.length < 200 ? t : undefined;
  }

  private getStates(el: Element): ElementState {
    const s: ElementState = {};
    if (el.hasAttribute("disabled") || (el as HTMLButtonElement).disabled) s.disabled = true;
    if (el.hasAttribute("checked") || (el as HTMLInputElement).checked) s.checked = true;
    if (el.hasAttribute("selected") || (el as HTMLOptionElement).selected) s.selected = true;
    if (el.getAttribute("aria-expanded") === "true") s.expanded = true;
    if (el.hasAttribute("required")) s.required = true;
    if (el.getAttribute("aria-invalid") === "true") s.invalid = true;
    const ph = el.getAttribute("placeholder");
    if (ph) s.placeholder = ph;
    const v = (el as HTMLInputElement).value;
    if (v !== undefined && v !== "") s.value = v;
    if (el.hasAttribute("readonly")) s.readonly = true;
    return s;
  }

  private isSensitive(el: Element): boolean {
    const type = (el as HTMLInputElement).type?.toLowerCase();
    if (["password", "number", "tel"].includes(type || "")) return true;
    const all = [
      el.getAttribute("name") || "",
      el.id || "",
      el.getAttribute("autocomplete") || "",
      el.getAttribute("aria-label") || "",
      el.getAttribute("placeholder") || "",
    ].join(" ").toLowerCase();
    return ["password", "passwd", "pwd", "secret", "token", "pin", "otp", "credit", "card", "cvv", "cvc", "ssn", "social", "security", "auth", "code", "verification", "confirm", "captcha"].some((p) => all.includes(p));
  }

  private extractForms(): PageSummary["forms"] {
    const forms: PageSummary["forms"] = [];
    for (const form of document.querySelectorAll("form")) {
      const fields = Array.from(form.querySelectorAll("input, select, textarea, button"))
        .filter((el) => !el.closest("#rocket-companion-host"))
        .map((el) => ({
          id: this.getOrCreateId(el),
          tag: el.tagName.toLowerCase(),
          role: el.getAttribute("role") || undefined,
          name: this.getAccessibleName(el),
          text: this.getText(el),
          rect: this.getRect(el),
          states: this.getStates(el),
          sensitive: this.isSensitive(el),
        }));
      if (fields.length > 0) {
        forms.push({ id: this.getOrCreateId(form), action: form.action || undefined, method: form.method || undefined, fields });
      }
    }
    return forms;
  }

  private extractDialogs(): PageSummary["dialogs"] {
    const dialogs: PageSummary["dialogs"] = [];
    for (const dialog of document.querySelectorAll("[role=dialog], [role=alertdialog], [role=alert], dialog")) {
      if (dialog.closest("#rocket-companion-host")) continue;
      dialogs.push({
        id: this.getOrCreateId(dialog),
        role: (dialog.getAttribute("role") as "alert" | "dialog" | "alertdialog") || "dialog",
        title: dialog.querySelector("[role=heading]")?.textContent?.trim(),
        text: (dialog.textContent?.trim() || "").slice(0, 500),
        buttons: Array.from(dialog.querySelectorAll("button, [role=button]")).map((btn) => ({
          id: this.getOrCreateId(btn),
          tag: btn.tagName.toLowerCase(),
          role: btn.getAttribute("role") || "button",
          name: this.getAccessibleName(btn),
          text: this.getText(btn),
          rect: this.getRect(btn),
          states: this.getStates(btn),
          sensitive: false,
        })),
      });
    }
    return dialogs;
  }

  private extractErrors(): string[] {
    const out: string[] = [];
    for (const el of document.querySelectorAll("[aria-invalid=true], [role=alert], .error, .invalid, .alert-danger")) {
      if (el.closest("#rocket-companion-host")) continue;
      const t = el.textContent?.trim();
      if (t && t.length > 0 && t.length < 200) out.push(t);
    }
    return out.slice(0, 10);
  }

  private extractSuccesses(): string[] {
    const out: string[] = [];
    for (const el of document.querySelectorAll(".success, .valid, .alert-success, [aria-live=polite]")) {
      if (el.closest("#rocket-companion-host")) continue;
      const t = el.textContent?.trim();
      if (t && t.length > 0 && t.length < 200) out.push(t);
    }
    return out.slice(0, 10);
  }

  private detectQuiz(): boolean {
    const text = document.body.textContent?.toLowerCase() || "";
    return /quiz|assignment|homework|problem|question\s*\d+|answer\s*:/i.test(text);
  }

  private detectPdf(): boolean {
    return document.contentType === "application/pdf" || location.href.endsWith(".pdf") || document.querySelector("embed[type='application/pdf'], object[type='application/pdf']") !== null;
  }

  private extractVideo(): PageSummary["video"] {
    for (const video of document.querySelectorAll("video")) {
      if (video.readyState >= 1) {
        const tracks = Array.from(video.textTracks)
          .filter((t) => t.kind === "subtitles" || t.kind === "captions")
          .map((t) => ({ label: t.label || t.language || "Captions", language: t.language || "en", kind: t.kind as "subtitles" | "captions", src: (t as unknown as { src?: string }).src }));
        return {
          elementId: this.getOrCreateId(video),
          src: video.currentSrc || video.src || undefined,
          title: video.getAttribute("title") || undefined,
          duration: video.duration || 0,
          currentTime: video.currentTime || 0,
          playbackRate: video.playbackRate || 1,
          paused: video.paused,
          hasCaptions: tracks.length > 0,
          captionTracks: tracks,
        };
      }
    }
    return undefined;
  }
}
