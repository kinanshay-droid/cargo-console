import type { SupabaseClient } from "@supabase/supabase-js";
import { crossedGates, blockingItems, type QaCheckItem } from "@/lib/qa-stages";
import type { CasePipelineStatus } from "@/lib/operations.functions";

/**
 * Throws a Hebrew error when moving a case from `from` to `to` crosses a stage
 * whose quality checklist is not complete. No-op when gates are switched off
 * for the organization.
 */
export async function assertQaGate(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  caseId: string,
  order: CasePipelineStatus[],
  from: CasePipelineStatus,
  to: CasePipelineStatus,
) {
  const stages = crossedGates(order, from, to);
  if (stages.length === 0) return;

  const { data: settings } = await supabase
    .from("qa_settings")
    .select("enforce_gates")
    .maybeSingle();
  if (settings && settings.enforce_gates === false) return;

  const { data: checks, error } = await supabase
    .from("qa_checks")
    .select("stage, items, completed_at")
    .eq("case_id", caseId);
  if (error) throw error;

  for (const stage of stages) {
    const row = (checks ?? []).find((c: { stage: string }) => c.stage === stage.key) as
      { items: QaCheckItem[]; completed_at: string | null } | undefined;
    if (!row || !row.completed_at) {
      const open = row ? blockingItems(row.items ?? []).length : null;
      throw new Error(
        `בקרת איכות: לא ניתן להתקדם עד להשלמת הצ'קליסט "${stage.label}"` +
          (open ? ` (${open} סעיפי חובה פתוחים)` : "") +
          '. ניתן להשלים אותו בכפתור "בקרת איכות" בתיק.',
      );
    }
  }
}
