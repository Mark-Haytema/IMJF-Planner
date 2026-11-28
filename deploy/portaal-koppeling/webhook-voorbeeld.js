// Voorbeeld voor een Express-portaal: statusmeldingen van de planner ontvangen.
// Zet in de planner PORTAL_WEBHOOK_URL op https://<portaal>/api/planner-webhook.
import express from 'express';
import { isEchteMelding } from './planner-client.js';

export const plannerWebhook = express.Router();

// express.raw: de handtekening wordt berekend over de onbewerkte tekst, dus die moet bewaard blijven.
plannerWebhook.post('/api/planner-webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!isEchteMelding(req.body, req.get('X-Planner-Signature'))) return res.status(401).end();
  const melding = JSON.parse(req.body.toString());
  // melding = { referentie, status, datum, tijdvak, verwacht_van, verwacht_tot, reden, notitie, beoordeling, beoordeling_tekst, volg_url }
  // status: adres_onbekend | planbaar | dag_gekozen | ingepland | onderweg | aangekomen | afgerond | niet_gelukt | geannuleerd

  // TODO: werk hier de werkorder in de database van het portaal bij, bijvoorbeeld:
  // await db.query('UPDATE werkorders SET planstatus=$2, plandatum=$3 WHERE nummer=$1', [melding.referentie, melding.status, melding.datum]);

  res.json({ ontvangen: true });
});
