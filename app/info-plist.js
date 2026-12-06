// Zet de instellingen van de iPhone-app in het iOS-project. Draaien na `npx cap add ios`, en gerust vaker:
//
//   node info-plist.js
//
// Het script is herhaalbaar: het zet steeds dezelfde waarden en laat de rest van de bestanden met rust.
// Wat het regelt:
//   - ios/App/App/Info.plist: naam, toestemmingsteksten (locatie, camera, foto's, lokaal netwerk),
//     locatie op de achtergrond, alleen staand, lichte statusbalk, Nederlands, lokaal testen zonder https,
//     en de verklaring dat de app geen eigen versleuteling gebruikt (scheelt een vraag bij elke TestFlight-build);
//   - ios/App/App.xcodeproj/project.pbxproj: alleen iPhone (geen iPad) en het versienummer uit package.json;
//   - het gedeelde schema "App", zodat de app ook zonder Xcode te openen te bouwen is (GitHub Actions).
import fs from 'node:fs';
import plist from 'plist';

const hier = new URL('./', import.meta.url);
const pakket = JSON.parse(fs.readFileSync(new URL('package.json', hier), 'utf8'));
const config = JSON.parse(fs.readFileSync(new URL('capacitor.config.json', hier), 'utf8'));
const plistPad = new URL('ios/App/App/Info.plist', hier);
const projectPad = new URL('ios/App/App.xcodeproj/project.pbxproj', hier);
const schemaPad = new URL('ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme', hier);

if (!fs.existsSync(plistPad)) {
  console.error('ios/App/App/Info.plist bestaat nog niet. Draai eerst: npx cap add ios --packagemanager SPM');
  process.exit(1);
}

// ---- Info.plist ----------------------------------------------------------------------------------------------------
const instellingen = {
  CFBundleDisplayName: config.appName,
  CFBundleDevelopmentRegion: 'nl',
  CFBundleLocalizations: ['nl'],

  // Toestemmingsteksten: iOS toont ze in het venster waarin om toestemming wordt gevraagd. Je-vorm, kort, eerlijk.
  NSLocationWhenInUseUsageDescription: 'Tijdens je dienst zien kantoor en de klant waar je bent, zodat de klant weet wanneer je aankomt.',
  NSLocationAlwaysAndWhenInUseUsageDescription: 'Tijdens je dienst wordt je locatie ook gedeeld als je telefoon op slot is of de app op de achtergrond staat. Zodra je je dienst beëindigt, stopt het delen.',
  NSCameraUsageDescription: 'Om een foto van de fiets of het uitgevoerde werk bij de werkorder te zetten.',
  NSPhotoLibraryUsageDescription: 'Om een foto uit je bibliotheek bij de werkorder te zetten.',
  NSLocalNetworkUsageDescription: 'Alleen nodig als de planner voor een test op het eigen netwerk draait.',

  // Locatie blijven delen met het scherm uit.
  UIBackgroundModes: ['location'],

  // Alleen staand.
  UISupportedInterfaceOrientations: ['UIInterfaceOrientationPortrait'],

  // Witte klok en pictogrammen in de statusbalk, passend bij het zwarte blok bovenaan.
  UIStatusBarStyle: 'UIStatusBarStyleLightContent',
  UIViewControllerBasedStatusBarAppearance: true,

  // Testen tegen een planner op het eigen netwerk (http://localhost:3000 of een 192.168-adres) mag zonder https.
  // Voor adressen op internet blijft https verplicht.
  NSAppTransportSecurity: { NSAllowsLocalNetworking: true },

  // De app gebruikt alleen de standaardversleuteling van iOS (https).
  ITSAppUsesNonExemptEncryption: false,
};
const weg = ['UISupportedInterfaceOrientations~ipad'];

const info = plist.parse(fs.readFileSync(plistPad, 'utf8'));
const voor = JSON.stringify(info);
Object.assign(info, instellingen);
for (const sleutel of weg) delete info[sleutel];
if (JSON.stringify(info) === voor) console.log('Info.plist was al goed.');
else {
  fs.writeFileSync(plistPad, plist.build(info, { indent: '\t' }) + '\n');
  console.log('Info.plist bijgewerkt.');
}

// ---- Projectinstellingen -------------------------------------------------------------------------------------------
let project = fs.readFileSync(projectPad, 'utf8');
const projectVoor = project;
const zet = (naam, waarde) => {
  const patroon = new RegExp(`(\\b${naam} = )[^;]*;`, 'g');
  if (!patroon.test(project)) console.warn(`Let op: ${naam} staat niet in project.pbxproj; zet het zo nodig in Xcode.`);
  project = project.replace(patroon, `$1${waarde};`);
};
zet('TARGETED_DEVICE_FAMILY', '1');                 // 1 = iPhone
zet('MARKETING_VERSION', pakket.version);            // versienummer zoals in de App Store
zet('PRODUCT_BUNDLE_IDENTIFIER', config.appId);
if (project === projectVoor) console.log('project.pbxproj was al goed.');
else { fs.writeFileSync(projectPad, project); console.log('project.pbxproj bijgewerkt (alleen iPhone, versie ' + pakket.version + ').'); }

// ---- Gedeeld schema ------------------------------------------------------------------------------------------------
const doel = project.match(/^\t\t([0-9A-F]{24}) \/\* App \*\/ = \{\s*isa = PBXNativeTarget;/m);
if (!doel) console.warn('Let op: het doel "App" is niet gevonden in project.pbxproj; het gedeelde schema is niet gemaakt.');
else {
  const verwijzing = `<BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "${doel[1]}"
               BuildableName = "App.app"
               BlueprintName = "App"
               ReferencedContainer = "container:App.xcodeproj">
            </BuildableReference>`;
  const schema = `<?xml version="1.0" encoding="UTF-8"?>
<Scheme
   LastUpgradeVersion = "1600"
   version = "1.7">
   <BuildAction
      parallelizeBuildables = "YES"
      buildImplicitDependencies = "YES">
      <BuildActionEntries>
         <BuildActionEntry
            buildForTesting = "YES"
            buildForRunning = "YES"
            buildForProfiling = "YES"
            buildForArchiving = "YES"
            buildForAnalyzing = "YES">
            ${verwijzing}
         </BuildActionEntry>
      </BuildActionEntries>
   </BuildAction>
   <TestAction
      buildConfiguration = "Debug"
      selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
      selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
      shouldUseLaunchSchemeArgsEnv = "YES">
   </TestAction>
   <LaunchAction
      buildConfiguration = "Debug"
      selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
      selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
      launchStyle = "0"
      useCustomWorkingDirectory = "NO"
      ignoresPersistentStateOnLaunch = "NO"
      debugDocumentVersioning = "YES"
      debugServiceExtension = "internal"
      allowLocationSimulation = "YES">
      <BuildableProductRunnable
         runnableDebuggingMode = "0">
         ${verwijzing}
      </BuildableProductRunnable>
   </LaunchAction>
   <ProfileAction
      buildConfiguration = "Release"
      shouldUseLaunchSchemeArgsEnv = "YES"
      savedToolIdentifier = ""
      useCustomWorkingDirectory = "NO"
      debugDocumentVersioning = "YES">
      <BuildableProductRunnable
         runnableDebuggingMode = "0">
         ${verwijzing}
      </BuildableProductRunnable>
   </ProfileAction>
   <AnalyzeAction
      buildConfiguration = "Debug">
   </AnalyzeAction>
   <ArchiveAction
      buildConfiguration = "Release"
      revealArchiveInOrganizer = "YES">
   </ArchiveAction>
</Scheme>
`;
  const bestaand = fs.existsSync(schemaPad) ? fs.readFileSync(schemaPad, 'utf8') : null;
  if (bestaand === schema) console.log('Het gedeelde schema "App" was al goed.');
  else {
    fs.mkdirSync(new URL('./', schemaPad), { recursive: true });
    fs.writeFileSync(schemaPad, schema);
    console.log('Het gedeelde schema "App" is gemaakt.');
  }
}
