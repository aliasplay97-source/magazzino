# Magazzino: l'app per il telefono

Gestionale di magazzino che si installa sul telefono. Non serve Claude, non serve un account e non c'è nessun server da tenere acceso. È fatto di soli file: si mette online una volta e poi si passa il link a chi si vuole.

## Cosa fa

- **Scansione dal vivo** con la fotocamera, sia codici a barre (EAN, UPC, Code 128…) sia QR. Hai mirino, torcia, cambio fotocamera e la foto come ripiego. Funziona anche una pistola scanner Bluetooth o USB.
- **Cassa** con cinque modalità: Vendi, Carica, Reso, Conta (inventario fisico) e Info.
  - Puoi applicare l'operazione subito a ogni lettura, oppure usare il **carrello** con sconto (in € o in %) e metodo di pagamento.
  - Ogni operazione si può annullare.
- **Varianti vere**, fino a 3 opzioni per prodotto (per esempio *Colore cuore*: Rosa, Bianco). Ogni variante ha la sua giacenza, il suo prezzo e costo, il suo codice a barre e QR, il suo SKU, la sua posizione e la sua foto. Se il cuore rosa finisce, il bianco resta disponibile.
- **Salvataggio automatico**: ogni vendita, carico o modifica si salva da sola. Un movimento sbagliato si annulla con la freccia ↶.
  - In **Altro → Impostazioni → Salvataggio** puoi scegliere *Manuale*: le modifiche si accumulano e premi **Salva** quando vuoi, con **Rivedi** per vederle e **Annulla tutte le modifiche** per tornare indietro.
- **Codici generati in automatico**: EAN-13 validi (prefisso modificabile) e SKU. Codici a barre e QR si possono condividere come immagine.
- **Etichette in PDF**:
  - formati: fogli A4 3×8, 4×10 e 5×13; rotoli 50×30, 40×25 e 62×29; etichette gioielli 30×20;
  - codice: a barre, QR, oppure entrambi;
  - si può stampare il prezzo e il nome del negozio, e chiedere un'etichetta per ogni pezzo in giacenza.
- **Report**:
  - incasso, pezzi venduti, margine e scontrino medio, confrontati con il periodo precedente;
  - grafico dell'incasso e classifica dei più venduti;
  - lista "da riordinare" da mandare su WhatsApp;
  - valore del magazzino.
- **Storico** di tutti i movimenti, con ricerca, filtri ed esportazione in CSV.
- **Shopify**: importa il CSV di prodotti esportato da Shopify (con varianti, codici, prezzi, quantità e foto) e crea il CSV da reimportare in Shopify.
- **Backup** protetto da password: un unico file cifrato con tutto il magazzino, foto comprese. Si può mandare su WhatsApp o per email e aprire su un altro telefono solo conoscendo la password.
- **Blocco con PIN**: l'app chiede il PIN ogni volta che si riapre, oppure dopo 1, 5 o 15 minuti fuori dall'app.
- Funziona **offline**, ha il **tema scuro** automatico e si **installa** sulla schermata Home.

## Metterla online (una volta sola)

L'app deve stare su un indirizzo **https**, perché il telefono concede la fotocamera solo a pagine sicure. Basta un hosting gratuito per siti statici.

**Netlify Drop (dal computer, 1 minuto)**
1. Estrai lo zip.
2. Apri `app.netlify.com/drop` e trascina dentro la cartella `magazzino-app`.
3. Crea l'account gratuito quando lo chiede, così il sito non scade.
4. Ricevi un link del tipo `https://nome-a-caso.netlify.app`, e puoi cambiare il nome dalle impostazioni del sito.

**GitHub Pages**
1. Crea un repository e carica tutti i file di questa cartella.
2. Vai in **Settings → Pages**, scegli *Deploy from a branch*, poi `main` e `/ (root)`.
3. Il link sarà `https://tuonome.github.io/nome-repository/`.

Vanno bene anche Cloudflare Pages, Vercel o qualunque hosting che serva file statici in https.

## Installarla sul telefono

- **Android (Chrome):** apri il link, poi menu **⋮ → Installa app**. In alternativa vai in **Altro → Installa app** dentro l'app.
- **iPhone (Safari):** apri il link, tocca **Condividi → Aggiungi alla schermata Home**.

## Il negozio online

Chi apre `https://aliasplay97-source.github.io/magazzino/` arriva al **negozio online**: l'insegna, la porta, e dentro il negozio in 2D.
Il cliente muove un personaggio tra gli scaffali (tocca il pavimento per camminare, tocca uno scaffale per vedere i prodotti), mette i prodotti nel cestino e va alla **cassa**, dove può mandare l'ordine su WhatsApp.

- Vede **solo i prodotti che segni "In vendita nel negozio online"** (nella scheda del prodotto o nel modulo di modifica).
- Ogni prodotto compare **una volta sola**: mai quantità, costi, codici o note. Le varianti esaurite non si vedono; un prodotto esaurito sparisce.
- Lo scaffale lo sceglie l'app dalla categoria (Collane, Bracciali, Profumi, Orologi, Borse…); puoi cambiarlo nel modulo del prodotto.

**Collegare il negozio (una volta sola, dal telefono del proprietario):** Altro → Negozio online → **Collega il negozio**. Serve un *token* GitHub: le istruzioni passo passo sono lì. Da quel momento, ogni volta che salvi, il negozio online si aggiorna da solo (entro un minuto).

### Aprire e chiudere il negozio

Il link da mandare ai clienti è **https://aliasplay97-source.github.io/magazzino/negozio.html**. In Altro → Negozio online ci sono **Copia link**, **Condividi** e **QR code** (da mostrare sul telefono o stampare per l'evento).

Con l'interruttore **Negozio aperto / chiuso** decidi tu quando i clienti possono entrare:

- **Chiuso**: chi apre il link trova la porta chiusa con il cartello *Chiuso · Torna a trovarci*. Il catalogo pubblicato non contiene prodotti, quindi non si vede niente. Chi è già dentro viene riaccompagnato alla porta entro un minuto circa; il suo cestino resta per quando riapri.
- **Aperto**: la porta si apre da sola, entro un minuto circa, anche per chi stava aspettando davanti.
- Tu, con l'accesso fatto, puoi entrare anche quando è chiuso, per preparare il negozio prima dell'evento.

Serve che il negozio sia collegato (token GitHub): il cambio arriva ai clienti con la pubblicazione.

Finché il negozio non è collegato, **sul telefono del proprietario** (con l'accesso fatto) il negozio mostra già i prodotti in vendita, in vetrina e sugli scaffali, con un avviso: i clienti però non li vedono ancora.

### Ordini e pagamento (Shopify)

Pensato per gli **eventi**: il cliente sceglie nel negozio 2D e alla cassa tocca **Manda l'ordine su WhatsApp**. Il messaggio arriva al numero del negozio con il codice dell'ordine (es. `ELD-7K3QF`), i prodotti, il totale e un link.

1. **Tu tocchi il link** (o copi il messaggio e lo incolli in *Altro → Negozio online → Apri un ordine ricevuto su WhatsApp*): si apre l'ordine nel gestionale, con le quantità che hai.
2. **Accetta e vendi**: la vendita si registra e le quantità scendono (una volta sola per ordine).
3. L'app crea il **link di pagamento Shopify** per quel carrello: tocca **Manda al cliente su WhatsApp** e scegli la chat del cliente. Il cliente paga con carta, Apple Pay o Google Pay; ordine e incasso arrivano nel tuo Shopify con la nota *Ordine ELD-…*.

Il link di pagamento funziona **solo con Shopify collegato**. Prima di allora puoi comunque accettare gli ordini; il link lo crei dopo, riaprendo l'ordine.

**Collegare Shopify** (Altro → Shopify → **Collega i pagamenti Shopify**):

1. In Shopify installa il canale di vendita **Headless** (gratis, di Shopify) e crea uno storefront.
2. Copia il **token di accesso pubblico** della Storefront API e il dominio `…myshopify.com`.
3. Rendi disponibili i prodotti nel canale Headless.
4. Incolla dominio e token nell'app: i prodotti si abbinano da soli (per SKU, poi per handle/nome e varianti). L'app ti dice quali prodotti in vendita non ha trovato in Shopify.

Il token resta solo sul telefono del proprietario.

### Clienti collegati

Chi è dentro il negozio vede gli altri clienti collegati in quel momento: ognuno è un personaggio che cammina tra gli scaffali, con l'etichetta **Alla cassa** quando è al bancone. In alto c'è il numero di persone nel negozio (toccalo per il dettaglio).

- I telefoni si scambiano la posizione tramite due *ripetitori* pubblici gratuiti (MQTT: `broker.emqx.io` e `broker.hivemq.com`): se uno non risponde si continua con l'altro.
- Si manda solo: posizione, direzione, colore dei vestiti e se si è alla cassa. **Nessun nome, nessun dato personale, niente cestino.**
- Chi esce dal negozio, chiude la pagina o passa a un'altra app sparisce subito (al massimo dopo 15 secondi).
- **Solo il proprietario vede i carrelli.** Dal suo telefono (con l'accesso fatto) nel negozio compare il tasto **Clienti e carrelli**: ogni cliente con i prodotti nel cestino e il totale, più il totale di tutti i cestini. Sopra i personaggi vede l'importo del cestino. Il cestino viaggia **cifrato** con la chiave pubblica del proprietario (nel catalogo): sul canale pubblico nessun altro può leggerlo. La chiave privata resta solo sul telefono del proprietario e non va nei backup.

## Accesso proprietario

Il gestionale (cassa, scansione, magazzino, report) è protetto da nome utente e password. Dal negozio: **Accesso proprietario** in basso.

- Primo accesso: nome utente `eldra`, password `root1`. L'app chiede subito di sceglierne una nuova: quella iniziale smette di valere.
- Per cambiarli: Altro → Accesso proprietario → **Cambia credenziali**. **Esci** riporta al negozio.
- La password non si può recuperare: se la dimentichi, l'unica strada è cancellare il magazzino del telefono e ripristinare un backup.

## Passare il magazzino a un altro telefono

1. **Altro → Salva backup**, lascia attivo *Proteggi con una password* e scegline una.
2. Tocca **Invia a qualcuno** e scegli WhatsApp, email o AirDrop.
3. Comunica la password **a voce o con un altro mezzo**, non nello stesso messaggio del file.
4. Sull'altro telefono: Accesso proprietario → **Altro → Apri backup**, scegli il file e inserisci la password.

## Dove sono i dati e chi può leggerli

- Il magazzino resta **sul telefono**, nell'archivio del browser. Su GitHub ci sono il codice dell'app e il file del negozio online (`catalogo.json` con foto, nomi, prezzi e varianti dei prodotti in vendita): nient'altro.
- Il token GitHub e la password restano solo sul telefono del proprietario e non finiscono nei backup.
- **Blocco con PIN** (Altro → Privacy e sicurezza): chi prende in mano il telefono non apre l'app senza PIN. Il PIN non viene salvato, solo una sua impronta; dopo 5 errori l'app fa aspettare sempre di più. Se lo dimentichi l'unica strada è cancellare il magazzino del telefono e ripristinare un backup.
- **Backup con password**: il file è cifrato con AES-256. Senza password non si legge, nemmeno se finisce nelle mani sbagliate. La password non si può recuperare.
- Il PIN e la password restano tuoi: il backup non porta con sé il PIN, e chi ripristina tiene il proprio.

Fai un **backup ogni tanto**: l'app te lo ricorda. Lo stesso vale prima di cambiare telefono o di cancellare i dati del browser.

## Shopify passo passo

1. In Shopify vai in **Prodotti → Esporta**, scegli *Tutti i prodotti* e *CSV per Excel o altri programmi*.
2. Nell'app: **Altro → Importa CSV esportato da Shopify**. I prodotti già presenti vengono aggiornati (li riconosce da handle, codice o SKU) e quelli nuovi vengono aggiunti.
3. Per riportare in Shopify codici, prezzi e quantità: **Altro → Crea CSV da importare in Shopify**. Poi in Shopify **Prodotti → Importa**, spuntando *Sovrascrivi i prodotti con lo stesso handle*.

Le foto scattate con l'app non viaggiano nel CSV: in Shopify vanno caricate dalla scheda prodotto. Le foto che arrivano da Shopify invece si vedono anche nell'app.

## Struttura dei file

```
index.html            gestionale (con accesso)
negozio.html          negozio online in 2D per i clienti
catalogo.json         prodotti del negozio online (lo scrive il gestionale)
css/app.css           grafica
js/                   logica (archivio, scanner, cassa, prodotti, report, Shopify, PIN, accesso, negozio)
vendor/               librerie incluse: ZXing (lettura codici), bwip-js (generazione codici), jsPDF (PDF)
fonts/inter.woff2     carattere Inter
sw.js                 funzionamento offline
manifest.webmanifest  installazione come app
```

Librerie open source: ZXing (Apache 2.0), bwip-js (MIT), jsPDF (MIT), Inter e Cormorant Garamond (SIL OFL).
