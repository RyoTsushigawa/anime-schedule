# Neue Jeopardy-Kategorien schreiben

Für jede Season gibt es vier geschriebene Kategorien, das Board nimmt davon drei. Sie stehen in `jeopardy-jokes.json`, verpackt, damit niemand beim Durchblättern die Antworten liest. Ohne neue Texte läuft alles weiter: das Board füllt sich dann mit Rätseln aus dem Guckplan.

**Wer mitspielen will, schreibt nicht selbst und lässt sich nichts zeigen.** Am besten macht es jemand, der am Abend nicht mitspielt, oder eine KI (Claude, ChatGPT oder eine andere) mit der Vorlage unten.

## So geht es, einmal je Season

Der beste Zeitpunkt sind die letzten zwei Wochen der Season.

1. Die Liste der Serien holen: `chronicle-lite.json`, dort die Season. Mindestens drei Leute sollten die Serie im Plan haben.
2. Die Vorlage unten mit der Liste an eine KI geben, das Ergebnis als `neu.json` speichern.
3. Einsetzen und prüfen (Node muss installiert sein):

   ```
   node tools/jeopardy-jokes.mjs winter-2027 neu.json
   node --test tests/just-for-fun.test.mjs
   ```

4. Die geänderte `jeopardy-jokes.json` als Pull Request hochladen. In die Beschreibung gehören keine Fragen und keine Antworten.

Eine KI mit Zugriff auf das Repository, zum Beispiel ChatGPT mit Codex, kann alle vier Schritte allein. Dann reicht: „Lies docs/JEOPARDY_WITZE.md und mach das für Winter 2027. Zeig mir keine Fragen.“

`node tools/jeopardy-jokes.mjs winter-2027` ohne Datei zeigt, was drinsteht. Vorsicht, mit allen Antworten.

## Was witzig war und was nicht

- Der Maßstab ist das **Arbeitszeugnis**: eine steife, amtliche Form trifft auf eine völlig verrückte Serie. Der Witz entsteht, weil die Form ernst bleibt. Genauso gut: Beipackzettel, Polizeibericht, Kleinanzeige, Elternabend.
- Keine Fakten abfragen (Studio, Jahr, Folgenzahl). Das macht keinen Spaß.
- Nie dieselbe Aufgabe sechsmal mit einer anderen Serie. Jede Frage braucht ihre eigene Idee.
- Niemanden aus der Gruppe bloßstellen. „Unter Anklage“ wurde deshalb gestrichen.
- Jede Season bekommt vier neue Kategorienamen. Der Test meldet doppelte.

## Schwierigkeit

Die Fragen stehen von leicht nach schwer in der Liste, die letzte ist für 1000 Punkte.

| Feld | So schwer |
| --- | --- |
| 100 | Bekannte Serie. Wer sie gesehen hat, weiß es sofort. |
| 200 bis 400 | Der Witz beschreibt die Handlung, nennt aber nichts Eindeutiges. |
| 500 | Ein Detail, an das man sich erinnern muss. |
| 1000 | Richtig schwer: eine Nebenfigur oder eine einzelne Szene aus einer Serie, die viele gesehen haben. Schwer durch das Detail, nicht weil niemand die Serie kennt. |

Den Tipp für halbe Punkte (Anfangsbuchstaben) baut die Seite selbst dazu.

## Das Format

Eine Liste mit vier Kategorien, jede mit mindestens sieben Fragen: `[Titel, Frage]`. Der Titel steht genau so da wie im Guckplan, jede Serie nur einmal je Season. Ein Fake-out ist ein dritter Eintrag: erst erscheint der falsche Text, dann die echte Frage. Einer oder zwei je Season reichen.

```json
[
  {
    "name": "Arbeitszeugnis",
    "clues": [
      ["Death Note", "„Er führte seine Listen stets sorgfältig. Die Zahl der Kunden ging in dieser Zeit stark zurück.“"],
      ["Naruto", "Verwechslung, das war der Praktikant. Hier das richtige:\n„Er teilte sich die Arbeit gern auf, meist auf über hundert Personen.“", { "fake": "„Er war stets pünktlich und ruhig.“" }]
    ]
  }
]
```

## Vorlage für eine KI

Alles kopieren und unten die Serien eintragen.

```
Schreib vier Kategorien für ein Anime-Jeopardy unter Freunden. Sprache: Deutsch, locker, kurze Sätze.
Die Spieler lesen einen Text und raten, welche Serie gemeint ist.

Form: Jede Kategorie ahmt eine Textsorte aus dem Alltag nach, am besten eine steife und amtliche. Der Text bleibt
ernst, obwohl der Inhalt verrückt ist. Beispiel aus einem Arbeitszeugnis (Death Note): „Er führte seine Listen
stets sorgfältig. Die Zahl der Kunden ging in dieser Zeit stark zurück.“

Regeln:
- Vier neue Kategorienamen. Diese gibt es schon: [HIER DIE NAMEN EINTRAGEN]
- Je Kategorie sieben Fragen, von leicht nach schwer. Die erste ist für alle lösbar, die die Serie kennen. Die
  letzte zählt 1000 Punkte und ist richtig schwer: eine Nebenfigur oder eine einzelne Szene, ohne eindeutiges Stichwort.
- Jede Frage hat ihre eigene Idee und ein bis vier Sätze. Nie dieselbe Aufgabe mit einer anderen Serie.
- Keine Titel, Figurennamen oder Teile davon in der Frage. Keine reinen Faktenfragen.
- Jede Serie nur einmal. Nur Serien aus der Liste, die Titel genau so geschrieben.
- Prüf jede Einzelheit im Internet nach. Was du nicht belegen kannst, lass weg. Keine Spoiler zum Ende der Serie.
- Keine Witze über Suizid, sexuelle Gewalt oder echte Personen aus der Gruppe.
- In ein oder zwei Fragen ein Fake-out: ein dritter Eintrag {"fake": "falscher Text"}, der zuerst erscheint. Die echte
  Frage beginnt dann mit einem Satz wie „Verwechslung, hier das richtige:“.

Gib nur JSON aus, in dieser Form:
[{"name": "Kategorie", "clues": [["Titel", "Frage"], ["Titel", "Frage", {"fake": "falscher Text"}]]}]

Die Serien der Season:
[HIER DIE TITEL EINTRAGEN]
```

Die Namen, die es schon gibt: Ein-Stern-Rezensionen, Kleinanzeigen, Liebes Dr.-Sommer-Team, Emoji-Kino, Tinder-Profile, Elternabend, Packungsbeilage, Mama erklärt Anime, Urlaubsgrüße, Stellenanzeigen, Es ist kompliziert, Aus dem Gruppenchat, Polizeibericht, Arbeitszeugnis, Versicherungsfall, gutefrage.net. Neue Namen hier ergänzen.
