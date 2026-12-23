# Preferiti radio

Piccola web app/PWA statica per ascoltare e gestire web radio preferite da iPhone e desktop.

Funziona senza backend, login, database online, API key, tracking, analytics o cookie non necessari. I preferiti vengono salvati nel `localStorage` del browser.

## File principali

- `index.html`
- `style.css`
- `app.js`
- `live-audio.js`
- `equalizer.js`
- `manifest.webmanifest`
- `service-worker.js`
- `icons/icon-192.png`
- `icons/icon-512.png`

## Uso in locale

Puoi aprire `index.html` direttamente nel browser. In questo modo la parte principale dell'app funziona, ma il service worker PWA non viene registrato perché i browser non lo permettono da `file://`.

Per provare anche la PWA, servi la cartella con un piccolo server statico locale e apri l'indirizzo in browser, per esempio `http://localhost:8080`.

## Pubblicazione su GitHub Pages

1. Carica tutti i file del progetto in un repository GitHub.
2. Vai in `Settings` > `Pages`.
3. Scegli il branch da pubblicare, per esempio `main`, e la cartella root.
4. Apri l'URL generato da GitHub Pages, per esempio `https://username.github.io/nome-repo/`.

I percorsi sono relativi, quindi l'app è compatibile con la pubblicazione in sottocartella GitHub Pages.

## Aggiungere la PWA alla schermata Home su iPhone

1. Apri l'app pubblicata con Safari su iPhone.
2. Tocca il pulsante di condivisione.
3. Scegli `Aggiungi alla schermata Home`.
4. Conferma il nome.

Da Home Screen l'app si apre in modalità standalone. L'audio parte solo dopo un tap, come richiesto da iOS.

## Audio in background e interruzioni

L'app non ferma l'audio quando passa in background, quindi una radio già avviata può continuare mentre usi altre app, per esempio Mappe.

Il player usa i controlli multimediali del sistema dove disponibili e prova a gestire le interruzioni in modo morbido: fade in quando parte, fade out su pausa/stop, e ripresa automatica best-effort dopo pause non richieste dall'utente.

Il player mostra uno stato breve (`Carico...`, `In riproduzione`, `Fermata`, `Errore stream`). Il pulsante principale alterna Play e Stop: Stop ferma lo stream ma lascia la radio selezionata.

Durante telefonate, Siri, notifiche vocali o altre interruzioni, iOS mantiene il controllo finale dell'audio. In alcuni casi potrebbe mettere in pausa lo stream e richiedere un nuovo tap su Play.

## Equalizzatore

Nelle impostazioni è disponibile un equalizzatore opzionale a 6 bande: 80 Hz, 180 Hz, 400 Hz, 1 kHz, 3 kHz e 8 kHz. Ogni banda può essere regolata da -12 a +12 dB e le impostazioni restano salvate nel browser.

L’EQ si attiva dalle impostazioni. Alla prima attivazione durante l’ascolto la radio si ricollega con una richiesta CORS anonima. Su un flusso compatibile puoi poi passare da EQ a segnale originale senza interrompere la riproduzione. Azzera riporta tutte le bande a 0 dB.

Su iPhone e iPad, con EQ abilitato, l’app legge i flussi MP3 e AAC ADTS accessibili tramite fetch e li decodifica a blocchi prima dei filtri. Questo evita il silenzio che Safari può inviare ai filtri collegati al tag audio di una diretta. La lettura richiede che il server consenta CORS. Non sono incluse le playlist HLS. Il sistema può sospendere il trattamento in background. Per tornare al player nativo, disattiva l’EQ e riavvia la radio.

Il lettore mostra «EQ» quando rileva segnale dopo i filtri. Se il server non consente l’elaborazione o se il segnale non arriva, RadioFree riprova con il lettore diretto e indica «Senza EQ». Se il browser richiede un gesto per ripartire, premi Play. Il controllo si ripete alla prossima radio. Non vengono usati proxy.

Per misurare le sei bande apri [il test silenzioso](tests/eq.html) e premi «Verifica le bande». La prova usa un file WAV sintetico generato nel browser, senza modificare i preferiti.

## Preferiti

Dal pulsante impostazioni in alto a destra scegli `Aggiungi`, incolla l'URL diretto dello stream audio, inserisci un nome se vuoi, poi usa `Test Play` o `Aggiungi ai preferiti`.

Se lasci vuoto il nome, l'app prova a generarlo dall'URL. Se una radio con lo stesso URL è già nei preferiti, l'app evita il duplicato.

Nella lista principale le radio che avvii più spesso salgono automaticamente in alto. Il conteggio resta salvato solo nel browser.

Quando una radio è in riproduzione, la card corrispondente viene evidenziata e mostra il badge `In play`.

Nei risultati di ricerca e nel player la stellina indica lo stato del preferito: vuota quando la radio non è ancora aggiunta, piena quando è già nei preferiti.

## Homepage e URL stream

La homepage della radio è una pagina web visitabile, per esempio `https://nomeradio.example`.

L'URL stream è invece l'indirizzo diretto del flusso audio, per esempio un link `.mp3`, `.aac`, `.m3u8` o simile. Il player HTML5 ha bisogno dello stream diretto: incollare solo la homepage spesso non basta.

Alcune radio non funzionano se lo stream non è compatibile con il browser, se risponde lentamente, se usa formati non supportati o se usa `http://` dentro una pagina pubblicata in `https://`.

L'app mostra avvisi non bloccanti quando un URL sembra una homepage o quando uno stream potrebbe essere bloccato dal browser.

## Ricerca online

La tab `Cerca` usa la Radio Browser API pubblica per trovare radio online. Non richiede API key.

La ricerca è opzionale: se Radio Browser non risponde o la rete non è disponibile, puoi comunque aggiungere radio manualmente dal pulsante impostazioni.

I risultati arrivano da Radio Browser, un database pubblico e collaborativo di web radio. La ricerca usa nome, paese e genere/tag; quando scrivi testo senza scegliere un genere, l'app prova sia per nome sia per tag e mostra fino a 100 risultati validi. I menu di paese e genere sono ordinati alfabeticamente e si restringono a vicenda in base alle stazioni trovate. Sopra ai risultati viene mostrato un riepilogo dei filtri attivi. Se Radio Browser non fornisce un logo, l'app prova anche il favicon della homepage.

## Import/export

I preferiti sono salvati localmente nel singolo browser. Una lista creata su iPhone non appare automaticamente su Mac o su un altro telefono.

Per trasferire i dati:

- usa `Backup` per scaricare `mie-radio.json`;
- invia il file via AirDrop, iCloud Drive, email, WhatsApp, Telegram, Note o un altro sistema;
- sull'altro dispositivo usa `Importa` e scegli il file JSON.

Durante l'import l'app chiede se vuoi `aggiungi` oppure `sostituisci`.

Con `aggiungi`, le radio importate vengono unite alla lista esistente. Con `sostituisci`, la lista attuale viene rimpiazzata dalle radio valide presenti nel file. Le radio duplicate, riconosciute dallo stesso `streamUrl`, vengono saltate. Le radio non valide vengono ignorate.

Formato esportato:

```json
{
  "version": 1,
  "exportedAt": "2026-05-20T12:00:00.000Z",
  "stations": [
    {
      "id": "station-1716200000000",
      "name": "Latina Stereo",
      "streamUrl": "https://example.com/stream.mp3",
      "logoUrl": "https://example.com/logo.png",
      "notes": "",
      "createdAt": "2026-05-20T12:00:00.000Z"
    }
  ]
}
```

L'import accetta anche un semplice array JSON di radio.

## Aggiornare la PWA

Se dopo una pubblicazione GitHub Pages o la PWA installata su iPhone mostra ancora una versione vecchia, apri l'ingranaggio e usa `Aggiorna`.

Questa azione svuota solo la cache statica dell'app e ricarica la pagina. I preferiti e le regolazioni dell'equalizzatore non vengono cancellati.

## Pubblicità negli stream

L'app non contiene pubblicità, tracking o analytics. Eventuali spot interni allo stream della radio vengono trasmessi dalla radio stessa e non possono essere rimossi dall'app.

## Icone

Le icone PNG in `icons/` sono generate localmente come segnaposto semplici. Puoi sostituirle con icone personalizzate mantenendo gli stessi nomi file e dimensioni consigliate.
