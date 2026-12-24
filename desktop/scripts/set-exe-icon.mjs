// Puts the Hadrontech icon (installer/icon.ico) inside "Hadrontech BMS.exe" so Windows shows it everywhere,
// replacing Electron's default icon. Run after electron-builder, before makensis.
import fs from 'fs';
import * as ResEdit from 'resedit';
import * as PELibrary from 'pe-library';
const exe = process.argv[2], ico = process.argv[3];
const data = fs.readFileSync(exe);
const pe = PELibrary.NtExecutable.from(data, { ignoreCert: true });
const res = PELibrary.NtExecutableResource.from(pe);
const icon = ResEdit.Data.IconFile.from(fs.readFileSync(ico));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const id = groups.length ? groups[0].id : 1, lang = groups.length ? groups[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, id, lang, icon.icons.map(i => i.data));
res.outputResource(pe);
fs.writeFileSync(exe, Buffer.from(pe.generate()));
console.log('icon set in', exe, 'group', id, 'icons', icon.icons.length);
