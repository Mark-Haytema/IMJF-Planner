// Zet de locatie-instellingen in ios/App/App/Info.plist die nodig zijn om met het scherm uit door te delen.
// Draaien na `npx cap add ios`:  node info-plist.js
import fs from 'node:fs';

const pad = new URL('./ios/App/App/Info.plist', import.meta.url);
if (!fs.existsSync(pad)) { console.error('ios/App/App/Info.plist bestaat nog niet. Draai eerst: npx cap add ios'); process.exit(1); }
let plist = fs.readFileSync(pad, 'utf8');
if (plist.includes('NSLocationAlwaysAndWhenInUseUsageDescription')) { console.log('Info.plist was al bijgewerkt.'); process.exit(0); }

const sleutels = `	<key>NSLocationWhenInUseUsageDescription</key>
	<string>Tijdens je dienst zien klanten waar je bent, zodat ze weten wanneer je aankomt.</string>
	<key>NSLocationAlwaysAndWhenInUseUsageDescription</key>
	<string>Tijdens je dienst wordt je locatie ook gedeeld als je telefoon op slot is. Na het beëindigen van je dienst stopt dat.</string>
	<key>UIBackgroundModes</key>
	<array>
		<string>location</string>
	</array>
`;
const einde = plist.lastIndexOf('</dict>');
plist = plist.slice(0, einde) + sleutels + plist.slice(einde);
fs.writeFileSync(pad, plist);
console.log('Info.plist bijgewerkt: toestemmingsteksten en locatie op de achtergrond.');
