import type { AgentAction, ElementInfo } from "@shared/types";
import { requiresConfirmation as schemaRequiresConfirmation, isForbidden as schemaIsForbidden } from "@shared/schemas";

export class Policy {
  requiresConfirmation(action: AgentAction): boolean {
    return schemaRequiresConfirmation(action);
  }

  isForbidden(action: AgentAction, element?: ElementInfo): boolean {
    return schemaIsForbidden(action as { action: string; text?: string }, element);
  }

  isSensitiveElement(element?: ElementInfo): boolean {
    return !!element?.sensitive;
  }
}
