# Svirac KR-100

Glazbeni player za **Windows 11** koji izgleda i ponaša se kao DJ gramofon s izravnim pogonom.
Svira glazbu s računala (MP3, WAV, FLAC, OGG, M4A/AAC, OPUS), a ploču možeš hvatati i vrtjeti
rukom: scratch naprijed i natrag, sviranje unatrag, pitch ±8/±16 %, nudge, stroboskop, ciljno svjetlo…

![Svirac KR-100](docs/svirac-kr100-svira.png)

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

### Svirac kao zadani program za glazbu

Instalacijski program (`…Setup.exe`, ne prijenosna verzija) registrira Svirac za MP3, WAV, FLAC, OGG, M4A, AAC i OPUS.
Nakon instalacije desni klik na pjesmu → **Otvori pomoću** → **Odaberi drugu aplikaciju** → **Svirac KR-100** → **Postavi kao zadano**,
ili **Postavke → Aplikacije → Zadane aplikacije → Svirac KR-100**. Windows ne dopušta da se program sam postavi kao zadani.
Deinstalacija briše registraciju.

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
| Povlačenje kućišta ili naslova pjesme gore | pomiče prozor |

### Lijevi izbornik i gornja traka

- **Lijevi izbornik** je stalno vidljiv: otvaranje glazbe, sljedeća/prethodna, start/stop, unatrag, igla,
  brzine 33/45/78, raspon pitcha, pitch reset, popis i postavke, veličina prozora i novi gramofon.
  Uključene opcije su označene crvenom crtom.
- **Timer** (gore lijevo): proteklo vrijeme velikim brojkama, ispod preostalo i ukupno. Klik zamjenjuje proteklo i preostalo.
- **Uvećani valni oblik**: 6 sekundi oko igle, pomiče se dok pjesma svira. Bas je crven, visoki tonovi plavi,
  a okomite crte su udarci (svaki četvrti jači). Povlačenje mišem lijevo-desno = scratch.
- **Pregled cijele pjesme** (tanka traka ispod): klik ili povlačenje premotava.
- Iznad valnog oblika: naslov, trenutni BPM (s pitchom), pitch i brzina.

- **Otvori datoteke…** (O): odaberi jednu ili više pjesama (Ctrl ili Shift za više, Ctrl+A za sve).
- **Otvori mapu…**: klikni bilo koju pjesmu iz mape i na ploču idu pjesme iz te mape (prvih 12 po imenu).

Glazbu možeš i povući mišem iz Explorera na gramofon, ili je otvoriti s „Otvori pomoću…".

### Ploča: 12 pjesama (6 + 6) i singlica

Kao na pravom gramofonu, na ploču stane najviše **12 pjesama**: **strana A (A1–A6)** i **strana B (B1–B6)**.
Pjesme se slažu redom po imenu (kao u Exploreru): prvih 6 na stranu A, sljedećih 6 na stranu B.
Npr. 7 pjesama = A1–A6 i B1, a od 30 odabranih na ploču idu prvih 12.
Pjesma koja je već na ploči ne dodaje se ponovno, nego svira s mjesta na kojem je.
Ako odabrane pjesme ne stanu sve, dodaju se koliko ima mjesta (poruka kaže koliko nije stalo).
Ako je ploča potpuno puna, a odabereš novu pjesmu (npr. dvoklikom u Exploreru), skida se stara ploča i stavlja nova s odabranim pjesmama.
Pjesmu iz popisa makni s ✕ da oslobodiš mjesto, a s ▲ / ▼ je premjesti (i na drugu stranu).

- **LP (33⅓ okr/min, 12")**: pjesme jedne strane su „utisnute" jedna za drugom, s kratkom tišinom između.
  Na ploči se vide razmaci između pjesama, a naljepnica piše **STRANA A / B** i popis pjesama.
  Ručku možeš spustiti na bilo koju pjesmu, kao na pravoj ploči.
  „▶ Sviraj stranu A/B" u popisu (ili „LP – strana A/B" u lijevom izborniku) stavlja tu stranu na gramofon.
- **Okreni ploču** (F): stavlja drugu stranu. Na kraju strane A ploča se okrene sama (može se isključiti),
  a s „Ponavljaj" nakon strane B opet svira strana A.
- **Singlica (7", 45 okr/min)**: kad odabereš **jednu pjesmu** (dvoklik u popisu, gumb **45**, ili G za trenutnu pjesmu),
  na gramofonu se pojavi mala ploča s velikom rupom i naljepnicom pjesme (s omotom, ako ga datoteka ima).
  Adapter 45 iz ležišta gore lijevo prelazi na osovinu, a brzina se prebaci na 45.
  Ako je ručno vratiš na 33, singlica svira presporo, kao na pravom gramofonu.

  ![Singlica na gramofonu](docs/svirac-kr100-singlica.png)

- Otvoriš li **jednu datoteku** (npr. dvoklikom u Exploreru), svira kao singlica. Otvoriš li **više datoteka**,
  one popune slobodna mjesta i svira strana na kojoj je prva od njih, od te pjesme.
  Program se uvijek pokreće prazan i ne pamti ploču iz prošlog sviranja (postavke se pamte).
- Timer gore mjeri trenutnu pjesmu (npr. „PROTEKLO · A2"), a pregled valnog oblika pokazuje cijelu stranu s granicama pjesama.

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
| N / B | sljedeća / prethodna pjesma (na kraju strane okreće ploču) |
| F | okreni ploču (strana A ↔ B) |
| G | trenutna pjesma kao singlica |
| + / − | glasnoća |
| P | popis i postavke |
| Ctrl+N | novi gramofon (drugi prozor) |
| F11 | puni zaslon |

## DJ mogućnosti

- **Izravni pogon i okretni moment**: ploča prati motor s podesivim zaletom, kočenjem i hvatom slipmata.
- **Scratch i cueing**: ploča prati ruku bez kašnjenja; zvuk se mijenja s brzinom ploče, unatrag svira unatrag.
- **Sviranje unatrag** (Shift+START ili R).
- **Pitch** ±8 % i ±16 %, **quartz lock** reset, nudge za beatmatching.
- **BPM i udarci** se procjenjuju kod učitavanja; trenutni BPM (s pitchom) piše u gornjoj traci, a udarci su ucrtani u valni oblik.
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
| `src/audio.js` | dekodiranje, BPM i udarci, valni oblik, ID3 oznake (naslov, izvođač, omot) |
| `src/waveform.js` | gornja traka: uvećani valni oblik, pregled pjesme |
| `src/app.js` | stanje, miš i tipkovnica, lijevi izbornik, timer, popis pjesama, postavke |

Sučelje radi i u običnom pregledniku (bez Electrona) za brzo isprobavanje:

```bash
npm run web
```

## Napomene

- Natpisi na kućištu, slipmatu i pločici su „Svirac KR-100". Mijenjaju se na jednom mjestu: `BRAND` u `src/geometry.js`.
- Fontovi Bitter, Great Vibes i Roboto Condensed su pod licencom SIL Open Font License (u `src/fonts`).
