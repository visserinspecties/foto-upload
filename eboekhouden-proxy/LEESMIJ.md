# e-Boekhouden-server voor het dashboard (Visser Inspecties)

e-Boekhouden staat niet toe dat een website de API rechtstreeks aanroept. Daarom loopt het via een kleine
tussenserver (Cloudflare Worker) op je eigen Cloudflare-account, net als de label-server.

**Apart van de label-server**, omdat deze toegang geeft tot je boekhouding.

Beveiliging:
- Je e-Boekhouden-token staat als **geheime instelling** in Cloudflare, niet in de code en niet op GitHub.
- De server antwoordt alleen als je in het dashboard bent ingelogd met een account van @visserinspecties.nl.
- Alleen lezen: facturen, mutaties, relaties, grootboek. Boeken of wijzigen kan niet.

## Eenmalig instellen (± 10 minuten)

1. Ga naar https://dash.cloudflare.com en log in (zelfde account als de label-server).
2. Links: **Workers & Pages** → **Create** → **Create Worker** → naam `eboekhouden` → **Deploy**.
3. **Edit code** → alles weghalen → de inhoud van `worker.js` (deze map) erin plakken → **Deploy**.
4. Terug naar de worker → **Settings** → **Variables and Secrets** → **Add**:
   - type **Secret**
   - naam `EB_TOKEN`
   - waarde = je e-Boekhouden-token uit je wachtwoordmanager
   - **Deploy**
5. Kopieer het adres van de worker (iets als `https://eboekhouden.<jouwnaam>.workers.dev`).

## Gebruik

De **Betaalcheck facturen** (dashboard › Financiële zaken) gebruikt deze server: knop *Ophalen uit e-Boekhouden*.
Je moet in het dashboard ingelogd zijn. Het adres van de worker staat als standaard in de tool
(`https://eboekhouden.falling-brook-4828.workers.dev`).

Snelle controle zonder tool: open het worker-adres in de browser. Je krijgt dan `Niet ingelogd bij het dashboard`
— dat is goed: zonder inlog geeft hij niets prijs.

## Token intrekken of vervangen

- Intrekken: e-Boekhouden → Beheer → Inrichting → Koppelingen → e-Boekhouden API → token verwijderen.
- Vervangen: nieuwe token maken, dan in Cloudflare bij `EB_TOKEN` de waarde aanpassen → Deploy.

## Optioneel: alleen jouw eigen account

Standaard mag elk account van @visserinspecties.nl. Wil je alleen jezelf: Settings → Variables and Secrets →
**Add** → type **Text**, naam `TOEGESTAAN`, waarde = je inlognaam (bijv. `john@visserinspecties.nl`) → Deploy.
