// Espejo de los helpers de supabase/functions/meta-whatsapp-webhook/index.ts — mantener en sync.

export const stripAccents = (s: string) => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// ── Sucursal equivocada ──
// logistics_config.redirect_rules = [{ branch_name, phone, communes: [...] }]
// Caso real (2026-12-19): un cliente de Linares escribió al número de Santiago,
// la IA de Santiago tomó la solicitud y la cita quedó en la agenda equivocada.
// Se revisa la comuna; si no viene, la dirección.
export const findRedirectBranch = (
  logisticsConfig: any,
  comuna: string | null | undefined,
  address: string | null | undefined,
): { branch_name: string; phone: string; matched: string } | null => {
  const rules = Array.isArray(logisticsConfig?.redirect_rules) ? logisticsConfig.redirect_rules : [];
  if (rules.length === 0) return null;
  const source = stripAccents((comuna || "").trim() || (address || ""));
  if (!source) return null;
  for (const rule of rules) {
    for (const c of (rule?.communes || []) as string[]) {
      const needle = stripAccents(c).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (needle && new RegExp(`(^|[^a-z])${needle}([^a-z]|$)`).test(source)) {
        return { branch_name: rule.branch_name, phone: rule.phone, matched: c };
      }
    }
  }
  return null;
};

// ── Día de la semana que no coincide con la fecha ──
// Caso real (2026-12-19): la coordinadora autorizó "Lunes 23/12", pero el 23/12
// era miércoles. La IA agendó el miércoles diciéndole al tutor "lunes 23".
const WEEKDAYS_ES = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const MONTHS_ES: Record<string, number> = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
export const findWeekdayDateConflicts = (text: string, timezone = "America/Santiago"): string[] => {
  const src = stripAccents(text || "");
  const todayIso = new Date().toLocaleDateString("sv-SE", { timeZone: timezone });
  const [ty, tm, td] = todayIso.split("-").map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const re = /\b(domingo|lunes|martes|miercoles|jueves|viernes|sabado)\s*,?\s*(\d{1,2})\s*(?:\/|-|\s+de\s+)(\d{1,2}|[a-z]+)(?:\s*(?:\/|-|\s+de\s+)(\d{2,4}))?/g;
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const day = Number(m[2]);
    const month = /^\d+$/.test(m[3]) ? Number(m[3]) : MONTHS_ES[m[3]];
    if (!month || month < 1 || month > 12 || day < 1 || day > 31) continue;
    let year = m[4] ? Number(m[4].length === 2 ? `20${m[4]}` : m[4]) : ty;
    if (!m[4] && Date.UTC(year, month - 1, day) < todayUtc - 60 * 86400000) year += 1;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCMonth() !== month - 1) continue;
    const real = WEEKDAYS_ES[d.getUTCDay()];
    if (real !== m[1]) out.push(`"${m[0].trim()}" (el ${day}/${month} es ${real})`);
  }
  return out;
};

