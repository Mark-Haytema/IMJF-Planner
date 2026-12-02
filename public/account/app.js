// v2: het klantaccount (/account en alles eronder; de module leest zelf location.pathname). Wordt gebouwd in bouwstap 2 (docs/v2-ontwerp.md); tot dan toont de pagina dat hij in aanbouw is.
// Gebruik de bouwstenen uit /gedeeld.js (paginaKop, stappenbalk, veld, keuzekaarten, statuslijn, leeg, toast, bevestig,
// bestandskiezer) en zet eigen opmaak in public/stijl.css onder "/* == v2 account == */". Zie docs/v2-bouwstenen.md.
import { inAanbouw } from '/gedeeld.js';

inAanbouw('Mijn IkMaakJeFiets');
