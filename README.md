# Story Engine

Web application single-page (SPA/PWA) **mobile-first** per storie interattive a turni basate su LLM e generazione di immagini. Progettata senza dipendenze né build step, ottimizzata per **iPhone (Brave iOS / Safari WebKit)**.

---

## 1. Cos'è

- **Libreria Personaggi:** salva schede con `Appearance` e `Clothing` tramite copia-incolla.
- **Motore di gioco a turni:** narrazione dettagliata in **inglese** (con interfaccia in **italiano**), 3 azioni suggerite cliccabili, campo opzionale **Regia**, modifica e diramazione dei turni, riassunto automatico della memoria.
- **Immagini coerenti:** 5 stili visivi (`Photorealistic`, `Fantasy Realistic`, `Fantasy`, `Dark Fantasy`, `Cinematic`), generazione varianti, modifica manuale di prompt e seed, salvataggio diretto nel rullino su iPhone.
- **Directives Drawer:** pannello laterale per aggiungere regole temporanee o permanenti al narratore.
- **Offline-ready & Locale:** tutti i dati restano sul dispositivo in `IndexedDB`; backup completo in JSON e esportazione della storia in pagina HTML stampabile in PDF.

---

## 2. Provider AI: 100% Gratuito di Default (AI Horde)

Di default Story Engine usa **AI Horde** (`aihorde.net`), una rete comunitaria **completamente gratuita, senza crediti Quest, senza carta e senza filtri rigidi**, sia per le storie sia per le immagini:

- **Zero setup obbligatorio:** funziona subito lasciando il campo API key vuoto (usa la chiave anonima pubblica `0000000000`).
- **Modelli consigliati (selezionati automaticamente con `Auto`):**
  - **Testo RP/Storie:** `G4-MeroMero-26B-A4B-it-uncensored-heretic`, `Skyfall-31B-v4.2`, `Qwen3.8-Flash-Next`, `L3-8B-Stheno-v3.2`.
  - **Immagini:** `Deliberate`, `Dreamshaper`, `ICBINP`, `AbsoluteReality`, `Realistic Vision`. *(Risoluzioni gratuite fino a `768×512` / `512×768` / `640×640`, già adattate in automatico.)*
- **Opzionale:** puoi registrare gratis un account su **[aihorde.net/register](https://aihorde.net/register)** per avere code più veloci, oppure cambiare provider dalle **Impostazioni** scegliendo **OpenRouter (`:free`)** o **Pollinations** (che usa crediti giornalieri/Quest).

---

## 3. Avvio locale su PC

I moduli ES (`<script type="module">`) non funzionano aprendo `index.html` con doppio click (`file://`). Serve un piccolo server HTTP locale:

```powershell
cd story-engine
python -m http.server 8080
```

Poi apri nel browser: **http://localhost:8080**

*(In alternativa: `npx serve .`)*

Per testare l'interfaccia senza consumare API: **http://localhost:8080/?mock=1**

---

## 4. Prova su iPhone via Wi-Fi (prima del deploy)

1. Sul PC avvia il server in ascolto sulla rete locale:
   ```powershell
   cd story-engine
   python -m http.server 8080 --bind 0.0.0.0
   ```
2. Trova l'IP locale del PC con `ipconfig` (es. `192.168.1.20` alla voce *Indirizzo IPv4*).
3. Se Windows Firewall chiede conferma per Python, consenti l'accesso sulla **rete privata**.
4. Su iPhone (connesso allo stesso Wi-Fi), apri **Brave** e vai su `http://192.168.1.20:8080`.

> Nota: su `http://` (rete locale) l'installazione PWA e il Service Worker non sono attivi; si attivano automaticamente dopo il deploy in HTTPS su GitHub Pages.

---

## 5. Deploy su GitHub Pages (gratuito, HTTPS)

1. Crea un repository pubblico su GitHub chiamato `story-engine` (vuoto, senza README iniziale).
2. Nella cartella `story-engine/` collega il remote e fai push:
   ```bash
   git remote add origin https://github.com/<tuo-utente>/story-engine.git
   git branch -M main
   git push -u origin main
   ```
3. Su GitHub vai in **Settings → Pages**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` / `/ (root)` → **Save**
4. Dopo ~1 minuto il sito sarà attivo su `https://<tuo-utente>.github.io/story-engine/`.

Il repository può restare pubblico in sicurezza: non contiene chiavi API né storie personali.

---

## 6. Usarla su iPhone (Brave & Schermata Home)

Puoi scegliere una di queste due modalità (il codice funziona in entrambe):

### Strada A — Dentro Brave (più semplice)
- Apri l'URL GitHub Pages in una **scheda normale** di Brave e salvalo nei Preferiti.
- **Non usare schede private:** chiudendole, storie e chiave vengono eliminate.
- Se vedi errori di rete verso l'AI, tocca l'icona del leone (Brave Shields) e abbassa gli Shields per questo sito.

### Strada B — Icona sulla Schermata Home (consigliata per sicurezza dati)
- Tocca **Condividi** in Brave (se mostra *Aggiungi alla schermata Home*), oppure apri l'URL una volta in **Safari → Condividi → Aggiungi alla schermata Home**.
- L'app si apre a schermo intero con icona dedicata.
- **Vantaggio WebKit:** le web app aggiunte alla Home sono esenti dalla cancellazione automatica dei dati dopo 7 giorni di inutilizzo.
- **Attenzione:** lo spazio dati dell'app sulla Home è separato da quello delle schede Brave.

---

## 7. Backup e spostamento dati (PC ↔ iPhone)

- **Esportare:** in **Impostazioni → Backup e dati** premi **Esporta backup completo (JSON)** (o *Esporta solo testi* per un file leggero). Su iPhone si apre il foglio di condivisione: scegli **Salva su File** (es. in *iCloud Drive*).
- **Importare:** premi **Importa backup**, seleziona il `.json` e scegli **Unisci** (mantiene le versioni più recenti) oppure **Sostituisci tutto**.
- **PC ↔ iPhone:** invia il `.json` tra dispositivi via iCloud Drive, AirDrop o email e importalo.
- **Esportare una storia leggibile:** dal menu `⋮` (in Home o in Gioco) scegli **Esporta come pagina (HTML)**; su iPhone puoi aprirla e salvarla in PDF tramite *Condividi → Stampa / Salva su File*.

---

## 8. Cambiare modello o provider

- **Da interfaccia:** in **Impostazioni → Modelli AI** scegli qualsiasi modello gratuito testo o immagine dall'elenco aggiornato in tempo reale da `/v1/models` (i modelli a pagamento sono nascosti di default ma attivabili con apposita spunta), oppure inserisci un ID personalizzato. Default gratuiti consigliati per storie creative: `deepseek/deepseek-v4.1-flash` (o `mistralai/mistral-large-3`, `x-ai/grok-4.6`) per il testo e `tongyi-mai/z-image-turbo` (o `black-forest-labs/flux.2-klein-4b`, `black-forest-labs/flux.1-schnell`, `black-forest-labs/flux.1.1-pro`) per le immagini. Per endpoint compatibili OpenAI (es. OpenRouter, LM Studio, Ollama `/v1`), imposta il provider su `openaiCompat` nelle *Impostazioni Avanzate*.
- **Aggiungere un nuovo provider nel codice:**
  1. Crea `js/providers/text/<nome>.js` con la firma:
     ```js
     export async function generateText({ messages, model, temperature, maxTokens, jsonMode, apiKey, baseUrl, timeoutMs, signal }) {
       // restituisce Promise<string> oppure lancia ProviderError(kind, status, detail)
     }
     ```
  2. Oppure `js/providers/image/<nome>.js` con:
     ```js
     export async function generateImage({ prompt, model, width, height, seed, apiKey, baseUrl, timeoutMs, signal }) {
       // restituisce Promise<Blob>
     }
     ```
  3. Registralo in `js/providers/registry.js` e in `config.js`.

---

## 9. System Prompt dell'LLM e formato JSON

Il motore impone al modello di rispondere **esclusivamente** con un oggetto JSON valido con tre chiavi (`suggested_actions` può essere disattivata dalle Impostazioni):

```json
{
  "narrative": "English story prose split into paragraphs...",
  "image_prompt": "40-90 word English visual description of the scene at the end of the turn, without style keywords...",
  "suggested_actions": [
    "Cautious action",
    "Bold action",
    "Curious or social action"
  ]
}
```

System prompt completo inviato dall'app (`js/engine/prompts.js`):

```text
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

---

## 10. Limiti noti e FAQ

- **Rate limit & modelli a pagamento:** i modelli gratuiti possono rispondere con `429` sotto carico; l'app ritenta automaticamente con backoff. I modelli `[Paid]` nel menu richiedono credito Pollen sull'account Pollinations.
- **Filtri sui contenuti:** tutti i provider cloud applicano le proprie policy sui contenuti; non esiste garanzia di assenza totale di filtri.
- **Shields di Brave:** se vedi l'errore *"Connessione non riuscita"*, disattiva gli Shields per il sito.
- **Spazio di archiviazione su iPhone:** immagini e cronologie occupano spazio in `IndexedDB`. Usa **Esporta backup** regolarmente (l'app ti avvisa ogni 3 giorni o 15 turni).
- **Test automatici:** apri `/tests/tests.html` nel browser per eseguire la suite unitaria del motore.
