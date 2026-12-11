// Server-only: asks Claude for process-improvement suggestions from QA statistics.
import { getRequest } from "@tanstack/react-start/server";

function getEnv(): Record<string, string | undefined> {
  try {
    const request = getRequest() as
      | (Request & { runtime?: { cloudflare?: { env?: Record<string, string | undefined> } } })
      | undefined;
    const cf = request?.runtime?.cloudflare?.env;
    if (cf) return cf;
  } catch {
    /* no live request */
  }
  return typeof process !== "undefined" ? (process.env as Record<string, string | undefined>) : {};
}

export function isAiConfigured(): boolean {
  return (getEnv().ANTHROPIC_API_KEY ?? "").length > 10;
}

export type AiSuggestion = { severity: "high" | "medium" | "info"; title: string; body: string };

export async function requestQaSuggestions(summary: unknown): Promise<AiSuggestion[]> {
  const key = getEnv().ANTHROPIC_API_KEY;
  if (!key) {
    throw new Error("לא הוגדר מפתח ANTHROPIC_API_KEY ב-Cloudflare, ולכן אי אפשר להפיק הצעות AI.");
  }
  const prompt =
    "אתה יועץ אבטחת איכות ותהליכים בחברת לוגיסטיקה של מטענים רגישים לטמפרטורה (שילוח אווירי). " +
    "להלן נתוני בקרת איכות מצטברים של הארגון (צ'קליסטים לפי שלב: השלמה, זמנים, ליקויים חוזרים, סעיפים שתמיד תקינים או לא רלוונטיים). " +
    "הצע עד 6 המלצות קונקרטיות ליעול התהליך ולשיפור האיכות, בהתבסס על הנתונים בלבד. " +
    "אם אין מספיק נתונים, אמור זאת בהמלצה אחת. " +
    'החזר אך ורק מערך JSON תקין בעברית, בפורמט: [{"severity":"high|medium|info","title":"...","body":"..."}]. ' +
    "כותרת עד 12 מילים, גוף עד 40 מילים.\n\nנתונים:\n" +
    JSON.stringify(summary);
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-5-5",
      max_tokens: 1500,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!res.ok) {
    throw new Error(`שירות ה-AI החזיר שגיאה (${res.status}).`);
  }
  const json = (await res.json()) as { content?: { type: string; text?: string }[] };
  const text = (json.content ?? []).map((c) => c.text ?? "").join("");
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) throw new Error("לא התקבלה תשובה תקינה משירות ה-AI.");
  const arr = JSON.parse(match[0]) as unknown;
  if (!Array.isArray(arr)) throw new Error("לא התקבלה תשובה תקינה משירות ה-AI.");
  return arr
    .map((x) => x as Partial<AiSuggestion>)
    .filter((x) => typeof x.title === "string" && x.title)
    .slice(0, 6)
    .map((x) => ({
      severity: x.severity === "high" || x.severity === "medium" ? x.severity : "info",
      title: String(x.title).slice(0, 200),
      body: String(x.body ?? "").slice(0, 600),
    }));
}
