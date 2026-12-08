// Export the Mandarin A1 course units (same resolution as build-mandarin-a1-course.mjs) as JSON
// for the Filipino lesson-video pipeline. Usage: node scripts/mandarin_a1_fil/export_units.mjs > tmp/a1_units.json
import units01 from '../mandarin-a1/units-01-05.mjs';
import units06 from '../mandarin-a1/units-06-10.mjs';
import units11 from '../mandarin-a1/units-11-15.mjs';
import units16 from '../mandarin-a1/units-16-20.mjs';
import unitsExtra from '../mandarin-a1/units-extra.mjs';

const units = [...units01, ...units06, ...units11, ...units16, ...unitsExtra].sort((a, b) => a.position - b.position);
const rowsOf = (unit, field) => String(unit[field] || '').split('\n').map(l => l.trim()).filter(Boolean)
  .map(l => { const [zh, pinyin, en, tl] = l.split(/\s*\|\s*/); return { zh, pinyin, en, tl }; });
const lexicon = new Map();
for (const u of units) if (u.category !== '複習') for (const r of rowsOf(u, 'vocabulary')) if (!lexicon.has(r.zh)) lexicon.set(r.zh, r);
const out = units.map(u => ({
  position: u.position, hours: u.hours, name: u.name, name_tl: u.name_tl, category: u.category,
  topics: u.topics, topics_tl: u.topics_tl,
  vocabulary: u.reviewWords ? u.reviewWords.map(w => lexicon.get(w)) : rowsOf(u, 'vocabulary'),
  examples: rowsOf(u, 'examples'), dialogue: rowsOf(u, 'dialogue'),
}));
process.stdout.write(JSON.stringify(out, null, 1));
