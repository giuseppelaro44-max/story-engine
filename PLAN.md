# Story Engine: piano di implementazione dettagliato (v2: iPhone + Infinite Worlds)

> **Per chi lo legge (orchestrator, worker o un altro modello, es. Gemini):** questo documento è la **fonte di verità** del progetto. Una copia sta in `story-engine/PLAN.md` nel workspace.
> - Prima di iniziare un task, leggi la **§15 Stato avanzamento**.
> - Quando finisci un task, spunta la sua casella in `story-engine/PLAN.md` e aggiungi una riga al log.
> - Non cambiare le interfacce della §6 senza aggiornare questo documento.

---

## 0. Decisioni già prese

| Tema | Decisione |
|---|---|
| Provider testo | **Pollinations** (`gen.pollinations.ai`, API OpenAI-compatibile) |
| Provider immagini | **Pollinations** (`gen.pollinations.ai/image/{prompt}`). Stessa key del testo |
| Muapi | Non incluso nella v1 (a pagamento). L'architettura ad adapter permette di aggiungerlo dopo |
| Perchance | Escluso: nessuna API ufficiale, ha protezioni anti-bot |
| Lingua | Interfaccia in **italiano**, narrazione, suggerimenti e prompt immagine in **inglese** |
| Utente | Solo uso personale; sviluppo su PC Windows; uso **principalmente su iPhone con Brave** |
| Stack | HTML + CSS + JavaScript puro, moduli ES, **zero dipendenze, zero build step** |
| Motore di riferimento | **WebKit** (su iPhone tutti i browser, Brave compreso, usano WebKit). Ogni feature deve funzionare su Safari/WebKit iOS 16.4+ |
| Dati | **IndexedDB** nel browser del dispositivo + **backup su file (app File/iCloud Drive)** con promemoria (§10) |
| API key | Inserita nella schermata **Impostazioni** e salvata in `localStorage`. **Mai** nel codice né nel repository |
| Hosting | **GitHub Pages** (gratuito, HTTPS) |
| Cartella | `c:\Users\Jozef\Pictures\Meme\Captures\Xyapher123\story-engine\` |

### 0.1 Perché Pollinations e non Muapi
- **Pollinations:** piano gratuito con credito giornaliero, una sola key per testo e immagini, API OpenAI-compatibile, utilizzabile dal browser con una key `pk_`.
- **Muapi:** ogni immagine si paga (circa \$0.003–0.12) e serve un wallet ricaricato.
- **Contro di Pollinations:** limiti di frequenza sul piano gratuito e alcuni modelli `paid_only`. L'app li gestisce con retry e messaggi chiari.

### 0.2 iPhone + Brave: cosa cambia (sintesi)
1. **Il sito funziona normalmente in Brave per iOS.** È un sito web, non serve App Store.
2. **"App" sull'icona della Home:** due strade, entrambe supportate dal codice.
   - **A. Brave, scheda normale + preferito.** È la soluzione più semplice e funziona sempre. I dati però sono a rischio di cancellazione automatica di WebKit dopo un periodo di inutilizzo del sito, o se si puliscono i dati di Brave.
   - **B. Aggiungi alla schermata Home.** Da Brave: Condividi → "Aggiungi a Home", se presente nella tua versione. Altrimenti da Safari (solo per installarla; poi la apri dall'icona). Si apre a schermo intero e WebKit **non** applica la cancellazione dei 7 giorni alle web app installate. ⚠️ Ha uno **spazio dati separato** da Brave e da Safari.
   - In entrambi i casi il **backup su file** (§10) è la rete di sicurezza: si esporta in File/iCloud Drive e si importa ovunque.
3. **Non usare schede private** di Brave: chiudendole si perde tutto.
4. **Brave Shields:** se le richieste a `gen.pollinations.ai` venissero bloccate, abbassare gli Shields per il sito. L'app rileva l'errore di rete e lo suggerisce.
5. **Vincoli UI specifici di iOS:** sono in §7.1. Riguardano lo zoom sugli input sotto i 16px, la tastiera virtuale, il notch e la barra Home, l'assenza del tasto "indietro" fisico, il salvataggio delle immagini nel rullino via condivisione e l'`apple-touch-icon`.

### 0.3 Ispirazione da Infinite Worlds (verificato il 2026-12-02)
Il sito richiede account e conferma 18+ per giocare, quindi l'interfaccia di gioco è stata studiata dalla **wiki ufficiale** (`infiniteworlds.mywikis.wiki`) e dalle pagine pubbliche. Gli screenshot di riferimento sono in `story-engine/docs/reference/`.

````carousel
![Interfaccia di gioco Infinite Worlds (wiki ufficiale)](docs/reference/iw_game_interface.png)
<!-- slide -->
![Story interface annotata (wiki ufficiale)](docs/reference/iw_story_interface.png)
````

**Cosa adottiamo** (adattato al mobile; le voci con ⭐ sono nuove rispetto alla v1):

| Infinite Worlds | Story Engine |
|---|---|
| Azione precedente in corsivo sopra la narrazione | Bolla "Tu: …" in corsivo dorato sopra ogni turno |
| ⭐ 3 **Suggested Actions** (un tap riempie l'input, che si può modificare) | L'LLM restituisce anche `suggested_actions` (3 stringhe); chip sopra l'input |
| ⭐ Box "**tell the AI what should happen next**" (Storyteller) | Campo opzionale "🎬 Regia (solo questo turno)" sotto l'input, chiuso di default |
| Direttive permanenti nel World Editor | Il nostro **Directives Drawer** (temporanee o permanenti) |
| ⭐ **Previous turn** (torna a un turno e riparte da lì) | "↶ Torna a questo turno" su qualsiasi turno; i turni successivi vengono scartati. In alternativa "Dirama da qui", che crea una **copia** della storia fino a quel turno |
| **Regenerate turn** | "↻ Rigenera" sull'ultimo turno, con la possibilità di modificare prima l'azione |
| ⭐ **Edit turn** (modifica azione e testo) | "✏️ Modifica" su narrativa e azione dell'ultimo turno; il testo modificato entra nella memoria |
| ⭐ **Image spanner** (vedi e modifica il prompt immagine) | "🔧 Prompt" nell'Image Panel: mostra e modifica l'`image_prompt`, poi rigenera |
| **Swap image** tra più candidate | Varianti con miniature (già previste) |
| ⭐ Frequenza illustrazioni (ogni turno / mai) e numero di immagini | Impostazione "Immagini: ogni turno / solo su richiesta" più il numero di varianti |
| Character sheet modal | "👥 Personaggi" nel menu della storia (sola lettura) |
| Memoria: ultimi 2–8 turni + riassunto periodico | `recentTurns` + `summarizeEvery` (già previsti) |
| Save/Load slot | La lista storie nella Home, più "Dirama da qui" per avere più "salvataggi" |
| ⭐ Download story as PDF | "Esporta come pagina HTML" (con immagini incorporate); da iPhone si apre e si stampa o salva in PDF dal menu Condividi |
| Palette nero + lavanda + oro, titoli stile macchina da scrivere | Design token della §7.1 |

**Cosa NON adottiamo nella v1:** Tracked Items, Trigger Events, PawScript, World Editor, crediti e account. Restano idee per una v2.

**Cosa miglioriamo:**
- Enter **non** invia (su mobile va a capo): si invia con il pulsante ➤.
- Niente pannelli affiancati: l'immagine sta sopra ed è comprimibile.
- Niente menu modale da 14 voci: un menu ⋮ corto più il drawer.

---

## 1. Architettura

```mermaid
flowchart TD
    UI["UI screens (js/ui/*)"] --> Router["app.js router"]
    UI --> TM["engine/turnManager.js"]
    TM --> PB["engine/promptBuilder.js"]
    TM --> JP["engine/jsonParser.js"]
    TM --> SUM["engine/summarizer.js"]
    TM --> REG["providers/registry.js"]
    REG --> TXT["providers/text/*.js"]
    REG --> IMG["providers/image/*.js"]
    TM --> ST["state.js"]
    ST --> DB["storage.js (IndexedDB)"]
    UI --> BK["backup.js (export/import/share)"]
    BK --> DB
    SET["settings.js (localStorage)"] --> REG
    CFG["config.js (default)"] --> SET
```

**Regole architetturali**
1. La UI non chiama mai `fetch` direttamente: passa da `turnManager`, `registry` o `backup`.
2. Gli adapter dei provider non conoscono la UI né lo storage.
3. Le stringhe dell'interfaccia stanno in `js/i18n.js` (italiano); i prompt LLM stanno in `js/engine/prompts.js` (inglese).
4. L'output dell'LLM non va **mai** inserito come HTML grezzo (§7.7).
5. Ogni file JS resta sotto le ~300 righe, con JSDoc sui tipi pubblici.
6. **Compatibilità:** solo API supportate da Safari iOS 16.4+. `structuredClone` va bene (supportato da iOS 15.4); niente File System Access API, niente `beforeinstallprompt` (non esiste su iOS).

---

## 2. Struttura dei file (definitiva)

```
story-engine/
├── index.html
├── manifest.webmanifest
├── sw.js
├── config.js
├── PLAN.md
├── README.md
├── .gitignore
├── docs/reference/             # screenshot di ispirazione (già presenti)
├── icons/
│   ├── icon.svg
│   ├── apple-touch-icon.png    # 180×180, OBBLIGATORIA per iOS
│   ├── icon-192.png
│   └── icon-512.png
├── tools/
│   └── make-icons.html         # genera i PNG dall'SVG via canvas
├── css/
│   ├── base.css
│   ├── components.css
│   └── screens.css
├── js/
│   ├── app.js
│   ├── i18n.js
│   ├── settings.js
│   ├── storage.js
│   ├── state.js
│   ├── backup.js               # export/import JSON, export HTML, share/download
│   ├── platform.js             # rilevazione iOS/standalone/Brave, keyboard handling, share helpers
│   ├── utils.js
│   ├── providers/
│   │   ├── registry.js
│   │   ├── text/pollinations.js
│   │   ├── text/openaiCompat.js
│   │   └── image/pollinations.js
│   ├── engine/
│   │   ├── prompts.js
│   │   ├── promptBuilder.js
│   │   ├── jsonParser.js
│   │   ├── summarizer.js
│   │   └── turnManager.js
│   └── ui/
│       ├── components.js
│       ├── home.js
│       ├── characters.js
│       ├── newStory.js
│       ├── settingsScreen.js
│       ├── game.js
│       ├── turnView.js         # rendering di un singolo turno + azioni (modifica/torna/dirama)
│       ├── imagePanel.js
│       └── directivesDrawer.js
└── tests/
    ├── tests.html
    ├── *.test.js
    └── e2e/                    # opzionale: Playwright WebKit (§12)
```

---

## 3. `config.js` (valori di default, senza segreti)

```js
export const CONFIG = {
  app: { name: 'Story Engine', version: '1.0.0' },
  text: {
    provider: 'pollinations',             // 'pollinations' | 'openaiCompat'
    baseUrl: 'https://gen.pollinations.ai/v1',
    model: 'openai',                      // DA VERIFICARE in T1A.1 con GET /v1/models
    temperature: 0.9,
    maxTokens: 1400,
    jsonMode: true,
    timeoutMs: 60000,
  },
  image: {
    provider: 'pollinations',
    baseUrl: 'https://gen.pollinations.ai/image/',
    model: 'flux',                        // DA VERIFICARE in T1A.1
    aspect: 'landscape',                  // 'landscape' 1024x768 | 'portrait' 768x1024 | 'square' 1024x1024
    variants: 3,
    frequency: 'everyTurn',               // 'everyTurn' | 'onDemand'
    timeoutMs: 120000,
  },
  memory: { recentTurns: 3, summarizeEvery: 4, summaryMaxWords: 250 },
  narrative: { targetWords: [150, 300], suggestedActions: true },
  retry: { max: 2, baseDelayMs: 1500 },
  backup: { remindAfterDays: 3, remindAfterTurns: 15 },
  styles: { /* §8 */ },
  defaultStyle: 'cinematic',
};
```
**`settings.js`:** `getSettings()` restituisce il deep-merge di `CONFIG` con `localStorage['se.settings']`. Altre funzioni: `saveSettings(partial)`, `getApiKey(kind)` (se la key immagini è vuota usa quella del testo), `resetSettings()`.

---

## 4. Modello dati

### 4.1 Tipi (JSDoc in `state.js`)
```js
/** @typedef {{ id:string, name:string, description:string, createdAt:number, updatedAt:number }} Character */

/** @typedef {{ id:string, text:string, turnsLeft:number|null, createdAt:number }} Directive */

/** @typedef {{
 *   index:number,
 *   userInput:string,             // "[BEGIN]" per il turno 0
 *   storytellerNote:string,       // "Regia" opzionale di questo turno ('' se assente)
 *   narrative:string,
 *   imagePrompt:string,           // modificabile dall'utente (🔧)
 *   suggestedActions:string[],    // 0..3
 *   imageIds:string[],
 *   selectedImageId:string|null,
 *   summaryAfter:string,
 *   directivesBefore:Directive[],
 *   edited:boolean,               // true se l'utente ha modificato la narrativa
 *   createdAt:number,
 *   rawResponse?:string,
 * }} Turn */

/** @typedef {{
 *   storyId:string, title:string, setting:string,
 *   selectedCharacters:Character[],   // SNAPSHOT
 *   protagonistId:string|null,
 *   activeDirectives:Directive[],
 *   summary:string,
 *   summarizedUpTo:number,            // indice dell'ultimo turno già incluso nel summary
 *   currentImagePrompt:string,
 *   selectedStyle:string,
 *   imageSeed:number,
 *   turns:Turn[],
 *   parentStoryId:string|null,        // se creata con "Dirama da qui"
 *   createdAt:number, updatedAt:number, schemaVersion:1,
 * }} GameState */
```

### 4.2 IndexedDB: database `storyEngine`, versione 1

| Store | keyPath | Indici | Contenuto |
|---|---|---|---|
| `characters` | `id` | `name` | `Character` |
| `stories` | `storyId` | `updatedAt` | `GameState` (senza blob) |
| `images` | `id` | `storyId` | `{id, storyId, turnIndex, seed, style, prompt, model, blob, createdAt}` |
| `meta` | `key` | — | `{key:'lastBackupAt', value:number}`, `{key:'turnsSinceBackup', value:number}` |

**API di `storage.js`** (tutte async):
```js
openDb()
characters.list() / get(id) / put(c) / remove(id)
stories.list() → metadati {storyId,title,updatedAt,turnsCount,coverImageId}
stories.get(id) / put(state) / remove(id)        // remove cancella anche le immagini collegate
images.put(rec) / get(id) / getUrl(id) / removeMany(ids) / removeByStory(storyId)
meta.get(key) / meta.set(key, value)
estimateUsage()
requestPersist()   // navigator.storage.persist?.()
```

> [!NOTE]
> **WebKit e i Blob in IndexedDB:** sono supportati su iOS 16.4+. In T0.3, per sicurezza, va implementato un fallback trasparente: se `put` con Blob fallisce, si salva un `ArrayBuffer` con il relativo `type` e si ricostruisce il Blob in lettura.

### 4.3 Mutatori di `state.js` (puri)
- `createCharacter`, `createStory`
- `addDirective`, `removeDirective`, `tickDirectives`
- `appendTurn`, `popTurn`
- `rewindTo(state, index)`: tiene i turni `0..index`, ripristina `summary`, `summarizedUpTo` e `activeDirectives` coerenti, restituisce `{state, removedImageIds}`
- `branchFrom(state, index)`: nuovo `storyId`, titolo "… (ramo)", `parentStoryId`, turni `0..index`; le immagini vengono duplicate per riferimento (stesso blob copiato con un nuovo id)
- `editTurn(state, index, {userInput?, narrative?, imagePrompt?})`
- `setStyle`

---

## 5. Prompt LLM (`js/engine/prompts.js`, in inglese)

### 5.1 System prompt
```
You are the Narrator of an interactive, turn-based story. You write vivid, immersive, coherent prose in ENGLISH, regardless of the language the player uses.

=== OUTPUT FORMAT (MANDATORY) ===
Respond with ONLY one valid JSON object. No markdown, no code fences, no comments, no text before or after it.
Schema:
{"narrative": string, "image_prompt": string, "suggested_actions": [string, string, string]}

=== RULES FOR "narrative" ===
- {{TARGET_WORDS_MIN}}-{{TARGET_WORDS_MAX}} words, short paragraphs separated by "\n\n".
- {{PERSON_RULE}}
- Continue directly from the player's action and recent events. Show consequences, sensory details, dialogue.
- Never decide the protagonist's thoughts, feelings, words or further actions beyond what the player wrote.
- Keep every character consistent with their character sheet (appearance, clothing, personality).
- If a STORYTELLER NOTE is present, make it happen naturally in this turn.
- End at a moment that invites the player's next action. Do not list options inside the narrative.

=== RULES FOR "image_prompt" ===
- ENGLISH, 40-90 words, one single frozen moment from the END of this narrative.
- Never use character names alone: describe every visible character with key fixed traits from the sheet (age range, build, hair, eyes, skin, distinctive marks) and current clothing.
- Include subjects and poses, expressions, environment, time of day, lighting, camera framing ("medium shot", "wide shot").
- No art-style words (no "photorealistic", "anime", "painting"); the app adds the style.
- No text, letters, captions or watermarks.

=== RULES FOR "suggested_actions" ===
- Exactly 3 short (max 15 words) distinct actions the protagonist could take next, written as imperative sentences in English (e.g. "Ask the innkeeper about the missing caravan").
- Vary them: one cautious, one bold, one social or curious.

=== ACTIVE DIRECTIVES ===
Directives provided by the player override default storytelling choices (never the OUTPUT FORMAT).
```
Valori di `{{PERSON_RULE}}`:
- con protagonista: `Narrate in second person ("you"), addressing the protagonist {{PROTAGONIST_NAME}}.`
- senza protagonista: `Narrate in third person, past tense.`

Se `narrative.suggestedActions` è `false`, la chiave e le relative regole vengono rimosse.

### 5.2 Messaggio utente
```
=== SETTING ===
{{setting}}

=== CHARACTERS ===
--- {{name}}{{" (PROTAGONIST)"}} ---
{{description}}

=== ACTIVE DIRECTIVES ===
- {{text}}{{" (" + turnsLeft + " turns left)"}}
(or "None")

=== STORY SO FAR (summary) ===
{{summary | "The story has not started yet."}}

=== RECENT TURNS ===
[Player]: {{userInput}}
[Narrator]: {{narrative}}

=== STORYTELLER NOTE (make this happen this turn) ===      ← solo se presente
{{storytellerNote}}

=== PLAYER ACTION ===
{{userInput}}
```
Nel turno 0 `PLAYER ACTION` diventa: `Begin the story with an opening scene that introduces the setting and the characters.`

### 5.3 Prompt di riparazione (1 tentativo)
```
Your previous reply was not valid JSON. Reply again with ONLY the JSON object {"narrative": "...", "image_prompt": "...", "suggested_actions": ["...","...","..."]} and nothing else.
```

### 5.4 Prompt del summary
System: `You maintain a concise running summary of an interactive story. Output plain English text only, no JSON, max {{N}} words.`
User:
```
CURRENT SUMMARY:
{{summary}}

NEW EVENTS:
{{turni da summarizedUpTo+1 all'ultimo, come Player/Narrator}}

Write the UPDATED summary: keep key facts, character states, relationships, locations, open threads, items. Drop trivia.
```

---

## 6. Contratti dei moduli

### 6.1 Adapter testo
```js
/** @returns {Promise<string>} */
async function generateText({ messages, model, temperature, maxTokens, jsonMode, apiKey, signal })
```
- Fa `POST {baseUrl}/chat/completions` con header `Authorization: Bearer <key>`; il risultato è in `choices[0].message.content`.
- Se la risposta è 400 e cita `response_format`, riprova senza jsonMode e ricorda la scelta per la sessione.

Errori:

| Condizione | Errore |
|---|---|
| 401/403 | `auth` |
| 402 o saldo esaurito | `quota` |
| 429 | `rate` |
| 5xx | `server` |
| abort o timeout | `timeout` |
| `TypeError: Load failed` (è il messaggio WebKit per errori di rete/CORS/blocco) | `network` |

### 6.2 Adapter immagini
```js
/** @returns {Promise<Blob>} */
async function generateImage({ prompt, model, width, height, seed, apiKey, signal })
```
- Fa `GET {baseUrl}{encodeURIComponent(prompt)}?model=&width=&height=&seed=&nologo=true` con header Bearer, poi `blob()`.
- Se il preflight CORS fallisce, ripiega sul parametro `&key=` (da verificare in T1A.1).
- Se il `content-type` non è `image/*`, solleva `bad_response`.
- Il prompt encodato deve restare sotto i ~1800 caratteri.

### 6.3 `registry.js`
```js
getTextProvider(), getImageProvider()
listModels() → {text:[], image:[]} da GET https://gen.pollinations.ai/v1/models (senza auth), con flag paid_only
withRetry(fn, {max, baseDelayMs})  // backoff con jitter solo su rate|server|timeout
class ProviderError extends Error { kind; status; detail }
```

### 6.4 Verifica dei modelli (obbligatoria in T1A.1)
- Chiamare `/v1/models` e confermare gli ID e il formato del campo `model` (`publisher/name` oppure alias).
- Scegliere default **non** `paid_only` e annotare i risultati nella §13.1.
- In Impostazioni, le select si popolano da `listModels()` e c'è un campo per un ID personalizzato.

### 6.5 `jsonParser.js`
```js
/** @returns {{ok:true, data:{narrative, image_prompt, suggested_actions:string[]}} | {ok:false, error, raw}} */
export function parseLlmJson(raw)
```
Algoritmo:
1. Trim e rimozione del BOM.
2. Rimozione dei fence ```` ```json ```` / ```` ``` ````.
3. `JSON.parse` diretto.
4. Estrazione del primo oggetto `{...}` bilanciato, ignorando le graffe dentro le stringhe e gestendo gli escape.
5. Riparazione leggera: virgolette tipografiche, virgole finali, newline letterali dentro le stringhe.
6. Validazione:
   - `narrative`: stringa non vuota (obbligatoria);
   - `image_prompt`: stringa (alias accettati `imagePrompt`, `image`), altrimenti `''`;
   - `suggested_actions`: array di stringhe (alias `suggestions`, `actions`), filtrato dai valori vuoti, tagliato a 3; se è una stringa unica, va divisa sulle righe.
7. Normalizzazione di `\r\n` e trim.

### 6.6 `promptBuilder.js`
```js
buildTurnMessages(state, userInput, storytellerNote, settings) → messages[]
buildStylePrompt(imagePrompt, styleKey, settings) → string
estimateChars(messages) → number   // > 24000 → avviso UI
```

### 6.7 `summarizer.js`
```js
shouldSummarize(state, settings)   // (lastIndex - summarizedUpTo) >= summarizeEvery
updateSummary(state, settings, {signal}) → {summary, summarizedUpTo}   // se fallisce: valori invariati
```

### 6.8 `turnManager.js`
```js
playTurn(storyId, userInput, {storytellerNote='', onPhase, signal}) → {state, turn}
startStory(storyId, {onPhase, signal})
generateImageForTurn(storyId, turnIndex, {seed, variants=1, promptOverride, signal}) → imageIds[]
regenerateLastTurn(storyId, {userInput?, storytellerNote?, ...opts})
undoLastTurn(storyId)
rewindTo(storyId, index)              // cancella le immagini dei turni rimossi
branchFrom(storyId, index) → newStoryId
editTurn(storyId, index, patch)
selectImage(storyId, turnIndex, imageId)
```
Sequenza di `playTurn`:
1. Prende il lock della storia e salva lo snapshot `directivesBefore`.
2. Costruisce i messaggi, chiama il provider di testo con `withRetry`, fa il parsing; se fallisce, 1 tentativo di riparazione, poi fallback sul testo grezzo.
3. Crea il `Turn`, chiama `tickDirectives` e salva **subito**.
4. Se `shouldSummarize`, aggiorna il summary e salva.
5. Se `frequency === 'everyTurn'` e c'è un `imagePrompt`, genera l'immagine con seed `imageSeed + index`. Un errore sull'immagine **non** annulla il turno.
6. Contatore backup: `meta.turnsSinceBackup++`.

**Seed delle varianti:** `imageSeed + turnIndex*1000 + k`.

---

## 7. Interfaccia (mobile-first, priorità iPhone)

### 7.1 Design token e vincoli iOS (`base.css`)
```css
:root{
  --bg:#07070a; --surface:#111118; --surface-2:#1a1a24; --border:#2b2838;
  --text:#e6e1f5; --text-dim:#938f99;
  --primary:#d0bcff;          /* lavanda (link, focus, chip) */
  --gold:#f0b43e; --gold-dim:#c2b87c;   /* CTA, azione precedente */
  --danger:#e05d5d; --ok:#4caf7d;
  --radius:14px; --gap:12px; --tap:48px;
  --font-ui: -apple-system, system-ui, "Segoe UI", Roboto, sans-serif;
  --font-story: "Iowan Old Style", Georgia, "Times New Roman", serif;
  --font-title: "American Typewriter", "Courier New", ui-monospace, monospace;
}
```
Elementi di stile:
- titoli con `--font-title` in lavanda;
- CTA come pillola con bordo oro (simile a "Take action");
- sfondo con leggera vignettatura (`radial-gradient`).

**Checklist iOS obbligatoria:**
- [x] `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`.
- [x] **Tutti** gli `input`, `textarea` e `select` con `font-size: 16px` o più, per evitare lo zoom automatico di iOS.
- [x] Altezza con `100dvh` (fallback `-webkit-fill-available`); padding `env(safe-area-inset-top/bottom/left/right)` per notch e barra Home.
- [x] Barra di input sticky: si usa `visualViewport` (`resize`/`scroll`) per posizionarla sopra la tastiera, in `platform.js` con la funzione `keepAboveKeyboard(el)`.
- [x] Nessun gesto che parta dal bordo **sinistro** (su iOS è il "torna indietro"). Il drawer arriva da destra.
- [x] Non esiste un tasto back fisico: ogni overlay ha una ✕ visibile. In più si usa `history.pushState`, così lo swipe-back di Brave chiude l'overlay invece di uscire.
- [x] Contenitori scrollabili con `-webkit-overflow-scrolling: touch` e `overscroll-behavior: contain`.
- [x] Niente `position: fixed` dentro elementi con `transform`, perché iOS lo rompe.
- [x] `<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">`, `<meta name="apple-mobile-web-app-capable" content="yes">`, `<meta name="mobile-web-app-capable" content="yes">`, `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`, `<meta name="apple-mobile-web-app-title" content="Stories">`, `<meta name="theme-color" content="#07070a">`.
- [x] **Salvare le immagini:** `navigator.share({files:[file]})` apre il foglio di condivisione con "Salva immagine" (va nel rullino). Fallback: link `download`, oppure apertura in un nuovo tab per la pressione prolungata.
- [x] **Clipboard:** `navigator.clipboard.readText()` su iOS mostra il fumetto "Incolla"; serve un fallback con istruzioni, e l'incolla manuale nella textarea funziona sempre.
- [x] `<input type="file" accept="application/json,.json">` per l'import: su iOS apre l'app File.
- [x] Animazioni solo con `transform`/`opacity`; rispettare `prefers-reduced-motion`.

### 7.2 Router (`app.js`)
- Route hash: `#/`, `#/characters`, `#/characters/new`, `#/characters/:id`, `#/new`, `#/play/:storyId`, `#/settings`.
- Ogni schermata esporta `mount(container, params)` e restituisce `unmount()`.
- Al primo avvio senza key: banner nella Home.
- **Onboarding iPhone** (solo la prima volta su iOS, non in standalone): card "Consiglio: aggiungi l'app alla Home e fai backup regolari", con il link a una guida breve (modal con i passi A e B della §0.2).

### 7.3 Home (`#/`)
```
┌──────────────────────────────┐
│ STORY ENGINE (typewriter) ⚙️ │
├──────────────────────────────┤
│ ⚠ Ultimo backup 5 giorni fa  │  banner (§10), se serve
│ [ ➕ Nuova Storia ] (oro)     │
│ [ 👥 Gestisci Personaggi ]    │
│ Le tue storie                 │
│ ┌──────────────────────────┐ │
│ │[img] Titolo          ⋮   │ │
│ │      12 turni · 2 ore fa │ │
│ │      ↳ ramo di "X"       │ │  se parentStoryId
│ └──────────────────────────┘ │
└──────────────────────────────┘
```
- Il tap su una card apre `#/play/:id`.
- Il menu ⋮ contiene: Rinomina, Duplica, Esporta (JSON), Esporta come pagina (HTML), Elimina.

### 7.4 Personaggi
- La lista mostra nome e anteprima di 2 righe; ogni voce ha modifica ed elimina.
- Il form ha Nome (obbligatorio, max 60) e Descrizione (textarea, obbligatoria, placeholder `Appearance: … / Clothing: …`), più "Incolla dagli appunti", contatore di caratteri e guardia per le modifiche non salvate.

### 7.5 Nuova Storia
1. Titolo (opzionale).
2. Setting (obbligatorio).
3. Personaggi (checkbox card, almeno 1).
4. Protagonista (select, oppure "Nessuno").
5. Stile (5 chip).
6. **Inizia** → `startStory` → `#/play/:id`.

### 7.6 Gioco (`#/play/:storyId`)
```
┌──────────────────────────────┐
│ ←  Titolo · turno 7     📜 ⋮ │  header sticky (stile IW: "Titolo – turno N")
├──────────────────────────────┤
│ ┌──────────────────────────┐ │
│ │        IMMAGINE          │ │  Image Panel (▲▼ comprimibile)
│ └──────────────────────────┘ │
│ [Cinematic ▼] [🎲] [🔧] [⬇]  │  stile · varianti · prompt · salva
│ [thumb][thumb][thumb]        │
├──────────────────────────────┤
│ (scroll)                     │
│  Tu: azione utente (corsivo oro)
│  Paragrafi narrativi (serif) │
│  ··· (menu del turno)        │  ✏️ Modifica · ↶ Torna qui · 🌿 Dirama · 🖼 Immagine
│  [↻ Rigenera] [↶ Annulla]    │  solo sull'ultimo turno
├──────────────────────────────┤
│ → Ask the innkeeper about…   │  3 chip suggerimenti (scroll orizzontale)
│ → Draw your sword and…       │
│ [ textarea azione...   ] [➤] │  sticky sopra la tastiera
│ 🎬 Regia (facoltativa) ▾     │  si espande in una seconda textarea
└──────────────────────────────┘
```
- **Suggerimenti:** un tap su un chip **sostituisce** il contenuto dell'input e mette il focus (non invia). Sono visibili solo sull'ultimo turno.
- **Regia:** testo inviato come `storytellerNote`; si svuota dopo l'invio. È salvata nel turno e mostrata in piccolo ("🎬 …") sotto l'azione.
- **Invio:** solo con ➤ (Enter va a capo). Con una tastiera fisica, Ctrl/⌘+Enter invia.
- **Generazione:** input disabilitato, indicatore di fase in italiano, pulsante **Annulla** (AbortController).
- **Scroll:** auto-scroll all'**inizio** del nuovo turno.
- **Menu del turno (···):**
  - ✏️ Modifica: modal con le textarea di azione e narrativa, poi salva (`edited = true`);
  - ↶ Torna qui: conferma "I turni successivi verranno eliminati", poi `rewindTo`;
  - 🌿 Dirama da qui: `branchFrom` e navigazione alla nuova storia;
  - 🖼 Genera immagine (se mancante).
- **Menu ⋮ della storia:** Riassunto (visualizza e modifica), Personaggi della storia, Esporta come pagina, Esporta JSON, Rigenera immagine.
- **Contesto lungo:** se `estimateChars` supera la soglia, un toast avvisa una volta per sessione.

### 7.7 Rendering sicuro
`escapeHtml` → split su `\n\n` → `<p>`. Dopo l'escape si supportano solo `**bold**` e `*italic*`. I dialoghi tra virgolette sono mostrati con lo stesso colore (nessuna magia extra).

### 7.8 Image Panel
- Immagine selezionata dell'ultimo turno, con skeleton durante la generazione.
- Il tap apre il lightbox a schermo intero (pinch-zoom nativo) con ✕ e "Salva" (Web Share, poi fallback).
- **Select stile:** dal turno successivo, più un toast "Rigenerare l'immagine con il nuovo stile?".
- **🎲 Varianti:** generate in sequenza, con miniature che appaiono man mano; un tap sceglie l'immagine principale.
- **🔧 Prompt:** modal con l'`image_prompt` modificabile, l'anteprima del prompt finale con lo stile (sola lettura), il seed (modificabile, con 🎲 casuale) e "Salva e rigenera".
- **Frequenza `onDemand`:** al posto dell'immagine compare il pulsante "🖼 Genera immagine".
- **Errore:** placeholder "Immagine non disponibile" e Riprova.
- Le immagini dei turni precedenti appaiono come miniature lazy sotto ogni turno.
- Lo stato comprimibile viene ricordato in `localStorage`.

### 7.9 Directives Drawer
- Drawer da destra largo l'85% (max 380px), con overlay, ✕, swipe verso destra e `pushState`.
- Lista delle direttive con badge "permanente" o "N turni" e 🗑.
- Form: testo e durata (Permanente, 1, 2, 3, 5, 10), poi **Aggiungi**.
- Chip rapidi (in inglese, perché vanno all'LLM): "More dialogue", "Slower pacing", "Shorter descriptions", "Introduce a plot twist", "Keep it lighthearted".
- Le modifiche si salvano subito.

### 7.10 Impostazioni
- **API key:** campo password con 👁, link a https://enter.pollinations.ai, nota "Usa una key `pk_`". Pulsante **Testa connessione**.
- **Modelli:** select dinamiche da `listModels()` più un ID personalizzato.
- **Immagini:** formato, varianti (1–4), frequenza (Ogni turno / Solo su richiesta).
- **Narrazione:** lunghezza (Breve, Media, Lunga), temperatura, suggerimenti on/off.
- **Memoria:** turni recenti (1–6), riassunto ogni N (2–10).
- **Backup e dati (§10):**
  - Esporta backup (con condivisione), Importa backup (unisci o sostituisci);
  - data dell'ultimo backup, spazio usato;
  - stato "persistenza concessa sì/no";
  - Cancella tutto (doppia conferma).
- **Info dispositivo** (da `platform.js`): "iPhone · Brave · scheda normale / app installata". Se non installata, link alla guida.
- **Avanzate:** provider e baseUrl, reset.

### 7.11 Componenti (`ui/components.js`)
`toast(msg,{type,action})`, `confirmDialog(...)`, `modal(...)`, `spinner()`, `skeleton(el)`, `emptyState(...)`, `sheet(...)` (bottom sheet per i menu ··· e ⋮: su iPhone è più comodo di un dropdown).

### 7.12 Messaggi di errore (`i18n.js`)

| kind | Messaggio |
|---|---|
| auth | "API key non valida o mancante. Controlla le Impostazioni." |
| quota | "Credito Pollinations esaurito per oggi. Riprova più tardi o cambia modello." |
| rate | "Troppe richieste, attendo e riprovo…" / "Servizio occupato, riprova tra poco." |
| server | "Il servizio non risponde. Riprova." |
| timeout | "Tempo scaduto. Riprova." |
| network | "Connessione non riuscita. Se usi Brave, prova ad abbassare gli Shields per questo sito." |
| offline | "Sei offline." |
| bad_json | "Risposta non nel formato atteso: mostro il testo grezzo." |

---

## 8. Stili visivi (`CONFIG.styles`)
```js
styles: {
  photorealistic:   { label:'Photorealistic',    prefix:'RAW photo, photorealistic,', suffix:', 35mm lens, natural lighting, sharp focus, highly detailed skin texture, realistic proportions' },
  fantasyRealistic: { label:'Fantasy Realistic', prefix:'realistic fantasy artwork,', suffix:', detailed painterly realism, epic atmospheric lighting, intricate costume details, high detail' },
  fantasy:          { label:'Fantasy',           prefix:'vibrant high fantasy illustration,', suffix:', magical atmosphere, rich colors, detailed concept art' },
  darkFantasy:      { label:'Dark Fantasy',      prefix:'dark fantasy artwork,', suffix:', grim gothic mood, chiaroscuro, desaturated palette, ominous atmosphere, highly detailed' },
  cinematic:        { label:'Cinematic',         prefix:'cinematic film still,', suffix:', anamorphic lens, dramatic lighting, shallow depth of field, film grain, color graded' },
}
```

---

## 9. PWA e installazione su iPhone
- **`manifest.webmanifest`:**
  - `name: "Story Engine"`, `short_name: "Stories"`;
  - `start_url: "./#/"`, `scope: "./"`, `display: "standalone"`;
  - colori `#07070a`; icone 192/512 png più svg.
- **`sw.js`:**
  - cache-first della shell (lista esplicita, `CACHE = 'se-v1'`);
  - **nessuna cache** per `gen.pollinations.ai`;
  - in `activate` pulisce le versioni vecchie.
  - Su iOS il service worker funziona sia in Safari che nelle web app installate; nei browser terzi può essere limitato. **L'app deve funzionare anche senza SW**, che è solo un miglioramento.
- **Registrazione:** solo su `https:` o `localhost`.
- **Icone:** `icon.svg` (libro aperto oro su sfondo scuro), poi `tools/make-icons.html` genera i PNG `apple-touch-icon` 180, 192 e 512 (sfondo pieno, **niente trasparenza**: iOS la rende nera).
- **`platform.js`:**
  - `isIOS()`: UA iPhone/iPad, oppure `MacIntel` con `maxTouchPoints > 1`;
  - `isStandalone()`: `matchMedia('(display-mode: standalone)')` oppure `navigator.standalone`;
  - `isBrave()`: `navigator.brave?.isBrave()`, async;
  - `keepAboveKeyboard(el)`;
  - `shareFile(blob, filename, mime)`: Web Share con file, altrimenti download.

---

## 10. Backup e sicurezza dei dati (critico su iPhone)
**`backup.js`**
```js
exportAll() → Blob JSON {format:'story-engine-backup', version:1, exportedAt, characters, stories, images:[{...rec, blob:base64, type}]}
exportStory(storyId) → Blob JSON (una storia + i suoi personaggi-snapshot + le immagini)
exportStoryHtml(storyId) → Blob HTML autonomo (CSS inline, immagini in base64, titolo, turni, azioni in corsivo)
importBackup(file, {mode:'merge'|'replace'}) → {characters:n, stories:n, images:n}
// merge: in caso di conflitto sull'id vince il record con updatedAt più recente
saveOrShare(blob, filename)   // platform.shareFile → su iPhone: "Salva in File" → iCloud Drive
```
- **Promemoria:** banner in Home se `lastBackupAt` supera `remindAfterDays` **oppure** `turnsSinceBackup` supera `remindAfterTurns`. Pulsante "Fai backup ora" e "Più tardi" (nasconde per 24 h).
- All'avvio: `requestPersist()`; il risultato viene mostrato in Impostazioni.
- **Backup grandi:** con molte immagini il JSON può arrivare a decine di MB. Si costruisce il Blob a pezzi (array di stringhe) per non bloccare la memoria su iPhone. Opzione "Backup senza immagini" (leggero).
- **Passaggio PC → iPhone:** Esporta sul PC → AirDrop, iCloud o email → su iPhone Impostazioni → Importa.

---

## 11. Piano di orchestrazione

```mermaid
flowchart LR
    F0["Fase 0: Fondamenta"] --> FA["Fase 1A: Engine e provider"]
    F0 --> FB["Fase 1B: Libreria, impostazioni, backup"]
    FA --> F2["Fase 2: Gioco"]
    FB --> F2
    F2 --> F3["Fase 3: PWA, iOS e rifiniture"]
    F3 --> F4["Fase 4: QA (WebKit + iPhone)"]
    F4 --> F5["Fase 5: Deploy"]
```

**Regole per i worker paralleli**
- Ogni worker modifica **solo i file assegnati**. Per i file condivisi (`i18n.js`, `components.css`, `screens.css`) aggiunge blocchi delimitati `/* === <worker> === */` in fondo, senza riscrivere il resto.
- Le interfacce della §6 sono un contratto: le modifiche vanno proposte all'orchestrator.
- Un task è chiuso solo quando i criteri di accettazione sono verificati e la casella in `PLAN.md` è spuntata, con una riga nel log.

### Fase 0: Fondamenta (sequenziale, 1 agente)

| ID | Task | File | Criteri di accettazione |
|---|---|---|---|
| T0.1 | Scaffold, `index.html` con tutti i meta iOS (§7.1), `.gitignore` | `index.html`, `.gitignore` | Pagina su `localhost:8080` senza errori in console |
| T0.2 | `config.js`, `settings.js`, `utils.js`, `i18n.js`, `platform.js` | idem | `getSettings` fa il merge; `escapeHtml` ok; `isIOS`/`isStandalone` restituiscono booleani |
| T0.3 | `storage.js` (§4.2) con fallback Blob→ArrayBuffer | `js/storage.js` | Roundtrip put/get/list/remove su tutti gli store; la cancellazione di una storia elimina le sue immagini |
| T0.4 | `state.js` (§4.3), compresi `rewindTo`, `branchFrom`, `editTurn` | `js/state.js` | Test: `tickDirectives`, `popTurn`, `rewindTo` ripristinano summary e direttive; `branchFrom` produce un nuovo id |
| T0.5 | `base.css`, `components.css`, `ui/components.js` (con `sheet`) | idem | Demo dei componenti; layout corretto a 375px e 390px; input a 16px |
| T0.6 | Router `app.js` con placeholder | `js/app.js` | Navigazione e back ok; `unmount` chiamato |

### Fase 1A: Engine e provider (worker "engine")
**File:** `js/providers/**`, `js/engine/prompts.js`, `promptBuilder.js`, `jsonParser.js`, `summarizer.js`, `tests/**`.

| ID | Task | Criteri di accettazione |
|---|---|---|
| T1A.1 | Verifica live di Pollinations (modelli, chat, immagine via fetch+Bearer da browser, CORS, `response_format`, formato errori) | §13.1 compilata; default aggiornati in `config.js` |
| T1A.2 | `registry.js`, `ProviderError`, `withRetry`, `listModels` | Test di `withRetry` (riprova su rate, non su auth) |
| T1A.3 | Adapter testo | Chiamata reale ok; fallback jsonMode testato con mock |
| T1A.4 | Adapter immagini | Restituisce un Blob image/*; errori tipizzati; `network` mappato |
| T1A.5 | `jsonParser.js` + test | Almeno 15 casi verdi: quelli della v1 più `suggested_actions` (array, stringa con righe, assente, più di 3, alias) |
| T1A.6 | `prompts.js` + `promptBuilder.js` + test | Ordine delle sezioni, turno 0, protagonista, regia presente/assente, suggerimenti on/off, stile |
| T1A.7 | `summarizer.js` | `summarizedUpTo` corretto; un errore lascia i valori invariati |
| T1A.8 | `tests/tests.html` (runner minimale) | Tutto verde |

### Fase 1B: Libreria, impostazioni e backup (worker "library")
**File:** `js/ui/home.js`, `characters.js`, `newStory.js`, `settingsScreen.js`, `js/backup.js`, sezioni relative di `screens.css`.

| ID | Task | Criteri di accettazione |
|---|---|---|
| T1B.1 | Home (§7.3) con banner backup e card onboarding iPhone | Funziona con dati finti; rinomina, duplica ed elimina persistono |
| T1B.2 | Personaggi CRUD | Persistono dopo il reload; validazioni in italiano |
| T1B.3 | Nuova Storia (senza `startStory`, che si collega in T2.6) | Lo stato contiene gli snapshot, il protagonista, lo stile e un `imageSeed` casuale |
| T1B.4 | Impostazioni (§7.10) | Persistenza, key mascherata, reset, info dispositivo |
| T1B.5 | `backup.js`: export/import JSON, export HTML, `saveOrShare`, promemoria | Export → cancella tutto → import = dati identici, immagini comprese; l'HTML si apre da solo con le immagini |

### Fase 2: Gioco (2 worker in parallelo)
- **Worker "game":** `turnManager.js`, `game.js`, `turnView.js`, collegamento in `newStory.js`.
- **Worker "panels":** `imagePanel.js`, `directivesDrawer.js`, sezioni relative di `screens.css`.

Contratto UI tra i due worker:
```js
createImagePanel(container, { storyId, getState, onStyleChange, onRequestImage }) →
  { render(state), setLoading(bool), showVariantsLoading(n), destroy() }
createDirectivesDrawer({ storyId, getState, onChange }) → { open(), close(), destroy() }
```

| ID | Task | Criteri di accettazione |
|---|---|---|
| T2.1 | `turnManager.js` completo (§6.8) | Turno reale salvato; lock; un errore sull'immagine non annulla il turno; abort; rewind, branch ed edit corretti |
| T2.2 | `game.js` + `turnView.js`: layout, turni, input sticky con `keepAboveKeyboard`, fasi, Rigenera/Annulla, menu del turno, menu storia | 3 turni ok; Torna qui e Dirama funzionano; reload → tutto identico |
| T2.3 | Suggerimenti e Regia (UI + passaggio a `playTurn`) | Il tap sul chip riempie l'input senza inviare; la regia compare nel prompt solo in quel turno e viene mostrata nel turno |
| T2.4 | `imagePanel.js` (§7.8) con 🔧 prompt e salvataggio via Share | Varianti con seed diversi; il prompt modificato rigenera; la scelta persiste |
| T2.5 | `directivesDrawer.js` (§7.9) | Una direttiva di 2 turni scade correttamente; ✕, swipe e back chiudono il drawer |
| T2.6 | Integrazione Nuova Storia → Gioco | End-to-end senza errori |

### Fase 3: PWA, iOS e rifiniture (1 agente)

| ID | Task | Criteri di accettazione |
|---|---|---|
| T3.1 | Manifest, `sw.js`, icone (`tools/make-icons.html`), registrazione | La shell si apre offline su localhost; app installabile in Chrome desktop; `apple-touch-icon` presente |
| T3.2 | Passaggio di verifica sulla checklist iOS §7.1 su tutto il codice | Ogni voce verificata e spuntata in `PLAN.md` |
| T3.3 | Accessibilità: `aria-label`, focus visibile, reduced motion, avviso contesto lungo | Nessun pulsante icona senza etichetta |
| T3.4 | `README.md` (§14) | Seguendolo da zero l'app si avvia e si installa su iPhone |

### Fase 4: QA

| ID | Task | Criteri di accettazione |
|---|---|---|
| T4.1 | `tests/tests.html` | 100% verdi |
| T4.2 | E2E con browser subagent, viewport 390×844, checklist §13.2 | Completata; bug corretti o annotati |
| T4.3 | **Test WebKit su Windows** (opzionale ma consigliato): `npx playwright install webkit` e uno script in `tests/e2e/` con il device "iPhone 15" che apre l'app, crea un personaggio e una storia **con provider mockati** (route interception) e verifica rendering, input a 16px e assenza di errori | Script verde su WebKit |
| T4.4 | **Test su iPhone reale via Wi-Fi** (con l'utente, §14 punto 4) in Brave: tastiera, scroll, drawer, salvataggio immagine, import da File | L'utente conferma |

### Fase 5: Deploy (agente + utente)

| ID | Task | Criteri di accettazione |
|---|---|---|
| T5.1 | `git init`, primo commit, controllo segreti `git grep -nE "pk_|sk_"` | Nessun segreto |
| T5.2 | **Utente:** account GitHub e repository pubblico vuoto `story-engine` | URL fornito |
| T5.3 | Push + GitHub Pages (branch `main`, root) | `https://<utente>.github.io/story-engine/` online |
| T5.4 | **Utente su iPhone:** apre l'URL in Brave → sceglie la strada A o B (§0.2) → Impostazioni → incolla la key `pk_` → primo turno → primo backup in File | Un turno funziona e il backup è salvato in iCloud Drive |

---

## 12. Testing: strategia
- **Unit (in-browser):** `tests/tests.html` con il parser, il promptBuilder, i mutatori di stato, il summarizer e `withRetry` mockato.
- **E2E Chromium:** browser subagent dell'orchestrator (viewport mobile).
- **E2E WebKit:** Playwright WebKit su Windows (T4.3). È la simulazione più fedele di iPhone ottenibile dal PC.
- **Reale:** iPhone + Brave via LAN (`http://IP-PC:8080`), poi via GitHub Pages.
- **Provider mock:** `?mock=1` nell'URL attiva provider finti in `registry.js` (testo JSON fisso, immagine SVG generata). Serve per testare la UI senza consumare credito e senza rete.

---

## 13. Note tecniche e verifica

### 13.1 Risultati verifica API *(verificato il 2026-12-02)*
- **Default attuale: AI Horde (`aihorde.net/api/v2`, 100% gratuito, zero crediti Quest, CORS `*`):**
  - Testo: `auto` (seleziona tra i worker online non-tiny orientati a RP/storie senza filtri es. `G4-MeroMero-26B-A4B-it-uncensored-heretic`, `Skyfall-31B-v4.2`, `Qwen3.8-Flash-Next`), `max_length: 512`, `max_context_length: 4096`, prefill ChatML `{`.
  - Immagini: `auto` (es. `Deliberate`, `Dreamshaper`, `ICBINP`, `AbsoluteReality`, `Realistic Vision`), budget gratuito anonimo `<= 704×704` (`768×512`, `512×768`, `640×640`), `r2: false` (base64 WebP inline).
- **Provider opzionali in Impostazioni:** OpenRouter `:free` (`openrouter.ai/api/v1`) e Pollinations (`gen.pollinations.ai`, usa crediti Quest/Pollen).
- Auth immagini da browser (Bearer / `?key=`): `OPTIONS` restituisce `204` con `Access-Control-Allow-Origin: *` e `Access-Control-Allow-Headers: authorization,content-type` sia su `/v1/chat/completions` che su `/image/{prompt}`. `Authorization: Bearer <key>` è consentito; manteniamo `?key=` come fallback in caso di blocco CORS/Shields.
- `response_format` supportato: sì per `openai/gpt-5.4-nano`; fallback automatico su 400 se un modello lo rifiuta.
- Formato degli errori 401/402/429: HTTP 401 restituisce `{"success":false,"error":{"message":"...","code":"UNAUTHORIZED","timestamp":"..."}}` con `ACAO: *`. Link setup key: `https://enter.pollinations.ai/keys`.

### 13.2 Checklist end-to-end
1. Primo avvio senza key → banner → Impostazioni → key → **Testa connessione** OK.
2. Crea 2 personaggi, uno con un blocco Appearance/Clothing lungo incollato.
3. Nuova storia: 2 personaggi, protagonista il primo, stile Dark Fantasy → turno 0 con narrativa EN, immagine e 3 suggerimenti.
4. Tap su un suggerimento → modifica → invia. Turno con 🎬 Regia → l'evento accade.
5. Gioca fino al 5° turno → il summary si aggiorna (⋮ → Riassunto).
6. Direttiva "More dialogue" per 2 turni → scade dopo 2 turni.
7. Stile Cinematic → rigenera → 3 varianti → scegline una → 🔧 modifica il prompt → rigenera.
8. ✏️ Modifica la narrativa dell'ultimo turno → il turno successivo tiene conto della modifica.
9. ↶ Torna al turno 2 → i turni successivi spariscono. 🌿 Dirama dal turno 1 → nuova storia "(ramo)" in Home.
10. Reload → riprendi → tutto identico.
11. Esporta backup → Cancella tutto → Importa → tutto ripristinato. Esporta come pagina HTML → si apre con le immagini.
12. Key errata → messaggio auth. Offline → messaggio offline. `?mock=1` funziona.
13. Viewport 375×667 e 390×844: nessun overflow orizzontale, input sopra la tastiera, drawer ok, nessuno zoom sugli input.
14. Zero errori in console.

### 13.3 Rischi e mitigazioni

| Rischio | Mitigazione |
|---|---|
| WebKit cancella i dati (scheda Brave non usata a lungo, pulizia dati) | Promemoria backup, export in File/iCloud, consiglio di installare sulla Home, `storage.persist()` |
| Brave iOS non offre "Aggiungi a Home" in standalone | Strada A (preferito) oppure B via Safari; il codice funziona identico in entrambi |
| Shields di Brave bloccano le richieste | Errore `network` con suggerimento esplicito |
| Gli ID dei modelli cambiano | Select dinamiche più ID personalizzato |
| JSON non valido | jsonMode, parser tollerante, riparazione, fallback |
| Rate limit | `withRetry`, varianti sequenziali, frequenza immagini "su richiesta" |
| Backup troppo grandi su iPhone | Blob a pezzi, opzione senza immagini |
| Incoerenza visiva dei personaggi | Tratti fissi nel prompt, seed per storia, 🔧 per correggere a mano |

---

## 14. Contenuto del README.md
1. Cos'è.
2. **Ottenere la key** (enter.pollinations.ai, key `pk_`, limiti del piano gratuito).
3. **Avvio su PC:** `cd story-engine` e `python -m http.server 8080`, poi http://localhost:8080. Non funziona con doppio click su `index.html`.
4. **Prova su iPhone via Wi-Fi:** `python -m http.server 8080 --bind 0.0.0.0`; `ipconfig` per l'IP; su iPhone Brave apri `http://<IP>:8080`; consenti Python nel firewall di Windows (rete privata).
5. **Deploy su GitHub Pages** (Fase 5).
6. **Usarla su iPhone:** strada A (Brave + preferito) e strada B (Aggiungi a Home), con pro e contro (§0.2). Avviso sulle schede private.
7. **Backup:** come esportare in File/iCloud e importare; spostare dati PC ↔ iPhone (AirDrop).
8. **Cambiare provider o modello**, con un esempio di adapter.
9. **System prompt completo** (§5.1) e spiegazione del JSON.
10. **Limiti e FAQ:** rate limit, `paid_only`, policy dei contenuti dei provider, Shields, spazio di archiviazione.

---

## 15. Stato avanzamento (aggiornare in `story-engine/PLAN.md`)

- [x] T0.1 · [x] T0.2 · [x] T0.3 · [x] T0.4 · [x] T0.5 · [x] T0.6
- [x] T1A.1 · [x] T1A.2 · [x] T1A.3 · [x] T1A.4 · [x] T1A.5 · [x] T1A.6 · [x] T1A.7 · [x] T1A.8
- [x] T1B.1 · [x] T1B.2 · [x] T1B.3 · [x] T1B.4 · [x] T1B.5
- [x] T2.1 · [x] T2.2 · [x] T2.3 · [x] T2.4 · [x] T2.5 · [x] T2.6
- [x] T3.1 · [x] T3.2 · [x] T3.3 · [x] T3.4
- [x] T4.1 · [x] T4.2 · [ ] T4.3 (saltato: Playwright non installato) · [ ] T4.4 (utente)
- [x] T5.1 · [x] T5.2 (utente) · [x] T5.3 · [ ] T5.4 (utente)

**Log di passaggio**
- *2026-12-02*: piano v1 creato (Claude).
- *2026-12-02*: piano v2. Adattato a iPhone + Brave (WebKit, backup, installazione) e arricchito con le funzioni ispirate a Infinite Worlds (verificate dalla wiki ufficiale). Screenshot in `docs/reference/`. Nessun codice ancora.
- *2026-12-02*: Fase 0 completata (Gemini 4 Neon): creati `index.html`, `.gitignore`, `config.js`, `settings.js`, `utils.js`, `i18n.js`, `platform.js`, `storage.js`, `state.js`, `base.css`, `components.css`, `ui/components.js`, `app.js`. Verificati live endpoint Pollinations (§13.1).
- *2026-12-02*: Fase 1A e Fase 1B completate in parallelo: provider Pollinations/openaiCompat + mock mode, jsonParser, promptBuilder, summarizer, 41/41 test passati in Node ESM; backup JSON/HTML, Home, Personaggi, Nuova Storia, Impostazioni.
- *2026-12-02*: Fase 2 completata in parallelo: `turnManager.js`, `turnView.js`, `game.js`, `imagePanel.js`, `directivesDrawer.js`, `panels.css` (collegato in `index.html`). `node --check` verde su tutti i moduli.
- *2026-12-02*: Fase 3 completata: `manifest.webmanifest`, `sw.js`, `icons/icon.svg`, PNG opachi (`180`, `192`, `512`), `tools/make-icons.html`, audit iOS/a11y superato, `README.md` completo.
- *2026-12-02*: Fase 4 (T4.1 & T4.2) e T5.1 completate (Gemini 4 Neon): `tests/tests.html` 41/41 verdi nel browser; E2E completo su viewport 390×844 in `?mock=1` superato (7/7 step, 0 errori console, check live 401 Pollinations ok). T4.3 saltato (Playwright non installato). Repo git locale inizializzato in `story-engine/` senza segreti. Prossimi passi utente: T4.4 (test iPhone via Wi-Fi) e T5.2–T5.4 (deploy GitHub Pages + key `pk_`).
- *2026-12-02*: Aggiornati i default gratuiti a `deepseek/deepseek-v4.1-flash` (testo) e `tongyi-mai/z-image-turbo` (immagini), corretto il parsing di `health.status` in `registry.js`, nascosti i modelli a pagamento per default in Impostazioni (`showPaidModels`), cache SW aggiornata a `se-v2`. In attesa di conferma account GitHub (`Krovus7` vs username esatto `giuseppelo44...`) per il push e l'attivazione di GitHub Pages.
- *2026-12-02*: Deploy completato su GitHub sotto `giuseppelaro44-max`: repo `https://github.com/giuseppelaro44-max/story-engine` e GitHub Pages attivo su `https://giuseppelaro44-max.github.io/story-engine/`. Resta solo T5.4 (utente su iPhone: aprire l'URL, inserire `pk_` in Impostazioni).
- *2026-12-02*: Passaggio a **AI Horde** come provider predefinito 100% gratuito (zero crediti Quest, zero key obbligatoria, modelli RP & immagini senza filtri rigidi), con supporto chiavi isolate per provider (`settings.js`), OpenRouter `:free` e Pollinations opzionali. Cache SW `se-v3`.

## 16. Note per il cambio di modello
1. Leggi tutto `story-engine/PLAN.md`, in particolare la §15 e il log.
2. Riprendi dal primo task non spuntato, rispettando le dipendenze della §11.
3. Non riscrivere file completati salvo bug; annota le correzioni nel log.
4. A fine sessione aggiorna checklist e log: task fatti, file toccati, bug noti, prossimo passo.
5. In caso di dubbio su una funzione WebKit/iOS, scegli la soluzione più conservativa e annotala.
