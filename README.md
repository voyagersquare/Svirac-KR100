# Svirac KR-100

Glazbeni player za **Windows 11** koji izgleda i ponaša se kao DJ gramofon s izravnim pogonom.
Svira glazbu s računala (MP3, WAV, FLAC, OGG, M4A/AAC, OPUS), a ploču možeš hvatati i vrtjeti
rukom: scratch naprijed i natrag, sviranje unatrag, pitch ±8/±16 %, nudge, stroboskop, ciljno svjetlo…

![Svirac KR-100](docs/svirac-kr100.png)

## Pokretanje

Potreban je [Node.js](https://nodejs.org) 20 ili noviji.

```bash
npm install
```

```bash
npm start
```

Izrada instalacijskog programa (`dist/…Setup….exe`) i prijenosne verzije (`dist/…portable….exe`):

```bash
npm run dist
```

Svaki push na GitHub pokreće i radnju **Windows build** (`.github/workflows/build-windows.yml`),
koja gotove `.exe` datoteke sprema kao artefakt `Svirac-KR100-Windows`.

## Kako se upravlja

| Dio gramofona | Što radi |
|---|---|
| **START · STOP** | pokreće / zaustavlja motor (zalet i kočenje se podešavaju). **Shift+klik** = sviranje unatrag |
| **Ploča / slipmat** | uhvati mišem i vuci: scratch naprijed i natrag. Dok držiš ploču, tanjur se i dalje vrti ispod slipmata, a kad je pustiš, motor je odmah vrati na brzinu (visoki okretni moment) |
| Kotačić iznad ploče | nudge – kratko ubrzaj ili uspori ploču za usklađivanje ritma |
| **Rub tanjura** | drži – kočenje prstom |
| **Ručka (tonearm)** | povuci glavu zvučnice bilo gdje na ploču: položaj igle = mjesto u pjesmi (vanjski rub je početak, unutra je kraj). Na rubu je uvodni žlijeb |
| **Ručica za podizanje (cue)** | podiže i polagano spušta iglu |
| **Pitch klizač** | ±8 % (ili ±16 % s **×2**). Gore je sporije, dolje brže. Kotačić = fino, dvoklik = 0 |
| **RESET** | quartz lock – pitch točno na 0 %, svijetli LED kod 0 |
| **33 / 45** | brzina ploče. Shift+klik na 45 = 78 okr/min |
| **Stroboskop** | crveno svjetlo dolje lijevo. Redovi točkica „stoje" kad je brzina točna (+6.4 / +3.3 / 0 / −3.3 %), inače klize. Frekvencija mreže (50/60 Hz) bira se u postavkama |
| **Ciljno svjetlo** | gumb dolje u sredini |
| **Napajanje** | OFF/ON gumb dolje lijevo. Bez struje se tanjur polako zaustavlja sam |
| **Protuuteg** | kotačić = glasnoća |
| **Anti-skating** | kotačić = pucketanje vinila |
| **Adapter 45** (gore lijevo) | otvori glazbu |
| **Pločica** (dolje desno) | popis pjesama, vrijeme, BPM i postavke |
| Desni klik | izbornik (veličina prozora, puni zaslon, novi gramofon…) |
| Povlačenje kućišta | pomiče prozor |

Glazbu možeš i povući mišem iz Explorera na gramofon, ili je otvoriti s „Otvori pomoću…".

### Tipkovnica

| Tipka | Radnja |
|---|---|
| Razmak | start / stop |
| R | naprijed / unatrag |
| 3 / 4 / 7 | 33⅓ / 45 / 78 okr/min |
| ↑ / ↓ | pitch ±0.1 % (Shift = ±1 %) |
| 0 | pitch reset |
| X | raspon ±8 / ±16 % |
| ← / → | nudge; Shift+← / → = premotaj ±10 s |
| Z / C (drži) | scratch unatrag / naprijed |
| Q | cue ručica |
| L | ciljno svjetlo |
| O, Ctrl+O | otvori glazbu |
| N / B | sljedeća / prethodna |
| + / − | glasnoća |
| P | popis i postavke |
| H | info traka (naslov, vrijeme, pitch, BPM) |
| Ctrl+N | novi gramofon (drugi prozor) |
| F11 | puni zaslon |

## DJ mogućnosti

- **Izravni pogon i okretni moment**: ploča prati motor s podesivim zaletom, kočenjem i hvatom slipmata.
- **Scratch i cueing**: ploča prati ruku bez kašnjenja; zvuk se mijenja s brzinom ploče, unatrag svira unatrag.
- **Sviranje unatrag** (Shift+START ili R).
- **Pitch** ±8 % i ±16 %, **quartz lock** reset, nudge za beatmatching.
- **BPM** se procjenjuje kod učitavanja, a trenutni BPM (s pitchom) piše u popisu i na info traci.
- **Dva gramofona**: „Novi gramofon" otvara drugi prozor. Svaki prozor može imati svoj **izlaz zvuka**
  (npr. jedan na zvučnike, drugi na slušalice za pripremu pjesme).
- **Vinilni karakter**: pucketanje i šum, phono ton i udarac kod spuštanja igle.

## Struktura

| Datoteka | Sadržaj |
|---|---|
| `main.js`, `preload.js` | Electron: prozor bez okvira, dijalozi za datoteke, čitanje glazbe |
| `src/render.js` | iscrtavanje gramofona (Canvas 2D, u mjerama referentne fotografije) |
| `src/geometry.js` | mjere i položaji dijelova, geometrija ručke, natpisi (`BRAND`) |
| `src/bodygrid.js` | osvjetljenje crvenog kućišta |
| `src/deck-worklet.js` | AudioWorklet: motor, ploča, igla, interpolacija zvuka |
| `src/audio.js` | dekodiranje, BPM, ID3 oznake (naslov, izvođač, omot) |
| `src/app.js` | stanje, miš i tipkovnica, popis pjesama, postavke |

Sučelje radi i u običnom pregledniku (bez Electrona) za brzo isprobavanje:

```bash
npm run web
```

## Napomene

- Natpisi na kućištu, slipmatu i pločici su „Svirac KR-100". Mijenjaju se na jednom mjestu: `BRAND` u `src/geometry.js`.
- Fontovi Bitter, Great Vibes i Roboto Condensed su pod licencom SIL Open Font License (u `src/fonts`).
