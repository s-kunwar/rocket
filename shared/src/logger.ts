const SECRET_RE = /(api[_-]?key|authorization|token|secret|password|passwd|pwd|otp|pin|code)\s*[:=]\s*\S+/gi;

export function redact(value: unknown): string {
  const s = typeof value === "string" ? value : JSON.stringify(value ?? "");
  return s.replace(SECRET_RE, "$1=[redacted]");
}

export interface Logger {
  debug(msg: string, meta?: Record<string, unknown>): void;
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

export function log(scope: string): Logger {
  const emit = (level: string, msg: string, meta?: Record<string, unknown>) => {
    const suffix = meta ? ` ${redact(meta)}` : "";
    const line = `[rocket:${scope}] ${level} ${msg}${suffix}`;
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  };
  return {
    debug: (m, meta) => emit("debug", m, meta),
    info: (m, meta) => emit("info", m, meta),
    warn: (m, meta) => emit("warn", m, meta),
    error: (m, meta) => emit("error", m, meta),
  };
}
