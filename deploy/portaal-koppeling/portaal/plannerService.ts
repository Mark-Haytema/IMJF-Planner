// server/plannerService.ts — koppeling van het portaal met de IMJF planner.
//
// Dit bestand hoort in de map server/ van het portaal, naast freightliveService.ts. Het stuurt een goedgekeurde
// werkbon naar de planner in plaats van naar Bumbal (FreightLive), met dezelfde gegevens die
// createFreightLiveActivity() al krijgt. Zie PATCH.md voor de drie regels die in freightliveService.ts erbij komen.
//
// Secrets in Replit:
//   PLANNER_URL              adres van de planner, bv. https://plan.ikmaakjefiets.nl
//   PLANNER_API_KEY          de PORTAL_API_KEY uit de .env van de planner
//   PLANNER_PROEF            'uit' (alles naar Bumbal, de standaard), 'postcodes' (alleen het proefgebied) of 'alles'
//   PLANNER_PROEF_POSTCODES  bij 'postcodes': bv. '1101-1109, 1011'
import axios from "axios";

type TaakSoort = "stop" | "pickup" | "dropoff";
const WERKSOORT: Record<TaakSoort, string> = { stop: "reparatie", pickup: "ophalen", dropoff: "afleveren" };

const basis = () => String(process.env.PLANNER_URL || "").replace(/\/+$/, "");
const kop = () => ({ Authorization: `Bearer ${process.env.PLANNER_API_KEY}`, "Content-Type": "application/json" });

/** Gaat een werkbon met deze postcode naar de planner (true) of nog naar Bumbal (false)? */
export function naarPlanner(postcode?: string | null): boolean {
  if (!basis() || !process.env.PLANNER_API_KEY) return false;
  const stand = (process.env.PLANNER_PROEF || "uit").toLowerCase();
  if (stand === "alles") return true;
  if (stand !== "postcodes") return false;
  const pc = parseInt(String(postcode || "").replace(/\s/g, "").slice(0, 4), 10);
  if (!Number.isInteger(pc)) return false;
  return String(process.env.PLANNER_PROEF_POSTCODES || "").split(",").some((deel) => {
    const [van, tot] = deel.trim().split("-").map((x) => parseInt(x, 10));
    return Number.isInteger(van) && pc >= van && pc <= (Number.isInteger(tot) ? tot : van);
  });
}

/**
 * De referentie van een werkbon in de planner. Gelijk aan het nummer dat Bumbal kreeg ("Ticket 6842 - vanmoof S3");
 * afleveren krijgt een toevoeging, zodat ophalen en afleveren van hetzelfde ticket naast elkaar kunnen bestaan.
 */
export const plannerReferentie = (activityRef: string, taskType: TaakSoort) => (taskType === "dropoff" ? `${activityRef} (afleveren)` : activityRef);

export interface PlannerOpdracht {
  activityRef: string;
  taskType: TaakSoort;
  durationMinutes: number;
  customerName: string;
  email?: string | null;
  phone?: string | null;
  street?: string | null;
  houseNumber?: string | null;
  postalCode?: string | null;
  city?: string | null;
  notes?: string;
  shortRemarks?: string;
}

/** Maakt de werkorder aan in de planner (of werkt hem bij als de referentie al bestaat). De klant krijgt de planlink van de planner. */
export async function maakPlannerWerkorder(o: PlannerOpdracht): Promise<{ id: string; planner: true; plan_url?: string; volg_url?: string; status?: string }> {
  const referentie = plannerReferentie(o.activityRef, o.taskType);
  try {
    const { data } = await axios.post(
      `${basis()}/api/v1/werkorders`,
      {
        referentie,
        werksoort: WERKSOORT[o.taskType] || "reparatie",
        duur_min: o.durationMinutes,
        omschrijving: [o.shortRemarks, o.notes].filter(Boolean).join("\n\n").slice(0, 4000),
        klant: { naam: o.customerName, email: o.email || undefined, telefoon: o.phone || undefined },
        adres: { straat: o.street || "", huisnummer: o.houseNumber || "", postcode: String(o.postalCode || "").replace(/\s/g, "").toUpperCase(), plaats: o.city || "" },
      },
      { headers: kop(), timeout: 15000 },
    );
    console.log(`✅ Planner: werkorder ${referentie} aangemaakt (${data.status})`);
    return { id: referentie, planner: true, plan_url: data.plan_url, volg_url: data.volg_url, status: data.status };
  } catch (error: any) {
    console.error("❌ Planner: werkorder aanmaken mislukt:", error.response?.data || error.message);
    throw new Error(`Planner: werkorder aanmaken mislukt: ${error.response?.data?.fout || error.message}`);
  }
}

/**
 * Zet gewijzigde fietsgegevens onder de omschrijving van de werkorder (een eerdere aanvulling wordt vervangen).
 * Geeft false als de planner deze referentie niet kent; dan staat de werkbon nog in Bumbal.
 */
export async function werkPlannerNotitiesBij(referentie: string, aanvulling: string): Promise<boolean> {
  if (!basis() || !process.env.PLANNER_API_KEY) return false;
  try {
    await axios.patch(`${basis()}/api/v1/werkorders/${encodeURIComponent(referentie)}`, { aanvulling }, { headers: kop(), timeout: 15000 });
    return true;
  } catch (error: any) {
    if (error.response?.status !== 404) console.error("❌ Planner: notities bijwerken mislukt:", error.response?.data || error.message);
    return false;
  }
}

/** Trekt de afspraak in (ticket afgewezen of verwijderd na goedkeuring). Stil als de planner de referentie niet kent. */
export async function annuleerPlannerWerkorder(referentie: string): Promise<boolean> {
  if (!basis() || !process.env.PLANNER_API_KEY) return false;
  try {
    await axios.delete(`${basis()}/api/v1/werkorders/${encodeURIComponent(referentie)}`, { headers: kop(), timeout: 15000 });
    return true;
  } catch (error: any) {
    if (error.response?.status !== 404) console.error("❌ Planner: annuleren mislukt:", error.response?.data || error.message);
    return false;
  }
}
