// Beispielplan (Demo): 4 Trainingstage mit je 4–5 Übungen. Eigenen Plan direkt in der App unter „Plan bearbeiten“ pflegen.
// 'last' = optionale Startwerte [[kg, Wdh.], …] pro Satz, falls man Werte aus einer alten App übernehmen will.
export const DAYS = [
  { id: 'u1', name: 'Upper 1' },
  { id: 'l1', name: 'Lower 1' },
  { id: 'u2', name: 'Upper 2' },
  { id: 'l2', name: 'Lower 2' }
];
function ex(id, name, reps, last, note) {
  return { id, name, sets: 4, reps, pause: 90, video: '', note: note || '', last: last || null };
}
// Wiederholungen: „12.10.8.6“ = pro Satz, „12/15“ = Bereich
export const SEED_PLAN = {
  u1: [
    ex('u1a', 'Klimmzüge an der Maschine', '8.8.6.6'),
    ex('u1b', 'Kurzhantel-Schrägbankdrücken', '10.8.8.6'),
    ex('u1c', 'Rudern am Kabelzug', '12.10.8.6'),
    ex('u1d', 'Brustpresse', '12.10.8.6'),
    ex('u1e', 'Seitheben mit Kurzhanteln', '12/15')
  ],
  l1: [
    ex('l1a', 'Kniebeuge an der Multipresse', '12.10.8.6'),
    ex('l1b', 'Beinstrecker', '12.10.8.6'),
    ex('l1c', 'Beinbeuger liegend', '10.8.6.6'),
    ex('l1e', 'Wadenheben sitzend', '20')
  ],
  u2: [
    ex('u2a', 'Latzug', '12.10.8.6'),
    ex('u2b', 'Schrägbankdrücken an der Multipresse', '12.10.8.6'),
    ex('u2f', 'Trizepsdrücken mit Seil', '12/15'),
    ex('u2g', 'Crunch am Kabelzug', '15')
  ],
  l2: [
    ex('l2a', 'Hackenschmidt-Maschine', '10.8.8.6'),
    ex('l2b', 'Beinpresse 45°', '12.10.8.6'),
    ex('l2c', 'Beinbeuger sitzend', '12.10.8.6'),
    ex('l2f', 'Bizepscurls am Kabelzug', '12/15')
  ]
};

// Übungsvideos (öffentliche YouTube-Videos, eingebettet über youtube-nocookie, erst nach Klick).
// VIDEOS_VERSION erhöhen, wenn neue Links in bestehende Pläne nachgetragen werden sollen (nur leere Felder).
export const VIDEOS_VERSION = 1;
const V = {
  u1a: 'THSFzwAqYgk', u1b: 'DnV3R4vp3K0', u1c: 'IzoCF_b3cIY', u1d: 'kGi96Jehc9Y', u1e: 'LT1Eo-q58yg',
  l1a: '_jcAAqMMtnc', l1b: 'yR_LqZYSIgM', l1c: 'jxctD6fL_FQ', l1e: '_LxQH4o7COk',
  u2a: 'S0no-Q03h74', u2b: 'oe7N2GUzHIw', u2f: '5P2Gt2bIgcE', u2g: '3qjoXDTuyOE',
  l2a: 'plv5ur26Q7A', l2b: '3R0SOJ3alTA', l2c: '4oM2espdd3o', l2f: '_hRnRorKRWs'
};
export const VIDEOS = Object.fromEntries(Object.entries(V).map(([k, id]) => [k, 'https://www.youtube.com/watch?v=' + id]));
Object.values(SEED_PLAN).flat().forEach((e) => { if (!e.video && VIDEOS[e.id]) e.video = VIDEOS[e.id]; });
