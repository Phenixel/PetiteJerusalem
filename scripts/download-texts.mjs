/**
 * Télécharge tous les textes référencés depuis l'export public Sefaria (GCS).
 * Lancer avec : node scripts/download-texts.mjs
 * La sortie va dans public/texts/
 *
 * Licence des textes : les textes Sefaria sont du domaine public ou sous
 * CC BY-SA / CC BY-NC selon la version. Les versions « merged » combinent des
 * sources du domaine public.
 */

import { writeFileSync, readFileSync, mkdirSync, rmSync } from 'fs';
import { applyTextErrata } from './lib/text-errata.mjs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const OUT = resolve(ROOT, 'public/texts');
const GCS = 'https://storage.googleapis.com/sefaria-export/json';

// Le script redonne les fichiers livrés à l'identique : un fichier qui change
// après un passage, c'est que Sefaria a corrigé son texte depuis. Relire le
// diff avant de le valider, puis relancer `node scripts/texts-manifest.mjs`,
// sans quoi les appareils garderaient l'ancienne version.
//
// `--only=tanakh` (ou tehilim/mishna/talmud/rashi/meforshim/commentaires/
// moussar/halakha) pour ne régénérer qu'un corpus. `tefila` n'est jamais du lot par
// défaut : ses fichiers sont mis en forme à la main après téléchargement, il
// faut le demander nommément (voir plus bas).
//
// Le moussar (`--only=moussar`, et du lot par défaut : rien n'y est retouché
// à la main) écrit un fichier par entrée du catalogue, public/texts/moussar/
// <id>.json, au format { title, sections: [{ n, title?, he }] }. `n` est le
// numéro de la section, celui de l'adresse (/bibliotheque/moussar/<slug>/<n>)
// et celui qu'un cours cite :
//   - une porte de 'Hovot Halévavot : 0 pour son introduction (la hakdama),
//     puis 1 à n pour ses chapitres, pour que le numéro de section soit le
//     numéro du chapitre ;
//   - l'introduction de l'auteur : une seule section, 1, comme tout texte
//     d'un seul tenant ;
//   - le Pélé Yoets : le numéro du sujet dans tout le livre (1 à 391, celui
//     des références « Pele Yoetz 11 »), si bien que la lettre Beth porte les
//     sections 22 à 41 ; `title` y donne le nom du sujet, en hébreu.
const onlyArg = process.argv.find(a => a.startsWith('--only='));
const ONLY = onlyArg ? onlyArg.split('=')[1] : null;
const shouldRun = corpus => !ONLY || ONLY === corpus;

mkdirSync(`${OUT}/mishna`, { recursive: true });
mkdirSync(`${OUT}/talmud`, { recursive: true });
mkdirSync(`${OUT}/tanakh`, { recursive: true });
mkdirSync(`${OUT}/rashi`, { recursive: true });
mkdirSync(`${OUT}/tefila`, { recursive: true });
mkdirSync(`${OUT}/moussar`, { recursive: true });

// ---------- Utilities ----------

function stripHtml(str) {
  if (!str) return '';
  return str.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').trim();
}

function cleanTextArray(arr) {
  if (!arr) return [];
  if (typeof arr === 'string') return arr ? [stripHtml(arr)] : [];
  if (Array.isArray(arr)) {
    return arr.map(item => {
      if (typeof item === 'string') return stripHtml(item);
      // Un niveau de plus pour le Talmud de Jérusalem (chapitre, halakha,
      // segment) : Shekalim, le seul traité qui en vienne.
      if (Array.isArray(item)) {
        return item.map(s => (Array.isArray(s) ? s.map(x => stripHtml(x || '')) : stripHtml(s || '')));
      }
      return '';
    }).filter(item => item !== '' && !(Array.isArray(item) && item.every(s => !s)));
  }
  return [];
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return res.json();
}

async function withRetry(fn, label, retries = 3) {
  for (let i = 0; i < retries; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i === retries - 1) throw e;
      console.warn(`  Retry ${i + 1} for ${label}: ${e.message}`);
      await new Promise(r => setTimeout(r, 1000 * (i + 1)));
    }
  }
}

// ---------- Read textStudies.json ----------

const textStudies = JSON.parse(readFileSync(`${ROOT}/src/datas/textStudies.json`, 'utf8')).textStudies;

// ---------- TEHILIM (150 Psalms) ----------

if (shouldRun('tehilim')) {
console.log('\n=== Tehilim (Psalms) ===');
try {
  const heData = await withRetry(() => fetchJson(`${GCS}/Tanakh/Writings/Psalms/Hebrew/merged.json`), 'Psalms/He');

  const heText = heData.text; // Array[150][verses]
  const tehilim = {};
  for (let i = 0; i < 150; i++) {
    const psalmNum = i + 1;
    tehilim[psalmNum] = { he: cleanTextArray(heText[i] || []) };
  }
  writeFileSync(`${OUT}/tehilim.json`, JSON.stringify(tehilim), 'utf8');
  console.log('  ✓ tehilim.json');
} catch (e) {
  console.error('  ✗ Tehilim:', e.message);
}
}

// ---------- Mishna ----------

// Seder mapping for Mishna tractates
const mishnaSederMap = {
  'Berakhot': 'Seder Zeraim', 'Peah': 'Seder Zeraim', 'Demai': 'Seder Zeraim',
  'Kilayim': 'Seder Zeraim', 'Sheviit': 'Seder Zeraim', 'Terumot': 'Seder Zeraim',
  'Maasrot': 'Seder Zeraim', 'Maaser Sheni': 'Seder Zeraim', 'Challah': 'Seder Zeraim',
  'Orlah': 'Seder Zeraim', 'Bikkurim': 'Seder Zeraim',
  'Shabbat': 'Seder Moed', 'Eruvin': 'Seder Moed', 'Pesachim': 'Seder Moed',
  'Shekalim': 'Seder Moed', 'Yoma': 'Seder Moed', 'Sukkah': 'Seder Moed',
  'Beitzah': 'Seder Moed', 'Rosh Hashanah': 'Seder Moed', 'Taanit': 'Seder Moed',
  'Megillah': 'Seder Moed', 'Moed Katan': 'Seder Moed', 'Chagigah': 'Seder Moed',
  'Yevamot': 'Seder Nashim', 'Ketubot': 'Seder Nashim', 'Nedarim': 'Seder Nashim',
  'Nazir': 'Seder Nashim', 'Sotah': 'Seder Nashim', 'Gittin': 'Seder Nashim',
  'Kiddushin': 'Seder Nashim',
  'Bava Kamma': 'Seder Nezikin', 'Bava Metzia': 'Seder Nezikin', 'Bava Batra': 'Seder Nezikin',
  'Sanhedrin': 'Seder Nezikin', 'Makkot': 'Seder Nezikin', 'Shevuot': 'Seder Nezikin',
  'Eduyot': 'Seder Nezikin', 'Avodah Zarah': 'Seder Nezikin', 'Avot': 'Seder Nezikin',
  'Horayot': 'Seder Nezikin',
  'Zevachim': 'Seder Kodashim', 'Menachot': 'Seder Kodashim', 'Chullin': 'Seder Kodashim',
  'Bekhorot': 'Seder Kodashim', 'Arakhin': 'Seder Kodashim', 'Temurah': 'Seder Kodashim',
  'Keritot': 'Seder Kodashim', 'Meilah': 'Seder Kodashim', 'Tamid': 'Seder Kodashim',
  'Middot': 'Seder Kodashim', 'Kinnim': 'Seder Kodashim',
  'Keilim': 'Seder Tahorot', 'Oholot': 'Seder Tahorot', 'Negaim': 'Seder Tahorot',
  'Parah': 'Seder Tahorot', 'Toharot': 'Seder Tahorot', 'Mikvaot': 'Seder Tahorot',
  'Niddah': 'Seder Tahorot', 'Makhshirin': 'Seder Tahorot', 'Zavim': 'Seder Tahorot',
  'Tevul Yom': 'Seder Tahorot', 'Yadayim': 'Seder Tahorot', 'Oktzin': 'Seder Tahorot',
};

// Les traités que l'export nomme autrement que le catalogue : leur dossier.
const mishnaGcsNames = {
  'Avot': 'Pirkei Avot',
  'Taanit': "Mishnah Ta'anit",
  'Keilim': 'Mishnah Kelim',
  'Toharot': 'Mishnah Tahorot',
};

// Talmud seder mapping
const talmudSederMap = {
  'Berakhot': 'Seder Zeraim',
  'Shabbat': 'Seder Moed', 'Eruvin': 'Seder Moed', 'Pesachim': 'Seder Moed',
  'Yoma': 'Seder Moed', 'Sukkah': 'Seder Moed',
  'Beitzah': 'Seder Moed', 'Rosh Hashanah': 'Seder Moed', 'Taanit': 'Seder Moed',
  'Megillah': 'Seder Moed', 'Moed Katan': 'Seder Moed', 'Chagigah': 'Seder Moed',
  'Yevamot': 'Seder Nashim', 'Ketubot': 'Seder Nashim', 'Nedarim': 'Seder Nashim',
  'Nazir': 'Seder Nashim', 'Sotah': 'Seder Nashim', 'Gittin': 'Seder Nashim',
  'Kiddushin': 'Seder Nashim',
  'Bava Kamma': 'Seder Nezikin', 'Bava Metzia': 'Seder Nezikin', 'Bava Batra': 'Seder Nezikin',
  'Sanhedrin': 'Seder Nezikin', 'Makkot': 'Seder Nezikin', 'Shevuot': 'Seder Nezikin',
  'Eduyot': 'Seder Nezikin', 'Avodah Zarah': 'Seder Nezikin', 'Horayot': 'Seder Nezikin',
  'Zevachim': 'Seder Kodashim', 'Menachot': 'Seder Kodashim', 'Chullin': 'Seder Kodashim',
  'Bekhorot': 'Seder Kodashim', 'Arakhin': 'Seder Kodashim', 'Temurah': 'Seder Kodashim',
  'Keritot': 'Seder Kodashim', 'Meilah': 'Seder Kodashim', 'Tamid': 'Seder Kodashim',
  'Niddah': 'Seder Tahorot',
};

// Les traités du Chass qui n'ont pas de guemara de Babylone se lisent comme
// les éditions les impriment : le Talmud de Jérusalem pour Shekalim, la
// Michna seule pour Middot et Kinnim.
const talmudGcsPaths = {
  'Shekalim': 'Talmud/Yerushalmi/Seder Moed/Jerusalem Talmud Shekalim',
  'Middot': 'Mishnah/Seder Kodashim/Mishnah Middot',
  'Kinnim': 'Mishnah/Seder Kodashim/Mishnah Kinnim',
};

// Extract tractate name from link for Mishna
// link: "https://www.sefaria.org/Mishnah_Berakhot" → "Berakhot"
// (Avot n'a pas le préfixe : "https://www.sefaria.org/Avot" → "Avot")
function mishnaNameFromLink(link) {
  return link.replace('https://www.sefaria.org/', '').replace(/^Mishnah_/, '').replace(/_/g, ' ');
}

// Extract tractate name from link for Talmud
// link: "https://www.sefaria.org/Berakhot" → "Berakhot"
function talmudNameFromLink(link) {
  return link.replace('https://www.sefaria.org/', '').replace(/_/g, ' ');
}

// `gcsPathFn` donne le dossier du traité dans l'export, ou rien s'il n'y est
// pas rangé. Le fichier écrit ne porte que l'hébreu, { title, he } : la
// traduction anglaise n'est plus lue par le lecteur, ni livrée.
async function downloadMishnaOrTalmud(type, entries, getNameFn, gcsPathFn, outDir) {
  const seen = new Set();
  const tasks = [];
  for (const entry of entries) {
    const tractate = getNameFn(entry.link);
    if (seen.has(tractate)) continue;
    seen.add(tractate);
    tasks.push({ tractate, entry });
  }

  console.log(`\n=== ${type} (${tasks.length} tractates) ===`);

  // Process in batches
  const BATCH = 5;
  for (let i = 0; i < tasks.length; i += BATCH) {
    const batch = tasks.slice(i, i + BATCH);
    await Promise.all(batch.map(async ({ tractate }) => {
      const gcsPath = gcsPathFn(tractate);
      if (!gcsPath) {
        console.warn(`  ⚠ No seder for ${tractate}, skipping`);
        return;
      }
      const heUrl = `${GCS}/${gcsPath}/Hebrew/merged.json`;
      const slug = tractate.toLowerCase().replace(/ /g, '-').replace(/'/g, '');
      const outPath = `${outDir}/${slug}.json`;

      try {
        const heData = await withRetry(() => fetchJson(heUrl), `${tractate}/He`);
        const result = {
          title: tractate,
          he: cleanTextArray(heData.text),
        };
        writeFileSync(outPath, JSON.stringify(result), 'utf8');
        console.log(`  ✓ ${tractate} → ${slug}.json`);
      } catch (e) {
        console.error(`  ✗ ${tractate}: ${e.message}`);
      }
    }));
    if (i + BATCH < tasks.length) await new Promise(r => setTimeout(r, 200));
  }
}

// Mishna
if (shouldRun('mishna')) {
  const mishnaEntries = textStudies.filter(t => t.type === 'Mishna');
  await downloadMishnaOrTalmud(
    'Mishna', mishnaEntries,
    mishnaNameFromLink,
    t => mishnaSederMap[t] && `Mishnah/${mishnaSederMap[t]}/${mishnaGcsNames[t] ?? `Mishnah ${t}`}`,
    `${OUT}/mishna`
  );
}

// Talmud Bavli
if (shouldRun('talmud')) {
  const talmudEntries = textStudies.filter(t => t.type === 'Talmud Bavli');
  await downloadMishnaOrTalmud(
    'Talmud Bavli', talmudEntries,
    talmudNameFromLink,
    t => talmudGcsPaths[t] ?? (talmudSederMap[t] && `Talmud/Bavli/${talmudSederMap[t]}/${t}`),
    `${OUT}/talmud`
  );
}

// ---------- Rachi et Tossafot sur le Talmud (forme de la page) ----------
//
// Le lecteur peut montrer un amoud dans la forme de la page de Vilna : la
// guemara au centre, Rachi du côté de la reliure, Tossafot de l'autre
// (TalmudPage.vue). Les deux commentaires vivent à part, un fichier par traité
// (public/texts/talmud-meforshim/<slug>/<n>.json, vingt amoudim par fichier),
// qui ne se télécharge qu'à l'ouverture de cette forme : la guemara seule
// reste légère.
//
// Les fichiers sont alignés sur celui de la guemara, amoud par amoud et
// passage par passage : `rashi[a][p]` est la liste des commentaires du passage
// p de l'amoud a (index 0 = premier amoud du fichier de guemara ; `from` dit
// l'index du premier amoud de la tranche). C'est ce qui permet au lecteur de
// montrer les commentaires d'un passage touché (CommentaryPanel.vue), et à la
// page du daf de les mettre bout à bout. Le fichier de guemara saute les
// amoudim vides de Sefaria (cleanTextArray) mais garde tous les passages d'un
// amoud, vides compris ; on refait donc la même marche sur la guemara de
// Sefaria pour savoir quel amoud source correspond à chaque index.
// Chaque commentaire garde son dibbour hamat'hil en gras (<b>…</b>), comme
// Rachi sur la Torah ; le tiret qui le sépare du commentaire dans la source
// disparaît avec lui, c'est la graisse qui le dit sur la page.
//
// Bava Batra : Rachi s'arrête au 29a, le Rachbam prend sa place, comme dans
// la page imprimée ; `rashbam` liste les amoudim de la tranche (index dans la
// tranche) où c'est lui qui occupe la place de Rachi. `--only=meforshim` pour ne régénérer que ce corpus.

/**
 * « מאימתי קורין וכו' », un tiret, puis le commentaire → « <b>מאימתי קורין
 * וכו'</b> פירוש… » : le dibbour en gras, le tiret retiré.
 */
function meforashComment(raw) {
  const text = String(raw ?? '')
    .replace(/<br\s*\/?>/g, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&thinsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  // Le dibbour est court : un tiret au-delà de 140 signes est dans le commentaire.
  const m = text.match(/^(.{1,140}?)\s*[\u2013\u2014-]\s+(.+)$/s);
  return m ? `<b>${m[1].trim()}</b> ${m[2].trim()}` : text;
}

/** Les commentaires d'un amoud source, passage par passage. */
function amudComments(amud) {
  if (!Array.isArray(amud)) return [];
  return amud.map(passage =>
    (Array.isArray(passage) ? passage.flat(Infinity) : passage ? [passage] : [])
      .map(meforashComment)
      .filter(Boolean));
}

/** Un amoud sans aucun commentaire. */
const isEmptyAmud = amud => amud.every(passage => passage.length === 0);

const MEFORSHIM_DIR = `${OUT}/talmud-meforshim`;
/** Les traités où le Rachbam tient la place de Rachi, ou s'imprime à côté de lui. */
const RASHBAM_TRACTATES = new Set(['Bava Batra', 'Pesachim']);
/** Amoudim par fichier : à garder d'accord avec textService (MEFORSHIM_CHUNK). */
const MEFORSHIM_CHUNK = 20;

if (shouldRun('meforshim')) {
  mkdirSync(MEFORSHIM_DIR, { recursive: true });
  // `--tractate=Pesachim` : un seul traité, sans toucher aux autres (leurs
  // lignes relevées, talmud-layout, tiennent à leurs commentaires mot pour mot).
  const oneTractate = process.argv.find(a => a.startsWith('--tractate='))?.slice('--tractate='.length);
  const tractates = [...new Set(
    textStudies.filter(t => t.type === 'Talmud Bavli').map(t => talmudNameFromLink(t.link)),
  )].filter(t => !oneTractate || t === oneTractate);
  console.log(`\n=== Rachi et Tossafot (${tractates.length} traités) ===`);
  const commentary = (name, seder, tractate) =>
    withRetry(
      () => fetchJson(`${GCS}/Talmud/Bavli/Rishonim on Talmud/${name}/${seder}/${name} on ${tractate}/Hebrew/merged.json`),
      `${name} ${tractate}`,
    ).then(d => d.text ?? []).catch(() => []);

  const commentaryAt = (path) =>
    withRetry(() => fetchJson(`${GCS}/Talmud/Bavli/Rishonim on Talmud/${path}/Hebrew/merged.json`), path)
      .then(d => d.text ?? []).catch(() => []);
  /** Qui est le second commentaire de la colonne de Rachi, quand ce n'est pas le Rachbam. */
  const SECOND = { Tamid: 'mefaresh' };

  for (let i = 0; i < tractates.length; i += 4) {
    await Promise.all(tractates.slice(i, i + 4).map(async (tractate) => {
      const seder = talmudSederMap[tractate];
      // Middot, Kinnim : des traités sans guemara, donc sans page.
      if (!seder) return;
      const slug = tractate.toLowerCase().replace(/ /g, '-').replace(/'/g, '');
      try {
        const [gemara, rashi, tosafot, rashbam, ran] = await Promise.all([
          withRetry(() => fetchJson(`${GCS}/Talmud/Bavli/${seder}/${tractate}/Hebrew/merged.json`), `${tractate}/He`),
          commentary('Rashi', seder, tractate),
          commentary('Tosafot', seder, tractate),
          RASHBAM_TRACTATES.has(tractate) ? commentary('Rashbam', seder, tractate)
            // Tamid n'a pas de Rachi : le « מפרש » tient sa colonne.
            : tractate === 'Tamid' ? commentaryAt('Mefaresh on Tamid')
            : Promise.resolve([]),
          // Nedarim : le livre met le Ran à la place de Tossafot, et Tossafot en marge.
          tractate === 'Nedarim' ? commentary('Ran', seder, tractate) : Promise.resolve([]),
        ]);
        // Les index source que le fichier de guemara a gardés : le filtre de
        // cleanTextArray, appliqué amoud par amoud.
        const kept = [];
        (gemara.text ?? []).forEach((amud, s) => {
          const cleaned = typeof amud === 'string' ? stripHtml(amud)
            : Array.isArray(amud) ? amud.map(x => stripHtml(typeof x === 'string' ? x : '')) : '';
          if (cleaned === '' || (Array.isArray(cleaned) && cleaned.every(x => !x))) return;
          kept.push(s);
        });
        const local = JSON.parse(readFileSync(`${OUT}/talmud/${slug}.json`, 'utf8'));
        if ((local.he ?? []).length !== kept.length) {
          console.error(`  ✗ ${tractate}: ${kept.length} amoudim chez Sefaria, ${(local.he ?? []).length} dans talmud/${slug}.json`);
          return;
        }
        const fromRashbam = new Set();
        // Là où le livre imprime les deux (Pessa'him, à partir de 99b) : le
        // Rachbam suit Rachi dans chaque passage, et `rashbamAfter` dit après
        // combien de commentaires de Rachi il commence.
        const rashbamAfter = new Map();
        const inner = kept.map((s, a) => {
          const own = amudComments(rashi[s]);
          const other = amudComments(rashbam[s]);
          if (isEmptyAmud(own)) {
            if (!isEmptyAmud(other)) fromRashbam.add(a);
            return other;
          }
          if (isEmptyAmud(other)) return own;
          const count = Math.max(own.length, other.length);
          rashbamAfter.set(a, Array.from({ length: count }, (_, p) => (own[p] ?? []).length));
          return Array.from({ length: count }, (_, p) => [...(own[p] ?? []), ...(other[p] ?? [])]);
        });
        // Là où le Ran tient la colonne (Nedarim), Tossafot passe en `margin` :
        // il n'est plus sur la page ligne pour ligne, mais reste au volet.
        const hasRan = ran.length > 0;
        const outer = kept.map(s => amudComments((hasRan ? ran : tosafot)[s]));
        const margin = hasRan ? kept.map(s => amudComments(tosafot[s])) : [];
        // Un commentaire ne commente pas un passage que la guemara n'a pas.
        const overflow = kept.findIndex((s, a) =>
          inner[a].length > local.he[a].length || outer[a].length > local.he[a].length
          || (margin[a] ?? []).length > local.he[a].length);
        if (overflow >= 0) {
          console.error(`  ✗ ${tractate}: amoud ${overflow}, plus de passages commentés que de passages`);
          return;
        }
        if (inner.every(isEmptyAmud) && outer.every(isEmptyAmud)) {
          console.warn(`  ⚠ ${tractate}: ni Rachi ni Tossafot, pas de fichier`);
          return;
        }
        // Par tranches de MEFORSHIM_CHUNK amoudim : un chapitre n'en charge
        // qu'une ou deux, quand un traité entier pèse jusqu'à 3 Mo.
        rmSync(`${MEFORSHIM_DIR}/${slug}`, { recursive: true, force: true });
        mkdirSync(`${MEFORSHIM_DIR}/${slug}`, { recursive: true });
        for (let k = 0; k * MEFORSHIM_CHUNK < kept.length; k++) {
          const from = k * MEFORSHIM_CHUNK;
          const rashbamHere = [...fromRashbam]
            .filter(a => a >= from && a < from + MEFORSHIM_CHUNK)
            .map(a => a - from);
          const rashbamBoth = [...rashbamAfter]
            .filter(([a]) => a >= from && a < from + MEFORSHIM_CHUNK)
            .map(([a, counts]) => [a - from, counts]);
          writeFileSync(`${MEFORSHIM_DIR}/${slug}/${k}.json`, JSON.stringify({
            title: tractate,
            from,
            rashi: inner.slice(from, from + MEFORSHIM_CHUNK),
            tosafot: outer.slice(from, from + MEFORSHIM_CHUNK),
            ...(rashbamHere.length ? { rashbam: rashbamHere } : {}),
            ...(SECOND[tractate] && (rashbamHere.length || rashbamBoth.length) ? { second: SECOND[tractate] } : {}),
            ...(hasRan ? { outer: 'ran', margin: margin.slice(from, from + MEFORSHIM_CHUNK) } : {}),
            ...(rashbamBoth.length ? { rashbamAfter: Object.fromEntries(rashbamBoth) } : {}),
          }), 'utf8');
        }
        console.log(`  ✓ ${tractate} → talmud-meforshim/${slug}/`);
      } catch (e) {
        console.error(`  ✗ ${tractate}: ${e.message}`);
      }
    }));
  }
}

// ---------- Tanakh ----------

// Map from Sefaria URL ref to GCS path
const tanakhGcsMap = {
  // Torah, the book links (Genesis…) resolve to the FIRST parasha of the book,
  // never the whole book (see torahBookFirstParasha below).
  // Nevi'im
  'Joshua': 'Tanakh/Prophets/Joshua',
  'Judges': 'Tanakh/Prophets/Judges',
  'I Samuel': 'Tanakh/Prophets/I Samuel',
  'II Samuel': 'Tanakh/Prophets/II Samuel',
  'I Kings': 'Tanakh/Prophets/I Kings',
  'II Kings': 'Tanakh/Prophets/II Kings',
  'Isaiah': 'Tanakh/Prophets/Isaiah',
  'Jeremiah': 'Tanakh/Prophets/Jeremiah',
  'Ezekiel': 'Tanakh/Prophets/Ezekiel',
  // Ketuvim
  'Psalms': 'Tanakh/Writings/Psalms',
  'Proverbs': 'Tanakh/Writings/Proverbs',
  'Job': 'Tanakh/Writings/Job',
  'Song of Songs': 'Tanakh/Writings/Song of Songs',
  'Song_of_Songs': 'Tanakh/Writings/Song of Songs',
  'Ruth': 'Tanakh/Writings/Ruth',
  'Lamentations': 'Tanakh/Writings/Lamentations',
  'Ecclesiastes': 'Tanakh/Writings/Ecclesiastes',
  'Esther': 'Tanakh/Writings/Esther',
  'Daniel': 'Tanakh/Writings/Daniel',
  'I Chronicles': 'Tanakh/Writings/I Chronicles',
  'II Chronicles': 'Tanakh/Writings/II Chronicles',
};

// Special name mappings from textStudies link refs to standard names
const refToStdName = {
  'Song_of_Songs': 'Song of Songs',
  'Shmuel Aleph': 'I Samuel',
  'Shmuel Bet': 'II Samuel',
  'Melachim Aleph': 'I Kings',
  'Melachim Bet': 'II Kings',
  'Divrei Hayamim Aleph': 'I Chronicles',
  'Divrei Hayamim Bet': 'II Chronicles',
};

const TORAH_BOOKS = ['Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy'];

// A book-level Torah link ("Genesis") means the first parasha of that book.
const torahBookFirstParasha = {
  'Genesis': 'Bereshit',
  'Exodus': 'Shemot',
  'Leviticus': 'Vayikra',
  'Numbers': 'Bamidbar',
  'Deuteronomy': 'Devarim',
};

// Catalog spellings that differ from Sefaria's parasha sharedTitle
// (both sides are compared after parashaKey() normalization).
const parashaAliases = {
  'berechit': 'bereshit',
  'noah': 'noach',
  'chayeisarah': 'chayeisara',
  'vayetze': 'vayetzei',
  'shemini': 'shmini',
  'achareimot': 'achreimot',
  'shelach': 'shlach',
  'ekev': 'eikev',
  'kitetze': 'kiteitzei',
  'vayelech': 'vayeilech',
};

const parashaKey = name => {
  const k = name.toLowerCase().replace(/[^a-z]/g, '');
  return parashaAliases[k] ?? k;
};

// "Genesis 25:19-28:9" (ou "Deuteronomy 31:1-30", même chapitre) → { book, c1, v1, c2, v2 }
function parseRef(ref) {
  const m = ref.replace(/[\u2013]/g, '-').match(/^(.+) (\d+):(\d+)-(?:(\d+):)?(\d+)$/);
  if (!m) throw new Error(`Ref non reconnue : ${ref}`);
  return { book: m[1], c1: +m[2], v1: +m[3], c2: m[4] ? +m[4] : +m[2], v2: +m[5] };
}

// Verses of a chapter:verse range, flattened across chapter boundaries.
// `chapters` is the RAW he array (no filtering, so verse indexes stay exact).
function sliceRef(chapters, { c1, v1, c2, v2 }) {
  if (c1 === c2) return chapters[c1 - 1].slice(v1 - 1, v2);
  const out = [...chapters[c1 - 1].slice(v1 - 1)];
  for (let c = c1 + 1; c < c2; c++) out.push(...chapters[c - 1]);
  out.push(...chapters[c2 - 1].slice(0, v2));
  return out;
}

const ALIYA_LABELS = ['1re montée', '2e montée', '3e montée', '4e montée', '5e montée', '6e montée', '7e montée'];

// The twelve minor prophets (Trei Asar), concatenated with per-chapter labels.
const TREI_ASAR_BOOKS = [
  ['Hosea', 'Hochéa'], ['Joel', 'Yoël'], ['Amos', 'Amos'], ['Obadiah', 'Ovadia'],
  ['Jonah', 'Yona'], ['Micah', 'Mikha'], ['Nahum', 'Nahoum'], ['Habakkuk', 'Havakouk'],
  ['Zephaniah', 'Tsefania'], ['Haggai', 'Hagaï'], ['Zechariah', 'Zekharia'], ['Malakhi', 'Malakhi'],
];
const TREI_ASAR_GCS = {
  'Hosea': 'Tanakh/Prophets/Hosea', 'Joel': 'Tanakh/Prophets/Joel', 'Amos': 'Tanakh/Prophets/Amos',
  'Obadiah': 'Tanakh/Prophets/Obadiah', 'Jonah': 'Tanakh/Prophets/Jonah', 'Micah': 'Tanakh/Prophets/Micah',
  'Nahum': 'Tanakh/Prophets/Nahum', 'Habakkuk': 'Tanakh/Prophets/Habakkuk', 'Zephaniah': 'Tanakh/Prophets/Zephaniah',
  'Haggai': 'Tanakh/Prophets/Haggai', 'Zechariah': 'Tanakh/Prophets/Zechariah', 'Malakhi': 'Tanakh/Prophets/Malachi',
};

const tanakhEntries = textStudies.filter(t => t.type === 'Tanakh');

if (shouldRun('tanakh')) {
  console.log('\n=== Tanakh ===');

  // Parasha structures (verse-exact boundaries + the 7 aliyot) from the Sefaria index.
  const parashaIndex = {}; // parashaKey -> { book, wholeRef, refs }
  for (const book of TORAH_BOOKS) {
    const index = await withRetry(
      () => fetchJson(`https://www.sefaria.org/api/v2/raw/index/${book}`),
      `index/${book}`
    );
    for (const node of index.alt_structs.Parasha.nodes) {
      parashaIndex[parashaKey(node.sharedTitle)] = {
        book,
        wholeRef: node.wholeRef,
        refs: node.refs,
      };
    }
  }
  console.log(`  ✓ Index des parachiot (${Object.keys(parashaIndex).length} parachiot, montées incluses)`);

  // Targoum Onkelos des 5 livres (chnei mikra) : même grille chapitre:verset
  // que le texte massorétique, donc découpable avec les mêmes refs de montées.
  const onkelosCache = {}; // book -> [...chapters][...verses]
  await Promise.all(TORAH_BOOKS.map(async (book) => {
    try {
      const data = await withRetry(
        () => fetchJson(`${GCS}/Tanakh/Targum/Onkelos/Torah/Onkelos ${book}/Hebrew/merged.json`),
        `Onkelos ${book}`
      );
      onkelosCache[book] = (data.text ?? []).map(ch => (ch ?? []).map(v => stripHtml(v ?? '')));
      console.log(`  ✓ Downloaded Onkelos ${book}`);
    } catch (e) {
      console.error(`  ✗ Onkelos ${book}: ${e.message}`);
    }
  }));

  // Books needed: referenced Na"kh books, the 5 Torah books, Trei Asar, Ezra+Nehemiah.
  const booksNeeded = new Set(TORAH_BOOKS);
  for (const entry of tanakhEntries) {
    const rawRef = entry.link.replace('https://www.sefaria.org/', '');
    const stdName = refToStdName[rawRef] ?? rawRef;
    if (tanakhGcsMap[stdName]) booksNeeded.add(stdName);
    if (rawRef === 'Ezra-Nehemiah') { booksNeeded.add('Ezra'); booksNeeded.add('Nehemiah'); }
    if (rawRef === 'Trei Asar') for (const [gcsName] of TREI_ASAR_BOOKS) booksNeeded.add(gcsName);
  }

  const gcsPathOf = book =>
    TORAH_BOOKS.includes(book) ? `Tanakh/Torah/${book}` :
    book === 'Ezra' ? 'Tanakh/Writings/Ezra' :
    book === 'Nehemiah' ? 'Tanakh/Writings/Nehemiah' :
    TREI_ASAR_GCS[book] ?? tanakhGcsMap[book];

  // Download each needed book. `raw` keeps the untouched verse grid (for
  // verse-exact slicing); `clean` is the stripped version written to files.
  const bookCache = {}; // book -> { raw: [...chapters], clean: [...chapters] }
  const BATCH = 4;
  const bookList = [...booksNeeded];
  for (let i = 0; i < bookList.length; i += BATCH) {
    const batch = bookList.slice(i, i + BATCH);
    await Promise.all(batch.map(async (book) => {
      const gcsPath = gcsPathOf(book);
      if (!gcsPath) return;
      try {
        const heData = await withRetry(() => fetchJson(`${GCS}/${gcsPath}/Hebrew/merged.json`), `${book}/He`);
        const raw = (heData.text ?? []).map(ch => (ch ?? []).map(v => stripHtml(v ?? '')));
        bookCache[book] = { raw, clean: cleanTextArray(heData.text) };
        console.log(`  ✓ Downloaded ${book}`);
      } catch (e) {
        console.error(`  ✗ ${book}: ${e.message}`);
      }
    }));
    if (i + BATCH < bookList.length) await new Promise(r => setTimeout(r, 300));
  }

  // Now generate per-entry files
  for (const entry of tanakhEntries) {
    const rawRef = entry.link.replace('https://www.sefaria.org/', '');
    const slug = String(entry.id);
    const outPath = `${OUT}/tanakh/${slug}.json`;

    // Case 1: parasha (verse-exact, grouped by aliya). A Torah book link means
    // the first parasha of the book; "Parashat_X" links name the parasha directly.
    const parashaName = torahBookFirstParasha[rawRef] ?? rawRef.replace(/^Parashat_/, '').replace(/_/g, ' ');
    const parasha = parashaIndex[parashaKey(parashaName)];
    if (parasha && entry.livre !== "Nevi'im (Prophets)") {
      const book = bookCache[parasha.book];
      if (!book) { console.error(`  ✗ ${entry.name}: livre ${parasha.book} absent`); continue; }
      const whole = parseRef(parasha.wholeRef);
      const aliyot = parasha.refs.map(ref => sliceRef(book.raw, parseRef(ref)));
      const onkelos = onkelosCache[parasha.book];
      const targum = onkelos ? parasha.refs.map(ref => sliceRef(onkelos, parseRef(ref))) : undefined;
      writeFileSync(outPath, JSON.stringify({
        title: entry.name,
        fromBook: parasha.book,
        range: `${whole.c1}:${whole.v1}-${whole.c2}:${whole.v2}`,
        grouping: 'aliyot',
        blockLabels: ALIYA_LABELS.slice(0, aliyot.length),
        he: aliyot,
        ...(targum ? { targum } : {}),
      }), 'utf8');
      console.log(`  ✓ ${entry.name} (${parasha.wholeRef}, ${aliyot.length} montées${targum ? ', targoum' : ''}) → tanakh/${slug}.json`);
      continue;
    }

    // Case 2: Trei Asar, the 12 books concatenated, labelled per chapter.
    if (rawRef === 'Trei Asar') {
      const he = [];
      const blockLabels = [];
      let missing = false;
      for (const [gcsName, label] of TREI_ASAR_BOOKS) {
        const book = bookCache[gcsName];
        if (!book) { console.error(`  ✗ Trei Asar: ${gcsName} absent`); missing = true; break; }
        book.clean.forEach((chapter, i) => {
          he.push(chapter);
          blockLabels.push(`${label} ${i + 1}`);
        });
      }
      if (missing) continue;
      writeFileSync(outPath, JSON.stringify({ title: entry.name, blockLabels, he }), 'utf8');
      console.log(`  ✓ ${entry.name} (12 livres, ${he.length} chapitres) → tanakh/${slug}.json`);
      continue;
    }

    // Case 3: Ezra-Nehemiah, both books, labelled per chapter.
    if (rawRef === 'Ezra-Nehemiah') {
      const ezra = bookCache['Ezra'];
      const nehemiah = bookCache['Nehemiah'];
      if (!ezra || !nehemiah) { console.error('  ✗ Ezra-Nehemiah: livre absent'); continue; }
      const he = [...ezra.clean, ...nehemiah.clean];
      const blockLabels = [
        ...ezra.clean.map((_, i) => `Ezra ${i + 1}`),
        ...nehemiah.clean.map((_, i) => `Nehemia ${i + 1}`),
      ];
      writeFileSync(outPath, JSON.stringify({ title: entry.name, blockLabels, he }), 'utf8');
      console.log(`  ✓ ${entry.name} → tanakh/${slug}.json`);
      continue;
    }

    // Case 4: direct book mapping (Na"kh)
    const stdName = refToStdName[rawRef] ?? rawRef;
    if (tanakhGcsMap[stdName] && bookCache[stdName]) {
      const payload = { title: entry.name, he: bookCache[stdName].clean };
      // The full-Psalms entry gets "Tehilim n" labels instead of "Chapitre n".
      if (stdName === 'Psalms') {
        payload.blockLabels = payload.he.map((_, i) => `Tehilim ${i + 1}`);
      }
      writeFileSync(outPath, JSON.stringify(payload), 'utf8');
      console.log(`  ✓ ${entry.name} → tanakh/${slug}.json`);
      continue;
    }

    console.warn(`  ✗ ${entry.name} (${rawRef}): no mapping found`);
  }
}

// ---------- Rachi sur la Torah (option du chnei mikra) ----------
//
// Un fichier par entrée-paracha, séparé du fichier de la paracha
// (public/texts/rashi/<id>.json) : le commentaire ne se télécharge que quand
// le lecteur active l'option Rachi, la paracha seule reste légère.
//
// La découpe par montées ne repasse pas par l'index Sefaria : elle marche sur
// les fichiers de paracha DÉJÀ générés (fromBook, range, longueur de chaque
// montée), si bien que chaque fichier Rachi est aligné verset à verset sur le
// fichier de paracha réellement livré. Le lecteur aplatit les deux de la même
// façon et se repère par index (textService.loadParashaRashi) ; un verset sans
// commentaire garde un tableau vide. Seul le gras du dibbour hamat'hil
// (<b>…</b>) est conservé, le lecteur le met en avant.

/** Nettoyage de Rachi : tout le HTML sauf <b>…</b> (dibbour hamat'hil). */
function cleanRashiText(str) {
  if (!str) return '';
  return str
    .replace(/<(?!\/?b>)[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&thinsp;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/** Le texte d'un verset tel que le lecteur le voit (vide = ligne non affichée). */
function verseText(verse) {
  return (Array.isArray(verse) ? verse.flat(Infinity).join(' ') : String(verse ?? ''))
    .replace(/<[^>]*>/g, '')
    .replace(/\{[א-ת]\}/g, '')
    .trim();
}

if (shouldRun('rashi')) {
  console.log('\n=== Rachi sur la Torah ===');

  // Rachi calé sur la grille massorétique : Sefaria tronque les chapitres
  // après le dernier verset commenté, un chapitre plus court décalerait tous
  // les versets suivants de la marche par montées.
  const rashiCache = {}; // book -> [...chapters][...verses][commentaires]
  await Promise.all(TORAH_BOOKS.map(async (book) => {
    try {
      const [heData, rashiData] = await Promise.all([
        withRetry(() => fetchJson(`${GCS}/Tanakh/Torah/${book}/Hebrew/merged.json`), `${book}/He`),
        withRetry(
          () => fetchJson(`${GCS}/Tanakh/Rishonim on Tanakh/Rashi/Torah/Rashi on ${book}/Hebrew/merged.json`),
          `Rashi ${book}`
        ),
      ]);
      const grid = heData.text ?? [];
      const rashi = rashiData.text ?? [];
      rashiCache[book] = grid.map((chapter, c) => (chapter ?? []).map((_, v) => {
        const raw = rashi[c]?.[v];
        return (Array.isArray(raw) ? raw : raw ? [raw] : []).map(cleanRashiText).filter(Boolean);
      }));
      console.log(`  ✓ Downloaded Rashi ${book}`);
    } catch (e) {
      console.error(`  ✗ Rashi ${book}: ${e.message}`);
    }
  }));

  for (const entry of tanakhEntries) {
    let parashaFile;
    try {
      parashaFile = JSON.parse(readFileSync(`${OUT}/tanakh/${entry.id}.json`, 'utf8'));
    } catch {
      continue; // Pas de fichier : entrée non générée, rien à commenter.
    }
    if (parashaFile.grouping !== 'aliyot' || !parashaFile.fromBook || !parashaFile.range) continue;
    const rashiBook = rashiCache[parashaFile.fromBook];
    if (!rashiBook) { console.error(`  ✗ ${entry.name}: Rachi ${parashaFile.fromBook} absent`); continue; }

    const m = parashaFile.range.match(/^(\d+):(\d+)-(\d+):(\d+)$/);
    if (!m) { console.error(`  ✗ ${entry.name}: range illisible (${parashaFile.range})`); continue; }
    // Curseur chapitre/verset (base 0) avançant sur la grille massorétique,
    // une case par verset du fichier de paracha.
    let c = +m[1] - 1;
    let v = +m[2] - 1;
    let lastC = c;
    let lastV = v;
    const groups = (parashaFile.he ?? []).map(group => {
      const comments = [];
      for (const verse of group) {
        // Un verset vide n'est pas affiché par le lecteur : pas de ligne Rachi
        // non plus, les index restent alignés.
        if (verseText(verse)) comments.push(rashiBook[c]?.[v] ?? []);
        lastC = c;
        lastV = v;
        v++;
        if (v >= (rashiBook[c]?.length ?? 0)) { c++; v = 0; }
      }
      return comments;
    });
    if (lastC !== +m[3] - 1 || lastV !== +m[4] - 1) {
      console.error(`  ✗ ${entry.name}: fin de marche ${lastC + 1}:${lastV + 1} ≠ range ${parashaFile.range}`);
      continue;
    }

    const commented = groups.flat().filter(comments => comments.length > 0).length;
    writeFileSync(`${OUT}/rashi/${entry.id}.json`, JSON.stringify({
      title: entry.name,
      fromBook: parashaFile.fromBook,
      grouping: 'aliyot',
      he: groups,
    }), 'utf8');
    console.log(`  ✓ Rachi ${entry.name} (${commented} versets commentés) → rashi/${entry.id}.json`);
  }
}

// ---------- Commentaires de la Michna et des Neviim / Ketouvim ----------
//
// Les commentaires d'un passage s'ouvrent depuis son volet (CommentaryPanel.vue) :
// Rachi et Tossafot pour la guemara (plus haut), Rachi pour la Torah (plus
// haut), et ici :
//
// - la Michna : le Bartenura et les Tossefot Yom Tov, un fichier par traité
//   (public/texts/mishna-meforshim/<slug>.json) ;
// - les Neviim et les Ketouvim : Rachi, un fichier par entrée du catalogue
//   (public/texts/rashi/<id>.json), au format de Rachi sur une paracha ; le
//   fichier du livre de Tehilim (328) sert aussi aux psaumes lus un par un.
//
// Chaque fichier suit la grille du fichier de texte LIVRÉ : un groupe par
// groupe du fichier (chapitre, livre des Douze), dans chaque groupe une case
// par ligne que le lecteur affiche (une ligne vide n'en a pas), et dans
// chaque case la liste des commentaires. Le fichier de texte a perdu les
// chapitres vides de la source (cleanTextArray) : on refait la même marche
// sur la source pour savoir à quel chapitre de Sefaria répond chaque groupe.
// Le dibbour hamat'hil garde son gras (<b>…</b>) ; le point qui le suit dans
// la source rentre dans le gras, comme chez Rachi sur la Torah.
// `--only=commentaires` pour ne régénérer que ces fichiers.

/** Un commentaire de la source → son texte, le dibbour en gras. */
function commentText(raw) {
  return cleanRashiText(String(raw ?? '').replace(/<br\s*\/?>/g, ' ').replace(/\s+/g, ' '))
    .replace(/^<b>\s*([^<]*?)\s*<\/b>\s*([.:,])/, '<b>$1$2</b>')
    .replace(/^<b>\s*([^<]*?)\s*<\/b>/, '<b>$1</b>');
}

/** Les commentaires d'une case de la source (une chaîne, une liste, rien). */
function cellComments(cell) {
  return (Array.isArray(cell) ? cell.flat(Infinity) : cell ? [cell] : [])
    .map(commentText)
    .filter(Boolean);
}

/**
 * Le corps d'un texte de Sefaria : un tableau, ou, quand le texte a aussi une
 * introduction (les Tossefot Yom Tov sur Péa), le nœud sans nom d'un objet.
 */
function textBody(text) {
  return Array.isArray(text) ? text : (text?.[''] ?? []);
}

/** Les index des chapitres de la source que cleanTextArray garde. */
function keptChapters(source) {
  const kept = [];
  (source ?? []).forEach((chapter, i) => {
    const clean = Array.isArray(chapter)
      ? chapter.map(s => stripHtml(typeof s === 'string' ? s : ''))
      : typeof chapter === 'string' ? stripHtml(chapter) : '';
    if (clean === '' || (Array.isArray(clean) && clean.every(s => !s))) return;
    kept.push(i);
  });
  return kept;
}

/**
 * Un groupe du fichier de texte et le chapitre de la source qui lui répond →
 * une case par ligne affichée, avec les commentaires de chaque commentateur.
 */
function alignGroup(group, chapterOf) {
  const cells = [];
  (Array.isArray(group) ? group : [group]).forEach((line, v) => {
    if (!verseText(line)) return;
    cells.push(chapterOf(v));
  });
  return cells;
}

const MISHNA_MEFORSHIM = [
  ['bartenura', 'Rishonim on Mishnah/Bartenura', 'Bartenura on'],
  ['tosafotYomTov', 'Acharonim on Mishnah/Tosafot Yom Tov', 'Tosafot Yom Tov on'],
];

// Les traités que mishnaSederMap ne connaît pas (leurs fichiers de texte
// datent d'une version antérieure du script), et les noms de Sefaria qui ne
// sont pas « Mishnah <nom du catalogue> ».
const MISHNA_SEDER_EXTRA = {
  'Avot': 'Seder Nezikin', 'Middot': 'Seder Kodashim', 'Kinnim': 'Seder Kodashim',
  'Keilim': 'Seder Tahorot', 'Oholot': 'Seder Tahorot', 'Negaim': 'Seder Tahorot',
  'Parah': 'Seder Tahorot', 'Toharot': 'Seder Tahorot', 'Mikvaot': 'Seder Tahorot',
  'Makhshirin': 'Seder Tahorot', 'Zavim': 'Seder Tahorot', 'Tevul Yom': 'Seder Tahorot',
  'Yadayim': 'Seder Tahorot', 'Oktzin': 'Seder Tahorot',
};
const MISHNA_SEFARIA_NAME = {
  'Avot': 'Pirkei Avot', 'Keilim': 'Mishnah Kelim', 'Toharot': 'Mishnah Tahorot',
};
// Le texte de Taanit s'écrit avec une apostrophe, ses commentaires sans.
const MISHNA_TEXT_NAME = { 'Taanit': "Mishnah Ta'anit" };
// Un dossier de Sefaria orthographié autrement que les autres.
const MISHNA_FOLDER_NAME = {
  'Tosafot Yom Tov on Mishnah Peah': 'Tosefot Yom Tov on Mishnah Peah',
};

// Les livres de Rachi, par leur nom Sefaria : Neviim, puis Ketouvim.
const RASHI_PROPHETS = new Set([
  'Joshua', 'Judges', 'I Samuel', 'II Samuel', 'I Kings', 'II Kings', 'Isaiah', 'Jeremiah',
  'Ezekiel', 'Hosea', 'Joel', 'Amos', 'Obadiah', 'Jonah', 'Micah', 'Nahum', 'Habakkuk',
  'Zephaniah', 'Haggai', 'Zechariah', 'Malachi',
]);

if (shouldRun('commentaires')) {
  console.log('\n=== Bartenura et Tossefot Yom Tov sur la Michna ===');
  mkdirSync(`${OUT}/mishna-meforshim`, { recursive: true });
  // Le nom du traité, comme textService le lit dans le lien du catalogue.
  const tractates = [...new Set(textStudies.filter(t => t.type === 'Mishna')
    .map(t => t.link.replace('https://www.sefaria.org/', '').replace(/^Mishnah_/, '').replace(/_/g, ' ')))];
  for (let i = 0; i < tractates.length; i += 5) {
    await Promise.all(tractates.slice(i, i + 5).map(async (tractate) => {
      const seder = mishnaSederMap[tractate] ?? MISHNA_SEDER_EXTRA[tractate];
      const sefaria = MISHNA_SEFARIA_NAME[tractate] ?? `Mishnah ${tractate}`;
      const slug = tractate.toLowerCase().replace(/ /g, '-').replace(/'/g, '');
      if (!seder) { console.warn(`  ⚠ ${tractate}: pas de seder`); return; }
      try {
        const shipped = JSON.parse(readFileSync(`${OUT}/mishna/${slug}.json`, 'utf8'));
        const source = await withRetry(
          () => fetchJson(`${GCS}/Mishnah/${seder}/${MISHNA_TEXT_NAME[tractate] ?? sefaria}/Hebrew/merged.json`),
          `Mishna ${tractate}`,
        );
        const kept = keptChapters(source.text);
        if (kept.length !== (shipped.he ?? []).length) {
          throw new Error(`${kept.length} chapitres à la source, ${shipped.he?.length} livrés`);
        }
        const out = { title: tractate };
        for (const [key, dir, prefix] of MISHNA_MEFORSHIM) {
          const folder = MISHNA_FOLDER_NAME[`${prefix} ${sefaria}`] ?? `${prefix} ${sefaria}`;
          const data = await withRetry(
            () => fetchJson(`${GCS}/Mishnah/${dir}/${seder}/${folder}/Hebrew/merged.json`),
            folder,
          ).catch(() => null);
          if (!data) { console.warn(`  ⚠ ${folder}: absent`); continue; }
          out[key] = shipped.he.map((group, g) =>
            alignGroup(group, m => cellComments(textBody(data.text)[kept[g]]?.[m])));
        }
        writeFileSync(`${OUT}/mishna-meforshim/${slug}.json`, JSON.stringify(out), 'utf8');
        console.log(`  ✓ ${tractate} → mishna-meforshim/${slug}.json`);
      } catch (e) {
        console.error(`  ✗ ${tractate}: ${e.message}`);
      }
    }));
  }

  console.log('\n=== Rachi sur les Neviim et les Ketouvim ===');
  // Le livre de chaque groupe du fichier livré, dans l'ordre des groupes.
  const booksOf = entry => {
    const rawRef = entry.link.replace('https://www.sefaria.org/', '');
    if (rawRef === 'Trei Asar') return TREI_ASAR_BOOKS.map(([b]) => (b === 'Malakhi' ? 'Malachi' : b));
    if (rawRef === 'Ezra-Nehemiah') return ['Ezra', 'Nehemiah'];
    const std = refToStdName[rawRef] ?? rawRef;
    return tanakhGcsMap[std] ? [std] : [];
  };
  const textPathOf = book =>
    `Tanakh/${RASHI_PROPHETS.has(book) ? 'Prophets' : 'Writings'}/${book}`;
  const rashiPathOf = book =>
    `Tanakh/Rishonim on Tanakh/Rashi/${RASHI_PROPHETS.has(book) ? 'Prophets' : 'Writings'}/Rashi on ${book}`;

  for (const entry of tanakhEntries.filter(e => booksOf(e).length)) {
    try {
      const shipped = JSON.parse(readFileSync(`${OUT}/tanakh/${entry.id}.json`, 'utf8'));
      // Chaque groupe livré → [livre, chapitre de la source].
      const places = [];
      const rashiOf = {};
      for (const book of booksOf(entry)) {
        const [text, rashi] = await Promise.all([
          withRetry(() => fetchJson(`${GCS}/${textPathOf(book)}/Hebrew/merged.json`), book),
          withRetry(() => fetchJson(`${GCS}/${rashiPathOf(book)}/Hebrew/merged.json`), `Rashi ${book}`),
        ]);
        rashiOf[book] = textBody(rashi.text);
        for (const c of keptChapters(text.text)) places.push([book, c]);
      }
      if (places.length !== (shipped.he ?? []).length) {
        throw new Error(`${places.length} chapitres à la source, ${shipped.he?.length} livrés`);
      }
      const he = shipped.he.map((group, g) => {
        const [book, c] = places[g];
        return alignGroup(group, v => cellComments(rashiOf[book][c]?.[v]));
      });
      const commented = he.flat().filter(cell => cell.length > 0).length;
      writeFileSync(`${OUT}/rashi/${entry.id}.json`, JSON.stringify({ title: entry.name, he }), 'utf8');
      console.log(`  ✓ Rachi ${entry.name} (${commented} versets commentés) → rashi/${entry.id}.json`);
    } catch (e) {
      console.error(`  ✗ Rachi ${entry.name}: ${e.message}`);
    }
  }
}

// ---------- Moussar : 'Hovot Halévavot et Pélé Yoets ----------
//
// Le rayon d'étude du moussar (voir l'en-tête pour le format et la
// numérotation des sections). Le texte garde la ponctuation de sa source ;
// seules les balises tombent, et un <br> y va à la ligne.

if (shouldRun('moussar')) {
  console.log('\n=== Moussar (\'Hovot Halévavot, Pélé Yoets) ===');

  const moussarEntries = new Map(
    textStudies.filter(t => t.type === 'Moussar').map(t => [t.id, t]),
  );
  /** Les paragraphes d'un passage, nettoyés, un <br> devenant une ligne. */
  const moussarLines = paragraphs => (Array.isArray(paragraphs) ? paragraphs : [])
    .flatMap(p => (typeof p === 'string' ? p.split(/<br\s*\/?>/i) : []))
    .map(line => stripHtml(line).replace(/\s{2,}/g, ' ').trim())
    .filter(Boolean);
  const writeMoussar = (id, sections) => {
    const entry = moussarEntries.get(id);
    if (!entry) throw new Error(`entrée ${id} absente du catalogue`);
    const empty = sections.filter(s => s.he.length === 0).map(s => s.n);
    if (empty.length) throw new Error(`${entry.name} : sections vides (${empty.join(', ')})`);
    // Le catalogue annonce le nombre de sections (liste des chapitres,
    // découpage du partage) : un écart veut dire que la source a bougé.
    if (sections.length !== entry.totalSections) {
      throw new Error(
        `${entry.name} : ${sections.length} sections, le catalogue en annonce ${entry.totalSections}`,
      );
    }
    writeFileSync(`${OUT}/moussar/${id}.json`, JSON.stringify({ title: entry.name, sections }), 'utf8');
    console.log(`  ✓ ${entry.name} → moussar/${id}.json (${sections.length} sections)`);
  };

  // 'Hovot Halévavot : l'introduction de l'auteur (400), puis les dix portes
  // (401 à 410), dans l'ordre du livre. Les ajouts de la fin (« Addenda » :
  // poème, admonition, prière) n'en font pas partie.
  const HOVOT_PORTES = [
    'First Treatise on Unity',
    'Second Treatise on Examination',
    'Third Treatise on Service of God',
    'Fourth Treatise on Trust',
    'Fifth Treatise on Devotion',
    'Sixth Treatise on Submission',
    'Seventh Treatise on Repentance',
    'Eighth Treatise on Examining the Soul',
    'Ninth Treatise on Abstinence',
    'Tenth Treatise on Devotion to God',
  ];
  try {
    const data = await withRetry(
      () => fetchJson(`${GCS}/Jewish Thought/Rishonim/Duties of the Heart/Duties of the Heart/Hebrew/merged.json`),
      'Duties of the Heart',
    );
    const text = data.text ?? {};
    writeMoussar(400, [{ n: 1, he: moussarLines(text['Introduction of the Author']) }]);
    HOVOT_PORTES.forEach((key, i) => {
      const porte = text[key];
      if (!porte || !Array.isArray(porte[''])) throw new Error(`porte absente : ${key}`);
      writeMoussar(401 + i, [
        { n: 0, he: moussarLines(porte.Introduction) },
        ...porte[''].map((chapitre, c) => ({ n: c + 1, he: moussarLines(chapitre) })),
      ]);
    });
  } catch (e) {
    console.error(`  ✗ 'Hovot Halévavot: ${e.message}`);
  }

  // Pélé Yoets : 391 sujets rangés par lettre (420 à 441), chacun sous son
  // numéro dans le livre. Le premier sujet d'une lettre s'ouvre sur
  // « אות ב: » (la lettre ש s'écrit « אות : »), son premier paragraphe sur le
  // nom du sujet, en gras ou suivi de « - ». Les sujets 392 à 403 de la
  // source sont vides, le « Supplement » n'est pas du livre.
  const PELE_LETTRES = [
    ['א', 1], ['ב', 22], ['ג', 42], ['ד', 58], ['ה', 73], ['ו', 100], ['ז', 104],
    ['ח', 118], ['ט', 149], ['י', 159], ['כ', 179], ['ל', 199], ['מ', 208],
    ['נ', 238], ['ס', 256], ['ע', 270], ['פ', 292], ['צ', 301], ['ק', 311],
    ['ר', 326], ['ש', 341], ['ת', 376],
  ];
  const PELE_DERNIER = 391;
  // Les sujets dont la source n'écrit le nom ni en gras ni avant un « - ».
  const PELE_TITRES = { 245: 'נדה' };
  const LETTRE = /^אות\s*([א-ת]?)\s*:\s*/;
  const peleTitle = (n, first) => {
    const bold = first.trim().match(/^(?:אות\s*[א-ת]?\s*:\s*)?<b>([^<]+)<\/b>/);
    const plain = stripHtml(first).replace(LETTRE, '');
    const title = bold
      ? bold[1].replace(LETTRE, '').trim()
      : plain.includes(' - ')
        ? plain.slice(0, plain.indexOf(' - ')).trim()
        : PELE_TITRES[n];
    if (!title || title.length > 40 || !plain.startsWith(title)) {
      throw new Error(`sujet ${n} : nom introuvable (« ${plain.slice(0, 40)} »)`);
    }
    return title;
  };
  try {
    const data = await withRetry(
      () => fetchJson(`${GCS}/Musar/Acharonim/Pele Yoetz/Hebrew/merged.json`),
      'Pele Yoetz',
    );
    const sujets = data.text?.[''] ?? [];
    if (sujets.slice(PELE_DERNIER).some(s => moussarLines(s).length > 0)) {
      throw new Error(`des sujets au-delà du ${PELE_DERNIER}e ne sont plus vides`);
    }
    const debuts = new Map(PELE_LETTRES.map(([lettre, debut]) => [debut, lettre]));
    // Chaque lettre s'ouvre là où on l'attend, et nulle part ailleurs.
    for (let n = 1; n <= PELE_DERNIER; n++) {
      const first = stripHtml(String(sujets[n - 1]?.[0] ?? ''));
      const m = first.match(LETTRE);
      const attendue = debuts.get(n);
      if (n === 1 ? m : Boolean(m) !== (attendue !== undefined)) {
        throw new Error(`sujet ${n} : début de lettre inattendu (« ${first.slice(0, 20)} »)`);
      }
      if (m && m[1] && m[1] !== attendue) {
        throw new Error(`sujet ${n} : lettre ${m[1]}, ${attendue} attendue`);
      }
    }
    PELE_LETTRES.forEach(([, debut], i) => {
      const fin = i + 1 < PELE_LETTRES.length ? PELE_LETTRES[i + 1][1] - 1 : PELE_DERNIER;
      const sections = [];
      for (let n = debut; n <= fin; n++) {
        const sujet = sujets[n - 1] ?? [];
        sections.push({ n, title: peleTitle(n, String(sujet[0] ?? '')), he: moussarLines(sujet) });
      }
      writeMoussar(420 + i, sections);
    });
  } catch (e) {
    console.error(`  ✗ Pélé Yoets: ${e.message}`);
  }
}

// ---------- Halakha : Choulhan Aroukh et Kitsour Choulhan Aroukh ----------
//
// Le rayon d'étude de la halakha. Une entrée du catalogue par groupe de
// lois : les « hilkhot » du Choulhan Aroukh, telles que Sefaria les découpe
// (Hilkhot Tsitsit : simanim 8 à 24), et des groupes de même nature pour le
// Kitsour, qui n'en a pas (Chabbat : simanim 72 à 96). Le catalogue donne le
// premier siman de chaque entrée (son lien) ; elle va jusqu'à la veille de la
// suivante du même livre, la dernière jusqu'à la fin du livre.
//
// public/texts/halakha/<id>.json : { title, sections: [{ n, title?, he }] },
// comme le moussar. `n` est le numéro du siman dans le livre (celui des
// références « Choulhan Aroukh, Ora'h Hayim 8 »), `title` son intitulé en
// hébreu, `he` ses séifim, un par ligne : la ligne 3 est le séif 3. Le
// Choulhan Aroukh écrit l'intitulé en tête du premier séif (« דין השכמת
// הבוקר. ובו ט סעיפים: ») ; il en est retiré, sans le nombre de séifim. Le
// Kitsour le tient de la table des matières de Sefaria. Un siman vide de la
// source (Yoré Déa 169) n'a pas de section.
//
// public/texts/halakha-meforshim/<id>/<t>.json (Choulhan Aroukh seulement) :
// les commentaires de chaque séif, par tranches de cinq simanim (la tranche t
// tient les simanim 5t à 5t + 4 de l'entrée), pour que le volet ne charge que
// ceux du siman ouvert : l'entrée la plus lourde, Hilkhot Halvaa, en pèse
// 4,5 Mo. Le format est celui des commentaires de la Michna (voir plus
// haut) : `simanim` donne les numéros des simanim de la tranche, dans
// l'ordre, puis chaque commentateur une grille siman × séif × commentaires. Le texte de
// Sefaria marque dans chaque séif l'endroit où s'accroche chaque commentaire
// (<i data-commentator="Magen Avraham" data-order="3">, ou data-label="ג"
// pour la Michna Broura) : c'est ce numéro qui range le commentaire sous son
// séif. Un commentaire que le texte ne marque pas n'est pas repris.
// That number is also the comment's own (the seif katan of the Mishna
// Berura, « (ג) »): `numbers` keeps it, one grid per commentator aligned on
// its comments ({ mishnaBerura: siman × séif × number }). It is an object,
// not a grid, so that a version of the app that does not read it skips it.
// `--only=halakha` pour ne régénérer que ce rayon.

/** Les commentateurs de chaque partie : clé du fichier, nom dans les marques du texte, dossier Sefaria. */
const HALAKHA_PARTS = {
  'Shulchan Arukh, Orach Chayim': [
    ['mishnaBerura', 'Mishnah Berurah', 'Mishnah Berurah/Mishnah Berurah'],
    ['magenAvraham', 'Magen Avraham', 'Magen Avraham/Magen Avraham'],
    ['taz', 'Turei Zahav', 'Turei Zahav/Turei Zahav on Shulchan Arukh, Orach Chayim'],
    ['chaareiTechouva', "Sha'arei Teshuvah", "Sha'arei Teshuvah/Sha'arei Teshuvah on Shulchan Arukh, Orach Chayim"],
    ['baerHetev', "Ba'er Hetev", "Ba'er Hetev/Ba'er Hetev on Shulchan Arukh, Orach Chayim"],
  ],
  "Shulchan Arukh, Yoreh De'ah": [
    ['chakh', 'Siftei Kohen', "Siftei Kohen/Siftei Kohen on Shulchan Arukh, Yoreh De'ah"],
    ['taz', 'Turei Zahav', "Turei Zahav/Turei Zahav on Shulchan Arukh, Yoreh De'ah"],
    ['pithheiTechouva', 'Pithei Teshuva', "Pitchei Teshuvah/Pitchei Teshuva on Shulchan Arukh, Yoreh De'ah"],
    ['baerHetev', "Ba'er Hetev", "Ba'er Hetev/Ba'er Hetev on Shulchan Arukh, Yoreh De'ah"],
  ],
  'Shulchan Arukh, Even HaEzer': [
    ['helkatMehokek', 'Chelkat Mechokek', 'Chelkat Mechokek/Chelkat Mechokek'],
    ['beitChmouel', 'Beit Shmuel', 'Beit Shmuel/Beit Shmuel'],
    ['taz', 'Turei Zahav', 'Turei Zahav/Turei Zahav on Shulchan Arukh, Even HaEzer'],
    ['pithheiTechouva', 'Pithei Teshuva', 'Pitchei Teshuvah/Pitchei Teshuva on Shulchan Arukh, Even HaEzer'],
    ['baerHetev', "Ba'er Hetev", "Ba'er Hetev/Ba'er Hetev on Shulchan Arukh, Even HaEzer"],
  ],
  'Shulchan Arukh, Choshen Mishpat': [
    ['sma', "Me'irat Einayim", "Me'irat Einayim/Me'irat Einayim on Shulchan Arukh, Choshen Mishpat"],
    ['chakh', 'Siftei Kohen', 'Siftei Kohen/Siftei Kohen on Shulchan Arukh, Choshen Mishpat'],
    ['ketsotHahochen', 'Ketzot HaChoshen', 'Ketzot HaChoshen/Ketzot HaChoshen on Shulchan Arukh, Choshen Mishpat'],
    ['pithheiTechouva', 'Pithei Teshuva', 'Pitchei Teshuvah/Pitchei Teshuva on Shulchan Arukh, Choshen Mishpat'],
    ['baerHetev', "Ba'er Hetev", "Ba'er Hetev/Ba'er Hetev on Shulchan Arukh, Choshen Mishpat"],
  ],
};

/** Simanim par fichier de commentaires : à garder d'accord avec textService (HALAKHA_MEFORSHIM_CHUNK). */
const HALAKHA_MEFORSHIM_CHUNK = 5;

const HEBREW_LETTER_VALUES = {
  א: 1, ב: 2, ג: 3, ד: 4, ה: 5, ו: 6, ז: 7, ח: 8, ט: 9, י: 10, כ: 20, ך: 20, ל: 30, מ: 40,
  ם: 40, נ: 50, ן: 50, ס: 60, ע: 70, פ: 80, ף: 80, צ: 90, ץ: 90, ק: 100, ר: 200, ש: 300, ת: 400,
};
/** « קכג » → 123 : la valeur d'un nombre écrit en lettres hébraïques. */
const hebrewNumber = s => [...String(s ?? '')].reduce((sum, c) => sum + (HEBREW_LETTER_VALUES[c] ?? 0), 0);

const HALAKHA_MARK = /<i data-commentator="?([^">]+)"([^>]*)><\/i>/g;

/** Les commentaires qu'un séif appelle : [nom du commentateur, numéro]. */
function seifMarks(seif) {
  return [...String(seif).matchAll(HALAKHA_MARK)].map(([, name, attrs]) => {
    const order = attrs.match(/data-order="(\d+)"/);
    const label = attrs.match(/data-label="([^"]*)"/);
    return [name, order ? Number(order[1]) : hebrewNumber(label?.[1])];
  });
}

/** Le texte d'un séif : sans balises ni marques, un <br> devenant une espace. */
const seifText = seif => stripHtml(String(seif).replace(/<br\s*\/?>/gi, ' ')).replace(/\s+/g, ' ').trim();

/**
 * L'intitulé qu'un siman du Choulhan Aroukh porte en gras en tête de son
 * premier séif, sans le nombre de séifim : « דין השכמת הבוקר. ובו ט
 * סעיפים: » → « דין השכמת הבוקר ». Rend aussi le séif sans l'intitulé.
 */
function simanTitle(first) {
  const m = String(first).match(/^\s*<b>([\s\S]*?)<\/b>\s*(?:<br\s*\/?>)?/);
  if (!m) return { title: '', rest: first };
  const title = seifText(m[1]).replace(/[.,]?\s*ובו\s+[^.]*?סעי(?:פים|ף(?:\s+אחד)?)\s*:?\s*$/, '').trim();
  // Les marques de l'intitulé appartiennent au premier séif : on les garde.
  const marks = m[1].match(/<i data-commentator[^>]*><\/i>/g) ?? [];
  return { title, rest: marks.join('') + String(first).slice(m[0].length) };
}

/** Un commentaire de la source → son texte, le dibbour hamat'hil en gras. */
function halakhaComment(raw) {
  const text = (Array.isArray(raw) ? raw.flat(Infinity).join(' ') : String(raw ?? ''))
    // Le numéro du séif katan, « (א) », que le volet n'affiche pas.
    .replace(/^\s*\([א-ת"'׳״]{1,5}\)\s*/, '');
  return /^\s*<b>/.test(text) ? commentText(text) : meforashComment(text);
}

if (shouldRun('halakha')) {
  console.log('\n=== Halakha (Choulhan Aroukh, Kitsour Choulhan Aroukh) ===');
  mkdirSync(`${OUT}/halakha`, { recursive: true });
  // Les tranches se réécrivent de zéro : une tranche disparue de la source
  // ne doit pas rester servie.
  rmSync(`${OUT}/halakha-meforshim`, { recursive: true, force: true });
  mkdirSync(`${OUT}/halakha-meforshim`, { recursive: true });

  const entries = textStudies.filter(t => t.type === 'Halakha');
  /** Le livre de Sefaria et le premier siman d'une entrée, lus dans son lien. */
  const placeOf = entry => {
    const m = decodeURIComponent(entry.link).match(/sefaria\.org\/(.+)\.(\d+)$/);
    if (!m) throw new Error(`${entry.name} : lien illisible (${entry.link})`);
    return { book: m[1].replace(/_/g, ' '), from: Number(m[2]) };
  };
  const books = [...new Set(entries.map(e => placeOf(e).book))];

  for (const book of books) {
    try {
      const isKitsour = book === 'Kitzur Shulchan Arukh';
      const path = isKitsour ? 'Halakhah/Kitzur Shulchan Arukh' : `Halakhah/Shulchan Arukh/${book}`;
      const source = await withRetry(() => fetchJson(`${GCS}/${path}/Hebrew/merged.json`), book);
      const simanim = textBody(source.text);

      // Les intitulés du Kitsour : sa table des matières (« [סימן א] דיני השכמת הבקר »).
      const kitsourTitles = isKitsour
        ? (await withRetry(
            () => fetchJson('https://storage.googleapis.com/sefaria-export/schemas/Kitzur_Shulchan_Arukh.json'),
            'Kitzur schema',
          )).alts?.Topic?.nodes?.map(node => String(node.heTitle ?? '').replace(/^\s*\[[^\]]*\]\s*/, '').trim()) ?? []
        : [];
      if (isKitsour && kitsourTitles.length !== simanim.length) {
        throw new Error(`${kitsourTitles.length} intitulés pour ${simanim.length} simanim`);
      }

      // Chaque siman : son intitulé, ses séifim affichés, leurs marques.
      const parsed = simanim.map((siman, s) => {
        const seifim = Array.isArray(siman) ? siman.map(String) : [];
        if (seifim.length === 0) return null;
        let title = kitsourTitles[s] ?? '';
        if (!isKitsour) {
          const head = simanTitle(seifim[0]);
          title = head.title;
          seifim[0] = head.rest;
        }
        const he = seifim.map(seifText);
        const empty = he.findIndex(line => !line);
        if (empty >= 0) throw new Error(`siman ${s + 1} : séif ${empty + 1} vide`);
        return { n: s + 1, title, he, marks: seifim.map(seifMarks) };
      });

      // Les commentateurs de la partie, téléchargés une fois pour toutes ses entrées.
      const meforshim = [];
      for (const [key, name, dir] of HALAKHA_PARTS[book] ?? []) {
        const data = await withRetry(
          () => fetchJson(`${GCS}/Halakhah/Shulchan Arukh/Commentary/${dir}/Hebrew/merged.json`),
          dir,
        );
        meforshim.push({ key, name, text: textBody(data.text), missing: 0, total: 0 });
      }

      const bookEntries = entries.filter(e => placeOf(e).book === book).sort((a, b) => placeOf(a).from - placeOf(b).from);
      bookEntries.forEach((entry, i) => {
        const from = placeOf(entry).from;
        const to = i + 1 < bookEntries.length ? placeOf(bookEntries[i + 1]).from - 1 : simanim.length;
        const kept = parsed.slice(from - 1, to).filter(Boolean);
        // Le catalogue annonce le nombre de sections (liste des simanim) : un
        // écart veut dire que la source a bougé.
        if (kept.length !== entry.totalSections) {
          throw new Error(`${entry.name} : ${kept.length} simanim, le catalogue en annonce ${entry.totalSections}`);
        }
        const sections = kept.map(({ n, title, he }) => (title ? { n, title, he } : { n, he }));
        writeFileSync(`${OUT}/halakha/${entry.id}.json`, JSON.stringify({ title: entry.name, sections }), 'utf8');

        if (meforshim.length === 0) {
          console.log(`  ✓ ${entry.name} → halakha/${entry.id}.json (${sections.length} simanim)`);
          return;
        }
        const chunks = new Map();
        for (const siman of kept) {
          const t = Math.floor(siman.n / HALAKHA_MEFORSHIM_CHUNK);
          if (!chunks.has(t)) chunks.set(t, { title: entry.name, simanim: [] });
          chunks.get(t).simanim.push(siman.n);
        }
        for (const chunk of chunks.values()) {
          for (const commentator of meforshim) chunk[commentator.key] = [];
          chunk.numbers = Object.fromEntries(meforshim.map(({ key }) => [key, []]));
        }
        for (const { n, marks } of kept) {
          const chunk = chunks.get(Math.floor(n / HALAKHA_MEFORSHIM_CHUNK));
          for (const commentator of meforshim) {
            const comments = Array.isArray(commentator.text[n - 1]) ? commentator.text[n - 1] : [];
            const seen = new Set();
            const seifim = marks.map(seifMarksList => seifMarksList
              .filter(([name]) => name === commentator.name)
              .flatMap(([, k]) => {
                // Un commentaire appelé deux fois ne se lit qu'au premier appel.
                if (seen.has(k)) return [];
                seen.add(k);
                commentator.total++;
                const comment = k > 0 ? halakhaComment(comments[k - 1]) : '';
                if (!comment) commentator.missing++;
                return comment ? [[comment, k]] : [];
              }));
            chunk[commentator.key].push(seifim.map(seif => seif.map(([comment]) => comment)));
            chunk.numbers[commentator.key].push(seifim.map(seif => seif.map(([, k]) => k)));
          }
        }
        mkdirSync(`${OUT}/halakha-meforshim/${entry.id}`, { recursive: true });
        for (const [t, chunk] of chunks) {
          writeFileSync(`${OUT}/halakha-meforshim/${entry.id}/${t}.json`, JSON.stringify(chunk), 'utf8');
        }
        console.log(`  ✓ ${entry.name} → halakha/${entry.id}.json, halakha-meforshim/${entry.id}/ (${sections.length} simanim)`);
      });
      for (const { name, missing, total } of meforshim) {
        // Quelques marques sans commentaire, c'est la source ; au-delà d'un
        // pour cent, c'est l'alignement qui a cassé.
        if (missing > total / 100) throw new Error(`${name} : ${missing} marques sans commentaire sur ${total}`);
        if (missing) console.warn(`  ⚠ ${book}, ${name} : ${missing} marques sans commentaire sur ${total}`);
      }
    } catch (e) {
      console.error(`  ✗ ${book}: ${e.message}`);
    }
  }
}

// ---------- Tefila : Sli'hot + Brahot (liturgie) ----------
//
// Textes du rite séfarade (Edot HaMizrach), comme le public de l'application.
// Un fichier par entrée du catalogue, nommé par son id (comme le Tanakh), au
// format tefila : une suite de blocs { label?, when?, lines }. `label` pose
// une séparation dans le fil du texte ; `when` (Chabbat, Roch Hodech,
// Hanouka…) réserve le bloc au jour où son ajout se dit, le lecteur le rend
// alors dans une carte (voir dailyCycles.activeOccasions et TextBlock.when).
//
// CE CORPUS NE SE RÉGÉNÈRE PAS AVEC LES AUTRES. Ce que le script écrit ici
// n'est que le fil brut de Sefaria ; les fichiers livrés portent en plus une
// mise en forme liturgique écrite à la main, que ce script ne sait pas
// produire et qu'il écraserait : didascalies en trois langues (`rubric`),
// reprises de l'assemblée (`b`), répétitions (`repeat`), strophes (`lead`,
// `tight`), encadrés des dix jours (`fold`), variantes (`variants`), et deux
// piyoutim absents de la source. Il faut donc le demander explicitement,
// `node scripts/download-texts.mjs --only=tefila`, et reprendre la mise en
// forme après coup (src/__tests__/tefilaTexts.test.ts la vérifie).

if (ONLY === 'tefila') {
  console.log('\n=== Tefila (Sli\'hot + Brahot) ===');

  const tefilaEntries = textStudies.filter(t => t.type === 'Moadim' || t.type === 'Brahot');
  const tefilaEntry = latin => {
    const entry = tefilaEntries.find(t => t.name.includes(`(${latin})`));
    if (!entry) throw new Error(`Entrée absente du catalogue : ${latin}`);
    return entry;
  };
  // Fichiers nommés par le slug latin de l'entrée, même règle que
  // textService.resolveFilePath (« Brakha A'harona » → brakha-aharona.json).
  const tefilaSlug = latin => latin.toLowerCase().replace(/ /g, '-').replace(/['’‘`]/g, '');
  const writeTefila = (latin, blocks) => {
    const entry = tefilaEntry(latin);
    const file = `tefila/${tefilaSlug(latin)}.json`;
    writeFileSync(`${OUT}/${file}`, JSON.stringify({
      title: entry.name,
      blocks,
    }), 'utf8');
    console.log(`  ✓ ${latin} → ${file} (${blocks.length} blocs)`);
  };
  // Les repères textuels se cherchent sans vocalisation.
  const stripNiqqud = s => s.normalize('NFC').replace(/[֑-ׇ]/g, '');
  const checkAnchor = (lines, [at, needle]) => {
    if (!stripNiqqud(stripHtml(lines[at] ?? '')).includes(needle)) {
      throw new Error(`repère « ${needle} » attendu à la ligne ${at}, structure amont changée`);
    }
  };

  // Sli'hot : le rite quotidien d'Eloul et des dix jours. Le texte est plat
  // chez Sefaria ; on y pose des séparations aux grands jalons du rite,
  // chacun validé par son incipit.
  const SELICHOT_SECTIONS = [
    [0, 'קמתי', 'Kamti béachmoret'],
    [1, 'אשרי', 'Achré'],
    [3, 'בן אדם', 'Ben Adam'],
    [12, 'אל מלך', 'El Melekh · Vayaavor (13 middot)'],
    [14, 'רחמנא', 'Rahamana'],
    [54, 'אנשי אמונה', 'Anché émouna'],
    [57, 'תמהנו', 'Tamahnou méraot'],
    [60, 'אנחנו בושנו', 'Vidoui (Achamnou)'],
    [71, 'שמע ישראל', 'Chéma Israël'],
    [86, 'אלהינו שבשמים', 'Élohénou chébachamayim'],
    [150, 'ברגז רחם', 'Anénou'],
    [155, 'אל רחום שמך', 'El rahoum chemakh'],
    [169, 'עשה למען', 'Assé lemaan'],
    [185, 'אביוניך', 'Piyoutim'],
    [193, 'אל מלך', 'El Melekh · Vayaavor'],
    [195, 'בזכרי', 'Lekha Éli'],
    [201, 'לדוד אליך', 'LeDavid élékha (Tehilim 25)'],
    [202, 'אתאנו', 'Ataanou'],
    [208, 'אבינו אב הרחמן', 'Hochiénou lemaan chemekha'],
    [220, 'אבינו מלכנו', 'Avinou Malkénou'],
    [222, 'שומר ישראל', 'Chomer Israël'],
    [226, 'קדיש', 'Kaddich et clôture'],
  ];
  try {
    const data = await withRetry(
      () => fetchJson(`${GCS}/Liturgy/High Holidays/Selichot Edot HaMizrach/Hebrew/merged.json`),
      'Selichot',
    );
    const raw = data.text ?? [];
    for (const [at, needle] of SELICHOT_SECTIONS) checkAnchor(raw, [at, needle]);
    const blocks = SELICHOT_SECTIONS.map(([from, , label], i) => {
      const to = i + 1 < SELICHOT_SECTIONS.length ? SELICHOT_SECTIONS[i + 1][0] : raw.length;
      return { label, lines: cleanTextArray(raw.slice(from, to)) };
    });
    writeTefila("Sli'hot", blocks);
  } catch (e) {
    console.error(`  ✗ Sli'hot: ${e.message}`);
  }

  // Siddur Edot HaMizrach : Birkat Hamazon (« Post Meal Blessing »),
  // Brakha A'harona (« Al Hamihya » + Boré nefachot) et Birkat Halevana.
  try {
    const data = await withRetry(
      () => fetchJson(`${GCS}/Liturgy/Siddur/Siddur Edot HaMizrach/Hebrew/merged.json`),
      'Siddur Edot HaMizrach',
    );

    // Birkat Hamazon : le fil du texte en blocs sans titre (des paragraphes,
    // pas de séparations), et les ajouts du calendrier en blocs `when`.
    // Les lignes d'instruction qui ne font qu'énoncer la condition (« בשבת
    // אומרים ») sont retirées : la carte et son titre les remplacent.
    const BIRKAT_ZONES = [
      { from: 1, to: 16 },
      { from: 18, to: 20, when: 'nissim', label: 'Al hanissim', check: [17, 'בחנוכה ופורים'] },
      { from: 21, to: 22 },
      { from: 24, to: 24, when: 'shabbat', label: 'Retsé véhahalitsénou', check: [23, 'בשבת'] },
      { from: 26, to: 33, when: 'moed', label: 'Yaalé véyavo', check: [25, 'בראש חודש'] },
      { from: 34, to: 34 },
      { from: 35, to: 40, when: 'shabbat-or-moed', label: "En cas d'oubli de Retsé ou de Yaalé véyavo", check: [35, 'אם שכח'] },
      { from: 41, to: 42 },
      { from: 44, to: 44, when: 'shabbat', label: 'Chabbat', check: [43, 'בשבת'] },
      { from: 46, to: 46, when: 'rosh-chodesh', label: 'Roch Hodech', check: [45, 'בר'] },
      { from: 48, to: 48, when: 'rosh-hashana', label: 'Roch Hachana', check: [47, 'ברה'] },
      { from: 50, to: 50, when: 'sukkot', label: 'Souccot', check: [49, 'בסוכות'] },
      { from: 52, to: 52, when: 'moadim', label: 'Jours de fête', check: [51, 'במועדים'] },
      { from: 54, to: 54, when: 'yom-tov', label: 'Yom Tov', check: [53, 'ביו'] },
      { from: 55, to: 58 },
    ];
    const pm = data.text?.['Post Meal Blessing'] ?? [];
    checkAnchor(pm, [0, 'ברכת המזון']);
    for (const zone of BIRKAT_ZONES) if (zone.check) checkAnchor(pm, zone.check);
    writeTefila('Birkat Hamazon', BIRKAT_ZONES.map(zone => ({
      ...(zone.label ? { label: zone.label } : {}),
      ...(zone.when ? { when: zone.when } : {}),
      lines: cleanTextArray(pm.slice(zone.from, zone.to + 1)),
    })));

    // Brakha a'harona : le Mé'ein chaloch complet du siddour (avec ses
    // variantes selon l'aliment et les mentions des jours, telles qu'un
    // siddour les imprime), puis Boré nefachot.
    const mihya = data.text?.['Al Hamihya'] ?? [];
    checkAnchor(mihya, [0, 'מעין שלוש']);
    const enjoyments = data.text?.['Blessings on Enjoyments'] ?? [];
    const nefashot = enjoyments.find(l => stripNiqqud(stripHtml(l)).includes('בורא נפשות'));
    if (!nefashot) throw new Error('Boré nefachot introuvable dans le siddour');
    writeTefila("Brakha A'harona", [
      { label: "Mé'ein chaloch (Al hami'hya)", lines: cleanTextArray(mihya.slice(1)) },
      { label: 'Boré nefachot', lines: cleanTextArray([nefashot]) },
    ]);

    const levana = data.text?.['Blessing of the Moon'] ?? [];
    checkAnchor(levana, [0, 'ברכת הלבנה']);
    writeTefila('Birkat Halevana', [{ lines: cleanTextArray(levana.slice(1)) }]);
  } catch (e) {
    console.error(`  ✗ Siddur Edot HaMizrach: ${e.message}`);
  }

  // Cheva Brahot : les sept bénédictions, du livret Birkat Hamazon.
  try {
    const data = await withRetry(
      () => fetchJson(`${GCS}/Liturgy/Other Liturgy Works/Birkat Hamazon/Hebrew/merged.json`),
      'Birkat Hamazon (livret)',
    );
    const sheva = cleanTextArray(data.text?.['Sheva Brachot']);
    if (sheva.length === 0) throw new Error('section vide : Sheva Brachot');
    writeTefila('Cheva Brahot', [{ lines: sheva }]);
  } catch (e) {
    console.error(`  ✗ Cheva Brahot: ${e.message}`);
  }
}

// The misprints of the sources that a download brings back.
for (const lost of applyTextErrata(OUT)) console.error(`  ✗ erratum not found, see scripts/lib/text-errata.mjs: ${lost}`);

console.log('\n✅ Done!');
