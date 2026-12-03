// Voice library. Every entry maps to a model file that scripts/download-voices.sh installs;
// voices whose model file is missing are filtered out at runtime (never listed if not playable).
// Accent labels for multi-speaker corpora follow the corpus' own speaker metadata.
const single = [
  ['en_US-joe-medium', null, 'Joe', 'M', 'American', 'CC0'],
  ['en_US-john-medium', null, 'John', 'M', 'American', 'Public domain'],
  ['en_US-norman-medium', null, 'Norman', 'M', 'American', 'Public domain'],
  ['en_US-ryan-medium', null, 'Ryan', 'M', 'American', 'CC BY-NC-SA 4.0'],
  ['en_US-hfc_male-medium', null, 'Hal', 'M', 'American', 'CC BY-NC-SA 4.0'],
  ['en_US-kristin-medium', null, 'Kristin', 'F', 'American', 'Public domain'],
  ['en_US-amy-medium', null, 'Amy', 'F', 'American', 'See model card'],
  ['en_US-lessac-medium', null, 'Linda', 'F', 'American', 'Blizzard 2013 (non-commercial)'],
  ['en_US-hfc_female-medium', null, 'Hannah', 'F', 'American', 'CC BY-NC-SA 4.0'],
  ['en_GB-northern_english_male-medium', null, 'Owen', 'M', 'British (Northern England)', 'CC BY-SA 4.0'],
  ['en_GB-cori-medium', null, 'Cori', 'F', 'British', 'CC BY 4.0'],
  ['en_GB-jenny_dioco-medium', null, 'Jenny', 'F', 'British', 'See model card'],
  ['en_GB-alba-medium', null, 'Alba', 'F', 'British (Scottish)', 'CC BY 4.0'],
  ['en_GB-southern_english_female-low', null, 'Sophie', 'F', 'British (Southern England)', 'CC BY-SA 4.0'],
];
const vctk = [
  ['p226', 'M', 'English'], ['p227', 'M', 'English'], ['p232', 'M', 'English'], ['p243', 'M', 'English'], ['p254', 'M', 'English'], ['p256', 'M', 'English'],
  ['p258', 'M', 'English'], ['p259', 'M', 'English'], ['p270', 'M', 'English'], ['p273', 'M', 'English'], ['p225', 'F', 'English'], ['p228', 'F', 'English'],
  ['p240', 'F', 'English'], ['p237', 'M', 'Scottish'], ['p241', 'M', 'Scottish'], ['p246', 'M', 'Scottish'], ['p234', 'F', 'Scottish'], ['p245', 'M', 'Irish'],
  ['p298', 'M', 'Irish'], ['p266', 'F', 'Irish'], ['p292', 'M', 'Northern Irish'], ['p238', 'F', 'Northern Irish'], ['p248', 'F', 'Indian'], ['p251', 'M', 'Indian'],
  ['p376', 'M', 'Indian'], ['p314', 'F', 'South African'], ['p347', 'M', 'South African'], ['p326', 'M', 'Australian'], ['p374', 'M', 'Australian'],
  ['p335', 'F', 'New Zealand'], ['p302', 'M', 'Canadian'], ['p316', 'M', 'Canadian'], ['p303', 'F', 'Canadian'], ['p311', 'M', 'American'], ['p345', 'M', 'American'],
  ['p294', 'F', 'American'], ['p253', 'F', 'Welsh'],
];
const l2 = [
  ['ABA', 'M', 'Arabic'], ['YBAA', 'M', 'Arabic'], ['SKA', 'F', 'Arabic'], ['ZHAA', 'F', 'Arabic'], ['ASI', 'M', 'Hindi'], ['RRBI', 'M', 'Hindi'], ['SVBI', 'F', 'Hindi'], ['TNI', 'F', 'Hindi'],
  ['BWC', 'M', 'Mandarin'], ['TXHC', 'M', 'Mandarin'], ['LXC', 'F', 'Mandarin'], ['NCC', 'F', 'Mandarin'], ['HKK', 'M', 'Korean'], ['YKWK', 'M', 'Korean'], ['HJK', 'F', 'Korean'], ['YDCK', 'F', 'Korean'],
  ['EBVS', 'M', 'Spanish'], ['ERMS', 'M', 'Spanish'], ['MBMPS', 'F', 'Spanish'], ['NJS', 'F', 'Spanish'], ['HQTV', 'M', 'Vietnamese'], ['TLV', 'M', 'Vietnamese'], ['PNV', 'F', 'Vietnamese'], ['THV', 'F', 'Vietnamese'],
];

export function buildCatalog(speakerMaps) {
  const out = [];
  for (const [model, , name, gender, accent, license] of single)
    out.push({ id: `piper:${model}`, engine: 'piper', model, speaker: null, name, gender, accent, license, group: accent.startsWith('American') ? 'American' : 'British' });
  for (const [spk, gender, accent] of vctk) {
    const sid = speakerMaps['en_GB-vctk-medium']?.[spk];
    if (sid == null) continue;
    out.push({ id: `piper:en_GB-vctk-medium:${spk}`, engine: 'piper', model: 'en_GB-vctk-medium', speaker: sid, name: `VCTK ${spk.toUpperCase()}`, gender, accent: `${accent} English`, license: 'CC BY 4.0', group: ['English', 'Scottish', 'Irish', 'Northern Irish', 'Welsh'].includes(accent) ? 'British & Irish' : 'International' });
  }
  for (const [spk, gender, l1] of l2) {
    const sid = speakerMaps['en_US-l2arctic-medium']?.[spk];
    if (sid == null) continue;
    out.push({ id: `piper:en_US-l2arctic-medium:${spk}`, engine: 'piper', model: 'en_US-l2arctic-medium', speaker: sid, name: `L2 ${spk}`, gender, accent: `English, ${l1}-speaking`, license: 'CC BY-NC 4.0', group: 'International' });
  }
  return out;
}
