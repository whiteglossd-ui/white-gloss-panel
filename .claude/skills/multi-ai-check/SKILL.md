---
name: multi-ai-check
disable-model-invocation: true
description: Holt bei Bedarf aktuelle Web-Fakten mit Quellen über Perplexity oder eine zweite Meinung zu Code und Architektur über Gemini oder ChatGPT ein.
---

# Multi-AI-Check

## Wann
- Aktuelle externe Doku/Fakten nötig → Perplexity.
- Zweitmeinung ausdrücklich gewünscht → Gemini oder OpenAI.
- Sonst **nicht** aufrufen (Token sparen).

## Voraussetzung
Variable prüfen: `[ -n "$PERPLEXITY_API_KEY" ]` (bzw. `GEMINI_API_KEY`, `OPENAI_API_KEY`).
Fehlt sie: kurz melden, **welche** Variable fehlt, und ohne Raten fortfahren. Schlüssel nie ausgeben oder in Dateien schreiben.

## Aufrufe (Frage als `$Q`; Projektdaten, Kundendaten und Geheimnisse nie senden)
Perplexity:
```
curl -sS https://api.perplexity.ai/chat/completions \
  -H "Authorization: Bearer $PERPLEXITY_API_KEY" -H "Content-Type: application/json" \
  -d "$(jq -n --arg q "$Q" '{model:"sonar",messages:[{role:"user",content:$q}]}')"
```
Gemini:
```
curl -sS "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent" \
  -H "x-goog-api-key: $GEMINI_API_KEY" -H "Content-Type: application/json" \
  -d "$(jq -n --arg q "$Q" '{contents:[{parts:[{text:$q}]}]}')"
```
OpenAI (Modell vom Nutzer oder aus Doku bestätigen, nicht raten):
```
curl -sS https://api.openai.com/v1/chat/completions \
  -H "Authorization: Bearer $OPENAI_API_KEY" -H "Content-Type: application/json" \
  -d "$(jq -n --arg q "$Q" --arg m "$OPENAI_MODEL" '{model:$m,messages:[{role:"user",content:$q}]}')"
```

## Auswertung
- Antworten sind Hinweise, keine Beweise: Quellen/Zitate mitnehmen und kritische Aussagen am Repo oder an der Original-Doku prüfen.
- Bei Widerspruch zwischen Modellen beide Positionen knapp nennen, nichts erfinden.
