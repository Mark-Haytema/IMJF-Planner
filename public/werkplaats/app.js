// v2: het werkplaatsbord (/werkplaats en alles eronder; inloggen gaat zoals bij kantoor, via /api/beheer/login). Wordt gebouwd in bouwstap 2 (docs/v2-ontwerp.md); tot dan toont de pagina dat hij in aanbouw is.
// Gebruik de bouwstenen uit /gedeeld.js (paginaKop, stappenbalk, veld, keuzekaarten, statuslijn, leeg, toast, bevestig,
// bestandskiezer) en zet eigen opmaak in public/stijl.css onder "/* == v2 werkplaats == */". Zie docs/v2-bouwstenen.md.
import { inAanbouw } from '/gedeeld.js';

inAanbouw('Werkplaats');
